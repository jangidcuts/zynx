import base64
import hashlib
import hmac
import io
import secrets
import shutil
import smtplib
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import HTMLResponse
from PIL import Image
from pydantic import BaseModel, EmailStr

from app.config import DATA_DIR, settings
from app.database import db_session, utc_now
from app.security import (
    create_access_token,
    create_oauth_state,
    encrypt_secret,
    get_admin_user,
    get_current_user,
    get_global_gemini_api_key,
    verify_google_token,
    verify_oauth_state,
)
from app.services.youtube_dl import find_binary

router = APIRouter(prefix="/api", tags=["auth-admin"])


class GoogleLoginReq(BaseModel):
    id_token: str


class RegisterReq(BaseModel):
    name: str
    email: EmailStr
    password: str


class PasswordLoginReq(BaseModel):
    email: EmailStr
    password: str


class ProfileUpdateReq(BaseModel):
    name: str


class PasswordChangeReq(BaseModel):
    current_password: str = ""
    new_password: str


class PasswordCodeResetReq(BaseModel):
    code: str
    new_password: str


class LegalUpdateReq(BaseModel):
    privacy_policy: str
    terms_conditions: str


class WhitelistAddReq(BaseModel):
    email: EmailStr
    display_name: str = ""


def _hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 200_000)
    return f"{salt}${dk.hex()}"


def _verify_password(password: str, stored: str) -> bool:
    if not stored or "$" not in stored:
        return False
    salt, expected_hex = stored.split("$", 1)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 200_000)
    return hmac.compare_digest(dk.hex(), expected_hex)


@router.get("/auth/config")
def get_public_auth_config():
    return {
        "google_client_id": settings.GOOGLE_CLIENT_ID,
        "google_oauth_ready": bool(settings.GOOGLE_CLIENT_ID and settings.GOOGLE_CLIENT_SECRET),
        "meta_oauth_ready": bool(settings.META_APP_ID and settings.META_APP_SECRET),
        "public_base_url": settings.PUBLIC_BASE_URL,
    }


@router.get("/auth/google/start")
def google_login_start(redirect_mode: str = Query("app"), login_hint: str = Query("")):
    if not settings.GOOGLE_CLIENT_ID or not settings.GOOGLE_CLIENT_SECRET:
        raise HTTPException(
            status_code=500,
            detail="Google OAuth Client ID/Secret not configured on server yet.",
        )
    # user_id=0 for login flow, platform stores redirect_mode
    state = create_oauth_state(0, f"login_{redirect_mode}")
    redirect_uri = f"{settings.PUBLIC_BASE_URL.rstrip('/')}/api/auth/google/callback"
    params = {
        "client_id": settings.GOOGLE_CLIENT_ID,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": "openid email profile",
        "prompt": "select_account",
        "state": state,
    }
    if login_hint.strip():
        params["login_hint"] = login_hint.strip()
        params["prompt"] = "consent"
    return {"auth_url": f"https://accounts.google.com/o/oauth2/v2/auth?{urlencode(params)}"}


def _complete_google_login(email: str, name: str, picture: str, sub: str) -> dict:
    email = email.strip().lower()
    now = utc_now()
    with db_session() as conn:
        wl = conn.execute(
            "SELECT is_admin, is_active FROM whitelist WHERE LOWER(email) = LOWER(?)",
            (email,),
        ).fetchone()

        if not wl or wl["is_active"] != 1:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Email Not Allowed: '{email}' ko is private app ka access nahi diya gaya hai. Login karne ke liye Admin ({settings.ADMIN_EMAIL}) se contact karein.",
            )

        existing = conn.execute(
            "SELECT id FROM users WHERE LOWER(email) = LOWER(?)", (email,)
        ).fetchone()

        if existing:
            user_id = existing["id"]
            conn.execute(
                "UPDATE users SET name = ?, picture = ?, google_sub = ?, last_login_at = ? WHERE id = ?",
                (name, picture, sub, now, user_id),
            )
        else:
            cur = conn.execute(
                "INSERT INTO users (email, name, picture, google_sub, last_login_at, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (email, name, picture, sub, now, now),
            )
            user_id = cur.lastrowid

        conn.execute(
            """
            INSERT INTO user_settings (user_id, updated_at)
            VALUES (?, ?)
            ON CONFLICT(user_id) DO NOTHING
            """,
            (user_id, now),
        )

    is_admin = bool(wl["is_admin"]) and (email == settings.ADMIN_EMAIL.strip().lower())
    token = create_access_token(user_id=user_id, email=email, is_admin=is_admin)
    return {
        "access_token": token,
        "user": {
            "id": user_id,
            "email": email,
            "name": name,
            "picture": picture,
            "is_admin": is_admin,
        },
    }


@router.get("/auth/google/callback")
def google_login_callback(code: str = Query(""), state: str = Query(""), error: str = Query("")):
    def _html(title: str, msg: str, deep_link: str = "", ok: bool = False) -> HTMLResponse:
        color = "#22c55e" if ok else "#ef4444"
        btn = f'<a class="btn" href="{deep_link}">Open App</a>' if deep_link else ""
        auto = f"<script>setTimeout(() => {{ window.location.href = '{deep_link}'; }}, 600);</script>" if deep_link else ""
        return HTMLResponse(
            f"""<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/>
            <title>{title}</title><style>body{{font-family:system-ui,sans-serif;background:#09090b;color:#fafafa;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center}}.card{{background:#18181b;border:1px solid #27272a;border-radius:20px;padding:32px 24px;max-width:400px;width:100%}}.b{{width:56px;height:56px;border-radius:50%;background:{color}22;color:{color};display:inline-flex;align-items:center;justify-content:center;font-size:28px;margin-bottom:16px}}h1{{font-size:20px;margin:0 0 8px}}p{{font-size:14px;color:#a1a1aa;margin:0 0 24px}}a.btn{{display:inline-block;background:#7c3aed;color:#fff;text-decoration:none;padding:12px 24px;border-radius:12px;font-weight:600}}</style></head>
            <body><div class="card"><div class="b">{'✓' if ok else '✕'}</div><h1>{title}</h1><p>{msg}</p>{btn}</div>{auto}</body></html>"""
        )

    if error:
        return _html("Sign-In Cancelled", error)

    mode = "app"
    try:
        verify_oauth_state(state, "login_app")
    except HTTPException:
        try:
            verify_oauth_state(state, "login_web")
            mode = "web"
        except HTTPException:
            return _html("Login Expired", "Please go back to the app and try signing in again.")

    redirect_uri = f"{settings.PUBLIC_BASE_URL.rstrip('/')}/api/auth/google/callback"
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
            return _html("Google Login Failed", tok_data.get("error_description") or str(tok_data))

        u_resp = client.get(
            "https://www.googleapis.com/oauth2/v2/userinfo",
            headers={"Authorization": f"Bearer {tok_data['access_token']}"},
        )
        u_info = u_resp.json()
        if not u_info.get("verified_email") or not u_info.get("email"):
            return _html("Email Not Verified", "Your Google email must be verified to sign in.")

    try:
        res = _complete_google_login(
            email=u_info["email"],
            name=u_info.get("name", ""),
            picture=u_info.get("picture", ""),
            sub=u_info.get("id", ""),
        )
    except HTTPException as exc:
        return _html("Access Denied", str(exc.detail))

    token = res["access_token"]
    if mode == "web":
        target = f"{settings.PUBLIC_BASE_URL.rstrip('/')}/?login_token={token}"
        return _html("Signed In!", f"Welcome {res['user']['email']}! Redirecting back...", deep_link=target, ok=True)

    deep = f"gtaai://login?token={token}"
    return _html("Signed In!", f"Welcome {res['user']['email']}! Returning to app...", deep_link=deep, ok=True)


@router.post("/auth/google")
def login_with_google(body: GoogleLoginReq):
    info = verify_google_token(body.id_token)
    return _complete_google_login(
        email=info["email"],
        name=info.get("name", ""),
        picture=info.get("picture", ""),
        sub=info.get("sub", ""),
    )


@router.post("/auth/register")
def register_with_password(body: RegisterReq):
    email = body.email.strip().lower()
    name = body.name.strip()
    if len(body.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")
    if not name:
        raise HTTPException(status_code=400, detail="Please enter your name.")

    now = utc_now()
    pw_hash = _hash_password(body.password)

    with db_session() as conn:
        wl = conn.execute(
            "SELECT is_admin, is_active FROM whitelist WHERE LOWER(email) = LOWER(?)",
            (email,),
        ).fetchone()
        if not wl or wl["is_active"] != 1:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Email Not Allowed: '{email}' ko is private app ka access nahi mila hai. Account banane ke liye pehle Admin ({settings.ADMIN_EMAIL}) se access lein.",
            )

        existing = conn.execute(
            "SELECT id, password_hash FROM users WHERE LOWER(email) = LOWER(?)",
            (email,),
        ).fetchone()
        if existing and existing["password_hash"]:
            raise HTTPException(status_code=400, detail="Account already exists. Please Sign In instead.")

        if existing:
            user_id = existing["id"]
            conn.execute(
                "UPDATE users SET name = ?, password_hash = ?, last_login_at = ? WHERE id = ?",
                (name, pw_hash, now, user_id),
            )
        else:
            cur = conn.execute(
                "INSERT INTO users (email, name, password_hash, last_login_at, created_at) VALUES (?, ?, ?, ?, ?)",
                (email, name, pw_hash, now, now),
            )
            user_id = cur.lastrowid

        conn.execute(
            """
            INSERT INTO user_settings (user_id, updated_at)
            VALUES (?, ?)
            ON CONFLICT(user_id) DO NOTHING
            """,
            (user_id, now),
        )

    is_admin = bool(wl["is_admin"]) and (email == settings.ADMIN_EMAIL.strip().lower())
    token = create_access_token(user_id=user_id, email=email, is_admin=is_admin)
    return {
        "access_token": token,
        "user": {"id": user_id, "email": email, "name": name, "picture": "", "is_admin": is_admin},
    }


@router.post("/auth/login")
def login_with_password(body: PasswordLoginReq):
    email = body.email.strip().lower()
    now = utc_now()
    with db_session() as conn:
        wl = conn.execute(
            "SELECT is_admin, is_active FROM whitelist WHERE LOWER(email) = LOWER(?)",
            (email,),
        ).fetchone()
        if not wl or wl["is_active"] != 1:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Email Not Allowed: '{email}' authorized nahi hai. Access ke liye Admin ({settings.ADMIN_EMAIL}) se contact karein.",
            )

        user = conn.execute(
            "SELECT * FROM users WHERE LOWER(email) = LOWER(?)",
            (email,),
        ).fetchone()
        if not user or not user["password_hash"]:
            raise HTTPException(
                status_code=401,
                detail="Account not found or no password set yet. Use Create Account or Continue with Google.",
            )
        if not _verify_password(body.password, user["password_hash"]):
            raise HTTPException(status_code=401, detail="Incorrect email or password.")

        conn.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (now, user["id"]))
        user_id = user["id"]
        name = user["name"]
        picture = user["picture"]

    is_admin = bool(wl["is_admin"]) and (email == settings.ADMIN_EMAIL.strip().lower())
    token = create_access_token(user_id=user_id, email=email, is_admin=is_admin)
    return {
        "access_token": token,
        "user": {"id": user_id, "email": email, "name": name, "picture": picture, "is_admin": is_admin},
    }


@router.get("/auth/me")
def get_me(current_user=Depends(get_current_user)):
    with db_session() as conn:
        row = conn.execute("SELECT password_hash, avatar_b64, picture FROM users WHERE id = ?", (current_user["id"],)).fetchone()
    user_out = dict(current_user)
    user_out["has_password"] = bool(row and row["password_hash"])
    if row and row["avatar_b64"]:
        user_out["picture"] = f"data:image/png;base64,{row['avatar_b64']}"
    return {"user": user_out}


@router.post("/auth/avatar")
async def upload_avatar(file: UploadFile = File(...), current_user=Depends(get_current_user)):
    raw = await file.read()
    if len(raw) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Profile photo must be under 5 MB.")
    try:
        with Image.open(io.BytesIO(raw)) as img:
            img = img.convert("RGB")
            img.thumbnail((256, 256))
            buf = io.BytesIO()
            img.save(buf, format="PNG")
            b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image: {exc}")

    with db_session() as conn:
        conn.execute("UPDATE users SET avatar_b64 = ? WHERE id = ?", (b64, current_user["id"]))
    return {"ok": True, "picture": f"data:image/png;base64,{b64}"}


@router.post("/auth/password/send-code")
def send_password_verification_code(current_user=Depends(get_current_user)):
    email = current_user["email"]
    code = f"{secrets.randbelow(900000) + 100000}"
    expires = (datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat()

    with db_session() as conn:
        conn.execute(
            "INSERT INTO password_otps (email, code, expires_at) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET code = excluded.code, expires_at = excluded.expires_at",
            (email, code, expires),
        )

    if settings.SMTP_USER and settings.SMTP_PASS:
        try:
            msg = EmailMessage()
            msg["Subject"] = "Zynx AI — Password Verification Code"
            msg["From"] = settings.SMTP_USER
            msg["To"] = email
            msg.set_content(f"Your Zynx AI password verification code is: {code}\n\nValid for 10 minutes.")
            with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15) as s:
                s.starttls()
                s.login(settings.SMTP_USER, settings.SMTP_PASS)
                s.send_message(msg)
            return {"ok": True, "message": f"6-digit verification code sent to {email}!"}
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Failed to send email code: {exc}")

    raise HTTPException(
        status_code=400,
        detail="Email OTP sending is not configured yet (SMTP_USER / SMTP_PASS missing on server). Use current password or ask Admin to set Gmail App Password.",
    )


@router.post("/auth/password/reset-with-code")
def reset_password_with_code(body: PasswordCodeResetReq, current_user=Depends(get_current_user)):
    if len(body.new_password) < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters.")
    email = current_user["email"]
    with db_session() as conn:
        row = conn.execute("SELECT code, expires_at FROM password_otps WHERE email = ?", (email,)).fetchone()
        if not row or not hmac.compare_digest(row["code"], body.code.strip()):
            raise HTTPException(status_code=400, detail="Invalid verification code.")
        if datetime.fromisoformat(row["expires_at"]) < datetime.now(timezone.utc):
            raise HTTPException(status_code=400, detail="Verification code expired. Request a new code.")
        conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", (_hash_password(body.new_password), current_user["id"]))
        conn.execute("DELETE FROM password_otps WHERE email = ?", (email,))
    return {"ok": True, "message": "Password changed via email verification code!"}


@router.put("/auth/profile")
def update_profile(body: ProfileUpdateReq, current_user=Depends(get_current_user)):
    clean_name = body.name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Name cannot be empty.")
    with db_session() as conn:
        conn.execute("UPDATE users SET name = ? WHERE id = ?", (clean_name, current_user["id"]))
    return {"ok": True, "name": clean_name}


@router.post("/auth/password")
def change_or_create_password(body: PasswordChangeReq, current_user=Depends(get_current_user)):
    if len(body.new_password) < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters.")
    uid = current_user["id"]
    with db_session() as conn:
        row = conn.execute("SELECT password_hash FROM users WHERE id = ?", (uid,)).fetchone()
        existing_hash = row["password_hash"] if row else ""
        if existing_hash:
            if not _verify_password(body.current_password, existing_hash):
                raise HTTPException(status_code=400, detail="Current password is incorrect.")
        conn.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            (_hash_password(body.new_password), uid),
        )
    return {"ok": True, "message": "Password updated successfully!"}


@router.get("/admin/whitelist")
def admin_list_whitelist(_admin=Depends(get_admin_user)):
    with db_session() as conn:
        rows = conn.execute(
            "SELECT id, email, display_name, is_admin, is_active, added_by, created_at FROM whitelist ORDER BY is_admin DESC, id ASC"
        ).fetchall()
    return {"users": [dict(r) for r in rows]}


@router.post("/admin/whitelist")
def admin_add_whitelist(body: WhitelistAddReq, admin=Depends(get_admin_user)):
    email = body.email.strip().lower()
    now = utc_now()
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO whitelist (email, display_name, is_admin, is_active, added_by, created_at)
            VALUES (?, ?, 0, 1, ?, ?)
            ON CONFLICT(email) DO UPDATE SET is_active = 1, display_name = COALESCE(NULLIF(excluded.display_name, ''), whitelist.display_name)
            """,
            (email, body.display_name.strip(), admin["email"], now),
        )
    return {"ok": True, "email": email, "message": f"Access granted to {email}"}


@router.delete("/admin/whitelist/{email}")
def admin_revoke_whitelist(email: str, _admin=Depends(get_admin_user)):
    target = email.strip().lower()
    if target == settings.ADMIN_EMAIL.strip().lower():
        raise HTTPException(status_code=400, detail="Cannot revoke Super Admin access.")
    with db_session() as conn:
        conn.execute("UPDATE whitelist SET is_active = 0 WHERE LOWER(email) = LOWER(?)", (target,))
    return {"ok": True, "email": target, "message": f"Access revoked for {target}"}


@router.get("/admin/system")
def admin_system_health(_admin=Depends(get_admin_user)):
    usage = shutil.disk_usage(str(DATA_DIR))
    return {
        "data_dir": str(DATA_DIR),
        "free_gb": round(usage.free / (1024**3), 2),
        "total_gb": round(usage.total / (1024**3), 2),
        "ffmpeg": find_binary("ffmpeg"),
        "yt_dlp": find_binary("yt-dlp"),
        "public_base_url": settings.PUBLIC_BASE_URL,
    }


@router.get("/legal")
def get_legal_docs():
    with db_session() as conn:
        rows = conn.execute("SELECT doc_key, content, updated_at FROM app_legal").fetchall()
    docs = {r["doc_key"]: r["content"] for r in rows}
    return {
        "privacy_policy": docs.get("privacy_policy", ""),
        "terms_conditions": docs.get("terms_conditions", ""),
    }


@router.put("/admin/legal")
def admin_update_legal_docs(body: LegalUpdateReq, _admin=Depends(get_admin_user)):
    now = utc_now()
    with db_session() as conn:
        conn.execute(
            "INSERT INTO app_legal (doc_key, content, updated_at) VALUES ('privacy_policy', ?, ?) ON CONFLICT(doc_key) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at",
            (body.privacy_policy.strip(), now),
        )
        conn.execute(
            "INSERT INTO app_legal (doc_key, content, updated_at) VALUES ('terms_conditions', ?, ?) ON CONFLICT(doc_key) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at",
            (body.terms_conditions.strip(), now),
        )
    return {"ok": True, "message": "Privacy Policy & Terms updated for all users!"}


class GlobalGeminiKeyReq(BaseModel):
    gemini_api_key: str


@router.get("/admin/gemini-key")
def admin_get_gemini_key(_admin=Depends(get_admin_user)):
    key = get_global_gemini_api_key()
    masked = f"{key[:6]}...{key[-4:]}" if len(key) > 10 else ("Configured" if key else "")
    return {"configured": bool(key), "masked": masked}


@router.put("/admin/gemini-key")
def admin_set_gemini_key(body: GlobalGeminiKeyReq, _admin=Depends(get_admin_user)):
    clean = body.gemini_api_key.strip()
    if not clean:
        raise HTTPException(status_code=400, detail="Please enter a valid Gemini API key.")
    now = utc_now()
    enc = encrypt_secret(clean)
    with db_session() as conn:
        conn.execute(
            "INSERT INTO app_legal (doc_key, content, updated_at) VALUES ('global_gemini_api_key_enc', ?, ?) ON CONFLICT(doc_key) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at",
            (enc, now),
        )
    return {"ok": True, "configured": True, "message": "Shared Gemini AI key saved for all users!"}
