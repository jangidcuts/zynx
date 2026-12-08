import subprocess
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.services.youtube_dl import find_binary

# Serialize heavy FFmpeg renders so a 4 GB RAM PC stays responsive
_RENDER_LOCK = threading.Lock()


CAPTION_STYLES: Dict[str, Dict[str, str]] = {
    "bold_yellow": {
        "label": "Bold Viral Yellow",
        "font": "Arial Black",
        "fontsize": "58",
        "primary": "&H0000FFFF",  # ASS BGR: Yellow
        "outline": "&H00000000",
        "back": "&H80000000",
        "border_style": "1",
        "outline_w": "5",
        "shadow": "2",
        "margin_v": "340",
    },
    "hormozi_pop": {
        "label": "High-Contrast White + Shadow",
        "font": "Impact",
        "fontsize": "62",
        "primary": "&H00FFFFFF",
        "outline": "&H00000000",
        "back": "&H90000000",
        "border_style": "1",
        "outline_w": "6",
        "shadow": "3",
        "margin_v": "350",
    },
    "neon_gaming": {
        "label": "Neon Cyan Gaming",
        "font": "Arial Black",
        "fontsize": "56",
        "primary": "&H00FFFF00",  # Cyan in BGR
        "outline": "&H00300030",
        "back": "&H80000000",
        "border_style": "1",
        "outline_w": "5",
        "shadow": "3",
        "margin_v": "340",
    },
    "clean_box": {
        "label": "Clean Subtitle Box",
        "font": "Arial",
        "fontsize": "48",
        "primary": "&H00FFFFFF",
        "outline": "&H00000000",
        "back": "&HB0000000",
        "border_style": "3",
        "outline_w": "2",
        "shadow": "0",
        "margin_v": "320",
    },
}

LOGO_POSITIONS: Dict[str, str] = {
    "top_left": "36:48",
    "top_center": "(W-w)/2:48",
    "top_right": "W-w-36:48",
    "middle_left": "36:(H-h)/2",
    "center": "(W-w)/2:(H-h)/2",
    "middle_right": "W-w-36:(H-h)/2",
    "bottom_left": "36:H-h-140",
    "bottom_right": "W-w-36:H-h-140",
}


def _ass_time(sec: float) -> str:
    sec = max(0.0, float(sec))
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = sec % 60
    return f"{h}:{m:02d}:{s:05.2f}"


def _escape_ass_text(txt: str) -> str:
    txt = txt.replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}")
    # Wrap long lines nicely for 1080px vertical frame
    words = txt.split()
    lines: List[str] = []
    cur: List[str] = []
    for w in words:
        cur.append(w)
        if len(" ".join(cur)) >= 22:
            lines.append(" ".join(cur))
            cur = []
    if cur:
        lines.append(" ".join(cur))
    return r"\N".join(lines[:3])


def _escape_ffmpeg_filter_path(path: Path) -> str:
    p = str(path.resolve()).replace("\\", "/")
    # Escape drive colon on Windows e.g. F:/... -> F\:/...
    if len(p) >= 2 and p[1] == ":":
        p = p[0] + r"\:" + p[2:]
    p = p.replace("'", r"\'")
    return p


def write_ass_file(captions: List[Dict[str, Any]], style_key: str, out_ass: Path) -> Optional[Path]:
    if style_key == "none" or not captions:
        return None
    st = CAPTION_STYLES.get(style_key, CAPTION_STYLES["bold_yellow"])
    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 1
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,{st['font']},{st['fontsize']},{st['primary']},&H000000FF,{st['outline']},{st['back']},-1,0,0,0,100,100,0,0,{st['border_style']},{st['outline_w']},{st['shadow']},2,60,60,{st['margin_v']},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    events = []
    for cap in captions:
        try:
            s = float(cap.get("start", 0))
            e = float(cap.get("end", 0))
            txt = str(cap.get("text", "")).strip()
        except (TypeError, ValueError):
            continue
        if not txt or e <= s:
            continue
        events.append(f"Dialogue: 0,{_ass_time(s)},{_ass_time(e)},Default,,0,0,0,,{_escape_ass_text(txt)}")

    if not events:
        return None
    out_ass.parent.mkdir(parents=True, exist_ok=True)
    out_ass.write_text(header + "\n".join(events) + "\n", encoding="utf-8")
    return out_ass


def render_vertical_clip(
    raw_path: Path,
    out_path: Path,
    layout: str = "blur_bg",
    facecam_corner: str = "top_left",
    caption_style: str = "bold_yellow",
    captions: Optional[List[Dict[str, Any]]] = None,
    logo_path: Optional[Path] = None,
    logo_position: str = "top_right",
) -> Path:
    """
    Render a 1080x1920 9:16 vertical short/reel with optional:
    - blur_bg (blurred full background + sharp gameplay)
    - split_facecam (top facecam corner + bottom gameplay)
    - center_crop (full 9:16 center crop)
    - burned-in ASS captions
    - positioned PNG logo overlay
    """
    ffmpeg = find_binary("ffmpeg")
    out_path.parent.mkdir(parents=True, exist_ok=True)

    ass_path = write_ass_file(captions or [], caption_style, out_path.with_suffix(".ass"))

    # Build base video filter graph outputting [base]
    if layout == "split_facecam":
        # Crop a ~26% width x ~30% height corner for facecam -> top 1080x720; gameplay -> bottom 1080x1200
        corner_map = {
            "top_left": "iw*0.28:ih*0.32:0:0",
            "top_right": "iw*0.28:ih*0.32:iw*0.72:0",
            "bottom_left": "iw*0.28:ih*0.32:0:ih*0.68",
            "bottom_right": "iw*0.28:ih*0.32:iw*0.72:ih*0.68",
        }
        crop_expr = corner_map.get(facecam_corner, corner_map["top_left"])
        filter_parts = [
            "[0:v]split=2[fc_src][gp_src]",
            f"[fc_src]crop={crop_expr},scale=1080:720:force_original_aspect_ratio=increase,crop=1080:720[fc]",
            "[gp_src]scale=1080:1200:force_original_aspect_ratio=increase,crop=1080:1200[gp]",
            "[fc][gp]vstack=inputs=2[base]",
        ]
    elif layout == "center_crop":
        filter_parts = [
            "[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920[base]"
        ]
    else:
        # Default: blur_bg (preserves full 16:9 gameplay cleanly inside 9:16)
        filter_parts = [
            "[0:v]split=2[bg_src][fg_src]",
            "[bg_src]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=25:6[bg]",
            "[fg_src]scale=1080:-2:force_original_aspect_ratio=decrease[fg]",
            "[bg][fg]overlay=(W-w)/2:(H-h)/2[base]",
        ]

    cur_label = "base"

    # Burn captions if enabled
    if ass_path and ass_path.exists():
        esc_ass = _escape_ffmpeg_filter_path(ass_path)
        filter_parts.append(f"[{cur_label}]ass='{esc_ass}'[subbed]")
        cur_label = "subbed"

    inputs = ["-i", str(raw_path)]
    # Overlay user logo if present and position != 'off'
    if logo_path and logo_path.exists() and logo_position != "off":
        inputs.extend(["-i", str(logo_path)])
        coords = LOGO_POSITIONS.get(logo_position, LOGO_POSITIONS["top_right"])
        filter_parts.append("[1:v]scale=160:-1[lg]")
        filter_parts.append(f"[{cur_label}][lg]overlay={coords}[final]")
        cur_label = "final"

    filter_complex = ";".join(filter_parts)

    cmd = [
        ffmpeg,
        "-y",
        *inputs,
        "-filter_complex",
        filter_complex,
        "-map",
        f"[{cur_label}]",
        "-map",
        "0:a?",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-threads",
        "2",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        str(out_path),
    ]

    with _RENDER_LOCK:
        res = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=600,
        )
    if res.returncode != 0 or not out_path.exists():
        raise RuntimeError(f"FFmpeg render failed: {res.stderr.strip()[-600:]}")
    return out_path
