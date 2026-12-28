import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from app.config import MEDIA_DIR
from app.database import db_session, utc_now
from app.security import create_media_token, get_current_user, get_global_gemini_api_key
from app.services.job_runner import (
    start_captions_async,
    start_job_async,
    start_manual_upload_async,
    start_publish_platforms_async,
)
from app.services.youtube_dl import fetch_video_info

router = APIRouter(prefix="/api", tags=["jobs-dashboard"])


class InspectUrlReq(BaseModel):
    youtube_url: str


class CreateJobReq(BaseModel):
    youtube_url: str
    requested_count: Optional[int] = None
    min_duration: Optional[int] = None
    max_duration: Optional[int] = None
    layout: Optional[str] = None
    facecam_corner: Optional[str] = None
    caption_style: Optional[str] = None
    logo_position: Optional[str] = None
    auto_post: Optional[bool] = None


class PublishReq(BaseModel):
    platforms: List[str] = ["instagram", "youtube"]


def _clip_with_url(row) -> dict:
    d = dict(row)
    token = create_media_token(clip_id=d["id"], user_id=d["user_id"], hours=24)
    d["video_url"] = f"/api/media/clip/{d['id']}?token={token}"
    d.pop("raw_file_path", None)
    d.pop("rendered_file_path", None)
    return d


@router.get("/dashboard")
def get_dashboard(current_user=Depends(get_current_user)):
    uid = current_user["id"]
    today_prefix = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    with db_session() as conn:
        today_clips = conn.execute(
            "SELECT status, youtube_status, instagram_status FROM clips WHERE user_id = ? AND updated_at LIKE ?",
            (uid, f"{today_prefix}%"),
        ).fetchall()

        total_posted_all = conn.execute(
            "SELECT COUNT(*) as cnt FROM clips WHERE user_id = ? AND status = 'posted'",
            (uid,),
        ).fetchone()["cnt"]

        active_jobs = conn.execute(
            """
            SELECT j.*,
              (SELECT COUNT(*) FROM clips c WHERE c.job_id = j.id AND c.status != 'deleted') AS clip_count
            FROM jobs j
            WHERE j.user_id = ? AND j.status IN ('queued', 'analyzing', 'downloading', 'rendering', 'posting', 'ready')
            ORDER BY j.id DESC LIMIT 5
            """,
            (uid,),
        ).fetchall()

        last_published = conn.execute(
            """
            SELECT j.*,
              (SELECT COUNT(*) FROM clips c WHERE c.job_id = j.id AND c.instagram_status = 'posted') AS ig_count,
              (SELECT COUNT(*) FROM clips c WHERE c.job_id = j.id AND c.youtube_status LIKE 'posted%') AS yt_count
            FROM jobs j
            WHERE j.user_id = ? AND j.studio_stage = 'published'
            ORDER BY j.id DESC LIMIT 1
            """,
            (uid,),
        ).fetchone()

        recent_errors = conn.execute(
            "SELECT id, youtube_title, post_error, updated_at FROM clips WHERE user_id = ? AND post_error != '' ORDER BY id DESC LIMIT 3",
            (uid,),
        ).fetchall()

    ig_today = sum(1 for r in today_clips if r["instagram_status"] == "posted")
    yt_today = sum(1 for r in today_clips if (r["youtube_status"] or "").startswith("posted"))
    posted_today = sum(1 for r in today_clips if r["status"] == "posted")
    failed_today = sum(1 for r in today_clips if r["status"] == "failed")

    return {
        "posted_today": posted_today,
        "ig_posted_today": ig_today,
        "yt_posted_today": yt_today,
        "failed_today": failed_today,
        "total_posted_all_time": total_posted_all,
        "active_draft_jobs": [dict(r) for r in active_jobs],
        "last_published": dict(last_published) if last_published else None,
        "recent_errors": [dict(r) for r in recent_errors],
    }


@router.post("/jobs/inspect")
def inspect_youtube_url(body: InspectUrlReq, current_user=Depends(get_current_user)):
    url = body.youtube_url.strip()
    if "youtube.com" not in url and "youtu.be" not in url:
        raise HTTPException(status_code=400, detail="Valid YouTube video ya livestream link daalein.")
    try:
        info = fetch_video_info(url)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    dur = info["duration"]
    hrs = dur // 3600
    mins = (dur % 3600) // 60
    secs = dur % 60
    dur_str = f"{hrs}h {mins}m {secs}s" if hrs else f"{mins}m {secs}s"

    return {
        "title": info["title"],
        "uploader": info.get("uploader", ""),
        "thumbnail": info.get("thumbnail", ""),
        "duration_sec": dur,
        "duration_label": dur_str,
        "size_mb": info.get("size_mb", 0),
        "is_live": info.get("is_live", False),
        "was_live": info.get("was_live", False),
    }


@router.post("/jobs")
def create_job(body: CreateJobReq, current_user=Depends(get_current_user)):
    uid = current_user["id"]
    url = body.youtube_url.strip()
    if "youtube.com" not in url and "youtu.be" not in url:
        raise HTTPException(status_code=400, detail="Please enter a valid YouTube video or livestream link.")

    with db_session() as conn:
        uset = dict(
            conn.execute("SELECT * FROM user_settings WHERE user_id = ?", (uid,)).fetchone()
        )
        if not get_global_gemini_api_key(uid):
            raise HTTPException(
                status_code=400,
                detail="AI is not configured yet. Please ask the Admin to add the Gemini API key in the Admin Panel.",
            )

        count = max(1, min(40, int(body.requested_count or uset["default_clip_count"] or 10)))
        min_d = body.min_duration or uset["default_min_duration"] or 30
        max_d = body.max_duration or uset["default_max_duration"] or 60
        if max_d < min_d:
            max_d = min_d + 15

        layout = body.layout or uset["default_layout"]
        facecam_corner = body.facecam_corner or uset["default_facecam_corner"]
        caption_style = body.caption_style or uset["default_caption_style"]
        logo_position = body.logo_position or uset["default_logo_position"]
        auto_post = 1 if (body.auto_post if body.auto_post is not None else uset["auto_post_enabled"]) else 0

        now = utc_now()
        cur = conn.execute(
            """
            INSERT INTO jobs (
                user_id, source_type, youtube_url, requested_count, min_duration, max_duration,
                layout, facecam_corner, caption_style, logo_position, auto_post,
                studio_stage, status, progress_pct, status_message, created_at, updated_at
            ) VALUES (?, 'youtube', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 'queued', 2, 'Job queued — AI starting shortly...', ?, ?)
            """,
            (
                uid, url, count, min_d, max_d,
                layout, facecam_corner, caption_style, logo_position, auto_post,
                now, now,
            ),
        )
        job_id = cur.lastrowid

    start_job_async(job_id)
    return {"ok": True, "job_id": job_id}


@router.post("/jobs/manual-upload")
async def create_manual_upload_job(
    video: UploadFile = File(...),
    title: str = Form("My Gaming Clip"),
    format_vertical: bool = Form(True),
    layout: str = Form("blur_bg"),
    logo_position: str = Form("top_right"),
    current_user=Depends(get_current_user),
):
    uid = current_user["id"]
    raw_bytes = await video.read()
    if len(raw_bytes) > 250 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Manual upload video must be under 250 MB.")

    now = utc_now()
    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO jobs (
                user_id, source_type, youtube_url, video_title, video_size_mb,
                requested_count, layout, logo_position, studio_stage,
                status, progress_pct, status_message, created_at, updated_at
            ) VALUES (?, 'manual_upload', 'manual://upload', ?, ?, 1, ?, ?, 'draft', 'queued', 10, 'Video uploaded — preparing...', ?, ?)
            """,
            (uid, title.strip() or "Manual Reel", round(len(raw_bytes) / (1024 * 1024), 1), layout, logo_position, now, now),
        )
        job_id = cur.lastrowid

    job_dir = MEDIA_DIR / f"user_{uid}" / f"job_{job_id}"
    job_dir.mkdir(parents=True, exist_ok=True)
    raw_path = job_dir / "manual_raw.mp4"
    raw_path.write_bytes(raw_bytes)

    start_manual_upload_async(job_id, uid, raw_path, format_vertical)
    return {"ok": True, "job_id": job_id}


@router.post("/jobs/{job_id}/generate-captions")
def generate_job_captions(job_id: int, current_user=Depends(get_current_user)):
    uid = current_user["id"]
    with db_session() as conn:
        job = conn.execute("SELECT id FROM jobs WHERE id = ? AND user_id = ?", (job_id, uid)).fetchone()
        if not job:
            raise HTTPException(status_code=404, detail="Job not found")
    start_captions_async(job_id, uid)
    return {"ok": True}


@router.post("/jobs/{job_id}/publish")
def publish_job_selected_platforms(job_id: int, body: PublishReq, current_user=Depends(get_current_user)):
    uid = current_user["id"]
    platforms = [p.lower() for p in body.platforms if p.lower() in ("instagram", "youtube")]
    if not platforms:
        raise HTTPException(status_code=400, detail="Select at least one platform (Instagram or YouTube).")
    with db_session() as conn:
        job = conn.execute("SELECT id FROM jobs WHERE id = ? AND user_id = ?", (job_id, uid)).fetchone()
        if not job:
            raise HTTPException(status_code=404, detail="Job not found")
    start_publish_platforms_async(job_id, uid, platforms)
    return {"ok": True, "platforms": platforms}


@router.get("/jobs")
def list_jobs(current_user=Depends(get_current_user)):
    uid = current_user["id"]
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT j.*,
              (SELECT COUNT(*) FROM clips c WHERE c.job_id = j.id AND c.status != 'deleted') AS clip_count,
              (SELECT COUNT(*) FROM clips c WHERE c.job_id = j.id AND c.status = 'posted') AS posted_count,
              (SELECT COUNT(*) FROM clips c WHERE c.job_id = j.id AND c.instagram_status = 'posted') AS ig_count,
              (SELECT COUNT(*) FROM clips c WHERE c.job_id = j.id AND c.youtube_status LIKE 'posted%') AS yt_count,
              (SELECT COUNT(*) FROM clips c WHERE c.job_id = j.id AND c.captions_generated = 1 AND c.status != 'deleted') AS captions_done_count
            FROM jobs j
            WHERE j.user_id = ?
            ORDER BY j.id DESC
            LIMIT 30
            """,
            (uid,),
        ).fetchall()
    return {"jobs": [dict(r) for r in rows]}


@router.get("/jobs/{job_id}")
def get_job_detail(job_id: int, current_user=Depends(get_current_user)):
    uid = current_user["id"]
    with db_session() as conn:
        job = conn.execute(
            "SELECT * FROM jobs WHERE id = ? AND user_id = ?", (job_id, uid)
        ).fetchone()
        if not job:
            raise HTTPException(status_code=404, detail="Job not found")

        clips = conn.execute(
            "SELECT * FROM clips WHERE job_id = ? AND user_id = ? AND status != 'deleted' ORDER BY clip_index ASC",
            (job_id, uid),
        ).fetchall()

    return {
        "job": dict(job),
        "clips": [_clip_with_url(c) for c in clips],
    }


@router.delete("/jobs/{job_id}")
def delete_job(job_id: int, current_user=Depends(get_current_user)):
    uid = current_user["id"]
    with db_session() as conn:
        job = conn.execute(
            "SELECT id FROM jobs WHERE id = ? AND user_id = ?", (job_id, uid)
        ).fetchone()
        if not job:
            raise HTTPException(status_code=404, detail="Job not found")
        conn.execute("DELETE FROM jobs WHERE id = ? AND user_id = ?", (job_id, uid))

    media_folder = MEDIA_DIR / f"user_{uid}" / f"job_{job_id}"
    if media_folder.exists():
        shutil.rmtree(media_folder, ignore_errors=True)
    return {"ok": True}
