import { isFacebookLoggedIn, launchBotBrowser, sleep } from './browser.js';

const MAX_WAIT_MS = 10 * 60 * 1000;

console.log('[login] Membuka Chrome. Silakan login ke Facebook secara manual di jendela itu.');
console.log('[login] Selesaikan juga verifikasi/checkpoint bila diminta. Jangan tutup jendela sebelum ada pesan "berhasil".');

const browser = await launchBotBrowser();
let closedByUser = false;
browser.on('disconnected', () => {
  closedByUser = true;
});

try {
  const [existing] = await browser.pages();
  const page = existing ?? (await browser.newPage());
  await page.goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded' });

  const startedAt = Date.now();
  let loggedIn = false;
  while (!closedByUser && Date.now() - startedAt < MAX_WAIT_MS) {
    try {
      loggedIn = await isFacebookLoggedIn(browser);
    } catch {
      break;
    }
    if (loggedIn) break;
    await sleep(2000);
  }

  if (loggedIn) {
    // beri waktu Chrome menulis cookie ke disk sebelum ditutup
    await sleep(4000);
    console.log('[login] Berhasil. Sesi Facebook tersimpan di folder .bot-profile. Chrome akan ditutup.');
    await browser.close();
    process.exit(0);
  }

  if (closedByUser) {
    console.log('[login] Jendela ditutup sebelum login terdeteksi. Jalankan login-facebook.bat lagi.');
  } else {
    console.log('[login] Waktu habis (10 menit) tanpa login terdeteksi. Jalankan login-facebook.bat lagi.');
    await browser.close();
  }
  process.exit(1);
} catch (err) {
  console.error('[login] Galat:', err?.message || err);
  try {
    await browser.close();
  } catch {
    // diabaikan
  }
  process.exit(1);
}
