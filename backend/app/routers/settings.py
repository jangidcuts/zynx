import base64
import shutil
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from PIL import Image
from pydantic import BaseModel

from app.config import LOGOS_DIR, MEDIA_DIR
from app.database import db_session, utc_now
from app.security import encrypt_secret, get_current_user, get_global_gemini_api_key
from app.services.video_editor import CAPTION_STYLES, LOGO_POSITIONS

router = APIRouter(prefix="/api", tags=["settings-creator-storage"])


class UpdateSettingsReq(BaseModel):
    gemini_api_key: Optional[str] = None
    default_layout: Optional[str] = None
    default_facecam_corner: Optional[str] = None
    default_caption_style: Optional[str] = None
    default_logo_position: Optional[str] = None
    auto_post_enabled: Optional[bool] = None
    default_clip_count: Optional[int] = None
    default_min_duration: Optional[int] = None
    default_max_duration: Optional[int] = None


class CreatorProfileReq(BaseModel):
    channel_name: str = ""
    channel_niche: str = ""
    instagram_url: str = ""
    youtube_url: str = ""
    other_links: str = ""
    extra_notes: str = ""


@router.get("/settings")
def get_settings(current_user=Depends(get_current_user)):
    uid = current_user["id"]
    with db_session() as conn:
        row = conn.execute("SELECT * FROM user_settings WHERE user_id = ?", (uid,)).fetchone()
        socials = conn.execute(
            "SELECT platform, account_id, account_name, connected_at FROM social_accounts WHERE user_id = ?",
            (uid,),
        ).fetchall()

    s = dict(row) if row else {}
    social_map = {r["platform"]: dict(r) for r in socials}
    has_logo = bool(
        s.get("default_logo_b64")
        or (s.get("default_logo_path") and Path(s["default_logo_path"]).exists())
    )

    return {
        "has_gemini_key": bool(get_global_gemini_api_key(uid)),
        "default_layout": s.get("default_layout", "blur_bg"),
        "default_facecam_corner": s.get("default_facecam_corner", "top_left"),
        "default_caption_style": s.get("default_caption_style", "bold_yellow"),
        "default_logo_position": s.get("default_logo_position", "top_right"),
        "has_logo": has_logo,
        "auto_post_enabled": bool(s.get("auto_post_enabled", 0)),
        "default_clip_count": s.get("default_clip_count", 10),
        "default_min_duration": s.get("default_min_duration", 30),
        "default_max_duration": s.get("default_max_duration", 60),
        "youtube": social_map.get("youtube"),
        "instagram": social_map.get("instagram"),
        "available_caption_styles": [
            {"id": k, "label": v["label"]} for k, v in CAPTION_STYLES.items()
        ]
        + [{"id": "none", "label": "No Captions (Off)"}],
        "available_logo_positions": list(LOGO_POSITIONS.keys()) + ["off"],
    }


@router.put("/settings")
def update_settings(body: UpdateSettingsReq, current_user=Depends(get_current_user)):
    uid = current_user["id"]
    updates = {}

    if body.gemini_api_key is not None and body.gemini_api_key.strip():
        updates["gemini_api_key_enc"] = encrypt_secret(body.gemini_api_key.strip())
    if body.default_layout in ("blur_bg", "split_facecam", "center_crop"):
        updates["default_layout"] = body.default_layout
    if body.default_facecam_corner in ("top_left", "top_right", "bottom_left", "bottom_right"):
        updates["default_facecam_corner"] = body.default_facecam_corner
    if body.default_caption_style in (*CAPTION_STYLES.keys(), "none"):
        updates["default_caption_style"] = body.default_caption_style
    if body.default_logo_position in (*LOGO_POSITIONS.keys(), "off"):
        updates["default_logo_position"] = body.default_logo_position
    if body.auto_post_enabled is not None:
        updates["auto_post_enabled"] = 1 if body.auto_post_enabled else 0
    if body.default_clip_count is not None:
        updates["default_clip_count"] = max(1, min(40, int(body.default_clip_count)))
    if body.default_min_duration is not None:
        updates["default_min_duration"] = max(15, min(60, int(body.default_min_duration)))
    if body.default_max_duration is not None:
        updates["default_max_duration"] = max(20, min(90, int(body.default_max_duration)))

    if updates:
        updates["updated_at"] = utc_now()
        cols = ", ".join(f"{k} = ?" for k in updates)
        vals = list(updates.values()) + [uid]
        with db_session() as conn:
            conn.execute(f"UPDATE user_settings SET {cols} WHERE user_id = ?", vals)

    return get_settings(current_user)


@router.post("/settings/logo")
async def upload_logo(file: UploadFile = File(...), current_user=Depends(get_current_user)):
    uid = current_user["id"]
    raw_bytes = await file.read()
    if len(raw_bytes) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Logo image must be under 5 MB")

    tmp_path = LOGOS_DIR / f"user_{uid}_upload"
    tmp_path.write_bytes(raw_bytes)
    final_path = LOGOS_DIR / f"user_{uid}.png"

    try:
        with Image.open(tmp_path) as img:
            img = img.convert("RGBA")
            img.thumbnail((512, 512))
            img.save(final_path, format="PNG")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image file: {exc}")
    finally:
        tmp_path.unlink(missing_ok=True)

    logo_b64 = base64.b64encode(final_path.read_bytes()).decode("ascii")
    with db_session() as conn:
        conn.execute(
            "UPDATE user_settings SET default_logo_path = ?, default_logo_b64 = ?, updated_at = ? WHERE user_id = ?",
            (str(final_path), logo_b64, utc_now(), uid),
        )
    return {"ok": True, "has_logo": True}


@router.delete("/settings/logo")
def delete_logo(current_user=Depends(get_current_user)):
    uid = current_user["id"]
    final_path = LOGOS_DIR / f"user_{uid}.png"
    final_path.unlink(missing_ok=True)
    with db_session() as conn:
        conn.execute(
            "UPDATE user_settings SET default_logo_path = '', default_logo_b64 = '', updated_at = ? WHERE user_id = ?",
            (utc_now(), uid),
        )
    return {"ok": True, "has_logo": False}


@router.get("/settings/logo/file")
def get_logo_file(current_user=Depends(get_current_user)):
    uid = current_user["id"]
    final_path = LOGOS_DIR / f"user_{uid}.png"
    if not final_path.exists():
        with db_session() as conn:
            row = conn.execute("SELECT default_logo_b64 FROM user_settings WHERE user_id = ?", (uid,)).fetchone()
            if row and row["default_logo_b64"]:
                final_path.write_bytes(base64.b64decode(row["default_logo_b64"]))
    if not final_path.exists():
        raise HTTPException(status_code=404, detail="No logo uploaded")
    return FileResponse(str(final_path), media_type="image/png")


@router.get("/creator-profile")
def get_creator_profile(current_user=Depends(get_current_user)):
    uid = current_user["id"]
    with db_session() as conn:
        row = conn.execute("SELECT * FROM creator_profiles WHERE user_id = ?", (uid,)).fetchone()
    if not row:
        return {
            "channel_name": "",
            "channel_niche": "",
            "instagram_url": "",
            "youtube_url": "",
            "other_links": "",
            "extra_notes": "",
        }
    return dict(row)


@router.put("/creator-profile")
def update_creator_profile(body: CreatorProfileReq, current_user=Depends(get_current_user)):
    uid = current_user["id"]
    now = utc_now()
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO creator_profiles (user_id, channel_name, channel_niche, instagram_url, youtube_url, other_links, extra_notes, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                channel_name = excluded.channel_name,
                channel_niche = excluded.channel_niche,
                instagram_url = excluded.instagram_url,
                youtube_url = excluded.youtube_url,
                other_links = excluded.other_links,
                extra_notes = excluded.extra_notes,
                updated_at = excluded.updated_at
            """,
            (
                uid,
                body.channel_name.strip(),
                body.channel_niche.strip(),
                body.instagram_url.strip(),
                body.youtube_url.strip(),
                body.other_links.strip(),
                body.extra_notes.strip(),
                now,
            ),
        )
    return {"ok": True, "profile": get_creator_profile(current_user)}


@router.get("/storage")
def get_storage_info(current_user=Depends(get_current_user)):
    uid = current_user["id"]
    user_media = MEDIA_DIR / f"user_{uid}"
    total_bytes = 0
    stored_jobs = 0
    if user_media.exists():
        for jd in user_media.iterdir():
            if jd.is_dir():
                stored_jobs += 1
                for f in jd.rglob("*"):
                    if f.is_file():
                        total_bytes += f.stat().st_size

    disk = shutil.disk_usage(str(MEDIA_DIR))
    return {
        "used_mb": round(total_bytes / (1024**2), 2),
        "stored_projects": stored_jobs,
        "keep_latest_limit": 5,
        "server_free_gb": round(disk.free / (1024**3), 2),
    }


@router.post("/storage/cleanup")
def cleanup_storage_now(current_user=Depends(get_current_user)):
    from app.services.job_runner import cleanup_old_user_media

    removed = cleanup_old_user_media(current_user["id"], keep_latest=5)
    return {"ok": True, "removed_projects": removed}
