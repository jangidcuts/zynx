@echo off
title ViralClip AI Studio Server
cd /d "%~dp0"
if exist "backend\.venv\Scripts\python.exe" (
    backend\.venv\Scripts\python.exe run_server.py
) else (
    python run_server.py
)
pause
