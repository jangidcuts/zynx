import re
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Iterable, Optional

from app.config import DB_PATH, settings

def _clean_db_url(raw: str) -> str:
    s = (raw or "").strip()
    if s.lower().startswith("psql "):
        s = s[5:].strip()
    return s.strip("'\"").strip()


CLEAN_DATABASE_URL = _clean_db_url(settings.DATABASE_URL)
IS_POSTGRES = CLEAN_DATABASE_URL.startswith(("postgres://", "postgresql://"))


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _translate_qmarks(sql: str) -> str:
    """Convert SQLite '?' placeholders to PostgreSQL '%s' outside single-quoted literals."""
    out = []
    in_quote = False
    i = 0
    while i < len(sql):
        ch = sql[i]
        if ch == "'":
            if in_quote and i + 1 < len(sql) and sql[i + 1] == "'":
                out.append("''")
                i += 2
                continue
            in_quote = not in_quote
            out.append(ch)
        elif ch == "?" and not in_quote:
            out.append("%s")
        else:
            out.append(ch)
        i += 1
    return "".join(out)


class _PgCursorProxy:
    def __init__(self, cur, lastrowid: Optional[int] = None):
        self._cur = cur
        self.lastrowid = lastrowid

    def fetchone(self):
        return self._cur.fetchone()

    def fetchall(self):
        return self._cur.fetchall()


class _PgConnProxy:
    def __init__(self, conn):
        self._conn = conn

    def execute(self, sql: str, params: Iterable[Any] = ()):
        pg_sql = _translate_qmarks(sql)
        cur = self._conn.cursor()
        is_insert = bool(re.match(r"^\s*INSERT\s+INTO\s+", pg_sql, re.IGNORECASE))
        has_returning = bool(re.search(r"\bRETURNING\b", pg_sql, re.IGNORECASE))
        has_on_conflict = bool(re.search(r"\bON\s+CONFLICT\b", pg_sql, re.IGNORECASE))

        last_id = None
        if is_insert and not has_returning and not has_on_conflict:
            pg_sql_ret = pg_sql.rstrip().rstrip(";") + " RETURNING id"
            try:
                cur.execute(pg_sql_ret, tuple(params))
                row = cur.fetchone()
                if row and "id" in row:
                    last_id = row["id"]
                return _PgCursorProxy(cur, lastrowid=last_id)
            except Exception:
                self._conn.rollback()
                cur = self._conn.cursor()

        cur.execute(pg_sql, tuple(params))
        return _PgCursorProxy(cur, lastrowid=last_id)

    def executescript(self, script: str) -> None:
        with self._conn.cursor() as cur:
            for stmt in script.split(";"):
                s = stmt.strip()
                if s:
                    cur.execute(s)

    def commit(self) -> None:
        self._conn.commit()

    def rollback(self) -> None:
        self._conn.rollback()

    def close(self) -> None:
        self._conn.close()


def get_connection():
    if IS_POSTGRES:
        import psycopg
        from psycopg.rows import dict_row

        conn = psycopg.connect(CLEAN_DATABASE_URL, row_factory=dict_row)
        return _PgConnProxy(conn)

    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False, timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


@contextmanager
def db_session():
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    pk = "SERIAL PRIMARY KEY" if IS_POSTGRES else "INTEGER PRIMARY KEY AUTOINCREMENT"
    schema = f"""
        CREATE TABLE IF NOT EXISTS whitelist (
            id {pk},
            email TEXT NOT NULL UNIQUE,
            display_name TEXT DEFAULT '',
            is_admin INTEGER NOT NULL DEFAULT 0,
            is_active INTEGER NOT NULL DEFAULT 1,
            added_by TEXT DEFAULT '',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS users (
            id {pk},
            email TEXT NOT NULL UNIQUE,
            name TEXT DEFAULT '',
            picture TEXT DEFAULT '',
            avatar_b64 TEXT DEFAULT '',
            google_sub TEXT DEFAULT '',
            password_hash TEXT DEFAULT '',
            last_login_at TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS password_otps (
            email TEXT PRIMARY KEY,
            code TEXT NOT NULL,
            expires_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS user_settings (
            user_id INTEGER PRIMARY KEY,
            gemini_api_key_enc TEXT DEFAULT '',
            default_layout TEXT NOT NULL DEFAULT 'blur_bg',
            default_facecam_corner TEXT NOT NULL DEFAULT 'top_left',
            default_caption_style TEXT NOT NULL DEFAULT 'bold_yellow',
            default_logo_path TEXT DEFAULT '',
            default_logo_b64 TEXT DEFAULT '',
            default_logo_position TEXT NOT NULL DEFAULT 'top_right',
            auto_post_enabled INTEGER NOT NULL DEFAULT 0,
            default_clip_count INTEGER NOT NULL DEFAULT 10,
            default_min_duration INTEGER NOT NULL DEFAULT 30,
            default_max_duration INTEGER NOT NULL DEFAULT 60,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS social_accounts (
            id {pk},
            user_id INTEGER NOT NULL,
            platform TEXT NOT NULL,
            account_id TEXT DEFAULT '',
            account_name TEXT DEFAULT '',
            access_token_enc TEXT DEFAULT '',
            refresh_token_enc TEXT DEFAULT '',
            token_expires_at TEXT DEFAULT '',
            extra_json TEXT DEFAULT '{{}}',
            connected_at TEXT NOT NULL,
            UNIQUE(user_id, platform),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS creator_profiles (
            user_id INTEGER PRIMARY KEY,
            channel_name TEXT DEFAULT '',
            channel_niche TEXT DEFAULT '',
            instagram_url TEXT DEFAULT '',
            youtube_url TEXT DEFAULT '',
            other_links TEXT DEFAULT '',
            extra_notes TEXT DEFAULT '',
            updated_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS jobs (
            id {pk},
            user_id INTEGER NOT NULL,
            source_type TEXT NOT NULL DEFAULT 'youtube',
            youtube_url TEXT NOT NULL,
            video_title TEXT DEFAULT '',
            video_duration_sec INTEGER DEFAULT 0,
            video_size_mb REAL DEFAULT 0,
            requested_count INTEGER NOT NULL DEFAULT 10,
            min_duration INTEGER NOT NULL DEFAULT 30,
            max_duration INTEGER NOT NULL DEFAULT 60,
            layout TEXT NOT NULL DEFAULT 'blur_bg',
            facecam_corner TEXT NOT NULL DEFAULT 'top_left',
            caption_style TEXT NOT NULL DEFAULT 'bold_yellow',
            logo_position TEXT NOT NULL DEFAULT 'top_right',
            auto_post INTEGER NOT NULL DEFAULT 0,
            studio_stage TEXT NOT NULL DEFAULT 'draft',
            status TEXT NOT NULL DEFAULT 'queued',
            progress_pct INTEGER NOT NULL DEFAULT 0,
            status_message TEXT DEFAULT 'Queued...',
            error_message TEXT DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS clips (
            id {pk},
            job_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            clip_index INTEGER NOT NULL,
            start_sec REAL NOT NULL,
            end_sec REAL NOT NULL,
            duration_sec REAL NOT NULL,
            viral_score INTEGER DEFAULT 80,
            viral_reason TEXT DEFAULT '',
            hook_title TEXT DEFAULT '',
            youtube_title TEXT DEFAULT '',
            youtube_description TEXT DEFAULT '',
            instagram_caption TEXT DEFAULT '',
            hashtags TEXT DEFAULT '',
            captions_json TEXT DEFAULT '[]',
            layout TEXT NOT NULL DEFAULT 'blur_bg',
            facecam_corner TEXT NOT NULL DEFAULT 'top_left',
            caption_style TEXT NOT NULL DEFAULT 'bold_yellow',
            logo_position TEXT NOT NULL DEFAULT 'top_right',
            raw_file_path TEXT DEFAULT '',
            rendered_file_path TEXT DEFAULT '',
            captions_generated INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'ready',
            youtube_video_id TEXT DEFAULT '',
            youtube_status TEXT DEFAULT '',
            instagram_media_id TEXT DEFAULT '',
            instagram_status TEXT DEFAULT '',
            post_error TEXT DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS chat_messages (
            id {pk},
            user_id INTEGER NOT NULL,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            image_path TEXT DEFAULT '',
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS ai_memories (
            id {pk},
            user_id INTEGER NOT NULL,
            memory_text TEXT NOT NULL,
            source TEXT DEFAULT 'chat',
            created_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS app_legal (
            doc_key TEXT PRIMARY KEY,
            content TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
    """

    with db_session() as conn:
        conn.executescript(schema)
        if not IS_POSTGRES:
            for stmt in (
                "ALTER TABLE user_settings ADD COLUMN default_logo_b64 TEXT DEFAULT ''",
                "ALTER TABLE users ADD COLUMN password_hash TEXT DEFAULT ''",
                "ALTER TABLE users ADD COLUMN avatar_b64 TEXT DEFAULT ''",
                "ALTER TABLE jobs ADD COLUMN source_type TEXT NOT NULL DEFAULT 'youtube'",
                "ALTER TABLE jobs ADD COLUMN video_size_mb REAL DEFAULT 0",
                "ALTER TABLE jobs ADD COLUMN studio_stage TEXT NOT NULL DEFAULT 'draft'",
                "ALTER TABLE clips ADD COLUMN captions_generated INTEGER NOT NULL DEFAULT 0",
            ):
                try:
                    conn.execute(stmt)
                except Exception:
                    pass
        else:
            conn.execute("ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS default_logo_b64 TEXT DEFAULT ''")
            conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT DEFAULT ''")
            conn.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_b64 TEXT DEFAULT ''")
            conn.execute("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'youtube'")
            conn.execute("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS video_size_mb REAL DEFAULT 0")
            conn.execute("ALTER TABLE jobs ADD COLUMN IF NOT EXISTS studio_stage TEXT NOT NULL DEFAULT 'draft'")
            conn.execute("ALTER TABLE clips ADD COLUMN IF NOT EXISTS captions_generated INTEGER NOT NULL DEFAULT 0")

        admin_email = settings.ADMIN_EMAIL.strip().lower()
        now = utc_now()
        conn.execute(
            """
            INSERT INTO whitelist (email, display_name, is_admin, is_active, added_by, created_at)
            VALUES (?, 'Super Admin', 1, 1, 'system', ?)
            ON CONFLICT(email) DO UPDATE SET is_admin=1, is_active=1
            """,
            (admin_email, now),
        )

        default_privacy = (
            "Zynx AI (Powered by JANGID CUTS) — Privacy Policy\n\n"
            "1. Private Invite-Only Access: Only Gmail accounts explicitly approved by the Admin are permitted to sign in.\n"
            "2. Strict Data Isolation: Every user's Gemini API key, YouTube/Instagram OAuth tokens, logos, videos, and AI chat history are strictly isolated and encrypted.\n"
            "3. No Data Sharing: Your social media accounts and API keys are never shared with any other user or third party.\n"
            "4. Video Storage Retention: Only your latest 5 projects' video files are kept for preview; older media files are automatically deleted."
        )
        default_terms = (
            "Zynx AI (Powered by JANGID CUTS) — Terms & Conditions\n\n"
            "1. Authorized Use Only: Access is granted strictly by the Admin and may be revoked at any time.\n"
            "2. User Responsibility: Users connect their own Gemini API keys and social accounts and are responsible for content published to YouTube and Instagram.\n"
            "3. Platform Policies: All uploads must comply with YouTube and Instagram community guidelines."
        )
        conn.execute(
            "INSERT INTO app_legal (doc_key, content, updated_at) VALUES ('privacy_policy', ?, ?) ON CONFLICT(doc_key) DO NOTHING",
            (default_privacy, now),
        )
        conn.execute(
            "INSERT INTO app_legal (doc_key, content, updated_at) VALUES ('terms_conditions', ?, ?) ON CONFLICT(doc_key) DO NOTHING",
            (default_terms, now),
        )
