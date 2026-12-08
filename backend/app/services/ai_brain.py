import json
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

from google import genai
from google.genai import types

PRIMARY_MODEL = "gemini-2.5-flash"
FALLBACK_MODEL = "gemini-2.0-flash"


def _get_client(api_key: str) -> genai.Client:
    if not api_key or not api_key.strip():
        raise ValueError("Gemini API key is missing. Please add your free Gemini API key in Settings.")
    return genai.Client(api_key=api_key.strip())


def _generate_json(client: genai.Client, contents: Any, system_instruction: str) -> Any:
    last_err = None
    for model_name in (PRIMARY_MODEL, FALLBACK_MODEL):
        try:
            resp = client.models.generate_content(
                model=model_name,
                contents=contents,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    response_mime_type="application/json",
                    temperature=0.75,
                ),
            )
            raw = (resp.text or "").strip()
            if raw.startswith("```"):
                raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.DOTALL).strip()
            return json.loads(raw)
        except Exception as exc:
            last_err = exc
            continue
    raise RuntimeError(f"Gemini AI request failed: {last_err}")


def _format_memories(memories: List[str]) -> str:
    if not memories:
        return "No custom user memory rules saved yet."
    return "\n".join(f"- {m}" for m in memories)


def _format_creator_profile(profile: Optional[Dict[str, Any]]) -> str:
    if not profile:
        return "No creator profile configured yet."
    parts = []
    if profile.get("channel_name"):
        parts.append(f"Channel Name: {profile['channel_name']}")
    if profile.get("channel_niche"):
        parts.append(f"Channel Niche/Content: {profile['channel_niche']}")
    if profile.get("instagram_url"):
        parts.append(f"Instagram Link (MUST include in YouTube descriptions): {profile['instagram_url']}")
    if profile.get("youtube_url"):
        parts.append(f"YouTube Channel Link: {profile['youtube_url']}")
    if profile.get("other_links"):
        parts.append(f"Other Links: {profile['other_links']}")
    if profile.get("extra_notes"):
        parts.append(f"Creator Notes: {profile['extra_notes']}")
    return "\n".join(parts) if parts else "No creator profile configured yet."


def _format_heatmap_hints(heatmap: List[Dict[str, Any]], start_sec: float, end_sec: float) -> str:
    if not heatmap:
        return ""
    peaks = [
        h for h in heatmap
        if h.get("start_time", 0) >= start_sec and h.get("start_time", 0) <= end_sec and h.get("value", 0) >= 0.50
    ]
    peaks.sort(key=lambda x: x.get("value", 0), reverse=True)
    if not peaks:
        return ""
    top = peaks[:15]
    return "YouTube Most-Replayed high-engagement timestamps (seconds): " + ", ".join(
        f"{int(p['start_time'])}s (score {p['value']:.2f})" for p in top
    )


def _chunk_transcript(segments: List[Dict[str, Any]], window_sec: int = 2400) -> List[List[Dict[str, Any]]]:
    if not segments:
        return []
    chunks: List[List[Dict[str, Any]]] = []
    cur: List[Dict[str, Any]] = []
    cur_start = segments[0]["start"]

    for seg in segments:
        if seg["start"] - cur_start >= window_sec and cur:
            chunks.append(cur)
            overlap = [s for s in cur if s["start"] >= seg["start"] - 60]
            cur = overlap + [seg]
            cur_start = cur[0]["start"]
        else:
            cur.append(seg)
    if cur:
        chunks.append(cur)
    return chunks


def _dedupe_and_rank_clips(
    candidates: List[Dict[str, Any]],
    requested_count: int,
    min_dur: int,
    max_dur: int,
    video_duration: int,
) -> List[Dict[str, Any]]:
    cleaned: List[Dict[str, Any]] = []
    for c in candidates:
        try:
            start = float(c["start_sec"])
            end = float(c["end_sec"])
        except (KeyError, TypeError, ValueError):
            continue

        if start < 0:
            start = 0.0
        if video_duration > 0 and end > video_duration:
            end = float(video_duration)

        dur = end - start
        if dur < min_dur:
            end = start + min_dur
            if video_duration > 0 and end > video_duration:
                continue
        elif dur > max_dur:
            end = start + max_dur

        cleaned.append(
            {
                "start_sec": round(start, 2),
                "end_sec": round(end, 2),
                "duration_sec": round(end - start, 2),
                "viral_score": int(c.get("viral_score", 78)),
                "viral_reason": str(c.get("viral_reason", "")).strip(),
                "hook_title": str(c.get("hook_title", "")).strip(),
                "youtube_title": str(c.get("youtube_title", "Epic Moment #shorts")).strip()[:100],
                "youtube_description": str(c.get("youtube_description", "")).strip(),
                "instagram_caption": str(c.get("instagram_caption", "")).strip(),
                "hashtags": str(c.get("hashtags", "#gaming #viral #reels #shorts")).strip(),
                "captions": c.get("captions") if isinstance(c.get("captions"), list) else [],
            }
        )

    cleaned.sort(key=lambda x: x["viral_score"], reverse=True)

    selected: List[Dict[str, Any]] = []
    for item in cleaned:
        overlaps = any(
            not (item["end_sec"] <= s["start_sec"] + 5 or item["start_sec"] >= s["end_sec"] - 5)
            for s in selected
        )
        if not overlaps:
            selected.append(item)
        if len(selected) >= requested_count:
            break

    return selected


def attach_vtt_captions_to_clips(
    clips: List[Dict[str, Any]],
    transcript: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    if not transcript:
        return clips
    for clip in clips:
        cs = clip["start_sec"]
        ce = clip["end_sec"]
        rel_caps = []
        for seg in transcript:
            if seg["end"] < cs or seg["start"] > ce:
                continue
            s_rel = max(0.0, round(seg["start"] - cs, 2))
            e_rel = min(round(ce - cs, 2), round(seg["end"] - cs, 2))
            if e_rel > s_rel and seg["text"].strip():
                rel_caps.append({"start": s_rel, "end": e_rel, "text": seg["text"].strip()})
        if rel_caps:
            clip["captions"] = rel_caps
    return clips


def select_viral_clips_from_transcript(
    api_key: str,
    video_title: str,
    video_duration: int,
    transcript: List[Dict[str, Any]],
    heatmap: List[Dict[str, Any]],
    requested_count: int,
    min_dur: int,
    max_dur: int,
    memories: List[str],
    creator_profile: Optional[Dict[str, Any]] = None,
) -> List[Dict[str, Any]]:
    client = _get_client(api_key)
    chunks = _chunk_transcript(transcript, window_sec=2400)
    per_chunk_target = max(3, min(12, (requested_count // max(1, len(chunks))) + 4))

    system_prompt = (
        "You are an elite viral gaming & entertainment short-form editor. NEVER pick random or boring moments. "
        "Pick ONLY high-retention, funny, shocking, intense clutch, fail, or peak-reaction moments with a strong opening hook "
        "and satisfying payoff. Every clip MUST be between {min_dur} and {max_dur} seconds long.\n\n"
        "CREATOR PROFILE:\n{profile}\n\n"
        "PERMANENT AI MEMORIES (STRICTLY OBEY):\n{memories}\n\n"
        "Return ONLY JSON with key 'clips': array of objects with exact fields: "
        "start_sec (number), end_sec (number), viral_score (1-100), viral_reason (why it goes viral), "
        "hook_title (punchy max 6 words), youtube_title (max 95 chars with #shorts), "
        "youtube_description (include creator Instagram/other links if provided!), "
        "instagram_caption (unique engaging Hinglish/English hook + CTA), hashtags (unique space-separated hashtags)."
    ).format(
        min_dur=min_dur,
        max_dur=max_dur,
        profile=_format_creator_profile(creator_profile),
        memories=_format_memories(memories),
    )

    all_candidates: List[Dict[str, Any]] = []
    for idx, chunk in enumerate(chunks):
        c_start = chunk[0]["start"]
        c_end = chunk[-1]["end"]
        lines = "\n".join(f"[{s['start']:.1f}s - {s['end']:.1f}s] {s['text']}" for s in chunk)
        if len(lines) > 85000:
            lines = lines[:85000]
        heatmap_note = _format_heatmap_hints(heatmap, c_start, c_end)

        user_prompt = (
            f"Video Title: {video_title}\n"
            f"Segment {idx + 1}/{len(chunks)} ({c_start:.0f}s to {c_end:.0f}s)\n"
            f"{heatmap_note}\n"
            f"Find up to {per_chunk_target} genuinely viral clips ({min_dur}-{max_dur}s).\n\n"
            f"TRANSCRIPT:\n{lines}"
        )
        data = _generate_json(client, user_prompt, system_prompt)
        if isinstance(data, dict) and isinstance(data.get("clips"), list):
            all_candidates.extend(data["clips"])

    selected = _dedupe_and_rank_clips(all_candidates, requested_count, min_dur, max_dur, video_duration)
    return attach_vtt_captions_to_clips(selected, transcript)


def select_viral_clips_from_audio_chunks(
    api_key: str,
    video_title: str,
    video_duration: int,
    audio_chunks: List[Dict[str, Any]],
    requested_count: int,
    min_dur: int,
    max_dur: int,
    memories: List[str],
    creator_profile: Optional[Dict[str, Any]] = None,
) -> List[Dict[str, Any]]:
    client = _get_client(api_key)
    per_chunk_target = max(3, min(10, (requested_count // max(1, len(audio_chunks))) + 3))

    system_prompt = (
        "You are an elite viral gaming & livestream short-form editor. Listen carefully to the audio chunk and pick ONLY "
        "the highest-energy, funniest, shocking, or clutch moments — never random filler. "
        "Timestamps MUST be relative to the START OF THIS AUDIO CHUNK (starting at 0 seconds), between {min_dur} and {max_dur} seconds.\n\n"
        "CREATOR PROFILE:\n{profile}\n\n"
        "PERMANENT AI MEMORIES:\n{memories}\n\n"
        "Return ONLY JSON with key 'clips': array of objects with fields: "
        "start_sec, end_sec, viral_score, viral_reason, hook_title, youtube_title, youtube_description (include creator IG link if present), "
        "instagram_caption, hashtags, and captions (array of {{start, end, text}} relative to clip start)."
    ).format(
        min_dur=min_dur,
        max_dur=max_dur,
        profile=_format_creator_profile(creator_profile),
        memories=_format_memories(memories),
    )

    all_candidates: List[Dict[str, Any]] = []
    for idx, chunk in enumerate(audio_chunks):
        uploaded = client.files.upload(file=str(chunk["path"]))
        try:
            prompt = (
                f"Video Title: {video_title}\n"
                f"Audio Chunk {idx + 1}/{len(audio_chunks)} (offset {chunk['offset_sec']}s).\n"
                f"Find up to {per_chunk_target} genuinely viral clips ({min_dur}-{max_dur}s) with accurate spoken captions."
            )
            data = _generate_json(client, [uploaded, prompt], system_prompt)
            if isinstance(data, dict) and isinstance(data.get("clips"), list):
                offset = float(chunk["offset_sec"])
                for item in data["clips"]:
                    item["start_sec"] = float(item.get("start_sec", 0)) + offset
                    item["end_sec"] = float(item.get("end_sec", 0)) + offset
                    all_candidates.append(item)
        finally:
            try:
                client.files.delete(name=uploaded.name)
            except Exception:
                pass

    return _dedupe_and_rank_clips(all_candidates, requested_count, min_dur, max_dur, video_duration)


def generate_caption_for_clip(
    api_key: str,
    video_path: Optional[Path],
    context_text: str,
    memories: List[str],
    creator_profile: Optional[Dict[str, Any]] = None,
    previous_caption: str = "",
) -> Dict[str, str]:
    """
    Watch the actual clip MP4 (when available) + creator profile + memories,
    and generate a completely unique YouTube title, description (with IG link!),
    Instagram caption, and fresh hashtags.
    """
    client = _get_client(api_key)
    ig_link = (creator_profile or {}).get("instagram_url", "").strip()

    system_prompt = (
        "You are an expert viral social media copywriter for YouTube Shorts and Instagram Reels. "
        "Watch/analyze this specific video clip and write a UNIQUE, fresh, high-CTR title, YouTube description, "
        "Instagram caption, and hashtags tailored specifically to what happens in THIS clip.\n\n"
        f"CREATOR PROFILE:\n{_format_creator_profile(creator_profile)}\n\n"
        f"PERMANENT AI MEMORIES:\n{_format_memories(memories)}\n\n"
        "IMPORTANT RULE: If the Creator Profile has an Instagram link, ALWAYS include it naturally inside youtube_description (e.g. 'Follow on Instagram: <url>'). "
        "If other links are listed in Creator Profile, include relevant ones too.\n"
        "Return ONLY JSON with exact keys: youtube_title (max 95 chars, include #shorts), "
        "youtube_description (3-5 engaging lines + creator Instagram/other links + hashtags), "
        "instagram_caption (catchy unique Hinglish/English hook + question/CTA), "
        "hashtags (8-12 unique relevant space-separated hashtags)."
    )

    prompt = f"Clip context / transcript:\n{context_text}"
    if previous_caption:
        prompt += f"\n\nUser disliked previous caption ({previous_caption}) — write a noticeably different, punchier fresh angle!"

    uploaded = None
    contents: Any = prompt
    try:
        if video_path and video_path.exists() and video_path.stat().st_size <= 45 * 1024 * 1024:
            uploaded = client.files.upload(file=str(video_path))
            # Wait briefly if video is processing on Gemini Files API
            import time
            for _ in range(15):
                f_info = client.files.get(name=uploaded.name)
                if getattr(f_info, "state", None) and str(f_info.state).endswith("ACTIVE"):
                    break
                if getattr(f_info, "state", None) and str(f_info.state).endswith("FAILED"):
                    uploaded = None
                    break
                time.sleep(2)
            if uploaded:
                contents = [uploaded, prompt]

        data = _generate_json(client, contents, system_prompt)
    finally:
        if uploaded is not None:
            try:
                client.files.delete(name=uploaded.name)
            except Exception:
                pass

    yt_desc = str(data.get("youtube_description", "")).strip()
    if ig_link and ig_link not in yt_desc:
        yt_desc = f"{yt_desc}\n\nFollow on Instagram: {ig_link}".strip()

    return {
        "youtube_title": str(data.get("youtube_title", "Viral Gaming Moment #shorts")).strip()[:100],
        "youtube_description": yt_desc,
        "instagram_caption": str(data.get("instagram_caption", "")).strip(),
        "hashtags": str(data.get("hashtags", "#gaming #viral #shorts #reels")).strip(),
    }


def chat_with_assistant(
    api_key: str,
    user_message: str,
    history: List[Dict[str, str]],
    memories: List[str],
    live_report: Dict[str, Any],
    creator_profile: Optional[Dict[str, Any]] = None,
    image_path: Optional[Path] = None,
) -> Dict[str, Any]:
    client = _get_client(api_key)

    system_prompt = (
        "You are the user's personal AI Assistant inside Zynx AI (Powered by JANGID CUTS). "
        "Reply in natural, friendly Hinglish (Hindi + English mix). "
        "You have access to their Creator Profile, Permanent Memories, and LIVE stats/error report below — "
        "ALWAYS cite exact numbers/errors from this live report when asked about today's posts, failures, or YouTube views.\n\n"
        f"CREATOR PROFILE:\n{_format_creator_profile(creator_profile)}\n\n"
        f"SAVED LONG-TERM MEMORIES:\n{_format_memories(memories)}\n\n"
        f"LIVE USER REPORT SNAPSHOT:\n{json.dumps(live_report, ensure_ascii=False, indent=2)}\n\n"
        "IMPORTANT MEMORY EXTRACTION: Whenever the user explains a rule, style preference, correction, or uploads a screenshot "
        "to teach you something for future videos, extract concise standalone rule(s) into 'new_memories'. Otherwise [].\n"
        "Return ONLY JSON: {\"reply\": \"...\", \"new_memories\": [\"...\"]}"
    )

    conv_text = "\n".join(f"{h['role'].upper()}: {h['content']}" for h in history[-12:])
    prompt_text = f"Recent Chat:\n{conv_text}\n\nCURRENT USER MESSAGE: {user_message}"

    uploaded_img = None
    contents: Any = prompt_text
    try:
        if image_path and image_path.exists():
            uploaded_img = client.files.upload(file=str(image_path))
            contents = [uploaded_img, prompt_text]
        data = _generate_json(client, contents, system_prompt)
    finally:
        if uploaded_img is not None:
            try:
                client.files.delete(name=uploaded_img.name)
            except Exception:
                pass

    if not isinstance(data, dict):
        return {"reply": str(data), "new_memories": []}
    return {
        "reply": str(data.get("reply", "")).strip(),
        "new_memories": [str(m).strip() for m in (data.get("new_memories") or []) if str(m).strip()],
    }
