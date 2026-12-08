import base64
import json
import threading
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app.config import LOGOS_DIR
from app.database import db_session, utc_now
from app.security import get_current_user, verify_media_token
from app.services.ai_brain import generate_caption_for_clip
from app.services.job_runner import _load_user_ai_context, publish_single_clip
from app.services.video_editor import render_vertical_clip

router = APIRouter(prefix="/api", tags=["clips"])


class UpdateClipReq(BaseModel):
    youtube_title: Optional[str] = None
    youtube_description: Optional[str] = None
    instagram_caption: Optional[str] = None
    hashtags: Optional[str] = None
    status: Optional[str] = None  # approved, ready, deleted
    layout: Optional[str] = None
    facecam_corner: Optional[str] = None
    caption_style: Optional[str] = None
    logo_position: Optional[str] = None


@router.get("/media/clip/{clip_id}")
def serve_clip_video(clip_id: int, token: str = Query(...)):
    payload = verify_media_token(token)
    if int(payload.get("clip_id", -1)) != clip_id:
        raise HTTPException(status_code=403, detail="Clip mismatch")

    with db_session() as conn:
        row = conn.execute(
            "SELECT rendered_file_path FROM clips WHERE id = ? AND user_id = ?",
            (clip_id, int(payload["user_id"])),
        ).fetchone()
    if not row or not Path(row["rendered_file_path"]).exists():
        raise HTTPException(status_code=404, detail="Clip video not found")

    return FileResponse(row["rendered_file_path"], media_type="video/mp4")


@router.patch("/clips/{clip_id}")
def update_clip(clip_id: int, body: UpdateClipReq, current_user=Depends(get_current_user)):
    uid = current_user["id"]
    with db_session() as conn:
        clip = conn.execute(
            "SELECT * FROM clips WHERE id = ? AND user_id = ?", (clip_id, uid)
        ).fetchone()
        if not clip:
            raise HTTPException(status_code=404, detail="Clip not found")

        updates = {}
        for field in (
            "youtube_title",
            "youtube_description",
            "instagram_caption",
            "hashtags",
            "layout",
            "facecam_corner",
            "caption_style",
            "logo_position",
        ):
            val = getattr(body, field)
            if val is not None:
                updates[field] = val

        if body.status in ("approved", "ready", "deleted"):
            updates["status"] = body.status

        if updates:
            updates["updated_at"] = utc_now()
            cols = ", ".join(f"{k} = ?" for k in updates)
            vals = list(updates.values()) + [clip_id, uid]
            conn.execute(f"UPDATE clips SET {cols} WHERE id = ? AND user_id = ?", vals)

        updated = dict(
            conn.execute("SELECT * FROM clips WHERE id = ?", (clip_id,)).fetchone()
        )
    updated.pop("raw_file_path", None)
    updated.pop("rendered_file_path", None)
    return {"clip": updated}


@router.post("/clips/{clip_id}/rerender")
def rerender_clip(clip_id: int, body: UpdateClipReq, current_user=Depends(get_current_user)):
    uid = current_user["id"]
    with db_session() as conn:
        clip = conn.execute(
            "SELECT * FROM clips WHERE id = ? AND user_id = ?", (clip_id, uid)
        ).fetchone()
        if not clip:
            raise HTTPException(status_code=404, detail="Clip not found")
        clip_d = dict(clip)
        uset = dict(
            conn.execute("SELECT default_logo_path, default_logo_b64 FROM user_settings WHERE user_id = ?", (uid,)).fetchone()
        )

    layout = body.layout or clip_d["layout"]
    facecam_corner = body.facecam_corner or clip_d["facecam_corner"]
    caption_style = body.caption_style or clip_d["caption_style"]
    logo_position = body.logo_position or clip_d["logo_position"]

    raw_path = Path(clip_d["raw_file_path"])
    out_path = Path(clip_d["rendered_file_path"])
    if not raw_path.exists():
        raise HTTPException(status_code=400, detail="Original raw segment missing on disk.")

    logo_path = Path(uset["default_logo_path"]) if uset.get("default_logo_path") else None
    if (not logo_path or not logo_path.exists()) and uset.get("default_logo_b64"):
        logo_path = LOGOS_DIR / f"user_{uid}.png"
        logo_path.write_bytes(base64.b64decode(uset["default_logo_b64"]))
    captions = json.loads(clip_d.get("captions_json") or "[]")

    render_vertical_clip(
        raw_path=raw_path,
        out_path=out_path,
        layout=layout,
        facecam_corner=facecam_corner,
        caption_style=caption_style,
        captions=captions,
        logo_path=logo_path,
        logo_position=logo_position,
    )

    with db_session() as conn:
        conn.execute(
            """
            UPDATE clips
            SET layout = ?, facecam_corner = ?, caption_style = ?, logo_position = ?, updated_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (layout, facecam_corner, caption_style, logo_position, utc_now(), clip_id, uid),
        )
    return {"ok": True, "clip_id": clip_id}


@router.post("/clips/{clip_id}/regenerate-caption")
def regenerate_clip_caption(clip_id: int, current_user=Depends(get_current_user)):
    uid = current_user["id"]
    with db_session() as conn:
        row = conn.execute("SELECT * FROM clips WHERE id = ? AND user_id = ?", (clip_id, uid)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Clip not found")
        c = dict(row)

    ctx = _load_user_ai_context(uid)
    if not ctx["api_key"]:
        raise HTTPException(status_code=400, detail="Add Gemini API key in Settings first.")

    spoken = " ".join(seg.get("text", "") for seg in json.loads(c.get("captions_json") or "[]"))
    context_txt = f"Hook: {c.get('hook_title')}\nReason: {c.get('viral_reason')}\nSpoken: {spoken}"
    res = generate_caption_for_clip(
        api_key=ctx["api_key"],
        video_path=Path(c["rendered_file_path"]),
        context_text=context_txt,
        memories=ctx["memories"],
        creator_profile=ctx["creator_profile"],
        previous_caption=c.get("instagram_caption", ""),
    )

    with db_session() as conn:
        conn.execute(
            """
            UPDATE clips
            SET youtube_title = ?, youtube_description = ?, instagram_caption = ?,
                hashtags = ?, captions_generated = 1, updated_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (
                res["youtube_title"],
                res["youtube_description"],
                res["instagram_caption"],
                res["hashtags"],
                utc_now(),
                clip_id,
                uid,
            ),
        )
        updated = dict(conn.execute("SELECT * FROM clips WHERE id = ?", (clip_id,)).fetchone())
    updated.pop("raw_file_path", None)
    updated.pop("rendered_file_path", None)
    return {"clip": updated}


@router.post("/clips/{clip_id}/post")
def post_single_clip_now(clip_id: int, current_user=Depends(get_current_user)):
    uid = current_user["id"]
    with db_session() as conn:
        clip = conn.execute(
            "SELECT id FROM clips WHERE id = ? AND user_id = ?", (clip_id, uid)
        ).fetchone()
        if not clip:
            raise HTTPException(status_code=404, detail="Clip not found")
    res = publish_single_clip(clip_id, uid)
    return res


def _post_job_clips_bg(job_id: int, user_id: int, clip_ids: list[int]) -> None:
    with db_session() as conn:
        conn.execute(
            "UPDATE jobs SET status = 'posting', status_message = ?, updated_at = ? WHERE id = ?",
            (f"Posting {len(clip_ids)} approved clips...", utc_now(), job_id),
        )
    posted = 0
    failed = 0
    for idx, cid in enumerate(clip_ids, start=1):
        res = publish_single_clip(cid, user_id)
        if res["status"] == "posted":
            posted += 1
        else:
            failed += 1
        with db_session() as conn:
            conn.execute(
                "UPDATE jobs SET status_message = ?, updated_at = ? WHERE id = ?",
                (f"Posted {idx}/{len(clip_ids)} clips ({failed} failed)...", utc_now(), job_id),
            )
    with db_session() as conn:
        conn.execute(
            "UPDATE jobs SET status = 'completed', status_message = ?, updated_at = ? WHERE id = ?",
            (f"Finished posting: {posted} posted, {failed} failed.", utc_now(), job_id),
        )


@router.post("/jobs/{job_id}/post-approved")
def post_all_approved_clips(job_id: int, current_user=Depends(get_current_user)):
    uid = current_user["id"]
    with db_session() as conn:
        job = conn.execute(
            "SELECT id FROM jobs WHERE id = ? AND user_id = ?", (job_id, uid)
        ).fetchone()
        if not job:
            raise HTTPException(status_code=404, detail="Job not found")

        rows = conn.execute(
            """
            SELECT id FROM clips
            WHERE job_id = ? AND user_id = ? AND status IN ('ready', 'approved', 'failed')
            ORDER BY clip_index ASC
            """,
            (job_id, uid),
        ).fetchall()
        clip_ids = [r["id"] for r in rows]

    if not clip_ids:
        raise HTTPException(status_code=400, detail="No clips left to post.")

    t = threading.Thread(target=_post_job_clips_bg, args=(job_id, uid, clip_ids), daemon=True)
    t.start()
    return {"ok": True, "queued_count": len(clip_ids)}
