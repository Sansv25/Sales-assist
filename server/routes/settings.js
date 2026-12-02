import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import { z } from 'zod';
import { getSupabase } from '../db.js';
import { BROCHURE_BUCKET, OUTPUT_DIR } from '../services/brochure.js';
import { notifySettingsUpdated } from '../scheduler.js';
import { createHttpError, handleSupabaseError, optionalText, parseUuid, parseWithSchema } from './_crud.js';

const router = express.Router();

const timeField = (label) =>
  z
    .string({ error: `${label} harus berupa teks HH:MM.` })
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, `${label} harus berformat HH:MM (00:00–23:59).`)
    .transform((val) => val.slice(0, 5));

const settingsUpdateSchema = z
  .object({
    seller_name: z.string().trim().max(120, 'Nama usaha/sales maksimal 120 karakter.'),
    whatsapp: z
      .string()
      .trim()
      .max(30, 'Nomor WhatsApp maksimal 30 karakter.')
      .regex(/^[0-9+\-\s()]*$/, 'Nomor WhatsApp hanya boleh berisi angka, spasi, +, -, atau ().'),
    tone: z.enum(['santai', 'formal'], { error: 'Gaya bahasa harus santai atau formal.' }),
    interval_minutes: z.coerce
      .number({ error: 'Interval harus berupa angka.' })
      .int('Interval harus bilangan bulat.')
      .min(1, 'Interval minimal 1 menit.')
      .max(1440, 'Interval maksimal 1440 menit.'),
    active_from: timeField('Jam aktif mulai'),
    active_to: timeField('Jam aktif selesai'),
    daily_cap: z.coerce
      .number({ error: 'Batas kartu/hari harus berupa angka.' })
      .int('Batas kartu/hari harus bilangan bulat.')
      .min(1, 'Batas kartu/hari minimal 1.')
      .max(200, 'Batas kartu/hari maksimal 200.'),
    uniqueness_window_days: z.coerce
      .number({ error: 'Jendela keunikan harus berupa angka.' })
      .int('Jendela keunikan harus bilangan bulat.')
      .min(1, 'Jendela keunikan minimal 1 hari.')
      .max(90, 'Jendela keunikan maksimal 90 hari.'),
    paused: z.boolean({ error: 'Status jeda harus boolean.' }),
  })
  .partial()
  .strict('Terdapat field pengaturan yang tidak dikenal.');

const referenceUploadSchema = z.object({
  dataUrl: z
    .string({ error: 'Gambar acuan wajib diisi.' })
    .regex(
      /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/,
      'Format gambar acuan harus PNG, JPG, atau WEBP.'
    ),
  note: optionalText(200, 'Catatan acuan'),
});

function normalizeSettings(row) {
  return {
    ...row,
    active_from: String(row.active_from ?? '08:00').slice(0, 5),
    active_to: String(row.active_to ?? '21:00').slice(0, 5),
  };
}

async function fetchOrCreateSettings(supabase) {
  const { data, error } = await supabase
    .from('settings')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  if (error) handleSupabaseError(error, 'settings', 'Gagal memuat pengaturan.');
  if (data) return data;

  const { data: created, error: createError } = await supabase
    .from('settings')
    .upsert({ id: 1 }, { onConflict: 'id' })
    .select('*')
    .single();

  if (createError) handleSupabaseError(createError, 'settings', 'Gagal membuat pengaturan awal.');
  return created;
}

router.get('/', async (_req, res) => {
  const supabase = getSupabase();
  const row = await fetchOrCreateSettings(supabase);
  res.json({ settings: normalizeSettings(row) });
});

router.put('/', async (req, res) => {
  const updates = parseWithSchema(settingsUpdateSchema, req.body ?? {});
  if (Object.keys(updates).length === 0) {
    throw createHttpError(400, 'Tidak ada pengaturan yang dikirim.');
  }

  if (updates.active_from && updates.active_to && updates.active_from >= updates.active_to) {
    throw createHttpError(400, 'Jam aktif selesai harus lebih besar dari jam aktif mulai.');
  }

  const supabase = getSupabase();
  const current = normalizeSettings(await fetchOrCreateSettings(supabase));
  const nextFrom = updates.active_from ?? current.active_from;
  const nextTo = updates.active_to ?? current.active_to;

  if (nextFrom >= nextTo) {
    throw createHttpError(400, 'Jam aktif selesai harus lebih besar dari jam aktif mulai.');
  }

  const { data, error } = await supabase
    .from('settings')
    .update(updates)
    .eq('id', 1)
    .select('*')
    .single();

  if (error) handleSupabaseError(error, 'settings', 'Gagal menyimpan pengaturan.');
  const normalized = normalizeSettings(data);
  notifySettingsUpdated(normalized);
  console.log('[settings] Pengaturan diperbarui.');
  res.json({ settings: normalized });
});

router.get('/references', async (_req, res) => {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('reference_images')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(12);

  if (error) handleSupabaseError(error, 'settings', 'Gagal memuat brosur acuan.');
  res.json({ items: data ?? [] });
});

router.post('/references', async (req, res) => {
  const parsed = parseWithSchema(referenceUploadSchema, req.body ?? {});
  const match = parsed.dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const buffer = Buffer.from(match[2], 'base64');

  if (buffer.length > 3 * 1024 * 1024) {
    throw createHttpError(400, 'Ukuran gambar acuan maksimal 3 MB.');
  }

  const supabase = getSupabase();
  const refDir = path.join(OUTPUT_DIR, 'references');
  await fs.mkdir(refDir, { recursive: true });

  const fileName = `ref-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  const localRelPath = `/output/references/${fileName}`;
  await fs.writeFile(path.join(refDir, fileName), buffer);

  const storagePath = `references/${fileName}`;
  const { error: uploadErr } = await supabase.storage
    .from(BROCHURE_BUCKET)
    .upload(storagePath, buffer, {
      contentType: `image/${ext === 'jpg' ? 'jpeg' : ext}`,
      upsert: true,
    });
  if (uploadErr) {
    console.warn('[settings] Gagal unggah acuan ke Storage:', uploadErr.message);
  }

  const { data, error } = await supabase
    .from('reference_images')
    .insert({ image_path: localRelPath, note: parsed.note })
    .select('*')
    .single();

  if (error) handleSupabaseError(error, 'settings', 'Gagal menyimpan brosur acuan.');
  console.log(`[settings] Brosur acuan disimpan: ${data.id}`);
  res.status(201).json({ item: data });
});

router.delete('/references/:id', async (req, res) => {
  const id = parseUuid(req.params.id);
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('reference_images')
    .delete()
    .eq('id', id)
    .select('id')
    .maybeSingle();

  if (error) handleSupabaseError(error, 'settings', 'Gagal menghapus brosur acuan.');
  if (!data) throw createHttpError(404, 'Brosur acuan tidak ditemukan.');
  res.json({ ok: true, id: data.id });
});

export default router;
