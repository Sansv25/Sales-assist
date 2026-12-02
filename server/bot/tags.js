import { config } from '../config.js';

const MAX_TAG_LENGTH = 30;

/**
 * Membuat daftar Product tags dari data kartu. Hanya fakta dari kartu/paket/area,
 * tanpa klaim subjektif (murah, tercepat, unlimited, dll).
 */
export function buildTags(card, options = {}) {
  const maxTags = options.maxTags ?? config.botMaxTags;
  const extra = options.extra ?? config.botTagsExtra;

  const pkg = card.packages ?? {};
  const areaName = String(card.areas?.name ?? '').trim();
  const target = String(card.target ?? pkg.target ?? '').toLowerCase();
  const brandSource = `${pkg.name ?? ''} ${card.title ?? ''}`;

  const tags = ['wifi', 'internet'];

  if (target === 'kos') {
    tags.push('wifi kos', 'wifi kontrakan', 'internet kos');
  } else if (target === 'rumah') {
    tags.push('wifi rumah', 'internet rumah');
  }

  if (/iconnet/i.test(brandSource)) tags.push('iconnet');
  if (Number(pkg.speed_mbps) > 0) tags.push(`${Number(pkg.speed_mbps)} mbps`);
  if (pkg.install_fee !== null && pkg.install_fee !== undefined && Number(pkg.install_fee) === 0) {
    tags.push('gratis biaya pasang');
  }
  if (areaName) tags.push(`wifi ${areaName}`);
  tags.push('wifi bali', 'pasang wifi');
  tags.push(...extra);

  const seen = new Set();
  const result = [];
  for (const raw of tags) {
    const tag = String(raw).trim().toLowerCase().replace(/\s+/g, ' ');
    if (!tag || tag.length > MAX_TAG_LENGTH || seen.has(tag)) continue;
    seen.add(tag);
    result.push(tag);
    if (result.length >= maxTags) break;
  }
  return result;
}
