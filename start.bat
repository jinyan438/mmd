@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "dist\index.html" (
  echo [H3 Director] Building frontend...
  call npm run build
)
echo [H3 Director] Starting server on http://127.0.0.1:3456 ...
start "" http://127.0.0.1:3456
call npm run start
