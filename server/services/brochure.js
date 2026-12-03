import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import puppeteer from 'puppeteer';
import { ROOT_DIR } from '../config.js';
import { supabase } from '../db.js';

export const TEMPLATES_DIR = path.join(ROOT_DIR, 'templates', 'brochure');
export const OUTPUT_DIR = path.join(ROOT_DIR, 'output');
export const HERO_ART_PATH = path.join(TEMPLATES_DIR, 'assets', 'bali-tropis-hero.jpg');
export const HEROES_DIR = path.join(TEMPLATES_DIR, 'assets', 'heroes');
export const BROCHURE_MODE_FILE = path.join(OUTPUT_DIR, 'brochure-mode.json');
export const BROCHURE_BUCKET = 'brosur';
export const LAYOUT_IDS = [
  'layout-1',
  'layout-2',
  'layout-3',
  'layout-4',
  'layout-5',
  'layout-6',
];
export const TABLE_LAYOUT_ID = 'layout-iconnet-table';
export const ALL_LAYOUT_IDS = [...LAYOUT_IDS, TABLE_LAYOUT_ID];
export const BROCHURE_MODES = ['single', 'table', 'mixed'];

const RECENT_MEMORY_LIMIT = 5;
const recentSampleCombos = [];

let cachedPalettes = null;
let cachedHeroDataUri = null;
const cachedLayouts = new Map();
let browserPromise = null;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatRupiah(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '';
  return `Rp ${num.toLocaleString('id-ID')}`;
}

export async function loadPalettes() {
  if (cachedPalettes) return cachedPalettes;
  const raw = await fs.readFile(path.join(TEMPLATES_DIR, 'palettes.json'), 'utf8');
  cachedPalettes = JSON.parse(raw);
  return cachedPalettes;
}

export async function loadLayoutTemplate(layoutId) {
  if (!ALL_LAYOUT_IDS.includes(layoutId)) {
    throw new Error(`Layout brosur tidak dikenal: ${layoutId}`);
  }
  if (cachedLayouts.has(layoutId)) return cachedLayouts.get(layoutId);
  const html = await fs.readFile(path.join(TEMPLATES_DIR, `${layoutId}.html`), 'utf8');
  cachedLayouts.set(layoutId, html);
  return html;
}

const cachedHeroUris = new Map();
let heroRotationIndex = 0;

/** Hapus semua cache hero — dipanggil setelah hero baru ditambah/dihapus */
export function clearHeroCache() {
  cachedHeroUris.clear();
  heroRotationIndex = 0;
  console.log('[brochure] Hero cache dibersihkan.');
}

export async function loadHeroImageDataUri(heroKey = null) {
  try {
    let files = [];
    try {
      const dirEntries = await fs.readdir(HEROES_DIR);
      files = dirEntries
        .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
        .map((f) => path.join(HEROES_DIR, f));
    } catch {}

    if (files.length === 0) {
      files = [HERO_ART_PATH];
    }

    let targetPath;
    if (heroKey && typeof heroKey === 'string') {
      targetPath = files.find((f) => path.basename(f).includes(heroKey)) || files[0];
    } else {
      // Rotasi bergiliran setiap render
      targetPath = files[heroRotationIndex % files.length];
      heroRotationIndex++;
    }

    if (cachedHeroUris.has(targetPath)) {
      return cachedHeroUris.get(targetPath);
    }

    const buf = await fs.readFile(targetPath);
    const lowerPath = targetPath.toLowerCase();
    const mime = lowerPath.endsWith('.png') ? 'image/png' : lowerPath.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
    const uri = `data:${mime};base64,${buf.toString('base64')}`;
    cachedHeroUris.set(targetPath, uri);
    return uri;
  } catch (err) {
    console.warn('[brochure] Gagal memuat hero image:', err.message);
    if (cachedHeroDataUri !== null) return cachedHeroDataUri;
    try {
      const buf = await fs.readFile(HERO_ART_PATH);
      cachedHeroDataUri = `data:image/jpeg;base64,${buf.toString('base64')}`;
      return cachedHeroDataUri;
    } catch {
      return '';
    }
  }
}

export async function getBrochureMode() {
  try {
    const raw = await fs.readFile(BROCHURE_MODE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (BROCHURE_MODES.includes(parsed?.mode)) return parsed.mode;
  } catch {}
  return 'table';
}

export async function setBrochureMode(mode) {
  if (!BROCHURE_MODES.includes(mode)) {
    throw new Error(`Mode brosur tidak dikenal: ${mode}`);
  }
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  await fs.writeFile(BROCHURE_MODE_FILE, JSON.stringify({ mode }), 'utf8');
  return mode;
}

export function extractBundlingPrice(pkg) {
  const match = String(pkg?.notes ?? '').match(/bundling[^:]*:\s*(rp\s*[\d.]+)/i);
  if (match) return match[1].replace(/\s+/g, ' ');
  if (Number.isFinite(Number(pkg?.price_monthly))) {
    return formatRupiah(Number(pkg.price_monthly) * 3);
  }
  return '-';
}

function formatNumericRupiah(amountStr) {
  return String(amountStr ?? '').replace(/^rp\s*/i, '').trim();
}

function speedometerSvg(needleDeg) {
  return `<svg viewBox="0 0 48 28" fill="none"><path d="M8 24a16 16 0 0 1 32 0" stroke="rgba(255,255,255,0.35)" stroke-width="4" stroke-linecap="round"/><path d="M8 24a16 16 0 0 1 24 -13.8" stroke="#facc15" stroke-width="4" stroke-linecap="round"/><g transform="rotate(${needleDeg} 24 24)"><line x1="24" y1="24" x2="24" y2="10" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round"/></g><circle cx="24" cy="24" r="2.8" fill="#ffffff"/></svg>`;
}

function buildTableTileLists(packages = []) {
  const bySpeed = new Map();
  const sorted = [...packages].sort((a, b) => (a.speed_mbps ?? 0) - (b.speed_mbps ?? 0));
  for (const pkg of sorted) {
    if (!bySpeed.has(pkg.speed_mbps)) {
      bySpeed.set(pkg.speed_mbps, pkg);
    }
  }
  const tiers = Array.from(bySpeed.values()).slice(0, 5);
  const needleAngles = [-55, -28, 0, 28, 55];

  const bundlingTiles = tiers
    .map((pkg, idx) => {
      const speed = `${pkg.speed_mbps} Mbps`;
      const bundlingNum = formatNumericRupiah(extractBundlingPrice(pkg));
      const angle = needleAngles[idx] ?? 0;
      return `<div class="tile"><div class="tile-top">${speedometerSvg(angle)}<span class="tile-speed">${escapeHtml(speed)}</span></div><div class="tile-bottom"><span class="rp-sm">Rp</span><span class="amt-lg">${escapeHtml(bundlingNum)}</span></div></div>`;
    })
    .join('\n');

  const monthlyTiles = tiers
    .map((pkg, idx) => {
      const speed = `${pkg.speed_mbps} Mbps`;
      const monthlyNum = formatNumericRupiah(formatRupiah(pkg.price_monthly));
      const angle = needleAngles[idx] ?? 0;
      return `<div class="tile"><div class="tile-top">${speedometerSvg(angle)}<span class="tile-speed">${escapeHtml(speed)}</span></div><div class="tile-bottom"><span class="rp-sm">Rp</span><span class="amt-lg">${escapeHtml(monthlyNum)}</span></div></div>`;
    })
    .join('\n');

  return { bundlingTiles, monthlyTiles };
}

function buildPaletteCssVars(palette) {
  return [
    `--bg: ${palette.bg};`,
    `--surface: ${palette.surface};`,
    `--text: ${palette.text};`,
    `--muted: ${palette.muted};`,
    `--accent: ${palette.accent};`,
    `--accent-soft: ${palette.accentSoft};`,
    `--accent-text: ${palette.accentText};`,
    `--border: ${palette.border};`,
    `--promo-bg: ${palette.promoBg};`,
    `--promo-text: ${palette.promoText};`,
  ].join(' ');
}

function recordRecentCombo(layout, palette) {
  recentSampleCombos.unshift({ layout, palette });
  if (recentSampleCombos.length > RECENT_MEMORY_LIMIT) {
    recentSampleCombos.length = RECENT_MEMORY_LIMIT;
  }
}

async function getRecentCombosFromDb() {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('cards')
    .select('layout, palette')
    .not('layout', 'is', null)
    .not('palette', 'is', null)
    .order('created_at', { ascending: false })
    .limit(RECENT_MEMORY_LIMIT);

  if (error) {
    console.warn('[brochure] Gagal membaca riwayat layout/palet kartu:', error.message);
    return [];
  }
  return data ?? [];
}

export async function chooseStyle({ mode = 'single', preferredLayout, preferredPalette } = {}) {
  const palettes = await loadPalettes();
  const dbRecent = await getRecentCombosFromDb();
  const recent = [...recentSampleCombos, ...dbRecent].slice(0, RECENT_MEMORY_LIMIT);

  const exactMatches = new Set(recent.map((r) => `${r.layout}|${r.palette}`));
  const latest = recent[0] ?? null;

  const allowedLayouts =
    preferredLayout && ALL_LAYOUT_IDS.includes(preferredLayout)
      ? [preferredLayout]
      : mode === 'table'
        ? [TABLE_LAYOUT_ID]
        : mode === 'mixed'
          ? ALL_LAYOUT_IDS
          : LAYOUT_IDS;

  const layoutCounts = new Map(ALL_LAYOUT_IDS.map((id) => [id, 0]));
  const paletteCounts = new Map(palettes.map((p) => [p.id, 0]));
  for (const item of recent) {
    if (layoutCounts.has(item.layout)) {
      layoutCounts.set(item.layout, layoutCounts.get(item.layout) + 1);
    }
    if (paletteCounts.has(item.palette)) {
      paletteCounts.set(item.palette, paletteCounts.get(item.palette) + 1);
    }
  }

  if (preferredLayout && preferredPalette) {
    const foundPalette = palettes.find((p) => p.id === preferredPalette);
    if (ALL_LAYOUT_IDS.includes(preferredLayout) && foundPalette) {
      recordRecentCombo(preferredLayout, foundPalette.id);
      return { layout: preferredLayout, palette: foundPalette };
    }
  }

  const candidates = [];
  for (const layout of allowedLayouts) {
    for (const palette of palettes) {
      if (preferredPalette && palette.id !== preferredPalette) continue;
      const key = `${layout}|${palette.id}`;
      if (exactMatches.has(key)) continue;

      const sameLayoutAsLast = latest && latest.layout === layout ? 10 : 0;
      const samePaletteAsLast = latest && latest.palette === palette.id ? 10 : 0;
      const freqPenalty =
        (layoutCounts.get(layout) ?? 0) * 2 + (paletteCounts.get(palette.id) ?? 0) * 2;
      candidates.push({
        layout,
        palette,
        score: sameLayoutAsLast + samePaletteAsLast + freqPenalty,
      });
    }
  }

  let chosen;
  if (candidates.length > 0) {
    const minScore = Math.min(...candidates.map((c) => c.score));
    const best = candidates.filter((c) => c.score === minScore);
    chosen = best[Math.floor(Math.random() * best.length)];
  } else {
    chosen = {
      layout: allowedLayouts[Math.floor(Math.random() * allowedLayouts.length)],
      palette: palettes[Math.floor(Math.random() * palettes.length)],
    };
  }

  recordRecentCombo(chosen.layout, chosen.palette.id);
  return { layout: chosen.layout, palette: chosen.palette };
}

export function formatWhatsappText(settings) {
  if (settings?.whatsapp) return `WA ${settings.whatsapp}`;
  return settings?.seller_name || '';
}

export function buildFactualCopy({ pkg, area, promo, settings }) {
  const targetLabel = pkg.target === 'kos' ? 'Kos & Kontrakan' : 'Rumah';
  const priceText = formatRupiah(pkg.price_monthly);
  const speedText = `${pkg.speed_mbps} Mbps`;

  const installPart =
    pkg.install_fee === 0
      ? ' · Gratis instalasi'
      : pkg.install_fee !== null && pkg.install_fee !== undefined
        ? ` · Pasang ${formatRupiah(pkg.install_fee)}`
        : '';

  const bullets = [
    `Paket ${pkg.name} (${speedText}) untuk ${targetLabel.toLowerCase()}`,
    `Tarif ${priceText}/bulan${installPart}`,
  ];

  if (pkg.notes) {
    bullets.push(pkg.notes);
  } else if (area.notes) {
    bullets.push(`Area: ${area.notes}`);
  } else {
    bullets.push(`Tersedia di ${area.name}`);
  }

  return {
    headline: `WiFi ${speedText} untuk ${targetLabel}`,
    subheadline: `${pkg.name} · Tersedia di ${area.name}`,
    packageName: pkg.name,
    speedText,
    priceText,
    areaText: `Area: ${area.name}`,
    promoText: promo?.text ?? '',
    whatsappText: formatWhatsappText(settings),
    bullets: bullets.slice(0, 3),
  };
}

function applyTemplatePlaceholders(templateHtml, palette, fields) {
  const bulletsHtml = (fields.bullets ?? [])
    .filter((b) => String(b ?? '').trim().length > 0)
    .slice(0, 4)
    .map(
      (b) =>
        `<li data-fit="secondary" data-min-font="28" data-max-lines="3">${escapeHtml(b)}</li>`
    )
    .join('\n');

  const replacements = {
    '{{paletteVars}}': buildPaletteCssVars(palette),
    '{{heroImage}}': fields.heroImage ?? '',
    '{{bundlingTiles}}': fields.bundlingTiles ?? '',
    '{{monthlyTiles}}': fields.monthlyTiles ?? '',
    '{{headline}}': escapeHtml(fields.headline),
    '{{subheadline}}': escapeHtml(fields.subheadline),
    '{{package}}': escapeHtml(fields.packageName),
    '{{speed}}': escapeHtml(fields.speedText),
    '{{price}}': escapeHtml(fields.priceText),
    '{{bullets}}': bulletsHtml,
    '{{area}}': escapeHtml(fields.areaText),
    '{{promo}}': escapeHtml(fields.promoText),
    '{{whatsapp}}': escapeHtml(fields.whatsappText),
  };

  let html = templateHtml;
  for (const [token, val] of Object.entries(replacements)) {
    html = html.replaceAll(token, val);
  }
  return html;
}

function fitBrochureTextInDom() {
  const CANVAS_SIZE = 1080;

  document.querySelectorAll('[data-hero-wrap]').forEach((wrap) => {
    const img = wrap.querySelector('img');
    if (!img || !img.getAttribute('src')) {
      wrap.classList.add('is-empty');
    }
  });

  document.querySelectorAll('[data-optional]').forEach((el) => {
    if (!el.textContent.trim()) {
      el.classList.add('is-empty');
    }
  });

  document.querySelectorAll('[data-optional-wrap]').forEach((wrap) => {
    const child = wrap.querySelector('[data-optional]');
    if (child && child.classList.contains('is-empty')) {
      wrap.classList.add('is-empty');
    }
  });

  document.querySelectorAll('[data-bullets]').forEach((list) => {
    if (!list.querySelector('li')) {
      list.classList.add('is-empty');
    }
  });

  const container = document.querySelector('[data-fit-container]') || document.body;
  const fitEls = Array.from(document.querySelectorAll('[data-fit]')).filter(
    (el) => !el.classList.contains('is-empty')
  );

  function countLines(el, style) {
    const fontSize = parseFloat(style.fontSize) || 28;
    const lh = parseFloat(style.lineHeight);
    const effectiveLh = Number.isFinite(lh) ? lh : fontSize * 1.25;
    const padY =
      (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
    const contentHeight = Math.max(0, el.scrollHeight - padY);
    return Math.round(contentHeight / effectiveLh);
  }

  function needsShrink(el) {
    const style = getComputedStyle(el);
    const maxLines = Number(el.dataset.maxLines || '3');
    const lines = countLines(el, style);
    const overflowsWidth = el.scrollWidth > el.clientWidth + 2;
    const overflowsContainer =
      container.scrollHeight > CANVAS_SIZE || container.scrollWidth > CANVAS_SIZE;
    return overflowsWidth || lines > maxLines || overflowsContainer;
  }

  let adjusted = 0;
  let truncated = 0;
  let minPrimaryFont = 999;
  let minSecondaryFont = 999;

  for (const el of fitEls) {
    const minFont = Number(el.dataset.minFont || (el.dataset.fit === 'primary' ? 56 : 28));
    let current = parseFloat(getComputedStyle(el).fontSize) || minFont;

    while (current > minFont && needsShrink(el)) {
      current = Math.max(minFont, current - 2);
      el.style.fontSize = `${current}px`;
      adjusted += 1;
    }

    if (el.dataset.fit === 'primary') {
      minPrimaryFont = Math.min(minPrimaryFont, current);
    } else {
      minSecondaryFont = Math.min(minSecondaryFont, current);
    }
  }

  function trimWithEllipsis(el, maxLines) {
    const original = el.textContent.trim();
    if (!original) return false;
    const words = original.split(/\s+/);
    while (words.length > 1) {
      words.pop();
      el.textContent = `${words.join(' ')}...`;
      const s = getComputedStyle(el);
      if (el.scrollWidth <= el.clientWidth + 2 && countLines(el, s) <= maxLines) {
        return true;
      }
    }
    return false;
  }

  for (const el of fitEls) {
    const maxLines = Number(el.dataset.maxLines || '3');
    const style = getComputedStyle(el);
    const lines = countLines(el, style);
    const stillOver =
      el.scrollWidth > el.clientWidth + 2 ||
      lines > maxLines ||
      container.scrollHeight > CANVAS_SIZE;

    if (stillOver) {
      if (!trimWithEllipsis(el, maxLines)) {
        el.style.overflow = 'hidden';
        el.style.textOverflow = 'ellipsis';
        if (maxLines === 1) el.style.whiteSpace = 'nowrap';
      }
      truncated += 1;
    }
  }

  // Last resort if container still overflows vertically due to many items
  if (container.scrollHeight > CANVAS_SIZE) {
    const bullets = Array.from(document.querySelectorAll('[data-bullets] li')).reverse();
    for (const li of bullets) {
      if (container.scrollHeight <= CANVAS_SIZE) break;
      trimWithEllipsis(li, 1);
      truncated += 1;
    }
  }

  return {
    adjusted,
    truncated,
    scrollWidth: container.scrollWidth,
    scrollHeight: container.scrollHeight,
    minPrimaryFont: minPrimaryFont === 999 ? null : minPrimaryFont,
    minSecondaryFont: minSecondaryFont === 999 ? null : minSecondaryFont,
  };
}

async function getBrowser() {
  if (!browserPromise) {
    browserPromise = puppeteer
      .launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
      })
      .then((browser) => {
        browser.on('disconnected', () => {
          browserPromise = null;
        });
        return browser;
      })
      .catch((err) => {
        browserPromise = null;
        throw err;
      });
  }
  return browserPromise;
}

export async function closeBrochureBrowser() {
  if (!browserPromise) return;
  try {
    const browser = await browserPromise;
    await browser.close();
  } catch (err) {
    console.warn('[brochure] Gagal menutup Puppeteer:', err.message);
  } finally {
    browserPromise = null;
  }
}

export async function renderBrochure(options = {}) {
  const {
    pkg,
    area,
    promo,
    settings,
    copy,
    allPackages,
    mode,
    preferredLayout,
    preferredPalette,
    folder = 'cards',
    filePrefix = 'brosur',
    uploadToStorage = true,
  } = options;

  const activeMode = mode && BROCHURE_MODES.includes(mode) ? mode : await getBrochureMode();
  const { layout, palette } = await chooseStyle({
    mode: activeMode,
    preferredLayout,
    preferredPalette,
  });
  const heroImage = await loadHeroImageDataUri();

  let tileLists = { bundlingTiles: '', monthlyTiles: '' };
  let tableOverrides = null;
  if (layout === TABLE_LAYOUT_ID) {
    let packagesList = Array.isArray(allPackages) ? allPackages : [];
    if (packagesList.length === 0 && supabase) {
      const { data } = await supabase
        .from('packages')
        .select('*')
        .eq('active', true)
        .order('speed_mbps', { ascending: true });
      packagesList = data ?? [];
    }
    if (packagesList.length === 0 && pkg) {
      packagesList = [pkg];
    }
    tileLists = buildTableTileLists(packagesList);
    tableOverrides = {
      headline: 'EXTRA NO DEBAT',
      subheadline: 'PROMO PAKET BUNDLING 3 BULAN',
      areaText: 'KHUSUS AREA BALI!',
      promoText: 'Selama 12 bulan · Harga sudah termasuk PPN',
      whatsappText: settings?.whatsapp || settings?.seller_name || '',
    };
  }

  const baseFields = pkg && area ? buildFactualCopy({ pkg, area, promo, settings }) : {};
  const fields = {
    heroImage,
    bundlingTiles: tileLists.bundlingTiles,
    monthlyTiles: tileLists.monthlyTiles,
    headline: tableOverrides?.headline ?? copy?.headline ?? baseFields.headline ?? '',
    subheadline: tableOverrides?.subheadline ?? copy?.subheadline ?? baseFields.subheadline ?? '',
    packageName: copy?.packageName ?? baseFields.packageName ?? '',
    speedText: copy?.speedText ?? baseFields.speedText ?? '',
    priceText: copy?.priceText ?? baseFields.priceText ?? '',
    areaText: tableOverrides?.areaText ?? copy?.areaText ?? baseFields.areaText ?? '',
    promoText: tableOverrides?.promoText ?? copy?.promoText ?? baseFields.promoText ?? '',
    whatsappText: tableOverrides?.whatsappText ?? copy?.whatsappText ?? baseFields.whatsappText ?? '',
    bullets: copy?.bullets ?? baseFields.bullets ?? [],
  };

  const templateHtml = await loadLayoutTemplate(layout);
  const renderedHtml = applyTemplatePlaceholders(templateHtml, palette, fields);

  const browser = await getBrowser();
  const page = await browser.newPage();

  let pngBuffer;
  let metrics;

  try {
    await page.setViewport({ width: 1080, height: 1080, deviceScaleFactor: 1 });
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const reqUrl = req.url();
      if (
        reqUrl === 'about:blank' ||
        reqUrl.startsWith('data:') ||
        reqUrl.startsWith('file:')
      ) {
        req.continue();
      } else {
        console.warn(`[brochure] Request eksternal diblokir (RULES A6): ${reqUrl}`);
        req.abort();
      }
    });

    await page.setContent(renderedHtml, { waitUntil: 'load', timeout: 15000 });
    metrics = await page.evaluate(fitBrochureTextInDom);
    pngBuffer = await page.screenshot({
      type: 'png',
      clip: { x: 0, y: 0, width: 1080, height: 1080 },
    });
  } finally {
    await page.close().catch(() => {});
  }

  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const uniqueId = crypto.randomBytes(4).toString('hex');
  const fileName = `${filePrefix}-${Date.now()}-${uniqueId}.png`;
  const absPath = path.join(OUTPUT_DIR, fileName);
  await fs.writeFile(absPath, pngBuffer);

  const localPath = `output/${fileName}`;
  const previewUrl = `/output/${fileName}`;
  const storagePath = `${folder}/${fileName}`;
  let publicUrl = null;

  if (uploadToStorage && supabase) {
    const { error: uploadError } = await supabase.storage
      .from(BROCHURE_BUCKET)
      .upload(storagePath, pngBuffer, {
        contentType: 'image/png',
        upsert: true,
      });

    if (uploadError) {
      throw new Error(`Gagal mengunggah brosur ke Supabase Storage: ${uploadError.message}`);
    }

    const { data: pub } = supabase.storage.from(BROCHURE_BUCKET).getPublicUrl(storagePath);
    publicUrl = pub?.publicUrl ?? null;
  }

  console.log(
    `[brochure] Render selesai: ${fileName} (${layout}, ${palette.id}, overflow=${metrics.scrollHeight}x${metrics.scrollWidth})`
  );

  return {
    layout,
    palette: palette.id,
    paletteName: palette.name,
    fileName,
    localPath,
    previewUrl,
    storagePath: uploadToStorage ? storagePath : null,
    publicUrl,
    metrics,
  };
}
