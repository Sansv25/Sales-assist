import { getSupabase, supabase } from './db.js';
import { emitEvent } from './events.js';
import { formatWhatsappText, renderBrochure } from './services/brochure.js';
import { generateListing } from './services/llm.js';
import { checkDescriptionSimilarity } from './services/similarity.js';
import { isUniqKeyActive, pickNextUniqueCombination } from './services/uniqueness.js';

const POLL_MS = 5_000;
const SIMILARITY_THRESHOLD = 0.6;

let timerHandle = null;
let isTicking = false;
let lastAttemptAt = 0;
let lastStatus = {
  lastRunAt: null,
  lastCardId: null,
  lastError: null,
  exhaustedReason: null,
};

function getLocalHHMM(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function getLocalDayStartIso(date = new Date()) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
  return start.toISOString();
}

export function isWithinActiveHours(activeFrom, activeTo, now = new Date()) {
  const current = getLocalHHMM(now);
  const from = String(activeFrom ?? '08:00').slice(0, 5);
  const to = String(activeTo ?? '21:00').slice(0, 5);
  return current >= from && current <= to;
}

async function fetchSettings() {
  const sb = getSupabase();
  const { data, error } = await sb.from('settings').select('*').eq('id', 1).maybeSingle();
  if (error) throw new Error(`Gagal memuat pengaturan: ${error.message}`);
  if (!data) {
    const { data: created, error: createErr } = await sb
      .from('settings')
      .upsert({ id: 1 }, { onConflict: 'id' })
      .select('*')
      .single();
    if (createErr) throw new Error(`Gagal membuat pengaturan awal: ${createErr.message}`);
    return created;
  }
  return data;
}

async function getTodayCardCount() {
  const sb = getSupabase();
  const { count, error } = await sb
    .from('cards')
    .select('id', { count: 'exact', head: true })
    .neq('status', 'gagal')
    .gte('created_at', getLocalDayStartIso());

  if (error) throw new Error(`Gagal menghitung kartu hari ini: ${error.message}`);
  return count ?? 0;
}

async function getLatestCardTimestamp() {
  const sb = getSupabase();
  const { data, error } = await sb
    .from('cards')
    .select('created_at')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data?.created_at) return 0;
  const ts = Date.parse(data.created_at);
  return Number.isFinite(ts) ? ts : 0;
}

async function pauseSchedulerInDb(reason) {
  const sb = getSupabase();
  const { error } = await sb.from('settings').update({ paused: true }).eq('id', 1);
  if (error) {
    console.error('[scheduler] Gagal menjeda penjadwal di DB:', error.message);
  }
  lastStatus.exhaustedReason = reason;
  emitEvent('combos:exhausted', { message: reason });
}

export async function createCardForCombination({ combo, activeCards, settings }) {
  const sb = getSupabase();
  const { pkg, area, promo, target, uniqKey } = combo;

  const alreadyExists = await isUniqKeyActive(uniqKey, settings.uniqueness_window_days);
  if (alreadyExists) {
    throw new Error(`Kunci keunikan sudah aktif (${uniqKey}).`);
  }

  let listing;
  let brochure;

  try {
    listing = await generateListing({ pkg, area, promo, settings });

    const sim = checkDescriptionSimilarity(listing.description, activeCards, SIMILARITY_THRESHOLD);
    if (sim.isTooSimilar) {
      console.log(
        `[similarity] Kemiripan ${sim.maxSimilarity.toFixed(2)} > ${SIMILARITY_THRESHOLD} (kartu ${sim.matchedCardId}), membuat ulang deskripsi 1x.`
      );
      const regenerated = await generateListing({
        pkg,
        area,
        promo,
        settings,
        avoidOpening: sim.matchedDescription,
      });
      const sim2 = checkDescriptionSimilarity(
        regenerated.description,
        activeCards,
        SIMILARITY_THRESHOLD
      );
      console.log(`[similarity] Skor kemiripan baru: ${sim2.maxSimilarity.toFixed(2)}.`);
      listing = regenerated;
    }

    const whatsappText = formatWhatsappText(settings);

    brochure = await renderBrochure({
      pkg,
      area,
      promo,
      settings,
      folder: 'cards',
      filePrefix: 'kartu',
      uploadToStorage: true,
      copy: {
        headline: listing.headline,
        subheadline: listing.subheadline,
        bullets: listing.bullets,
        packageName: pkg.name,
        speedText: `${pkg.speed_mbps} Mbps`,
        priceText: `Rp ${Number(pkg.price_monthly).toLocaleString('id-ID')}`,
        areaText: `Area: ${area.name}`,
        promoText: promo?.text ?? '',
        whatsappText,
      },
    });
  } catch (err) {
    const failReason = err?.message || 'Gagal menyiapkan kartu.';
    const { data: failedRow, error: insertFailErr } = await sb
      .from('cards')
      .insert({
        package_id: pkg.id,
        area_id: area.id,
        promo_id: promo?.id ?? null,
        target,
        uniq_key: uniqKey,
        headline: listing?.headline ?? null,
        title: listing?.title ?? null,
        description: listing?.description ?? null,
        status: 'gagal',
        fail_reason: failReason,
      })
      .select('*')
      .single();

    if (insertFailErr) {
      console.error('[scheduler] Gagal menyimpan kartu gagal:', insertFailErr.message);
    } else {
      emitEvent('card:failed', { card: failedRow });
    }
    throw err;
  }

  const { data: savedCard, error: saveErr } = await sb
    .from('cards')
    .insert({
      package_id: pkg.id,
      area_id: area.id,
      promo_id: promo?.id ?? null,
      target,
      uniq_key: uniqKey,
      layout: brochure.layout,
      palette: brochure.palette,
      headline: listing.headline,
      title: listing.title,
      description: listing.description,
      image_path: brochure.localPath,
      status: 'menunggu',
    })
    .select('*, packages(name, speed_mbps, price_monthly, install_fee, target, notes), areas(name, notes), promos(text)')
    .single();

  if (saveErr) {
    throw new Error(`Gagal menyimpan kartu ke database: ${saveErr.message}`);
  }

  console.log(`[scheduler] Kartu baru dibuat: ${savedCard.id} (${uniqKey})`);
  emitEvent('card:new', {
    card: {
      ...savedCard,
      previewUrl: brochure.previewUrl,
      publicUrl: brochure.publicUrl,
    },
  });

  return savedCard;
}

export async function runSchedulerTick({ force = false } = {}) {
  if (!supabase || isTicking) return { skipped: true };
  isTicking = true;

  try {
    const settings = await fetchSettings();
    if (settings.paused && !force) {
      return { skipped: true, reason: 'paused' };
    }

    if (!force && !isWithinActiveHours(settings.active_from, settings.active_to)) {
      return { skipped: true, reason: 'outside_active_hours' };
    }

    const todayCount = await getTodayCardCount();
    if (!force && todayCount >= settings.daily_cap) {
      return { skipped: true, reason: 'daily_cap_reached', todayCount };
    }

    if (!force) {
      const intervalMs = Math.max(1, Number(settings.interval_minutes)) * 60_000;
      const latestDbTs = lastAttemptAt === 0 ? await getLatestCardTimestamp() : 0;
      const referenceTs = Math.max(lastAttemptAt, latestDbTs);
      if (referenceTs > 0 && Date.now() - referenceTs < intervalMs) {
        return { skipped: true, reason: 'waiting_interval' };
      }
    }

    lastAttemptAt = Date.now();
    lastStatus.lastRunAt = new Date().toISOString();
    lastStatus.lastError = null;
    lastStatus.exhaustedReason = null;

    const { combo, activeCards, stats } = await pickNextUniqueCombination(
      settings.uniqueness_window_days
    );

    if (!combo) {
      const msg =
        stats.totalCombos === 0
          ? 'Belum ada paket aktif atau area aktif. Tambahkan di Pengaturan.'
          : 'Kombinasi habis, tambah paket/area/promo.';
      console.log(`[scheduler] ${msg}`);
      await pauseSchedulerInDb(msg);
      return { exhausted: true, message: msg };
    }

    const card = await createCardForCombination({ combo, activeCards, settings });
    lastStatus.lastCardId = card.id;
    return { created: true, card };
  } catch (err) {
    lastStatus.lastError = err?.message || 'Kesalahan tidak diketahui pada penjadwal.';
    console.error('[scheduler] Tick gagal:', lastStatus.lastError);
    return { error: lastStatus.lastError };
  } finally {
    isTicking = false;
  }
}

export function notifySettingsUpdated(settings) {
  if (!settings) return;
  if (!settings.paused) {
    lastStatus.exhaustedReason = null;
    // Allow immediate check without waiting full previous interval when user explicitly resumes
    const intervalMs = Math.max(1, Number(settings.interval_minutes ?? 10)) * 60_000;
    if (Date.now() - lastAttemptAt >= intervalMs) {
      setImmediate(() => {
        runSchedulerTick().catch((err) => {
          console.error('[scheduler] Error tick awal:', err.message);
        });
      });
    }
  }
}

export async function getSchedulerStatus() {
  if (!supabase) {
    return { ready: false, ...lastStatus };
  }
  const settings = await fetchSettings();
  const todayCount = await getTodayCardCount();
  return {
    ready: true,
    paused: Boolean(settings.paused),
    interval_minutes: settings.interval_minutes,
    active_from: String(settings.active_from).slice(0, 5),
    active_to: String(settings.active_to).slice(0, 5),
    inActiveHours: isWithinActiveHours(settings.active_from, settings.active_to),
    todayCount,
    daily_cap: settings.daily_cap,
    uniqueness_window_days: settings.uniqueness_window_days,
    ...lastStatus,
  };
}

export function startScheduler() {
  if (timerHandle) return;
  timerHandle = setInterval(() => {
    runSchedulerTick().catch((err) => {
      console.error('[scheduler] Unhandled tick error:', err.message);
    });
  }, POLL_MS);
  console.log('[scheduler] Penjadwal aktif (polling tiap 5 detik).');
}

export function stopScheduler() {
  if (!timerHandle) return;
  clearInterval(timerHandle);
  timerHandle = null;
  console.log('[scheduler] Penjadwal dihentikan.');
}
