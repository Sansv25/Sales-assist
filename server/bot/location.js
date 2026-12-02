/**
 * Kandidat teks lokasi untuk kolom Location Marketplace, berdasarkan area kartu.
 * Facebook hanya menerima kota/daerah yang dikenalnya, jadi dicoba dari yang paling spesifik
 * ("Tabanan Kota" -> "Tabanan" -> kata pertama).
 * `fixed` (BOT_LOCATION) bila diisi mengalahkan semuanya.
 */
export function locationCandidates(card, fixed = '') {
  if (fixed) return [fixed];
  const raw = String(card.areas?.name ?? '').trim();
  if (!raw) return [];

  const first = raw.split(/[,/&;]|\sdan\s|\s-\s/i)[0].trim();
  const noSuffix = first
    .replace(/\b(kota|kabupaten|kab\.?|kecamatan|kec\.?)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const firstWord = noSuffix.split(' ')[0];

  const seen = new Set();
  return [noSuffix, first, firstWord].filter((x) => {
    const key = x.toLowerCase();
    if (!x || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
