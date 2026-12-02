@echo off
setlocal EnableExtensions
cd /d "%~dp0"

echo [Bot Upload] Memeriksa Node.js...
node -v >nul 2>&1
if errorlevel 1 (
  echo [GAGAL] Node.js belum terpasang atau tidak ditemukan di PATH.
  echo Silakan pasang Node.js LTS terlebih dahulu dari https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [Bot Upload] Folder node_modules belum ada. Menjalankan npm install...
  call npm install
  if errorlevel 1 (
    echo [GAGAL] npm install gagal. Periksa koneksi internet Anda.
    pause
    exit /b 1
  )
)

if not exist ".env" (
  echo [GAGAL] File .env belum ada. Salin .env.example menjadi .env lalu isi SUPABASE_URL dan SUPABASE_SERVICE_KEY.
  pause
  exit /b 1
)

if not exist ".bot-profile" (
  echo [GAGAL] Belum login Facebook. Jalankan login-facebook.bat terlebih dahulu.
  pause
  exit /b 1
)

echo.
echo [Bot Upload] Mengambil kartu berstatus "menunggu" dan mengisi form Marketplace.
echo Tekan Ctrl+C untuk berhenti kapan saja. Jangan menutup jendela Chrome saat bot jalan.
echo.
node server/bot/poster.js

echo.
echo [Bot Upload] Bot berhenti. Baca pesan di atas untuk alasannya.
pause
