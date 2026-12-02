import readline from 'node:readline/promises';
import { config } from '../config.js';
import { getSupabase } from '../db.js';
import { launchBotBrowser, isFacebookLoggedIn, randBetween, sleep } from './browser.js';
import {
  AuthError,
  fillListing,
  goToGroupsStep,
  openCreateForm,
  publishListing,
  selectGroupsForCard,
  saveDebugScreenshot,
} from './marketplaceForm.js';

const CARD_SELECT = '*, packages(name, speed_mbps, price_monthly, install_fee, target), areas(name)';
const MAX_CONSECUTIVE_FAILURES = 2;

let stopping = false;
let browser = null;

async function shutdown(code = 0) {
  stopping = true;
  try {
    await browser?.close();
  } catch {
    // diabaikan
  }
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

function toMinutes(timeText, fallback) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(timeText ?? ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
}

function isWithinActiveHours(settings) {
  const now = new Date();
  const current = now.getHours() * 60 + now.getMinutes();
  const from = toMinutes(settings.active_from, 8 * 60);
  const to = toMinutes(settings.active_to, 21 * 60);
  return current >= from && current < to;
}

async function loadSettings(sb) {
  const { data, error } = await sb.from('settings').select('*').eq('id', 1).maybeSingle();
  if (error) throw new Error(`Gagal membaca pengaturan: ${error.message}`);
  return data ?? { daily_cap: 12, active_from: '08:00', active_to: '21:00' };
}

async function countPostedToday(sb) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const { count, error } = await sb
    .from('cards')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'diposting')
    .gte('posted_at', start.toISOString());
  if (error) throw new Error(`Gagal menghitung posting hari ini: ${error.message}`);
  return count ?? 0;
}

async function nextCard(sb) {
  const { data, error } = await sb
    .from('cards')
    .select(CARD_SELECT)
    .eq('status', 'menunggu')
    .not('image_path', 'is', null)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Gagal membaca antrean kartu: ${error.message}`);
  return data;
}

async function markCard(sb, id, fields) {
  const { error } = await sb.from('cards').update(fields).eq('id', id);
  if (error) console.error(`[bot] Gagal memperbarui kartu ${id}: ${error.message}`);
}

/** Mode semi-otomatis: form sudah terisi, pengguna yang menekan Publikasikan di Chrome. */
async function askUserOutcome() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(
      '\n[bot] Form dan pilihan grup sudah diisi. Periksa di Chrome lalu klik Publikasikan sendiri.\n' +
        '      Ketik  y = sudah diposting | s = lewati kartu ini | q = berhenti : '
    );
    return answer.trim().toLowerCase();
  } finally {
    rl.close();
  }
}

async function postOne(sb, page, card) {
  console.log(`[bot] Memproses kartu ${card.id}: "${card.title}"`);
  await openCreateForm(page);
  await fillListing(page, card);

  // Form selesai -> Next -> langkah "List in more places" (pilih grup)
  const advanced = await goToGroupsStep(page);
  if (advanced && config.botGroupsEnabled) {
    try {
      await selectGroupsForCard(page, card);
    } catch (err) {
      console.warn(`[bot] Peringatan: pemilihan grup gagal (${err.message}). Lanjut tanpa grup.`);
    }
  } else if (!advanced) {
    if (config.botAutoPublish) throw new Error('Tombol Next tidak aktif: form belum lengkap.');
    console.warn('[bot] Peringatan: tombol Next belum aktif (form belum lengkap). Lengkapi manual di Chrome.');
  }

  if (config.botAutoPublish) {
    await publishListing(page);
    await markCard(sb, card.id, { status: 'diposting', posted_at: new Date().toISOString(), fail_reason: null });
    console.log('[bot] Terposting (mode otomatis).');
    return 'posted';
  }

  const answer = await askUserOutcome();
  if (answer === 'y') {
    await markCard(sb, card.id, { status: 'diposting', posted_at: new Date().toISOString(), fail_reason: null });
    console.log('[bot] Ditandai diposting.');
    return 'posted';
  }
  if (answer === 'q') return 'quit';
  await markCard(sb, card.id, { status: 'dilewati', posted_at: null });
  console.log('[bot] Kartu dilewati.');
  return 'skipped';
}

/**
 * Tunggu dengan hitung mundur. Enter = lewati sisa jeda, q + Enter = berhenti.
 * Mengembalikan 'timeout' | 'skip' | 'quit'.
 */
function waitWithSkip(totalMs) {
  return new Promise((resolve) => {
    const endAt = Date.now() + totalMs;
    let finished = false;
    const rl = readline.createInterface({ input: process.stdin });

    const finish = (reason) => {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      rl.close();
      process.stdout.write('\n');
      resolve(reason);
    };

    const render = () => {
      const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      const mm = String(Math.floor(left / 60)).padStart(2, '0');
      const ss = String(left % 60).padStart(2, '0');
      process.stdout.write(`\r[bot] Sisa jeda ${mm}:${ss}  (Enter = lewati jeda, q + Enter = berhenti)   `);
    };

    rl.on('line', (line) => finish(line.trim().toLowerCase() === 'q' ? 'quit' : 'skip'));
    const timer = setInterval(() => {
      if (Date.now() >= endAt) finish('timeout');
      else render();
    }, 1000);
    render();
  });
}

async function main() {
  const sb = getSupabase();
  console.log(
    `[bot] Mode: ${config.botAutoPublish ? 'OTOMATIS (klik Publikasikan sendiri)' : 'SEMI (kamu klik Publikasikan)'}` +
      ` | batas harian maks ${config.botMaxPerDay} | jeda ${config.botMinGapMin}-${config.botMaxGapMin} menit`
  );

  browser = await launchBotBrowser();
  browser.on('disconnected', () => {
    if (!stopping) {
      console.log('[bot] Jendela Chrome ditutup. Bot berhenti.');
      process.exit(0);
    }
  });
  const [existing] = await browser.pages();
  const page = existing ?? (await browser.newPage());

  await page.goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded' });
  await sleep(2500);
  if (!(await isFacebookLoggedIn(browser))) {
    console.error('[bot] Belum login Facebook. Jalankan login-facebook.bat dulu.');
    await shutdown(1);
  }

  let failures = 0;
  while (!stopping) {
    const settings = await loadSettings(sb);

    if (!isWithinActiveHours(settings)) {
      console.log(`[bot] Di luar jam aktif (${settings.active_from}-${settings.active_to}). Cek lagi 10 menit.`);
      await sleep(10 * 60 * 1000);
      continue;
    }

    const cap = Math.min(Number(settings.daily_cap) || config.botMaxPerDay, config.botMaxPerDay);
    const postedToday = await countPostedToday(sb);
    if (postedToday >= cap) {
      console.log(`[bot] Batas harian tercapai (${postedToday}/${cap}). Cek lagi 15 menit.`);
      await sleep(15 * 60 * 1000);
      continue;
    }

    const card = await nextCard(sb);
    if (!card) {
      console.log('[bot] Antrean kosong. Cek lagi 60 detik.');
      await sleep(60 * 1000);
      continue;
    }

    try {
      const outcome = await postOne(sb, page, card);
      if (outcome === 'quit') await shutdown(0);
      failures = 0;
      if (outcome === 'skipped') continue;
    } catch (err) {
      if (err instanceof AuthError) {
        console.error(`[bot] BERHENTI: ${err.message}`);
        await shutdown(2);
      }
      failures += 1;
      const shot = await saveDebugScreenshot(page, card.id);
      const reason = err?.message || 'Galat tidak diketahui.';
      await markCard(sb, card.id, { status: 'gagal', fail_reason: reason.slice(0, 500) });
      console.error(`[bot] Gagal (${failures}/${MAX_CONSECUTIVE_FAILURES}): ${reason}`);
      if (shot) console.error(`[bot] Tangkapan layar: ${shot}`);
      if (failures >= MAX_CONSECUTIVE_FAILURES) {
        console.error('[bot] Gagal berturut-turut. Bot berhenti supaya akun tidak dipakai berulang pada form yang bermasalah.');
        await shutdown(3);
      }
    }

    const gapMin = randBetween(config.botMinGapMin, config.botMaxGapMin);
    console.log(`[bot] Jeda ${gapMin} menit sebelum kartu berikutnya.`);
    const reason = await waitWithSkip(gapMin * 60 * 1000);
    if (reason === 'quit') await shutdown(0);
    if (reason === 'skip') console.log('[bot] Jeda dilewati.');
  }
}

main().catch(async (err) => {
  console.error('[bot] Galat fatal:', err?.message || err);
  await shutdown(1);
});
