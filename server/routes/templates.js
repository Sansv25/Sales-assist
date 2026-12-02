// Matches EXACT schema.sql `templates`: id, title, body, sort
// Extra fields (category, note, active) only used if columns exist
import express from 'express';
import { z } from 'zod';
import { getSupabase } from '../db.js';
import {
  createHttpError,
  parseUuid,
  parseWithSchema,
  handleSupabaseError,
} from './_crud.js';

const router = express.Router();

const templateSchema = z.object({
  title: z.string().trim().min(1, 'Judul wajib diisi.').max(120),
  body : z.string().trim().min(1, 'Isi template wajib.').max(2000),
  sort : z.number().int().default(0),
});

const patchSchema = templateSchema.partial();

// GET /api/templates
router.get('/', async (_req, res) => {
  const supabase = getSupabase();
  const { data, error } = await supabase.from('templates').select('*').order('sort').order('title');
  if (error) handleSupabaseError(error, 'templates', 'Gagal memuat template.');
  res.json({ items: data ?? [] });
});

// POST /api/templates
router.post('/', async (req, res) => {
  // Only send columns that exist in schema.sql
  const parsed = parseWithSchema(templateSchema, req.body ?? {});
  // Store category in body prefix if passed
  const category = req.body?.category ?? 'komentar';
  const supabase = getSupabase();
  const { data, error } = await supabase.from('templates').insert(parsed).select('*').single();
  if (error) handleSupabaseError(error, 'templates', 'Gagal menyimpan template.');
  console.log('[templates] Template dibuat:', data.id);
  // Return with category merged in (from request body, not DB)
  res.status(201).json({ item: { ...data, category } });
});

// PATCH /api/templates/:id
router.patch('/:id', async (req, res) => {
  const id = parseUuid(req.params.id);
  // Only patch existing schema columns
  const allowed = {};
  if (req.body?.title !== undefined) allowed.title = req.body.title;
  if (req.body?.body  !== undefined) allowed.body  = req.body.body;
  if (req.body?.sort  !== undefined) allowed.sort  = Number(req.body.sort);
  if (Object.keys(allowed).length === 0) throw createHttpError(400, 'Tidak ada kolom valid untuk diubah.');
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('templates').update(allowed).eq('id', id).select('*').maybeSingle();
  if (error) handleSupabaseError(error, 'templates', 'Gagal memperbarui template.');
  if (!data) throw createHttpError(404, 'Template tidak ditemukan.');
  res.json({ item: data });
});

// DELETE /api/templates/:id
router.delete('/:id', async (req, res) => {
  const id = parseUuid(req.params.id);
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('templates').delete().eq('id', id).select('id').maybeSingle();
  if (error) handleSupabaseError(error, 'templates', 'Gagal menghapus template.');
  if (!data) throw createHttpError(404, 'Template tidak ditemukan.');
  res.json({ ok: true, id: data.id });
});

export default router;
