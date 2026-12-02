import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR, config } from '../config.js';
import { randBetween, sleep } from './browser.js';
import { chooseGroups } from './groupPicker.js';
import { locationCandidates } from './location.js';
import { buildTags } from './tags.js';

export const CREATE_URL = 'https://www.facebook.com/marketplace/create/item';

// Teks label dalam Bahasa Indonesia dan Inggris (tampilan Facebook mengikuti bahasa akun).
const LABELS = {
  title: ['judul', 'title'],
  price: ['harga', 'price'],
  category: ['kategori', 'category'],
  condition: ['kondisi', 'condition'],
  description: ['deskripsi', 'description'],
  location: ['lokasi', 'location'],
  tags: ['tag produk', 'product tags'],
};
const BUTTONS = {
  next: ['berikutnya', 'next', 'lanjut'],
  publish: ['publikasikan', 'publish', 'terbitkan', 'posting'],
};

export class AuthError extends Error {}

/** Cari elemen berdasarkan teks label / aria-label. Mengembalikan ElementHandle atau null. */
async function findByLabel(page, texts, { wantInput }) {
  const handle = await page.evaluateHandle(
    (wanted, wantInputArg) => {
      const lower = wanted.map((t) => t.toLowerCase());
      const candidates = [
        ...document.querySelectorAll('label, [role="combobox"], [aria-label], input[placeholder], textarea[placeholder]'),
      ];
      for (const el of candidates) {
        const aria = (el.getAttribute('aria-label') || '').trim().toLowerCase();
        const text = (el.textContent || '').trim().toLowerCase();
        const ph = (el.getAttribute('placeholder') || '').trim().toLowerCase();
        const hit = lower.some(
          (w) => aria === w || aria.startsWith(`${w} `) || text === w || text.startsWith(w) || ph === w || ph.startsWith(w)
        );
        if (!hit) continue;
        if (wantInputArg) {
          const input = el.matches('input, textarea') ? el : el.querySelector('input, textarea');
          if (input) return input;
        } else {
          return el;
        }
      }
      return null;
    },
    texts,
    wantInput
  );
  const el = handle.asElement();
  if (!el) {
    await handle.dispose();
    return null;
  }
  return el;
}

async function humanType(page, text) {
  await page.keyboard.type(text, { delay: randBetween(15, 45) });
}

/** Kosongkan input/textarea sampai benar-benar kosong (dicek), bukan sekadar menekan Backspace sekali. */
async function clearField(page, el) {
  const read = async () => String((await el.evaluate((n) => n.value ?? n.textContent ?? '').catch(() => '')) ?? '');

  // 1) pilih semua (Ctrl+A) lalu hapus
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await sleep(250);
  let left = await read();

  // 2) cadangan: hapus karakter satu per satu dari ujung
  if (left.length) {
    await page.keyboard.press('End');
    for (let i = 0; i < Math.min(left.length + 3, 200); i += 1) await page.keyboard.press('Backspace');
    await sleep(250);
    left = await read();
  }

  // 3) cadangan terakhir: set nilai langsung dan beri tahu React lewat event input
  if (left.length) {
    await el.evaluate((n) => {
      const proto = n.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(n, '');
      n.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await sleep(250);
    left = await read();
  }

  if (left.length) throw new Error(`Kolom tidak bisa dikosongkan (masih berisi "${left.slice(0, 40)}").`);
}

export async function fillText(page, key, value) {
  const el = await findByLabel(page, LABELS[key], { wantInput: true });
  if (!el) throw new Error(`Kolom "${key}" tidak ditemukan di form Marketplace.`);
  await el.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await sleep(250);
  await el.click();
  await clearField(page, el);
  await humanType(page, String(value));
  await sleep(randBetween(400, 900));
}

export async function chooseOption(page, key, optionTexts) {
  const wanted = (Array.isArray(optionTexts) ? optionTexts : [optionTexts]).filter(Boolean);
  const combo = await findByLabel(page, LABELS[key], { wantInput: false });
  if (!combo) throw new Error(`Dropdown "${key}" tidak ditemukan di form Marketplace.`);

  // tutup dropdown lain yang mungkin masih terbuka, lalu buka dropdown ini
  await page.keyboard.press('Escape');
  await sleep(300);
  await combo.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await sleep(300);
  await combo.click();
  await sleep(randBetween(900, 1500));

  // Cari opsi lewat TEKS (bukan role), paling dekat dengan dropdown; tandai lalu klik dengan mouse sungguhan.
  const result = await page.evaluate(
    (comboEl, wantedList) => {
      const visible = (el) => el.getClientRects().length > 0;
      const textOf = (el) => (el.textContent || '').trim();
      const cr = comboEl.getBoundingClientRect();
      const pool = [...document.querySelectorAll('body *')].filter(
        (el) =>
          visible(el) &&
          !comboEl.contains(el) &&
          !el.contains(comboEl) &&
          el.children.length <= 1 &&
          textOf(el).length > 0 &&
          textOf(el).length < 60
      );
      const dist = (el) => Math.abs(el.getBoundingClientRect().top - cr.bottom);
      for (const mode of ['exact', 'prefix']) {
        for (const w of wantedList) {
          const lw = w.toLowerCase();
          const hits = pool.filter((el) => {
            const t = textOf(el).toLowerCase();
            return mode === 'exact' ? t === lw : t.startsWith(lw);
          });
          if (hits.length) {
            hits.sort((a, b) => dist(a) - dist(b));
            hits[0].setAttribute('data-bot-pick', '1');
            return { ok: true, texts: [] };
          }
        }
      }
      const texts = [
        ...new Set(
          pool
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return r.top >= cr.bottom - 10 && r.top < cr.bottom + 700;
            })
            .map(textOf)
        ),
      ].slice(0, 30);
      return { ok: false, texts };
    },
    combo,
    wanted
  );

  if (!result.ok) {
    await page.keyboard.press('Escape');
    const seen = result.texts.length ? result.texts.join(' | ') : '(tidak ada teks terdeteksi di bawah dropdown)';
    throw new Error(
      `Pilihan "${wanted.join('" / "')}" untuk "${key}" tidak ditemukan. Teks yang tampil di bawah dropdown: ${seen}. ` +
        `Sesuaikan BOT_${key.toUpperCase()} di .env.`
    );
  }

  await page.click('[data-bot-pick="1"]');
  await page.evaluate(() => document.querySelector('[data-bot-pick]')?.removeAttribute('data-bot-pick')).catch(() => {});
  await sleep(randBetween(700, 1200));

  // Verifikasi: nilai dropdown harus berubah. Hanya peringatan (form tetap bisa diperiksa manual).
  const after = await findByLabel(page, LABELS[key], { wantInput: false });
  const shown = after
    ? await after.evaluate(
        (el) => `${el.textContent || ''} ${[...el.querySelectorAll('input')].map((i) => i.value).join(' ')}`
      )
    : '';
  if (!wanted.some((w) => shown.toLowerCase().includes(w.toLowerCase()))) {
    console.warn(`[bot] Peringatan: nilai "${key}" belum terlihat terpilih. Periksa form di Chrome.`);
  }
}

/** Samakan kolom Location dengan area kartu (bukan lokasi bawaan akun). */
export async function setLocation(page, card) {
  const candidates = locationCandidates(card, config.botLocation);
  if (!candidates.length) return; // tidak ada area: pakai lokasi akun

  const readShown = async () => {
    const el = await findByLabel(page, LABELS.location, { wantInput: true });
    return el ? String(await el.evaluate((n) => n.value || n.textContent || '')) : '';
  };

  let shown = '';
  for (const candidate of candidates) {
    await fillText(page, 'location', candidate);
    await sleep(randBetween(1600, 2400)); // tunggu saran lokasi muncul
    await page.keyboard.press('ArrowDown');
    await sleep(300);
    await page.keyboard.press('Enter');
    await sleep(randBetween(800, 1400));
    shown = await readShown();
    if (shown.toLowerCase().includes(candidate.toLowerCase())) {
      console.log(`[bot] Lokasi diisi: ${shown}`);
      return;
    }
  }

  const message = `Lokasi tidak cocok dengan area "${card.areas?.name ?? ''}" (tampil: "${shown}"). Coba isi BOT_LOCATION.`;
  if (config.botAutoPublish) throw new Error(message); // jangan posting dengan lokasi salah
  console.warn(`[bot] Peringatan: ${message} Periksa kolom Location di Chrome sebelum Publikasikan.`);
}

/** Isi Product tags: ketik satu tag lalu Enter. Tag bersifat opsional, jadi kegagalan hanya jadi peringatan. */
export async function fillTags(page, tags) {
  if (!tags.length) return;
  let el = await findByLabel(page, LABELS.tags, { wantInput: true });
  if (!el) {
    await expandMoreDetails(page);
    el = await findByLabel(page, LABELS.tags, { wantInput: true });
  }
  if (!el) throw new Error('Kolom Product tags tidak ditemukan.');
  await el.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await sleep(250);
  await el.click();
  for (const tag of tags) {
    await humanType(page, tag);
    await page.keyboard.press('Enter');
    await sleep(randBetween(300, 700));
  }
  console.log(`[bot] Tag diisi: ${tags.join(', ')}`);
}

/** Buka bagian "More details" / "Detail lainnya" bila masih terlipat. */
export async function expandMoreDetails(page) {
  await page.evaluate(() => {
    const keys = ['more details', 'detail lainnya', 'detail tambahan', 'selengkapnya'];
    const els = [...document.querySelectorAll('[aria-expanded], [role="button"]')];
    const el = els.find((e) => {
      const t = (e.textContent || '').trim().toLowerCase();
      return t.length < 40 && keys.some((k) => t.startsWith(k)) && e.getAttribute('aria-expanded') !== 'true';
    });
    if (el) el.click();
  });
  await sleep(randBetween(800, 1400));
}

export async function clickButton(page, key) {
  const ok = await page.evaluate((wanted) => {
    const lower = wanted.map((t) => t.toLowerCase());
    const buttons = [...document.querySelectorAll('[role="button"], button')];
    const match = buttons.find((b) => {
      const t = (b.textContent || '').trim().toLowerCase();
      const disabled = b.getAttribute('aria-disabled') === 'true' || b.disabled;
      return !disabled && lower.includes(t);
    });
    if (!match) return false;
    match.click();
    return true;
  }, BUTTONS[key]);
  return ok;
}

function assertNotBlocked(page) {
  const url = page.url();
  if (/\/login|checkpoint|two_step_verification|recover/i.test(url)) {
    throw new AuthError(`Facebook meminta login/verifikasi (${url}). Jalankan login-facebook.bat lagi.`);
  }
}

export async function openCreateForm(page) {
  await page.goto(CREATE_URL, { waitUntil: 'domcontentloaded' });
  await sleep(randBetween(3500, 5500));
  assertNotBlocked(page);
}

export async function uploadPhoto(page, imageRelPath) {
  const abs = path.resolve(ROOT_DIR, String(imageRelPath).replace(/^\/+/, ''));
  if (!fs.existsSync(abs)) throw new Error(`File brosur tidak ada: ${abs}`);
  const input = await page.waitForSelector('input[type="file"][accept*="image"]', { timeout: 20000 });
  await input.uploadFile(abs);
  await sleep(randBetween(2500, 4000));
}

/** Isi semua kolom form dari satu kartu. Belum menekan tombol Publikasikan. */
export async function fillListing(page, card) {
  await uploadPhoto(page, card.image_path);
  await fillText(page, 'title', String(card.title ?? '').slice(0, 99));
  await fillText(page, 'price', Math.round(Number(card.packages?.price_monthly ?? 0)));
  if (config.botCategory.length) await chooseOption(page, 'category', config.botCategory);
  if (config.botCondition.length) await chooseOption(page, 'condition', config.botCondition);
  if (!(await findByLabel(page, LABELS.description, { wantInput: true }))) await expandMoreDetails(page);
  await fillText(page, 'description', String(card.description ?? ''));
  if (config.botTagsEnabled) {
    try {
      await fillTags(page, buildTags(card));
    } catch (err) {
      console.warn(`[bot] Peringatan: tag tidak terisi (${err.message}). Lanjut tanpa tag.`);
    }
  }
  await setLocation(page, card);
}

/** Klik Next di form utama menuju langkah "List in more places". Mengembalikan true bila tombol bisa diklik. */
export async function goToGroupsStep(page) {
  const advanced = await clickButton(page, 'next');
  if (advanced) {
    await sleep(randBetween(2500, 4000));
    assertNotBlocked(page);
  }
  return advanced;
}

// ---------- Pemilihan grup ----------

const GROUP_BOX_SELECTOR = '[role="checkbox"], input[type="checkbox"]';

/** Baca baris grup yang sedang terlihat: nama (baris pertama), jumlah anggota, status centang. */
async function readGroups(page) {
  return page.evaluate((boxSelector) => {
    const visible = (el) => el.getClientRects().length > 0;
    const MEMBERS = /(\d[\d.,]*)\s*(k|m|rb|ribu|jt|juta)?\s*(members|anggota)/i;
    const out = [];
    for (const box of [...document.querySelectorAll(boxSelector)].filter(visible)) {
      let row = box.parentElement;
      let found = null;
      for (let depth = 0; row && depth < 8; depth += 1, row = row.parentElement) {
        const t = row.innerText || '';
        const count = (t.match(/members|anggota/gi) || []).length;
        if (count > 1) break; // sudah naik ke wadah yang berisi banyak grup
        if (count === 1 && MEMBERS.test(t) && t.length < 400) {
          found = row;
          break;
        }
      }
      if (!found) continue;
      const lines = found.innerText.split('\n').map((x) => x.trim()).filter(Boolean);
      const memLine = lines.find((l) => MEMBERS.test(l)) || '';
      const m = memLine.match(MEMBERS);
      const name = lines[0] && !MEMBERS.test(lines[0]) ? lines[0] : '';
      if (!m || !name) continue;
      const suffix = (m[2] || '').toLowerCase();
      const members = suffix
        ? Math.round(parseFloat(m[1].replace(',', '.')) * (['k', 'rb', 'ribu'].includes(suffix) ? 1e3 : 1e6))
        : parseInt(m[1].replace(/[.,]/g, ''), 10);
      const checked = box.getAttribute('aria-checked') === 'true' || box.checked === true;
      out.push({ name, members: Number.isFinite(members) ? members : 0, checked });
    }
    return out;
  }, GROUP_BOX_SELECTOR);
}

/** Scroll daftar grup ke bawah (atau ke atas bila toTop). Mengembalikan true bila posisi berubah. */
async function scrollGroupList(page, { toTop = false } = {}) {
  return page.evaluate(
    (boxSelector, top) => {
      const box = [...document.querySelectorAll(boxSelector)].find((el) => el.getClientRects().length > 0);
      if (!box) return false;
      let el = box.parentElement;
      while (el) {
        const st = getComputedStyle(el);
        if (/(auto|scroll)/.test(st.overflowY) && el.scrollHeight > el.clientHeight + 5) break;
        el = el.parentElement;
      }
      const target = el || document.scrollingElement;
      const before = target.scrollTop;
      if (top) target.scrollTo(0, 0);
      else target.scrollBy(0, Math.max(300, target.clientHeight * 0.8));
      return target.scrollTop !== before;
    },
    GROUP_BOX_SELECTOR,
    toTop
  );
}

/** Scroll sambil mengumpulkan semua grup (maks 60), karena daftar dimuat bertahap. */
async function loadAllGroups(page) {
  const byName = new Map();
  let idleRounds = 0;
  for (let round = 0; round < 10 && byName.size < 60; round += 1) {
    const before = byName.size;
    for (const g of await readGroups(page)) if (!byName.has(g.name)) byName.set(g.name, g);
    idleRounds = byName.size === before ? idleRounds + 1 : 0;
    const moved = await scrollGroupList(page);
    await sleep(randBetween(900, 1500));
    if (!moved || idleRounds >= 2) break;
  }
  return [...byName.values()];
}

/** Tandai checkbox milik grup bernama `name` (scroll sampai ketemu). */
async function tagGroupBox(page, name) {
  const tryTag = () =>
    page.evaluate(
      (boxSelector, wantedName) => {
        const visibleBoxes = [...document.querySelectorAll(boxSelector)].filter((el) => el.getClientRects().length > 0);
        for (const box of visibleBoxes) {
          let row = box.parentElement;
          for (let depth = 0; row && depth < 8; depth += 1, row = row.parentElement) {
            const t = row.innerText || '';
            if ((t.match(/members|anggota/gi) || []).length > 1) break;
            const first = t.split('\n').map((x) => x.trim()).filter(Boolean)[0];
            if (first === wantedName) {
              box.scrollIntoView({ block: 'center' });
              box.setAttribute('data-bot-group', '1');
              return true;
            }
          }
        }
        return false;
      },
      GROUP_BOX_SELECTOR,
      name
    );

  if (await tryTag()) return true;
  await scrollGroupList(page, { toTop: true });
  await sleep(600);
  for (let i = 0; i < 10; i += 1) {
    if (await tryTag()) return true;
    if (!(await scrollGroupList(page))) break;
    await sleep(800);
  }
  return false;
}

async function checkGroup(page, name) {
  if (!(await tagGroupBox(page, name))) return false;
  await sleep(400);
  await page.click('[data-bot-group="1"]');
  await sleep(randBetween(500, 900));
  const checked = await page.evaluate(() => {
    const el = document.querySelector('[data-bot-group="1"]');
    const ok = !!el && (el.getAttribute('aria-checked') === 'true' || el.checked === true);
    el?.removeAttribute('data-bot-group');
    return ok;
  });
  return checked;
}

/**
 * Di langkah "List in more places": baca grup, minta AI memilih yang relevan dan besar, lalu centang.
 * Tidak fatal: bila gagal, kartu tetap bisa diposting tanpa grup.
 */
export async function selectGroupsForCard(page, card) {
  const groups = await loadAllGroups(page);
  if (!groups.length) {
    console.warn('[bot] Daftar grup tidak terbaca (mungkin tidak ada langkah grup). Lanjut tanpa grup.');
    return [];
  }
  console.log(`[bot] ${groups.length} grup terbaca:`);
  for (const g of groups) console.log(`       - ${g.name} (${g.members.toLocaleString('id-ID')} anggota)${g.checked ? ' [sudah dicentang]' : ''}`);

  const { selected, source, reason } = await chooseGroups(card, groups);
  if (!selected.length) {
    console.log(`[bot] Tidak ada grup yang dipilih. ${reason}`);
    return [];
  }
  console.log(`[bot] Pilihan (${source}): ${selected.map((g) => g.name).join(' | ')}`);
  if (reason) console.log(`[bot] Alasan: ${reason}`);

  const done = [];
  for (const g of selected) {
    if (await checkGroup(page, g.name)) done.push(g.name);
    else console.warn(`[bot] Peringatan: grup "${g.name}" gagal dicentang.`);
  }
  console.log(`[bot] Grup tercentang: ${done.length}/${selected.length}`);
  return done;
}

/** Mode otomatis: klik Publikasikan (bila belum ada, coba Next dulu) lalu pastikan keluar dari halaman create. */
export async function publishListing(page) {
  let clicked = await clickButton(page, 'publish');
  if (!clicked && (await clickButton(page, 'next'))) {
    await sleep(randBetween(2000, 3500));
    clicked = await clickButton(page, 'publish');
  }
  if (!clicked) throw new Error('Tombol Publikasikan tidak ditemukan atau belum aktif (form belum lengkap).');
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    await sleep(1000);
    assertNotBlocked(page);
    if (!page.url().includes('/marketplace/create')) return;
  }
  throw new Error('Halaman tidak berpindah setelah klik Publikasikan; listing mungkin belum terbit.');
}

export async function saveDebugScreenshot(page, cardId) {
  try {
    const dir = path.join(ROOT_DIR, 'output', 'bot-debug');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `gagal-${cardId}-${Date.now()}.png`);
    await page.screenshot({ path: file, fullPage: true });
    return file;
  } catch {
    return null;
  }
}
