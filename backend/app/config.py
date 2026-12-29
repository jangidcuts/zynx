import json
import os
import secrets
from pathlib import Path
from pydantic_settings import BaseSettings


def _default_data_dir() -> Path:
    env_dir = os.getenv("DATA_DIR", "").strip()
    if env_dir:
        return Path(env_dir)
    if Path("F:/").exists():
        return Path("F:/GTA_AI_Data")
    return Path("/tmp/gta_ai_data") if os.name != "nt" else (Path(__file__).resolve().parent.parent.parent / "data")


class Settings(BaseSettings):
    ADMIN_EMAIL: str = "jangidcuts@gmail.com"
    PUBLIC_BASE_URL: str = "http://localhost:8000"
    FRONTEND_ORIGIN: str = "*"
    DATABASE_URL: str = ""

    APP_JWT_SECRET: str = ""
    APP_FERNET_KEY: str = ""

    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""

    META_APP_ID: str = ""
    META_APP_SECRET: str = ""
    META_CONFIG_ID: str = ""
    INSTAGRAM_APP_ID: str = ""
    INSTAGRAM_APP_SECRET: str = ""
    GEMINI_API_KEY: str = ""

    # Optional. YouTube blocks many server IPs with a "confirm you're not a bot" check.
    # YOUTUBE_COOKIES: Netscape cookies.txt content (or its base64) exported from a logged-in browser.
    # YOUTUBE_PROXY: optional http(s)/socks proxy URL used for yt-dlp only.
    YOUTUBE_COOKIES: str = ""
    YOUTUBE_PROXY: str = ""

    SMTP_HOST: str = "smtp.gmail.com"
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASS: str = ""

    class Config:
        env_file = str(Path(__file__).resolve().parent.parent / ".env")
        extra = "ignore"


settings = Settings()

DATA_DIR = _default_data_dir()
MEDIA_DIR = DATA_DIR / "media"
LOGOS_DIR = DATA_DIR / "logos"
CHAT_IMAGES_DIR = DATA_DIR / "chat_images"
TEMP_DIR = DATA_DIR / "temp"
DB_PATH = DATA_DIR / "gta_ai.db"
SECRET_KEY_PATH = DATA_DIR / "secrets.json"

for _d in (DATA_DIR, MEDIA_DIR, LOGOS_DIR, CHAT_IMAGES_DIR, TEMP_DIR):
    _d.mkdir(parents=True, exist_ok=True)


def load_or_create_secrets() -> dict:
    """Use env secrets, or deterministic seed from DATABASE_URL/GOOGLE_CLIENT_SECRET, or local secrets.json."""
    import base64
    import hashlib
    from cryptography.fernet import Fernet

    if settings.APP_JWT_SECRET.strip() and settings.APP_FERNET_KEY.strip():
        return {
            "jwt_secret": settings.APP_JWT_SECRET.strip(),
            "fernet_key": settings.APP_FERNET_KEY.strip(),
        }

    # On Cloud (e.g. Render), derive stable secrets from DATABASE_URL + GOOGLE_CLIENT_SECRET
    # so encrypted Gemini keys & OAuth tokens survive container restarts/redeploys.
    seed_src = (settings.DATABASE_URL.strip() + "|" + settings.GOOGLE_CLIENT_SECRET.strip()).strip("|")
    if seed_src:
        digest = hashlib.sha256(f"zynx-ai-stable::{seed_src}".encode("utf-8")).digest()
        jwt_digest = hashlib.sha256(f"zynx-ai-jwt::{seed_src}".encode("utf-8")).hexdigest()
        return {
            "jwt_secret": jwt_digest,
            "fernet_key": base64.urlsafe_b64encode(digest).decode("utf-8"),
        }

    if SECRET_KEY_PATH.exists():
        try:
            data = json.loads(SECRET_KEY_PATH.read_text(encoding="utf-8"))
            if "jwt_secret" in data and "fernet_key" in data:
                return data
        except Exception:
            pass

    data = {
        "jwt_secret": secrets.token_urlsafe(48),
        "fernet_key": Fernet.generate_key().decode("utf-8"),
    }
    SECRET_KEY_PATH.write_text(json.dumps(data, indent=2), encoding="utf-8")
    return data


_SECRETS = load_or_create_secrets()
JWT_SECRET: str = _SECRETS["jwt_secret"]
FERNET_KEY: bytes = _SECRETS["fernet_key"].encode("utf-8")
