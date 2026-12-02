import { getSupabase } from '../db.js';

export function buildUniqKey({ packageId, areaId, target, promoId }) {
  return `${packageId}:${areaId}:${target}:${promoId ?? 'none'}`;
}

export function getLocalIsoDate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isPromoValidToday(promo, todayIso = getLocalIsoDate()) {
  if (!promo?.active) return false;
  if (promo.valid_from && todayIso < promo.valid_from) return false;
  if (promo.valid_to && todayIso > promo.valid_to) return false;
  return true;
}

export async function getActiveCardKeys(uniquenessWindowDays = 7) {
  const supabase = getSupabase();
  const cutoffIso = new Date(
    Date.now() - Math.max(1, Number(uniquenessWindowDays)) * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data, error } = await supabase
    .from('cards')
    .select('id, uniq_key, description, status, created_at')
    .in('status', ['menunggu', 'diposting'])
    .gte('created_at', cutoffIso);

  if (error) {
    throw new Error(`Gagal memeriksa kartu aktif: ${error.message}`);
  }

  return data ?? [];
}

export async function isUniqKeyActive(uniqKey, uniquenessWindowDays = 7) {
  const activeCards = await getActiveCardKeys(uniquenessWindowDays);
  return activeCards.some((c) => c.uniq_key === uniqKey);
}

export async function pickNextUniqueCombination(uniquenessWindowDays = 7) {
  const supabase = getSupabase();

  const [pkgRes, areaRes, promoRes, activeCards] = await Promise.all([
    supabase.from('packages').select('*').eq('active', true),
    supabase.from('areas').select('*').eq('active', true),
    supabase.from('promos').select('*').eq('active', true),
    getActiveCardKeys(uniquenessWindowDays),
  ]);

  if (pkgRes.error) throw new Error(`Gagal membaca paket aktif: ${pkgRes.error.message}`);
  if (areaRes.error) throw new Error(`Gagal membaca area aktif: ${areaRes.error.message}`);
  if (promoRes.error) throw new Error(`Gagal membaca promo aktif: ${promoRes.error.message}`);

  const packages = pkgRes.data ?? [];
  const areas = areaRes.data ?? [];
  const todayIso = getLocalIsoDate();
  const validPromos = (promoRes.data ?? []).filter((p) => isPromoValidToday(p, todayIso));
  const promoOptions = validPromos.length > 0 ? validPromos : [null];

  if (packages.length === 0 || areas.length === 0) {
    return {
      combo: null,
      activeCards,
      stats: { totalCombos: 0, availableCount: 0, activeCount: activeCards.length },
    };
  }

  const usedKeys = new Set(activeCards.map((c) => c.uniq_key));
  const allCombos = [];
  for (const pkg of packages) {
    for (const area of areas) {
      for (const promo of promoOptions) {
        const uniqKey = buildUniqKey({
          packageId: pkg.id,
          areaId: area.id,
          target: pkg.target,
          promoId: promo?.id ?? null,
        });
        allCombos.push({
          pkg,
          area,
          promo,
          target: pkg.target,
          uniqKey,
        });
      }
    }
  }

  const available = allCombos.filter((c) => !usedKeys.has(c.uniqKey));
  if (available.length === 0) {
    console.log(`[uniqueness] Kombinasi habis (total=${allCombos.length}, aktif=${usedKeys.size}).`);
    return {
      combo: null,
      activeCards,
      stats: {
        totalCombos: allCombos.length,
        availableCount: 0,
        activeCount: activeCards.length,
      },
    };
  }

  const chosen = available[Math.floor(Math.random() * available.length)];
  console.log(
    `[uniqueness] Terpilih kombinasi ${chosen.uniqKey} (sisa ${available.length}/${allCombos.length})`
  );

  return {
    combo: chosen,
    activeCards,
    stats: {
      totalCombos: allCombos.length,
      availableCount: available.length,
      activeCount: activeCards.length,
    },
  };
}
