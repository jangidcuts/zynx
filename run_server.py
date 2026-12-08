import os
import re
import subprocess
import sys
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BACKEND_DIR = ROOT / "backend"
ENV_FILE = BACKEND_DIR / ".env"


def _find_cloudflared() -> str:
    import shutil
    found = shutil.which("cloudflared")
    if found:
        return found
    local_app = os.environ.get("LOCALAPPDATA", "")
    for p in [
        Path(local_app) / "Microsoft" / "WinGet" / "Links" / "cloudflared.exe",
        Path("C:/Program Files (x86)/cloudflared/cloudflared.exe"),
        Path("C:/Program Files/cloudflared/cloudflared.exe"),
    ]:
        if p.exists():
            return str(p)
    return ""


def _read_env() -> dict:
    data = {}
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            data[k.strip()] = v.strip()
    return data


def _write_env_key(key: str, val: str) -> None:
    lines = ENV_FILE.read_text(encoding="utf-8").splitlines() if ENV_FILE.exists() else []
    updated = False
    new_lines = []
    for ln in lines:
        if ln.strip().startswith(f"{key}="):
            new_lines.append(f"{key}={val}")
            updated = True
        else:
            new_lines.append(ln)
    if not updated:
        new_lines.append(f"{key}={val}")
    ENV_FILE.write_text("\n".join(new_lines) + "\n", encoding="utf-8")


def main():
    if not ENV_FILE.exists() and (BACKEND_DIR / ".env.example").exists():
        ENV_FILE.write_text((BACKEND_DIR / ".env.example").read_text(encoding="utf-8"), encoding="utf-8")

    env_map = _read_env()
    fixed_url = env_map.get("PUBLIC_BASE_URL", "").strip()
    cf_bin = _find_cloudflared()

    tunnel_proc = None
    public_url = fixed_url or "http://localhost:8000"

    # If PUBLIC_BASE_URL is unset or localhost, start free Cloudflare Quick Tunnel
    if cf_bin and (not fixed_url or "localhost" in fixed_url or "trycloudflare.com" in fixed_url):
        print("[Launcher] Starting free Cloudflare HTTPS Tunnel...")
        tunnel_proc = subprocess.Popen(
            [cf_bin, "tunnel", "--url", "http://localhost:8000"],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        url_re = re.compile(r"https://[a-zA-Z0-9-]+\.trycloudflare\.com")
        deadline = time.time() + 20
        while time.time() < deadline:
            line = tunnel_proc.stdout.readline()
            if not line:
                break
            m = url_re.search(line)
            if m:
                public_url = m.group(0)
                break

        def _drain():
            for _ in tunnel_proc.stdout:
                pass

        threading.Thread(target=_drain, daemon=True).start()

    _write_env_key("PUBLIC_BASE_URL", public_url)
    os.environ["PUBLIC_BASE_URL"] = public_url

    print("\n" + "=" * 60)
    print("  VIRALCLIP AI STUDIO SERVER IS RUNNING")
    print(f"  App / Server URL : {public_url}")
    print(f"  Local URL        : http://localhost:8000")
    print("=" * 60 + "\n")

    venv_py = BACKEND_DIR / ".venv" / "Scripts" / "python.exe"
    py_exe = str(venv_py) if venv_py.exists() else sys.executable

    try:
        subprocess.run(
            [py_exe, "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"],
            cwd=str(BACKEND_DIR),
        )
    finally:
        if tunnel_proc:
            tunnel_proc.terminate()


if __name__ == "__main__":
    main()
