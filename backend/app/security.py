from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

import jwt
from cryptography.fernet import Fernet, InvalidToken
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token

from app.config import FERNET_KEY, JWT_SECRET, settings
from app.database import db_session

_fernet = Fernet(FERNET_KEY)
_bearer = HTTPBearer(auto_error=False)


def encrypt_secret(plain: str) -> str:
    if not plain:
        return ""
    return _fernet.encrypt(plain.encode("utf-8")).decode("utf-8")


def decrypt_secret(cipher: str) -> str:
    if not cipher:
        return ""
    try:
        return _fernet.decrypt(cipher.encode("utf-8")).decode("utf-8")
    except InvalidToken:
        return ""


def create_access_token(user_id: int, email: str, is_admin: bool) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "email": email.lower(),
        "is_admin": is_admin,
        "type": "session",
        "iat": now,
        "exp": now + timedelta(days=30),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


def create_oauth_state(user_id: int, platform: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "platform": platform,
        "type": "oauth_state",
        "iat": now,
        "exp": now + timedelta(minutes=15),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


def verify_oauth_state(token: str, expected_platform: str) -> int:
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
        if payload.get("type") != "oauth_state" or payload.get("platform") != expected_platform:
            raise HTTPException(status_code=400, detail="Invalid OAuth state")
        return int(payload["sub"])
    except jwt.PyJWTError:
        raise HTTPException(status_code=400, detail="Expired or invalid OAuth state")


def create_media_token(clip_id: int, user_id: int, hours: int = 24) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "clip_id": clip_id,
        "user_id": user_id,
        "type": "media",
        "iat": now,
        "exp": now + timedelta(hours=hours),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


def verify_media_token(token: str) -> Dict[str, Any]:
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
        if payload.get("type") != "media":
            raise HTTPException(status_code=403, detail="Invalid media token")
        return payload
    except jwt.PyJWTError:
        raise HTTPException(status_code=403, detail="Expired or invalid media token")


def verify_google_token(token_str: str) -> Dict[str, Any]:
    """Verify Google ID Token from Google Sign-In."""
    if not settings.GOOGLE_CLIENT_ID:
        raise HTTPException(
            status_code=500,
            detail="GOOGLE_CLIENT_ID is not configured on the backend server yet.",
        )
    try:
        info = google_id_token.verify_oauth2_token(
            token_str,
            google_requests.Request(),
            settings.GOOGLE_CLIENT_ID,
        )
        if not info.get("email_verified"):
            raise HTTPException(status_code=403, detail="Google email is not verified.")
        return info
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=f"Invalid Google sign-in token: {exc}")


def get_current_user(
    creds: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
) -> Dict[str, Any]:
    if not creds or not creds.credentials:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")

    try:
        payload = jwt.decode(creds.credentials, JWT_SECRET, algorithms=["HS256"])
        if payload.get("type") != "session":
            raise HTTPException(status_code=401, detail="Invalid token type")
        user_id = int(payload["sub"])
    except (jwt.PyJWTError, ValueError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired or invalid")

    with db_session() as conn:
        user = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not user:
            raise HTTPException(status_code=401, detail="User not found")

        wl = conn.execute(
            "SELECT is_admin, is_active FROM whitelist WHERE LOWER(email) = LOWER(?)",
            (user["email"],),
        ).fetchone()

        if not wl or wl["is_active"] != 1:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access revoked or not whitelisted. Contact Admin.",
            )

        is_admin = bool(wl["is_admin"]) and (
            user["email"].strip().lower() == settings.ADMIN_EMAIL.strip().lower()
        )
        return {
            "id": user["id"],
            "email": user["email"],
            "name": user["name"],
            "picture": user["picture"],
            "is_admin": is_admin,
        }


def get_admin_user(current_user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    if not current_user.get("is_admin") or (
        current_user["email"].strip().lower() != settings.ADMIN_EMAIL.strip().lower()
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin panel is restricted exclusively to the owner.",
        )
    return current_user


def get_global_gemini_api_key(user_id: Optional[int] = None) -> str:
    """Return the single Admin-configured Gemini API key shared by all users."""
    if settings.GEMINI_API_KEY.strip():
        return settings.GEMINI_API_KEY.strip()
    with db_session() as conn:
        row = conn.execute(
            "SELECT content FROM app_legal WHERE doc_key = 'global_gemini_api_key_enc'"
        ).fetchone()
        if row and row["content"]:
            key = decrypt_secret(row["content"])
            if key:
                return key
        # Fallback: check Admin user's settings if they saved it earlier
        admin_row = conn.execute(
            """
            SELECT us.gemini_api_key_enc
            FROM user_settings us
            JOIN users u ON u.id = us.user_id
            WHERE LOWER(u.email) = LOWER(?)
            """,
            (settings.ADMIN_EMAIL.strip(),),
        ).fetchone()
        if admin_row and admin_row["gemini_api_key_enc"]:
            key = decrypt_secret(admin_row["gemini_api_key_enc"])
            if key:
                return key
        if user_id:
            urow = conn.execute(
                "SELECT gemini_api_key_enc FROM user_settings WHERE user_id = ?",
                (user_id,),
            ).fetchone()
            if urow and urow["gemini_api_key_enc"]:
                return decrypt_secret(urow["gemini_api_key_enc"])
    return ""
