import json
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload

from app.config import settings
from app.database import db_session, utc_now
from app.security import create_media_token, decrypt_secret, encrypt_secret

META_GRAPH_BASE = "https://graph.facebook.com/v21.0"
IG_GRAPH_BASE = "https://graph.instagram.com/v21.0"


def _ig_graph_base(access_token: str) -> str:
    return IG_GRAPH_BASE if access_token.startswith("IG") else META_GRAPH_BASE
YOUTUBE_SCOPES = [
    "https://www.googleapis.com/auth/youtube.upload",
    "https://www.googleapis.com/auth/youtube.readonly",
]


def _get_social_row(user_id: int, platform: str) -> Optional[Dict[str, Any]]:
    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM social_accounts WHERE user_id = ? AND platform = ?",
            (user_id, platform),
        ).fetchone()
        return dict(row) if row else None


def _get_youtube_credentials(user_id: int) -> Credentials:
    row = _get_social_row(user_id, "youtube")
    if not row:
        raise RuntimeError("YouTube account is not connected. Connect it in Settings first.")

    access_token = decrypt_secret(row["access_token_enc"])
    refresh_token = decrypt_secret(row["refresh_token_enc"])
    if not access_token and not refresh_token:
        raise RuntimeError("Stored YouTube credentials are empty. Reconnect YouTube in Settings.")

    creds = Credentials(
        token=access_token or None,
        refresh_token=refresh_token or None,
        token_uri="https://oauth2.googleapis.com/token",
        client_id=settings.GOOGLE_CLIENT_ID,
        client_secret=settings.GOOGLE_CLIENT_SECRET,
        scopes=YOUTUBE_SCOPES,
    )
    if (not creds.valid) and creds.refresh_token:
        creds.refresh(GoogleRequest())
        with db_session() as conn:
            conn.execute(
                "UPDATE social_accounts SET access_token_enc = ?, connected_at = ? WHERE user_id = ? AND platform = 'youtube'",
                (encrypt_secret(creds.token or ""), utc_now(), user_id),
            )
    return creds


def upload_to_youtube(
    user_id: int,
    video_path: Path,
    title: str,
    description: str,
    hashtags: str = "",
) -> Dict[str, Any]:
    if not video_path.exists():
        raise FileNotFoundError(f"Rendered video missing: {video_path}")

    creds = _get_youtube_credentials(user_id)
    youtube = build("youtube", "v3", credentials=creds, cache_discovery=False)

    full_desc = description.strip()
    if hashtags.strip() and hashtags.strip() not in full_desc:
        full_desc = f"{full_desc}\n\n{hashtags.strip()}".strip()

    tags = [t.lstrip("#") for t in hashtags.split() if t.startswith("#")][:15]
    body = {
        "snippet": {
            "title": (title or "Gaming Viral Moment #shorts")[:100],
            "description": full_desc[:4900],
            "tags": tags,
            "categoryId": "20",  # Gaming
        },
        "status": {
            "privacyStatus": "public",
            "selfDeclaredMadeForKids": False,
        },
    }

    media = MediaFileUpload(str(video_path), chunksize=4 * 1024 * 1024, resumable=True, mimetype="video/mp4")
    request = youtube.videos().insert(part="snippet,status", body=body, media_body=media)

    response = None
    while response is None:
        _, response = request.next_chunk()

    video_id = response.get("id", "")
    actual_privacy = response.get("status", {}).get("privacyStatus", "unknown")
    return {"video_id": video_id, "privacy_status": actual_privacy}


def fetch_youtube_channel_stats(user_id: int) -> Dict[str, Any]:
    row = _get_social_row(user_id, "youtube")
    if not row:
        return {"connected": False}
    try:
        creds = _get_youtube_credentials(user_id)
        youtube = build("youtube", "v3", credentials=creds, cache_discovery=False)
        ch_resp = youtube.channels().list(part="snippet,statistics,contentDetails", mine=True).execute()
        items = ch_resp.get("items") or []
        if not items:
            return {"connected": True, "channel": row["account_name"], "error": "No channel found"}

        ch = items[0]
        stats = ch.get("statistics", {})
        uploads_pl = ch.get("contentDetails", {}).get("relatedPlaylists", {}).get("uploads")

        recent_videos: List[Dict[str, Any]] = []
        if uploads_pl:
            pl_resp = youtube.playlistItems().list(
                part="contentDetails", playlistId=uploads_pl, maxResults=8
            ).execute()
            vid_ids = [it["contentDetails"]["videoId"] for it in pl_resp.get("items", [])]
            if vid_ids:
                v_resp = youtube.videos().list(
                    part="snippet,statistics,status", id=",".join(vid_ids)
                ).execute()
                for v in v_resp.get("items", []):
                    recent_videos.append(
                        {
                            "id": v["id"],
                            "title": v["snippet"].get("title", ""),
                            "views": int(v.get("statistics", {}).get("viewCount", 0)),
                            "likes": int(v.get("statistics", {}).get("likeCount", 0)),
                            "privacy": v.get("status", {}).get("privacyStatus", ""),
                        }
                    )

        return {
            "connected": True,
            "channel_title": ch["snippet"].get("title", ""),
            "subscribers": int(stats.get("subscriberCount", 0)),
            "total_views": int(stats.get("viewCount", 0)),
            "video_count": int(stats.get("videoCount", 0)),
            "recent_videos": recent_videos,
        }
    except Exception as exc:
        return {"connected": True, "channel": row["account_name"], "error": str(exc)}


def upload_to_instagram(
    user_id: int,
    clip_id: int,
    caption: str,
    hashtags: str = "",
) -> Dict[str, Any]:
    row = _get_social_row(user_id, "instagram")
    if not row:
        raise RuntimeError("Instagram account is not connected. Connect it in Settings first.")

    ig_user_id = row["account_id"]
    access_token = decrypt_secret(row["access_token_enc"])
    if not ig_user_id or not access_token:
        raise RuntimeError("Instagram credentials incomplete. Reconnect Instagram in Settings.")

    base_url = settings.PUBLIC_BASE_URL.rstrip("/")
    if "localhost" in base_url or "127.0.0.1" in base_url:
        raise RuntimeError(
            "Instagram requires a public HTTPS URL (start server with Cloudflare Tunnel so Meta can download the reel)."
        )

    media_token = create_media_token(clip_id=clip_id, user_id=user_id, hours=2)
    video_url = f"{base_url}/api/media/clip/{clip_id}?token={media_token}"

    full_caption = caption.strip()
    if hashtags.strip() and hashtags.strip() not in full_caption:
        full_caption = f"{full_caption}\n\n{hashtags.strip()}".strip()

    graph_base = _ig_graph_base(access_token)
    with httpx.Client(timeout=60.0) as client:
        # 1. Create Reel container
        create_resp = client.post(
            f"{graph_base}/{ig_user_id}/media",
            data={
                "media_type": "REELS",
                "video_url": video_url,
                "caption": full_caption[:2200],
                "share_to_feed": "true",
                "access_token": access_token,
            },
        )
        c_data = create_resp.json()
        if create_resp.status_code >= 400 or "id" not in c_data:
            raise RuntimeError(f"Instagram container error: {json.dumps(c_data)}")

        creation_id = c_data["id"]

        # 2. Wait for Meta to finish fetching and encoding the video
        for _ in range(45):
            time.sleep(4)
            st_resp = client.get(
                f"{graph_base}/{creation_id}",
                params={"fields": "status_code,status", "access_token": access_token},
            )
            st_data = st_resp.json()
            code = st_data.get("status_code")
            if code == "FINISHED":
                break
            if code in ("ERROR", "EXPIRED"):
                raise RuntimeError(f"Instagram processing failed: {json.dumps(st_data)}")
        else:
            raise RuntimeError("Instagram video processing timed out.")

        # 3. Publish Reel
        pub_resp = client.post(
            f"{graph_base}/{ig_user_id}/media_publish",
            data={"creation_id": creation_id, "access_token": access_token},
        )
        p_data = pub_resp.json()
        if pub_resp.status_code >= 400 or "id" not in p_data:
            raise RuntimeError(f"Instagram publish failed: {json.dumps(p_data)}")

        return {"media_id": p_data["id"]}


def fetch_instagram_quota(user_id: int) -> Dict[str, Any]:
    row = _get_social_row(user_id, "instagram")
    if not row:
        return {"connected": False}
    try:
        token = decrypt_secret(row["access_token_enc"])
        graph_base = _ig_graph_base(token)
        with httpx.Client(timeout=15.0) as client:
            r = client.get(
                f"{graph_base}/{row['account_id']}/content_publishing_limit",
                params={"fields": "quota_total,quota_usage", "access_token": token},
            )
            data = r.json()
            return {"connected": True, "username": row["account_name"], "limit_info": data}
    except Exception as exc:
        return {"connected": True, "username": row["account_name"], "error": str(exc)}
