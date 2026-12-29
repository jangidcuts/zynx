import json
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import HTMLResponse, RedirectResponse
from pydantic import BaseModel

from app.config import settings
from app.database import db_session, utc_now
from app.security import (
    create_oauth_state,
    encrypt_secret,
    get_current_user,
    verify_oauth_state,
)
from app.services.social_poster import META_GRAPH_BASE, YOUTUBE_SCOPES

router = APIRouter(prefix="/api/oauth", tags=["oauth"])


def _oauth_result_html(title: str, subtitle: str, success: bool = True) -> HTMLResponse:
    color = "#22c55e" if success else "#ef4444"
    html = f"""<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{title}</title>
  <style>
    body {{ font-family: system-ui, sans-serif; background: #09090b; color: #fafafa; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }}
    .card {{ background: #18181b; border: 1px solid #27272a; border-radius: 20px; padding: 32px 24px; max-width: 400px; width: 100%; }}
    .badge {{ width: 56px; height: 56px; border-radius: 50%; background: {color}22; color: {color}; display: inline-flex; align-items: center; justify-content: center; font-size: 28px; margin-bottom: 16px; }}
    h1 {{ font-size: 20px; margin: 0 0 8px; }}
    p {{ font-size: 14px; color: #a1a1aa; line-height: 1.5; margin: 0 0 24px; }}
    a.btn {{ display: inline-block; background: #7c3aed; color: #fff; text-decoration: none; padding: 12px 24px; border-radius: 12px; font-weight: 600; }}
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">{'✓' if success else '!'}</div>
    <h1>{title}</h1>
    <p>{subtitle}</p>
    <a class="btn" href="gtaai://oauth-done">Return to App</a>
  </div>
  <script>setTimeout(() => {{ window.location.href = 'gtaai://oauth-done'; }}, 1200);</script>
</body>
</html>"""
    return HTMLResponse(content=html)


def _safe_json(resp: httpx.Response) -> dict:
    try:
        data = resp.json()
        return data if isinstance(data, dict) else {"raw": str(data)[:300]}
    except ValueError:
        return {"error_message": f"Instagram returned an unexpected answer (HTTP {resp.status_code})."}


def _first_token_item(data: dict) -> dict:
    items = data.get("data")
    if isinstance(items, list) and items and isinstance(items[0], dict):
        return items[0]
    return data


def _meta_error_text(data: dict) -> str:
    """Short, readable reason from a Meta/Instagram error body (no raw JSON shown to the user)."""
    err = data.get("error")
    msg = ""
    if isinstance(err, dict):
        msg = err.get("message", "")
    msg = msg or data.get("error_message") or data.get("error_description") or ""
    base = (
        "Meta did not return a login token. Check that the redirect URL in the Meta app "
        "matches the backend callback exactly, the app ID and secret are right, and the "
        "Instagram account is Professional (Creator or Business)."
    )
    return f"{msg}. {base}" if msg else base


@router.get("/youtube/start")
def youtube_oauth_start(current_user=Depends(get_current_user)):
    if not settings.GOOGLE_CLIENT_ID or not settings.GOOGLE_CLIENT_SECRET:
        raise HTTPException(
            status_code=500,
            detail="Google OAuth Client ID/Secret not configured on server yet.",
        )
    state = create_oauth_state(current_user["id"], "youtube")
    redirect_uri = f"{settings.PUBLIC_BASE_URL.rstrip('/')}/api/oauth/youtube/callback"
    params = {
        "client_id": settings.GOOGLE_CLIENT_ID,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": " ".join(YOUTUBE_SCOPES),
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "true",
        "state": state,
    }
    return {"auth_url": f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}"}


@router.get("/youtube/callback")
def youtube_oauth_callback(code: str = Query(""), state: str = Query(""), error: str = Query("")):
    if error:
        return _oauth_result_html("YouTube Connection Cancelled", error, success=False)
    user_id = verify_oauth_state(state, "youtube")
    redirect_uri = f"{settings.PUBLIC_BASE_URL.rstrip('/')}/api/oauth/youtube/callback"

    with httpx.Client(timeout=30.0) as client:
        tok_resp = client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": settings.GOOGLE_CLIENT_ID,
                "client_secret": settings.GOOGLE_CLIENT_SECRET,
                "redirect_uri": redirect_uri,
                "grant_type": "authorization_code",
            },
        )
        tok_data = tok_resp.json()
        if tok_resp.status_code >= 400 or "access_token" not in tok_data:
            return _oauth_result_html(
                "YouTube Connection Failed",
                tok_data.get("error_description") or str(tok_data),
                success=False,
            )

        access_token = tok_data["access_token"]
        refresh_token = tok_data.get("refresh_token", "")

        ch_resp = client.get(
            "https://www.googleapis.com/youtube/v3/channels",
            params={"part": "snippet", "mine": "true"},
            headers={"Authorization": f"Bearer {access_token}"},
        )
        ch_items = ch_resp.json().get("items") or []
        channel_id = ch_items[0]["id"] if ch_items else ""
        channel_name = ch_items[0]["snippet"]["title"] if ch_items else "YouTube Channel"

    with db_session() as conn:
        existing = conn.execute(
            "SELECT refresh_token_enc FROM social_accounts WHERE user_id = ? AND platform = 'youtube'",
            (user_id,),
        ).fetchone()
        ref_enc = encrypt_secret(refresh_token) if refresh_token else (existing["refresh_token_enc"] if existing else "")
        conn.execute(
            """
            INSERT INTO social_accounts (user_id, platform, account_id, account_name, access_token_enc, refresh_token_enc, connected_at)
            VALUES (?, 'youtube', ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, platform) DO UPDATE SET
                account_id = excluded.account_id,
                account_name = excluded.account_name,
                access_token_enc = excluded.access_token_enc,
                refresh_token_enc = COALESCE(NULLIF(excluded.refresh_token_enc, ''), social_accounts.refresh_token_enc),
                connected_at = excluded.connected_at
            """,
            (user_id, channel_id, channel_name, encrypt_secret(access_token), ref_enc, utc_now()),
        )

    return _oauth_result_html(
        "YouTube Connected!",
        f"Channel '{channel_name}' is now linked to your private account. You can close this tab and return to the app.",
        success=True,
    )


@router.delete("/youtube")
def disconnect_youtube(current_user=Depends(get_current_user)):
    with db_session() as conn:
        conn.execute(
            "DELETE FROM social_accounts WHERE user_id = ? AND platform = 'youtube'",
            (current_user["id"],),
        )
    return {"ok": True}


@router.get("/instagram/start")
def instagram_oauth_start(current_user=Depends(get_current_user)):
    # Mode 1: Meta Unified Login (Facebook Login for Business with config_id)
    if settings.META_CONFIG_ID.strip() and settings.META_APP_ID.strip() and settings.META_APP_SECRET.strip():
        state = create_oauth_state(current_user["id"], "instagram")
        redirect_uri = f"{settings.PUBLIC_BASE_URL.rstrip('/')}/api/oauth/instagram/callback"
        params = {
            "client_id": settings.META_APP_ID.strip(),
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "override_default_response_type": "true",
            "config_id": settings.META_CONFIG_ID.strip(),
            "state": state,
        }
        return {"auth_url": f"https://www.facebook.com/v21.0/dialog/oauth?{urlencode(params)}"}

    # Mode 2: Instagram Login
    ig_client_id = (settings.INSTAGRAM_APP_ID or settings.META_APP_ID).strip()
    ig_client_secret = (settings.INSTAGRAM_APP_SECRET or settings.META_APP_SECRET).strip()
    if not ig_client_id or not ig_client_secret:
        raise HTTPException(
            status_code=500,
            detail="Instagram / Meta App ID & Secret not configured on server yet.",
        )
    state = create_oauth_state(current_user["id"], "instagram")
    redirect_uri = f"{settings.PUBLIC_BASE_URL.rstrip('/')}/api/oauth/instagram/callback"
    params = {
        "enable_fb_login": "0",
        "force_authentication": "1",
        "client_id": ig_client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": "instagram_business_basic,instagram_business_content_publish",
        "state": state,
    }
    return {"auth_url": f"https://www.instagram.com/oauth/authorize?{urlencode(params)}"}


@router.get("/instagram/callback")
def instagram_oauth_callback(code: str = Query(""), state: str = Query(""), error: str = Query("")):
    if error:
        return _oauth_result_html("Instagram Connection Cancelled", error, success=False)
    user_id = verify_oauth_state(state, "instagram")
    redirect_uri = f"{settings.PUBLIC_BASE_URL.rstrip('/')}/api/oauth/instagram/callback"

    # Mode 1: Meta Unified Login callback
    if settings.META_CONFIG_ID.strip() and settings.META_APP_ID.strip() and settings.META_APP_SECRET.strip():
        with httpx.Client(timeout=30.0) as client:
            tok_resp = client.get(
                f"{META_GRAPH_BASE}/oauth/access_token",
                params={
                    "client_id": settings.META_APP_ID.strip(),
                    "client_secret": settings.META_APP_SECRET.strip(),
                    "redirect_uri": redirect_uri,
                    "code": code,
                },
            )
            tok_data = _safe_json(tok_resp)
            if "access_token" not in tok_data:
                return _oauth_result_html("Instagram Auth Failed", _meta_error_text(tok_data), success=False)

            ll_resp = client.get(
                f"{META_GRAPH_BASE}/oauth/access_token",
                params={
                    "grant_type": "fb_exchange_token",
                    "client_id": settings.META_APP_ID.strip(),
                    "client_secret": settings.META_APP_SECRET.strip(),
                    "fb_exchange_token": tok_data["access_token"],
                },
            )
            long_token = ll_resp.json().get("access_token", tok_data["access_token"])

            pages_resp = client.get(
                f"{META_GRAPH_BASE}/me/accounts",
                params={
                    "fields": "id,name,instagram_business_account{id,username}",
                    "access_token": long_token,
                },
            )
            pages = pages_resp.json().get("data") or []
            ig_id = ""
            ig_username = ""
            for pg in pages:
                iba = pg.get("instagram_business_account")
                if iba and iba.get("id"):
                    ig_id = iba["id"]
                    ig_username = iba.get("username", "Instagram Creator")
                    break

            if not ig_id:
                return _oauth_result_html(
                    "No Linked Instagram Business Account Found",
                    "Make sure your Instagram is a Professional (Creator/Business) account and linked to a Facebook Page.",
                    success=False,
                )
    else:
        ig_client_id = (settings.INSTAGRAM_APP_ID or settings.META_APP_ID).strip()
        ig_client_secret = (settings.INSTAGRAM_APP_SECRET or settings.META_APP_SECRET).strip()

        with httpx.Client(timeout=30.0) as client:
            tok_resp = client.post(
                "https://api.instagram.com/oauth/access_token",
                data={
                    "client_id": ig_client_id,
                    "client_secret": ig_client_secret,
                    "grant_type": "authorization_code",
                    "redirect_uri": redirect_uri,
                    "code": code,
                },
            )
            tok_data = _safe_json(tok_resp)
            # Instagram Login returns {"data": [{"access_token", "user_id", "permissions"}]}
            first = _first_token_item(tok_data)
            if not first.get("access_token"):
                return _oauth_result_html("Instagram Auth Failed", _meta_error_text(tok_data), success=False)

            short_token = first["access_token"]
            ig_id = str(first.get("user_id") or "")

            ll_resp = client.get(
                "https://graph.instagram.com/access_token",
                params={
                    "grant_type": "ig_exchange_token",
                    "client_secret": ig_client_secret,
                    "access_token": short_token,
                },
            )
            long_token = ll_resp.json().get("access_token", short_token)

            me_resp = client.get(
                "https://graph.instagram.com/v21.0/me",
                params={
                    "fields": "user_id,username",
                    "access_token": long_token,
                },
            )
            me_data = me_resp.json()
            ig_id = str(me_data.get("user_id") or me_data.get("id") or ig_id)
            ig_username = me_data.get("username", "Instagram Creator")

            if not ig_id:
                return _oauth_result_html(
                    "Instagram Account Not Found",
                    "Make sure your Instagram is a Professional (Creator or Business) account.",
                    success=False,
                )

    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO social_accounts (user_id, platform, account_id, account_name, access_token_enc, connected_at)
            VALUES (?, 'instagram', ?, ?, ?, ?)
            ON CONFLICT(user_id, platform) DO UPDATE SET
                account_id = excluded.account_id,
                account_name = excluded.account_name,
                access_token_enc = excluded.access_token_enc,
                connected_at = excluded.connected_at
            """,
            (user_id, ig_id, f"@{ig_username}", encrypt_secret(long_token), utc_now()),
        )

    return _oauth_result_html(
        "Instagram Connected!",
        f"Account '@{ig_username}' is now linked! Return to the app to auto-post Reels.",
        success=True,
    )


class ManualInstagramReq(BaseModel):
    ig_user_id: str
    access_token: str
    username: str = "Instagram Account"


@router.post("/manual-instagram")
def manual_instagram_connect(body: ManualInstagramReq, current_user=Depends(get_current_user)):
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO social_accounts (user_id, platform, account_id, account_name, access_token_enc, connected_at)
            VALUES (?, 'instagram', ?, ?, ?, ?)
            ON CONFLICT(user_id, platform) DO UPDATE SET
                account_id = excluded.account_id,
                account_name = excluded.account_name,
                access_token_enc = excluded.access_token_enc,
                connected_at = excluded.connected_at
            """,
            (
                current_user["id"],
                body.ig_user_id.strip(),
                body.username.strip(),
                encrypt_secret(body.access_token.strip()),
                utc_now(),
            ),
        )
    return {"ok": True}


@router.delete("/instagram")
def disconnect_instagram(current_user=Depends(get_current_user)):
    with db_session() as conn:
        conn.execute(
            "DELETE FROM social_accounts WHERE user_id = ? AND platform = 'instagram'",
            (current_user["id"],),
        )
    return {"ok": True}
