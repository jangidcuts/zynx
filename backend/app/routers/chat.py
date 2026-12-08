from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app.config import CHAT_IMAGES_DIR
from app.database import db_session, utc_now
from app.security import decrypt_secret, get_current_user
from app.services.ai_brain import chat_with_assistant
from app.services.social_poster import fetch_instagram_quota, fetch_youtube_channel_stats

router = APIRouter(prefix="/api/chat", tags=["chat-memory"])


class MemoryCreateReq(BaseModel):
    memory_text: str


def _build_live_report(user_id: int) -> dict:
    today_prefix = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    with db_session() as conn:
        clips_today = conn.execute(
            "SELECT status, COUNT(*) as cnt FROM clips WHERE user_id = ? AND created_at LIKE ? GROUP BY status",
            (user_id, f"{today_prefix}%"),
        ).fetchall()
        recent_errors = conn.execute(
            "SELECT id, youtube_title, post_error, updated_at FROM clips WHERE user_id = ? AND post_error != '' ORDER BY id DESC LIMIT 5",
            (user_id,),
        ).fetchall()
        recent_jobs = conn.execute(
            "SELECT id, video_title, status, error_message, created_at FROM jobs WHERE user_id = ? ORDER BY id DESC LIMIT 5",
            (user_id,),
        ).fetchall()

    return {
        "today_utc_date": today_prefix,
        "today_clips_by_status": {r["status"]: r["cnt"] for r in clips_today},
        "recent_clip_errors": [dict(r) for r in recent_errors],
        "recent_jobs": [dict(r) for r in recent_jobs],
        "youtube_stats": fetch_youtube_channel_stats(user_id),
        "instagram_status": fetch_instagram_quota(user_id),
    }


@router.get("/history")
def get_chat_history(current_user=Depends(get_current_user)):
    uid = current_user["id"]
    with db_session() as conn:
        msgs = conn.execute(
            "SELECT id, role, content, image_path, created_at FROM chat_messages WHERE user_id = ? ORDER BY id ASC LIMIT 80",
            (uid,),
        ).fetchall()
        mems = conn.execute(
            "SELECT id, memory_text, source, created_at FROM ai_memories WHERE user_id = ? ORDER BY id DESC",
            (uid,),
        ).fetchall()

    out_msgs = []
    for m in msgs:
        d = dict(m)
        d["has_image"] = bool(d.pop("image_path", ""))
        out_msgs.append(d)

    return {"messages": out_msgs, "memories": [dict(r) for r in mems]}


@router.get("/image/{msg_id}")
def get_chat_image(msg_id: int, current_user=Depends(get_current_user)):
    uid = current_user["id"]
    with db_session() as conn:
        row = conn.execute(
            "SELECT image_path FROM chat_messages WHERE id = ? AND user_id = ?",
            (msg_id, uid),
        ).fetchone()
    if not row or not row["image_path"] or not Path(row["image_path"]).exists():
        raise HTTPException(status_code=404, detail="Image not found")
    return FileResponse(row["image_path"])


@router.post("/send")
async def send_chat_message(
    message: str = Form(...),
    image: Optional[UploadFile] = File(None),
    current_user=Depends(get_current_user),
):
    uid = current_user["id"]
    with db_session() as conn:
        uset = conn.execute(
            "SELECT gemini_api_key_enc FROM user_settings WHERE user_id = ?", (uid,)
        ).fetchone()
        api_key = decrypt_secret(uset["gemini_api_key_enc"]) if uset else ""
        if not api_key:
            raise HTTPException(
                status_code=400,
                detail="Please add your free Gemini API key in Settings to use AI Chat.",
            )

        hist_rows = conn.execute(
            "SELECT role, content FROM chat_messages WHERE user_id = ? ORDER BY id DESC LIMIT 12",
            (uid,),
        ).fetchall()
        history = [dict(r) for r in reversed(hist_rows)]

        mem_rows = conn.execute(
            "SELECT memory_text FROM ai_memories WHERE user_id = ? ORDER BY id ASC",
            (uid,),
        ).fetchall()
        memories = [r["memory_text"] for r in mem_rows]

        prof_row = conn.execute("SELECT * FROM creator_profiles WHERE user_id = ?", (uid,)).fetchone()
        creator_profile = dict(prof_row) if prof_row else {}

    img_path: Optional[Path] = None
    if image is not None and image.filename:
        raw = await image.read()
        if len(raw) > 8 * 1024 * 1024:
            raise HTTPException(status_code=400, detail="Chat image must be under 8 MB")
        ext = Path(image.filename).suffix or ".png"
        img_path = CHAT_IMAGES_DIR / f"u{uid}_{int(datetime.now(timezone.utc).timestamp() * 1000)}{ext}"
        img_path.write_bytes(raw)

    live_report = _build_live_report(uid)

    result = chat_with_assistant(
        api_key=api_key,
        user_message=message.strip(),
        history=history,
        memories=memories,
        live_report=live_report,
        creator_profile=creator_profile,
        image_path=img_path,
    )

    now = utc_now()
    with db_session() as conn:
        conn.execute(
            "INSERT INTO chat_messages (user_id, role, content, image_path, created_at) VALUES (?, 'user', ?, ?, ?)",
            (uid, message.strip(), str(img_path) if img_path else "", now),
        )
        conn.execute(
            "INSERT INTO chat_messages (user_id, role, content, image_path, created_at) VALUES (?, 'assistant', ?, '', ?)",
            (uid, result["reply"], now),
        )
        for mem in result.get("new_memories", []):
            if mem and mem not in memories:
                conn.execute(
                    "INSERT INTO ai_memories (user_id, memory_text, source, created_at) VALUES (?, ?, 'chat', ?)",
                    (uid, mem, now),
                )

    return {
        "reply": result["reply"],
        "new_memories": result.get("new_memories", []),
    }


@router.post("/memories")
def add_memory(body: MemoryCreateReq, current_user=Depends(get_current_user)):
    uid = current_user["id"]
    txt = body.memory_text.strip()
    if not txt:
        raise HTTPException(status_code=400, detail="Memory text cannot be empty")
    with db_session() as conn:
        cur = conn.execute(
            "INSERT INTO ai_memories (user_id, memory_text, source, created_at) VALUES (?, ?, 'manual', ?)",
            (uid, txt, utc_now()),
        )
        mem_id = cur.lastrowid
    return {"ok": True, "id": mem_id}


@router.delete("/memories/{mem_id}")
def delete_memory(mem_id: int, current_user=Depends(get_current_user)):
    with db_session() as conn:
        conn.execute(
            "DELETE FROM ai_memories WHERE id = ? AND user_id = ?",
            (mem_id, current_user["id"]),
        )
    return {"ok": True}


@router.delete("/history")
def clear_chat_history(current_user=Depends(get_current_user)):
    with db_session() as conn:
        conn.execute("DELETE FROM chat_messages WHERE user_id = ?", (current_user["id"],))
    return {"ok": True}
