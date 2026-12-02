@echo off
setlocal EnableExtensions
cd /d "%~dp0"

echo [Login Facebook] Memeriksa Node.js...
node -v >nul 2>&1
if errorlevel 1 (
  echo [GAGAL] Node.js belum terpasang atau tidak ditemukan di PATH.
  echo Silakan pasang Node.js LTS terlebih dahulu dari https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [Login Facebook] Folder node_modules belum ada. Menjalankan npm install...
  call npm install
  if errorlevel 1 (
    echo [GAGAL] npm install gagal. Periksa koneksi internet Anda.
    pause
    exit /b 1
  )
)

echo.
echo [Login Facebook] Chrome akan terbuka. Login MANUAL ke Facebook di jendela itu.
echo Sesi disimpan di folder .bot-profile (jangan dibagikan atau diunggah ke GitHub).
echo.
node server/bot/login.js

if errorlevel 1 (
  echo [Login Facebook] Login belum berhasil. Jalankan file ini lagi.
) else (
  echo [Login Facebook] Selesai. Sekarang jalankan mulai-bot.bat.
)
pause
