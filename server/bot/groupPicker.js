import { config, hasLlmConfig } from '../config.js';
import { pickGroupsWithLlm } from '../services/llm.js';

const GOOD_WORDS = [
  'jual beli', 'jualbeli', 'market', 'properti', 'property', 'kos', 'kost', 'kontrakan', 'sewa', 'rental',
  'bali', 'denpasar', 'badung', 'tabanan', 'gianyar', 'buleleng', 'klungkung', 'jimbaran', 'kuta', 'ubud',
  'sanur', 'canggu', 'nusa dua', 'seminyak', 'singaraja',
];
const BAD_WORDS = [
  'motor', 'mobil', 'seken', 'bekas', 'lowongan', 'loker', 'kerja', 'sepeda', 'hewan', 'kucing', 'anjing',
  'burung', 'game', 'politik', 'berita', 'dewasa', 'handphone', 'hp ',
];

function heuristicScore(group, areaWords) {
  const name = ` ${group.name.toLowerCase()} `;
  let relevance = 0;
  for (const w of GOOD_WORDS) if (name.includes(w)) relevance += 1;
  for (const w of areaWords) if (w.length >= 4 && name.includes(w)) relevance += 3;
  for (const w of BAD_WORDS) if (name.includes(w)) relevance -= 5;
  return { relevance, score: relevance + Math.log10((group.members || 0) + 1) };
}

/** Cadangan tanpa AI: relevansi kata kunci + jumlah anggota. */
export function pickGroupsHeuristic(groups, { area = '', maxGroups }) {
  const areaWords = String(area).toLowerCase().split(/[\s,/&-]+/).filter(Boolean);
  return groups
    .map((g) => ({ g, ...heuristicScore(g, areaWords) }))
    .filter((x) => x.relevance >= 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxGroups)
    .map((x) => x.g);
}

/**
 * groups: [{ name, members, checked }]. Mengembalikan { selected: [group], source, reason }.
 * Grup yang sudah tercentang atau anggotanya di bawah BOT_GROUP_MIN_MEMBERS tidak dipertimbangkan.
 */
export async function chooseGroups(card, groups) {
  const maxGroups = config.botMaxGroups;
  const eligible = groups
    .filter((g) => !g.checked && (g.members ?? 0) >= config.botGroupMinMembers)
    .map((g, i) => ({ ...g, id: i + 1 }));
  if (!eligible.length) return { selected: [], source: 'none', reason: 'Tidak ada grup yang memenuhi syarat jumlah anggota.' };

  const area = card.areas?.name ?? '';
  const target = card.target ?? card.packages?.target ?? '';

  if (hasLlmConfig()) {
    try {
      const { ids, reason } = await pickGroupsWithLlm({ groups: eligible, area, target, title: card.title, maxGroups });
      return { selected: eligible.filter((g) => ids.includes(g.id)), source: 'ai', reason };
    } catch (err) {
      console.warn(`[bot] AI gagal memilih grup (${err.message}). Memakai pemilihan kata kunci.`);
    }
  }
  return {
    selected: pickGroupsHeuristic(eligible, { area, maxGroups }),
    source: 'kata-kunci',
    reason: 'Dipilih dari kata kunci relevan dan jumlah anggota.',
  };
}
