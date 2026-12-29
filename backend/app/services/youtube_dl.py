import base64
import json
import logging
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from app.config import DATA_DIR, settings

logger = logging.getLogger(__name__)


def find_binary(name: str) -> str:
    """Locate binary via PATH or common Windows WinGet locations."""
    found = shutil.which(name)
    if found:
        return found

    local_app = os.environ.get("LOCALAPPDATA", "")
    candidates = [
        Path(local_app) / "Microsoft" / "WinGet" / "Links" / f"{name}.exe",
        Path(local_app) / "Microsoft" / "WinGet" / "Packages",
    ]
    if candidates[0].exists():
        return str(candidates[0])

    if candidates[1].exists():
        for exe in candidates[1].rglob(f"{name}.exe"):
            return str(exe)

    return name


def _run_cmd(cmd: List[str], timeout: int = 600) -> subprocess.CompletedProcess:
    return subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
    )


def _format_ts(seconds: float) -> str:
    seconds = max(0.0, float(seconds))
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = seconds % 60
    return f"{h:02d}:{m:02d}:{s:05.2f}"


def _parse_vtt_time(ts: str) -> float:
    ts = ts.strip().replace(",", ".")
    parts = ts.split(":")
    if len(parts) == 3:
        return int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2])
    if len(parts) == 2:
        return int(parts[0]) * 60 + float(parts[1])
    return float(parts[0])


def parse_vtt_file(vtt_path: Path) -> List[Dict[str, Any]]:
    """Parse WebVTT subtitles into deduplicated timestamped segments."""
    raw = vtt_path.read_text(encoding="utf-8", errors="replace")
    blocks = re.split(r"\r?\n\r?\n+", raw)
    segments: List[Dict[str, Any]] = []
    last_text = ""

    time_re = re.compile(
        r"(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3})\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3})"
    )

    for block in blocks:
        lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
        if not lines:
            continue
        m = None
        text_lines = []
        for ln in lines:
            if m is None:
                m = time_re.search(ln)
                if m:
                    continue
            if m is not None:
                # Strip VTT inline tags like <00:01:02.000><c>word</c>
                clean = re.sub(r"<[^>]+>", "", ln).strip()
                if clean:
                    text_lines.append(clean)

        if not m or not text_lines:
            continue

        start = _parse_vtt_time(m.group(1))
        end = _parse_vtt_time(m.group(2))
        text = " ".join(text_lines)
        text = re.sub(r"\s+", " ", text).strip()

        if not text or text == last_text:
            continue
        # YouTube auto-captions often repeat the previous line at the top of the next cue
        if last_text and text.startswith(last_text) and len(text) > len(last_text) + 2:
            delta = text[len(last_text):].strip()
            last_text = text
            text = delta
        else:
            last_text = text

        if text:
            segments.append({"start": round(start, 2), "end": round(end, 2), "text": text})

    return segments


_BOT_CHECK_MARKERS = ("not a bot", "sign in to confirm", "cookies-from-browser")


def _cookies_file() -> Optional[Path]:
    """Write YOUTUBE_COOKIES (raw Netscape text or base64 of it) to a file yt-dlp can read."""
    raw = (settings.YOUTUBE_COOKIES or "").strip()
    if not raw:
        return None
    if "\t" not in raw and "# Netscape" not in raw:
        try:
            raw = base64.b64decode(raw).decode("utf-8", errors="replace").strip()
        except Exception:
            pass
    path = DATA_DIR / "youtube_cookies.txt"
    if not path.exists() or path.read_text(encoding="utf-8", errors="replace") != raw + "\n":
        path.write_text(raw + "\n", encoding="utf-8")
    return path


def _yt_common() -> List[str]:
    args = ["--extractor-args", "youtube:player_client=android,tv,web", "--no-check-certificates"]
    if shutil.which("node"):
        # Lets yt-dlp solve YouTube's JS challenges (needed for full format lists).
        args += ["--js-runtimes", "node", "--remote-components", "ejs:github"]
    cookies = _cookies_file()
    if cookies:
        args += ["--cookies", str(cookies)]
    if settings.YOUTUBE_PROXY.strip():
        args += ["--proxy", settings.YOUTUBE_PROXY.strip()]
    return args


def _friendly_yt_error(stderr: str, fallback: str) -> str:
    """Turn yt-dlp output into a message the member can act on (no raw tool output)."""
    text = (stderr or "").strip()
    low = text.lower()
    if any(m in low for m in _BOT_CHECK_MARKERS):
        return (
            "YouTube blocked this server (bot check), so the video could not be read. "
            "The server admin needs to set YOUTUBE_COOKIES (cookies exported from a logged-in YouTube browser) "
            "or YOUTUBE_PROXY on the backend, then try again."
        )
    if "private video" in low:
        return "This YouTube video is private. Use a public or unlisted link."
    if "video unavailable" in low or "this video is not available" in low:
        return "YouTube says this video is unavailable. Check the link and try again."
    if "members-only" in low or "members only" in low:
        return "This video is for channel members only, so it cannot be downloaded."
    if "age" in low and "confirm your age" in low:
        return "This video needs age confirmation on YouTube, so it cannot be downloaded."
    if "timed out" in low:
        return "YouTube download took too long. Try a shorter video or try again later."
    if text:
        logger.warning("yt-dlp error (%s): %s", fallback, text[-800:])
    return fallback


def fetch_video_info(youtube_url: str) -> Dict[str, Any]:
    yt_dlp = find_binary("yt-dlp")
    cmd = [
        yt_dlp,
        *_yt_common(),
        "--dump-single-json",
        "--no-playlist",
        "--no-warnings",
        youtube_url,
    ]
    res = _run_cmd(cmd, timeout=90)
    if res.returncode != 0:
        raise RuntimeError(_friendly_yt_error(res.stderr, "Could not read this YouTube video"))

    info = json.loads(res.stdout)
    dur = int(info.get("duration") or 0)
    # Estimate 1080p size in MB if filesize_approx unavailable
    approx_bytes = info.get("filesize_approx") or info.get("filesize") or 0
    if not approx_bytes and isinstance(info.get("formats"), list):
        best_1080 = [
            f.get("filesize") or f.get("filesize_approx") or 0
            for f in info["formats"]
            if (f.get("height") or 0) <= 1080
        ]
        approx_bytes = max(best_1080) if best_1080 else 0
    size_mb = round(approx_bytes / (1024 * 1024), 1) if approx_bytes else round((dur * 1.4), 1)

    return {
        "id": info.get("id", ""),
        "title": info.get("title", "YouTube Video"),
        "uploader": info.get("uploader", "") or info.get("channel", ""),
        "thumbnail": info.get("thumbnail", ""),
        "duration": dur,
        "size_mb": size_mb,
        "is_live": bool(info.get("is_live")),
        "was_live": bool(info.get("was_live")),
        "chapters": info.get("chapters") or [],
        "heatmap": info.get("heatmap") or [],
    }


def fetch_transcript_segments(youtube_url: str, work_dir: Path) -> List[Dict[str, Any]]:
    """Try downloading subtitles/auto-captions without downloading the video."""
    work_dir.mkdir(parents=True, exist_ok=True)
    yt_dlp = find_binary("yt-dlp")
    out_tpl = str(work_dir / "subs.%(ext)s")

    cmd = [
        yt_dlp,
        *_yt_common(),
        "--skip-download",
        "--no-playlist",
        "--write-subs",
        "--write-auto-subs",
        "--sub-langs",
        "hi.*,en.*,hi,en",
        "--sub-format",
        "vtt",
        "-o",
        out_tpl,
        youtube_url,
    ]
    _run_cmd(cmd, timeout=120)

    vtt_files = sorted(work_dir.glob("subs*.vtt"), key=lambda p: p.stat().st_size, reverse=True)
    if not vtt_files:
        return []
    return parse_vtt_file(vtt_files[0])


def download_audio_chunks(youtube_url: str, work_dir: Path, chunk_minutes: int = 25) -> List[Dict[str, Any]]:
    """
    Fallback when a YouTube video/VOD has no captions:
    Download audio-only (~150-250MB for 5h) and split into MP3 chunks.
    """
    work_dir.mkdir(parents=True, exist_ok=True)
    yt_dlp = find_binary("yt-dlp")
    ffmpeg = find_binary("ffmpeg")

    audio_tpl = str(work_dir / "full_audio.%(ext)s")
    cmd = [
        yt_dlp,
        *_yt_common(),
        "--no-playlist",
        "-f",
        "bestaudio/best",
        "-x",
        "--audio-format",
        "mp3",
        "--audio-quality",
        "7",
        "-o",
        audio_tpl,
        youtube_url,
    ]
    res = _run_cmd(cmd, timeout=1200)
    mp3_path = work_dir / "full_audio.mp3"
    if res.returncode != 0 or not mp3_path.exists():
        raise RuntimeError(_friendly_yt_error(res.stderr, "Audio download from YouTube failed"))

    chunk_dir = work_dir / "audio_chunks"
    chunk_dir.mkdir(parents=True, exist_ok=True)
    chunk_sec = chunk_minutes * 60

    split_cmd = [
        ffmpeg,
        "-y",
        "-i",
        str(mp3_path),
        "-f",
        "segment",
        "-segment_time",
        str(chunk_sec),
        "-c",
        "copy",
        str(chunk_dir / "chunk_%03d.mp3"),
    ]
    sres = _run_cmd(split_cmd, timeout=300)
    if sres.returncode != 0:
        raise RuntimeError(f"Audio split failed: {sres.stderr.strip()[:400]}")

    chunks = []
    for idx, p in enumerate(sorted(chunk_dir.glob("chunk_*.mp3"))):
        chunks.append(
            {
                "path": p,
                "offset_sec": idx * chunk_sec,
                "duration_sec": chunk_sec,
            }
        )
    return chunks


def download_clip_section(
    youtube_url: str,
    start_sec: float,
    end_sec: float,
    out_path: Path,
) -> Path:
    """Download ONLY the exact clip window from YouTube (saves huge disk & bandwidth)."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    yt_dlp = find_binary("yt-dlp")
    ffmpeg = find_binary("ffmpeg")
    ffmpeg_dir = str(Path(ffmpeg).parent) if Path(ffmpeg).is_absolute() else None

    section = f"*{_format_ts(start_sec)}-{_format_ts(end_sec)}"
    cmd = [
        yt_dlp,
        *_yt_common(),
        "--no-playlist",
        "--download-sections",
        section,
        "--force-keyframes-at-cuts",
        "-f",
        "bv*[height<=720][ext=mp4]+ba[ext=m4a]/bv*[height<=720]+ba/b[height<=720]/b",
        "--merge-output-format",
        "mp4",
        "-o",
        str(out_path),
        youtube_url,
    ]
    if ffmpeg_dir:
        cmd.extend(["--ffmpeg-location", ffmpeg_dir])

    res = _run_cmd(cmd, timeout=300)
    if res.returncode != 0 or not out_path.exists():
        # Fallback: try direct stream URL + ffmpeg -ss -to
        url_res = _run_cmd(
            [
                yt_dlp,
                *_yt_common(),
                "--no-playlist",
                "-f",
                "b[height<=1080][ext=mp4]/b[height<=720]/b",
                "-g",
                youtube_url,
            ],
            timeout=60,
        )
        stream_urls = [u.strip() for u in url_res.stdout.splitlines() if u.strip()]
        if not stream_urls:
            raise RuntimeError(_friendly_yt_error(res.stderr, "Clip download from YouTube failed"))
        dur = max(5.0, end_sec - start_sec)
        ff_cmd = [
            ffmpeg,
            "-y",
            "-ss",
            f"{start_sec:.2f}",
            "-i",
            stream_urls[0],
            "-t",
            f"{dur:.2f}",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-c:a",
            "aac",
            str(out_path),
        ]
        ff_res = _run_cmd(ff_cmd, timeout=300)
        if ff_res.returncode != 0 or not out_path.exists():
            raise RuntimeError("Clip download failed while cutting the video. Try again.")

    return out_path
