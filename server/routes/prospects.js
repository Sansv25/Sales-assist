// Matches EXACT schema.sql: id, label, source_text, draft_comments, draft_dms,
// status ('baru'/'dihubungi'/'follow-up'/'closing'/'tidak minat'), note, followup_at, created_at
import express from 'express';
import { z } from 'zod';
import { getSupabase } from '../db.js';
import { generateProspectDrafts } from '../services/llm.js';
import { emitEvent } from '../events.js';
import {
  createHttpError,
  parseUuid,
  parseWithSchema,
  handleSupabaseError,
  optionalText,
} from './_crud.js';

const router = express.Router();

const STATUSES = ['baru', 'dihubungi', 'follow-up', 'closing', 'tidak minat'];

const prospectSchema = z.object({
  source_text : z.string().trim().min(5, 'Teks postingan minimal 5 karakter.').max(2000),
  label       : optionalText(120, 'Label'),
  status      : z.enum(STATUSES).default('baru'),
  note        : optionalText(1000, 'Catatan'),
  followup_at : z.string().datetime({ offset: true }).nullable().optional().default(null),
  // extra UI fields stored in note as prefix — NOT sent to DB as separate columns
});

const patchSchema = prospectSchema.partial();

// GET /api/prospects?status=baru&limit=50&offset=0
router.get('/', async (req, res) => {
  const supabase = getSupabase();
  const limit  = Math.min(Number(req.query.limit  ?? 50), 200);
  const offset = Number(req.query.offset ?? 0);

  let query = supabase
    .from('prospects')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (req.query.status) query = query.eq('status', req.query.status);

  const { data, error, count } = await query;
  if (error) handleSupabaseError(error, 'prospects', 'Gagal memuat daftar prospek.');
  res.json({ items: data ?? [], total: count ?? 0 });
});

// GET /api/prospects/:id
router.get('/:id', async (req, res) => {
  const id = parseUuid(req.params.id);
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('prospects').select('*').eq('id', id).maybeSingle();
  if (error) handleSupabaseError(error, 'prospects', 'Gagal memuat prospek.');
  if (!data) throw createHttpError(404, 'Prospek tidak ditemukan.');
  res.json({ item: data });
});

// POST /api/prospects
router.post('/', async (req, res) => {
  const parsed = parseWithSchema(prospectSchema, req.body ?? {});
  // Merge platform/url into label note prefix if passed from UI
  const { platform, url, ...dbPayload } = req.body ?? {};
  const cleanPayload = parseWithSchema(prospectSchema, { ...dbPayload });
  if (platform || url) {
    const prefix = [platform ? `[${platform}]` : '', url ? url : ''].filter(Boolean).join(' ');
    cleanPayload.note = [prefix, cleanPayload.note].filter(Boolean).join(' | ') || null;
  }
  const supabase = getSupabase();
  const { data, error } = await supabase.from('prospects').insert(cleanPayload).select('*').single();
  if (error) handleSupabaseError(error, 'prospects', 'Gagal menyimpan prospek.');
  console.log('[prospects] Prospek disimpan:', data.id);
  res.status(201).json({ item: data });
});

// PATCH /api/prospects/:id
router.patch('/:id', async (req, res) => {
  const id = parseUuid(req.params.id);
  const parsed = parseWithSchema(patchSchema, req.body ?? {});
  if (Object.keys(parsed).length === 0) throw createHttpError(400, 'Tidak ada perubahan.');
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('prospects').update(parsed).eq('id', id).select('*').maybeSingle();
  if (error) handleSupabaseError(error, 'prospects', 'Gagal memperbarui prospek.');
  if (!data) throw createHttpError(404, 'Prospek tidak ditemukan.');
  res.json({ item: data });
});

// DELETE /api/prospects/:id
router.delete('/:id', async (req, res) => {
  const id = parseUuid(req.params.id);
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('prospects').delete().eq('id', id).select('id').maybeSingle();
  if (error) handleSupabaseError(error, 'prospects', 'Gagal menghapus prospek.');
  if (!data) throw createHttpError(404, 'Prospek tidak ditemukan.');
  res.json({ ok: true, id: data.id });
});

// POST /api/prospects/:id/draft
router.post('/:id/draft', async (req, res) => {
  const id = parseUuid(req.params.id);
  const supabase = getSupabase();

  const { data: prospect, error: pErr } = await supabase
    .from('prospects').select('*').eq('id', id).maybeSingle();
  if (pErr) handleSupabaseError(pErr, 'prospects', 'Gagal memuat prospek.');
  if (!prospect) throw createHttpError(404, 'Prospek tidak ditemukan.');

  const [pkgRes, areaRes, settingsRes] = await Promise.all([
    supabase.from('packages').select('*').eq('active', true),
    supabase.from('areas').select('*').eq('active', true),
    supabase.from('settings').select('seller_name').eq('id', 1).maybeSingle(),
  ]);

  let drafts;
  try {
    drafts = await generateProspectDrafts({
      sourceText: prospect.source_text,
      label     : prospect.label,
      tone      : req.body?.tone ?? 'santai',
      packages  : pkgRes.data ?? [],
      areas     : areaRes.data ?? [],
      settings  : { seller_name: settingsRes.data?.seller_name ?? '' },
    });
  } catch (err) {
    throw createHttpError(502, `LLM gagal membuat draf: ${err.message}`);
  }

  // schema.sql uses: draft_comments, draft_dms
  const { data: updated, error: uErr } = await supabase
    .from('prospects')
    .update({ draft_comments: drafts.comments, draft_dms: drafts.dms })
    .eq('id', id).select('*').maybeSingle();
  if (uErr) handleSupabaseError(uErr, 'prospects', 'Gagal menyimpan draf.');

  emitEvent('prospect:drafted', { id, comments: drafts.comments, dms: drafts.dms });
  console.log('[prospects] Draf dibuat untuk prospek:', id);
  res.json({ item: updated ?? prospect, drafts });
});

export default router;
