import express from 'express';
import { getSupabase } from '../db.js';
import { handleSupabaseError } from './_crud.js';

const router = express.Router();

function toLocalYmd(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// GET /api/stats
router.get('/', async (_req, res) => {
  const supabase = getSupabase();

  const [cardsRes, prospectsRes] = await Promise.all([
    supabase.from('cards').select('status, created_at'),
    supabase.from('prospects').select('status, created_at'),
  ]);

  if (cardsRes.error) handleSupabaseError(cardsRes.error, 'stats', 'Gagal memuat statistik kartu.');
  if (prospectsRes.error) handleSupabaseError(prospectsRes.error, 'stats', 'Gagal memuat statistik prospek.');

  // Cards totals
  const cardTotals = { total: 0, menunggu: 0, diposting: 0, dilewati: 0, gagal: 0 };
  const cardsByDay = {};

  for (const c of cardsRes.data ?? []) {
    cardTotals.total++;
    if (Object.prototype.hasOwnProperty.call(cardTotals, c.status)) cardTotals[c.status]++;
    const day = toLocalYmd(c.created_at);
    if (day) {
      cardsByDay[day] ??= { total: 0, menunggu: 0, diposting: 0, dilewati: 0, gagal: 0 };
      cardsByDay[day].total++;
      if (Object.prototype.hasOwnProperty.call(cardsByDay[day], c.status)) cardsByDay[day][c.status]++;
    }
  }

  // Prospects totals — schema.sql statuses: baru/dihubungi/follow-up/closing/tidak minat
  const prospectTotals = { total: 0, baru: 0, dihubungi: 0, 'follow-up': 0, closing: 0, 'tidak minat': 0 };
  for (const p of prospectsRes.data ?? []) {
    prospectTotals.total++;
    if (Object.prototype.hasOwnProperty.call(prospectTotals, p.status)) prospectTotals[p.status]++;
  }

  const sortedDays = Object.entries(cardsByDay)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-30)
    .map(([date, counts]) => ({ date, ...counts }));

  res.json({
    cards    : { totals: cardTotals, byDay: sortedDays },
    prospects: { totals: prospectTotals },
  });
});

export default router;
