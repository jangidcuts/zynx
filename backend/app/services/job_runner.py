import base64
import json
import shutil
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.config import LOGOS_DIR, MEDIA_DIR, TEMP_DIR
from app.database import db_session, utc_now
from app.security import decrypt_secret, get_global_gemini_api_key
from app.services.ai_brain import (
    generate_caption_for_clip,
    select_viral_clips_from_audio_chunks,
    select_viral_clips_from_transcript,
)
from app.services.social_poster import upload_to_instagram, upload_to_youtube
from app.services.video_editor import render_vertical_clip
from app.services.youtube_dl import (
    download_audio_chunks,
    download_clip_section,
    fetch_transcript_segments,
    fetch_video_info,
)


def _update_job(job_id: int, **fields: Any) -> None:
    fields["updated_at"] = utc_now()
    cols = ", ".join(f"{k} = ?" for k in fields)
    vals = list(fields.values()) + [job_id]
    with db_session() as conn:
        conn.execute(f"UPDATE jobs SET {cols} WHERE id = ?", vals)


def _load_user_ai_context(user_id: int) -> Dict[str, Any]:
    with db_session() as conn:
        uset_row = conn.execute("SELECT * FROM user_settings WHERE user_id = ?", (user_id,)).fetchone()
        uset = dict(uset_row) if uset_row else {}
        mem_rows = conn.execute(
            "SELECT memory_text FROM ai_memories WHERE user_id = ? ORDER BY id ASC", (user_id,)
        ).fetchall()
        prof_row = conn.execute("SELECT * FROM creator_profiles WHERE user_id = ?", (user_id,)).fetchone()

    logo_path = Path(uset["default_logo_path"]) if uset.get("default_logo_path") else None
    if (not logo_path or not logo_path.exists()) and uset.get("default_logo_b64"):
        logo_path = LOGOS_DIR / f"user_{user_id}.png"
        logo_path.write_bytes(base64.b64decode(uset["default_logo_b64"]))

    return {
        "api_key": get_global_gemini_api_key(user_id),
        "memories": [r["memory_text"] for r in mem_rows],
        "creator_profile": dict(prof_row) if prof_row else {},
        "logo_path": logo_path,
        "settings": uset,
    }


def cleanup_old_user_media(user_id: int, keep_latest: int = 5) -> int:
    """Keep video files only for the latest N jobs; keep DB reports forever."""
    with db_session() as conn:
        rows = conn.execute(
            "SELECT id FROM jobs WHERE user_id = ? AND status IN ('ready', 'completed', 'failed') ORDER BY id DESC",
            (user_id,),
        ).fetchall()
    job_ids = [r["id"] for r in rows]
    to_remove = job_ids[keep_latest:]
    removed = 0
    for jid in to_remove:
        folder = MEDIA_DIR / f"user_{user_id}" / f"job_{jid}"
        if folder.exists():
            shutil.rmtree(folder, ignore_errors=True)
            removed += 1
    return removed


def publish_single_clip(
    clip_id: int,
    user_id: int,
    platforms: Optional[List[str]] = None,
) -> Dict[str, Any]:
    with db_session() as conn:
        clip = conn.execute(
            "SELECT * FROM clips WHERE id = ? AND user_id = ?", (clip_id, user_id)
        ).fetchone()
        if not clip:
            raise ValueError("Clip not found")
        clip_d = dict(clip)

        socials = conn.execute(
            "SELECT platform FROM social_accounts WHERE user_id = ?", (user_id,)
        ).fetchall()
        connected_platforms = {r["platform"] for r in socials}

        conn.execute(
            "UPDATE clips SET status = 'posting', post_error = '', updated_at = ? WHERE id = ?",
            (utc_now(), clip_id),
        )

    target_platforms = set(platforms) if platforms else connected_platforms
    active_targets = target_platforms & connected_platforms

    if not active_targets:
        missing = ", ".join(sorted(target_platforms)) or "YouTube / Instagram"
        err = f"Account not connected for: {missing}. Connect it in Settings first."
        with db_session() as conn:
            conn.execute(
                "UPDATE clips SET status = 'failed', post_error = ?, updated_at = ? WHERE id = ?",
                (err, utc_now(), clip_id),
            )
        return {"clip_id": clip_id, "status": "failed", "error": err}

    video_path = Path(clip_d["rendered_file_path"])
    errors: List[str] = []
    yt_id = clip_d["youtube_video_id"]
    yt_st = clip_d["youtube_status"]
    ig_id = clip_d["instagram_media_id"]
    ig_st = clip_d["instagram_status"]

    if "youtube" in active_targets and not yt_st.startswith("posted"):
        try:
            yt_res = upload_to_youtube(
                user_id=user_id,
                video_path=video_path,
                title=clip_d["youtube_title"],
                description=clip_d["youtube_description"],
                hashtags=clip_d["hashtags"],
            )
            yt_id = yt_res["video_id"]
            yt_st = f"posted ({yt_res['privacy_status']})"
        except Exception as exc:
            yt_st = "failed"
            errors.append(f"YouTube: {exc}")

    if "instagram" in active_targets and ig_st != "posted":
        try:
            ig_res = upload_to_instagram(
                user_id=user_id,
                clip_id=clip_id,
                caption=clip_d["instagram_caption"],
                hashtags=clip_d["hashtags"],
            )
            ig_id = ig_res["media_id"]
            ig_st = "posted"
        except Exception as exc:
            ig_st = "failed"
            errors.append(f"Instagram: {exc}")

    final_status = "posted" if not errors else "failed"
    err_str = " | ".join(errors)

    with db_session() as conn:
        conn.execute(
            """
            UPDATE clips
            SET status = ?, youtube_video_id = ?, youtube_status = ?,
                instagram_media_id = ?, instagram_status = ?, post_error = ?, updated_at = ?
            WHERE id = ?
            """,
            (final_status, yt_id, yt_st, ig_id, ig_st, err_str, utc_now(), clip_id),
        )

    return {"clip_id": clip_id, "status": final_status, "error": err_str}


def _run_job_pipeline(job_id: int) -> None:
    work_dir = TEMP_DIR / f"job_{job_id}"
    try:
        with db_session() as conn:
            job = dict(conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone())
        user_id = job["user_id"]
        ctx = _load_user_ai_context(user_id)
        api_key = ctx["api_key"]
        if not api_key:
            raise RuntimeError("Please add your free Gemini API Key in Settings first.")

        _update_job(job_id, status="analyzing", progress_pct=8, status_message="Inspecting YouTube video...")
        info = fetch_video_info(job["youtube_url"])
        _update_job(
            job_id,
            video_title=info["title"],
            video_duration_sec=info["duration"],
            video_size_mb=info.get("size_mb", 0),
            progress_pct=16,
            status_message="Scanning transcript & viral engagement peaks...",
        )

        transcript = fetch_transcript_segments(job["youtube_url"], work_dir)
        if transcript:
            _update_job(
                job_id,
                progress_pct=28,
                status_message=f"AI analyzing {len(transcript)} lines to find {job['requested_count']} viral moments...",
            )
            selected = select_viral_clips_from_transcript(
                api_key=api_key,
                video_title=info["title"],
                video_duration=info["duration"],
                transcript=transcript,
                heatmap=info.get("heatmap") or [],
                requested_count=job["requested_count"],
                min_dur=job["min_duration"],
                max_dur=job["max_duration"],
                memories=ctx["memories"],
                creator_profile=ctx["creator_profile"],
            )
        else:
            _update_job(
                job_id,
                progress_pct=22,
                status_message="No subtitles found — downloading audio for AI viral scan...",
            )
            chunks = download_audio_chunks(job["youtube_url"], work_dir, chunk_minutes=25)
            _update_job(
                job_id,
                progress_pct=36,
                status_message=f"AI listening to {len(chunks)} audio segment(s) for viral moments...",
            )
            selected = select_viral_clips_from_audio_chunks(
                api_key=api_key,
                video_title=info["title"],
                video_duration=info["duration"],
                audio_chunks=chunks,
                requested_count=job["requested_count"],
                min_dur=job["min_duration"],
                max_dur=job["max_duration"],
                memories=ctx["memories"],
                creator_profile=ctx["creator_profile"],
            )

        if not selected:
            raise RuntimeError("AI could not find suitable viral clips in this video.")

        total = len(selected)
        clip_media_dir = MEDIA_DIR / f"user_{user_id}" / f"job_{job_id}"
        clip_media_dir.mkdir(parents=True, exist_ok=True)

        created_clip_ids: List[int] = []
        for idx, c in enumerate(selected, start=1):
            pct = 40 + int((idx / total) * 55)
            _update_job(
                job_id,
                status="rendering",
                progress_pct=pct,
                status_message=f"Generating clip {idx}/{total} ({idx - 1} done, {total - idx + 1} left)...",
            )
            raw_path = clip_media_dir / f"clip_{idx}_raw.mp4"
            out_path = clip_media_dir / f"clip_{idx}_reel.mp4"

            download_clip_section(job["youtube_url"], c["start_sec"], c["end_sec"], raw_path)
            render_vertical_clip(
                raw_path=raw_path,
                out_path=out_path,
                layout=job["layout"],
                facecam_corner=job["facecam_corner"],
                caption_style=job["caption_style"],
                captions=c.get("captions", []),
                logo_path=ctx["logo_path"],
                logo_position=job["logo_position"],
            )

            now = utc_now()
            with db_session() as conn:
                cur = conn.execute(
                    """
                    INSERT INTO clips (
                        job_id, user_id, clip_index, start_sec, end_sec, duration_sec,
                        viral_score, viral_reason, hook_title, youtube_title,
                        youtube_description, instagram_caption, hashtags, captions_json,
                        layout, facecam_corner, caption_style, logo_position,
                        raw_file_path, rendered_file_path, captions_generated, status, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'ready', ?, ?)
                    """,
                    (
                        job_id,
                        user_id,
                        idx,
                        c["start_sec"],
                        c["end_sec"],
                        c["duration_sec"],
                        c["viral_score"],
                        c["viral_reason"],
                        c["hook_title"],
                        c["youtube_title"],
                        c["youtube_description"],
                        c["instagram_caption"],
                        c["hashtags"],
                        json.dumps(c.get("captions", []), ensure_ascii=False),
                        job["layout"],
                        job["facecam_corner"],
                        job["caption_style"],
                        job["logo_position"],
                        str(raw_path),
                        str(out_path),
                        now,
                        now,
                    ),
                )
                created_clip_ids.append(cur.lastrowid)

        if job["auto_post"]:
            _update_job(
                job_id,
                status="posting",
                studio_stage="captions_ready",
                progress_pct=96,
                status_message="Auto-Post ON: Writing captions & publishing to platforms...",
            )
            for cid in created_clip_ids:
                publish_single_clip(cid, user_id)
            _update_job(
                job_id,
                status="completed",
                studio_stage="published",
                progress_pct=100,
                status_message=f"Published! {total} clips processed & posted.",
            )
        else:
            _update_job(
                job_id,
                status="ready",
                studio_stage="clips_ready",
                progress_pct=100,
                status_message=f"{total}/{total} clips generated! Open Preview or Generate Captions.",
            )

        cleanup_old_user_media(user_id, keep_latest=5)

    except Exception as exc:
        _update_job(
            job_id,
            status="failed",
            error_message=str(exc),
            status_message=f"Failed: {exc}",
        )
    finally:
        if work_dir.exists():
            shutil.rmtree(work_dir, ignore_errors=True)


def _run_caption_generation(job_id: int, user_id: int) -> None:
    try:
        ctx = _load_user_ai_context(user_id)
        api_key = ctx["api_key"]
        if not api_key:
            raise RuntimeError("Gemini API key missing.")

        with db_session() as conn:
            clips = conn.execute(
                "SELECT * FROM clips WHERE job_id = ? AND user_id = ? AND status != 'deleted' ORDER BY clip_index ASC",
                (job_id, user_id),
            ).fetchall()
        total = len(clips)
        if total == 0:
            raise RuntimeError("No clips in this project.")

        _update_job(
            job_id,
            status="analyzing",
            progress_pct=5,
            status_message=f"Generating unique captions (0/{total})...",
        )

        for idx, row in enumerate(clips, start=1):
            c = dict(row)
            pct = int((idx / total) * 100)
            _update_job(
                job_id,
                status="analyzing",
                progress_pct=pct,
                status_message=f"Writing captions & hashtags ({idx}/{total} done, {total - idx} left)...",
            )
            spoken = " ".join(
                seg.get("text", "") for seg in json.loads(c.get("captions_json") or "[]")
            )
            context_txt = f"Hook: {c.get('hook_title')}\nReason: {c.get('viral_reason')}\nSpoken: {spoken}"
            res = generate_caption_for_clip(
                api_key=api_key,
                video_path=Path(c["rendered_file_path"]),
                context_text=context_txt,
                memories=ctx["memories"],
                creator_profile=ctx["creator_profile"],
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
                        c["id"],
                        user_id,
                    ),
                )

        _update_job(
            job_id,
            status="ready",
            studio_stage="captions_ready",
            progress_pct=100,
            status_message=f"All {total}/{total} captions & hashtags generated!",
        )
    except Exception as exc:
        _update_job(
            job_id,
            status="ready",
            error_message=str(exc),
            status_message=f"Caption generation error: {exc}",
        )


def _run_manual_upload_pipeline(job_id: int, user_id: int, raw_path: Path, format_vertical: bool) -> None:
    try:
        ctx = _load_user_ai_context(user_id)
        with db_session() as conn:
            job = dict(conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone())

        clip_dir = raw_path.parent
        out_path = clip_dir / "manual_reel.mp4"

        if format_vertical:
            _update_job(job_id, status="rendering", progress_pct=35, status_message="Formatting 9:16 video + logo...")
            render_vertical_clip(
                raw_path=raw_path,
                out_path=out_path,
                layout=job["layout"],
                facecam_corner=job["facecam_corner"],
                caption_style="none",
                captions=[],
                logo_path=ctx["logo_path"],
                logo_position=job["logo_position"],
            )
        else:
            shutil.copy2(raw_path, out_path)

        _update_job(job_id, status="analyzing", progress_pct=70, status_message="AI watching video & generating captions...")
        res = {
            "youtube_title": job["video_title"] or "New Gaming Reel #shorts",
            "youtube_description": ctx["creator_profile"].get("instagram_url", ""),
            "instagram_caption": job["video_title"] or "Check this out!",
            "hashtags": "#gaming #viral #shorts #reels",
        }
        if ctx["api_key"]:
            res = generate_caption_for_clip(
                api_key=ctx["api_key"],
                video_path=out_path,
                context_text=f"User uploaded video titled: {job['video_title']}",
                memories=ctx["memories"],
                creator_profile=ctx["creator_profile"],
            )

        now = utc_now()
        with db_session() as conn:
            conn.execute(
                """
                INSERT INTO clips (
                    job_id, user_id, clip_index, start_sec, end_sec, duration_sec,
                    viral_score, viral_reason, hook_title, youtube_title,
                    youtube_description, instagram_caption, hashtags, captions_json,
                    layout, facecam_corner, caption_style, logo_position,
                    raw_file_path, rendered_file_path, captions_generated, status, created_at, updated_at
                ) VALUES (?, ?, 1, 0, 0, 0, 95, 'Manual upload', ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, 1, 'ready', ?, ?)
                """,
                (
                    job_id,
                    user_id,
                    job["video_title"],
                    res["youtube_title"],
                    res["youtube_description"],
                    res["instagram_caption"],
                    res["hashtags"],
                    job["layout"],
                    job["facecam_corner"],
                    job["caption_style"],
                    job["logo_position"],
                    str(raw_path),
                    str(out_path),
                    now,
                    now,
                ),
            )

        _update_job(
            job_id,
            status="ready",
            studio_stage="captions_ready",
            progress_pct=100,
            status_message="Ready! Preview & publish to Instagram / YouTube.",
        )
        cleanup_old_user_media(user_id, keep_latest=5)
    except Exception as exc:
        _update_job(job_id, status="failed", error_message=str(exc), status_message=f"Failed: {exc}")


def _run_publish_platforms(job_id: int, user_id: int, platforms: List[str]) -> None:
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT id FROM clips
            WHERE job_id = ? AND user_id = ? AND status IN ('ready', 'approved', 'failed')
            ORDER BY clip_index ASC
            """,
            (job_id, user_id),
        ).fetchall()
        clip_ids = [r["id"] for r in rows]

    total = len(clip_ids)
    if total == 0:
        _update_job(job_id, status="completed", studio_stage="published", progress_pct=100, status_message="All clips already published!")
        return

    _update_job(
        job_id,
        status="posting",
        progress_pct=5,
        status_message=f"Publishing 0/{total} reels to {' & '.join(platforms)}...",
    )
    posted = 0
    failed = 0
    for idx, cid in enumerate(clip_ids, start=1):
        res = publish_single_clip(cid, user_id, platforms=platforms)
        if res["status"] == "posted":
            posted += 1
        else:
            failed += 1
        pct = int((idx / total) * 100)
        _update_job(
            job_id,
            status="posting",
            progress_pct=pct,
            status_message=f"Published {posted}/{total} reels ({failed} failed, {total - idx} left)...",
        )

    _update_job(
        job_id,
        status="completed",
        studio_stage="published",
        progress_pct=100,
        status_message=f"Published! {posted} reels posted, {failed} failed.",
    )
    cleanup_old_user_media(user_id, keep_latest=5)


def start_job_async(job_id: int) -> None:
    threading.Thread(target=_run_job_pipeline, args=(job_id,), daemon=True).start()


def start_captions_async(job_id: int, user_id: int) -> None:
    threading.Thread(target=_run_caption_generation, args=(job_id, user_id), daemon=True).start()


def start_manual_upload_async(job_id: int, user_id: int, raw_path: Path, format_vertical: bool) -> None:
    threading.Thread(
        target=_run_manual_upload_pipeline,
        args=(job_id, user_id, raw_path, format_vertical),
        daemon=True,
    ).start()


def start_publish_platforms_async(job_id: int, user_id: int, platforms: List[str]) -> None:
    threading.Thread(target=_run_publish_platforms, args=(job_id, user_id, platforms), daemon=True).start()
