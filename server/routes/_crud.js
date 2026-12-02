import express from 'express';
import { z } from 'zod';
import { getSupabase } from '../db.js';

const uuidSchema = z.string().uuid('Format ID tidak valid.');

export function createHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export function formatZodError(zodError) {
  const first = zodError?.issues?.[0];
  if (!first) return 'Data masukan tidak valid.';
  const field = first.path?.length ? `${first.path.join('.')}: ` : '';
  return `${field}${first.message}`;
}

export function parseWithSchema(schema, payload) {
  const result = schema.safeParse(payload);
  if (!result.success) {
    throw createHttpError(400, formatZodError(result.error));
  }
  return result.data;
}

export function parseUuid(rawId) {
  return parseWithSchema(uuidSchema, rawId);
}

export function optionalText(maxLength, label) {
  return z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === null || val === undefined) return null;
      const trimmed = val.trim();
      return trimmed.length ? trimmed : null;
    })
    .refine((val) => val === null || val.length <= maxLength, {
      message: `${label} maksimal ${maxLength} karakter.`,
    });
}

export function optionalNullableInt({ min = 0, max = 100000000, label }) {
  return z
    .union([z.number(), z.string(), z.null()])
    .optional()
    .transform((val, ctx) => {
      if (val === null || val === undefined || val === '') return null;
      const num = typeof val === 'number' ? val : Number(String(val).trim());
      if (!Number.isInteger(num)) {
        ctx.addIssue({ code: 'custom', message: `${label} harus berupa bilangan bulat.` });
        return z.NEVER;
      }
      if (num < min) {
        ctx.addIssue({ code: 'custom', message: `${label} minimal ${min}.` });
        return z.NEVER;
      }
      if (num > max) {
        ctx.addIssue({ code: 'custom', message: `${label} maksimal ${max}.` });
        return z.NEVER;
      }
      return num;
    });
}

export function handleSupabaseError(error, tag, fallbackMessage) {
  console.error(`[${tag}] Supabase error (${error?.code ?? 'unknown'}):`, error?.message);
  if (error?.code === '42501') {
    throw createHttpError(
      500,
      'Izin akses tabel Supabase ditolak (42501). Jalankan perintah GRANT di supabase/schema.sql melalui SQL Editor Supabase.'
    );
  }
  if (error?.code === '23503') {
    throw createHttpError(
      409,
      'Data sedang terhubung dengan kartu lain sehingga tidak bisa dihapus. Nonaktifkan saja statusnya.'
    );
  }
  if (error?.code === 'PGRST116') {
    throw createHttpError(404, 'Data tidak ditemukan.');
  }
  throw createHttpError(500, fallbackMessage);
}

export function createCrudRouter({
  table,
  tag,
  itemLabel,
  schema,
  partialSchema,
  orderBy = [],
  validateCrossField,
}) {
  const router = express.Router();
  const patchSchema = partialSchema ?? schema.partial();

  router.get('/', async (_req, res) => {
    const supabase = getSupabase();
    let query = supabase.from(table).select('*');
    for (const rule of orderBy) {
      query = query.order(rule.column, { ascending: rule.ascending ?? true });
    }
    const { data, error } = await query;
    if (error) handleSupabaseError(error, tag, `Gagal memuat daftar ${itemLabel}.`);
    res.json({ items: data ?? [] });
  });

  router.post('/', async (req, res) => {
    const parsed = parseWithSchema(schema, req.body ?? {});
    if (validateCrossField) validateCrossField(parsed);

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from(table)
      .insert(parsed)
      .select('*')
      .single();

    if (error) handleSupabaseError(error, tag, `Gagal menambah ${itemLabel}.`);
    console.log(`[${tag}] ${itemLabel} dibuat: ${data.id}`);
    res.status(201).json({ item: data });
  });

  router.put('/:id', async (req, res) => {
    const id = parseUuid(req.params.id);
    const parsed = parseWithSchema(schema, req.body ?? {});
    if (validateCrossField) validateCrossField(parsed);

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from(table)
      .update(parsed)
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) handleSupabaseError(error, tag, `Gagal memperbarui ${itemLabel}.`);
    if (!data) throw createHttpError(404, `${itemLabel} tidak ditemukan.`);
    console.log(`[${tag}] ${itemLabel} diperbarui: ${id}`);
    res.json({ item: data });
  });

  router.patch('/:id', async (req, res) => {
    const id = parseUuid(req.params.id);
    const parsed = parseWithSchema(patchSchema, req.body ?? {});
    if (Object.keys(parsed).length === 0) {
      throw createHttpError(400, 'Tidak ada perubahan yang dikirim.');
    }

    const supabase = getSupabase();
    if (validateCrossField) {
      const { data: existing, error: fetchErr } = await supabase
        .from(table)
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (fetchErr) handleSupabaseError(fetchErr, tag, `Gagal membaca ${itemLabel}.`);
      if (!existing) throw createHttpError(404, `${itemLabel} tidak ditemukan.`);
      validateCrossField({ ...existing, ...parsed });
    }

    const { data, error } = await supabase
      .from(table)
      .update(parsed)
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) handleSupabaseError(error, tag, `Gagal memperbarui ${itemLabel}.`);
    if (!data) throw createHttpError(404, `${itemLabel} tidak ditemukan.`);
    console.log(`[${tag}] ${itemLabel} diperbarui sebagian: ${id}`);
    res.json({ item: data });
  });

  router.delete('/:id', async (req, res) => {
    const id = parseUuid(req.params.id);
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from(table)
      .delete()
      .eq('id', id)
      .select('id')
      .maybeSingle();

    if (error) handleSupabaseError(error, tag, `Gagal menghapus ${itemLabel}.`);
    if (!data) throw createHttpError(404, `${itemLabel} tidak ditemukan.`);
    console.log(`[${tag}] ${itemLabel} dihapus: ${id}`);
    res.json({ ok: true, id: data.id });
  });

  return router;
}
