@echo off
setlocal EnableExtensions
cd /d "%~dp0"

echo [Sales Assistant] Memeriksa Node.js...
node -v >nul 2>&1
if errorlevel 1 (
  echo [GAGAL] Node.js belum terpasang atau tidak ditemukan di PATH.
  echo Silakan pasang Node.js LTS terlebih dahulu dari https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [Sales Assistant] Folder node_modules belum ada. Menjalankan npm install...
  call npm install
  if errorlevel 1 (
    echo [GAGAL] npm install gagal. Periksa koneksi internet Anda.
    pause
    exit /b 1
  )
)

set "APP_PORT=3000"
if exist ".env" (
  for /f "usebackq tokens=1,* delims==" %%A in (".env") do (
    if /i "%%A"=="PORT" if not "%%B"=="" set "APP_PORT=%%B"
  )
)

echo [Sales Assistant] Menjalankan server di http://127.0.0.1:%APP_PORT% ...
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://127.0.0.1:%APP_PORT%"
node server/index.js

if errorlevel 1 (
  echo [Sales Assistant] Server berhenti dengan galat.
  pause
)
