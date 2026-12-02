import path from 'node:path';
import express from 'express';
import { z } from 'zod';
import { getSupabase } from '../db.js';
import { emitEvent } from '../events.js';
import {
  ALL_LAYOUT_IDS,
  BROCHURE_BUCKET,
  BROCHURE_MODES,
  formatWhatsappText,
  getBrochureMode,
  renderBrochure,
  setBrochureMode,
} from '../services/brochure.js';
import { generateListing } from '../services/llm.js';
import { createHttpError, handleSupabaseError, parseUuid, parseWithSchema } from './_crud.js';

const router = express.Router();

const CARD_SELECT = '*, packages(name, speed_mbps, price_monthly, install_fee, target, notes), areas(name, notes), promos(text)';

const cardStatusFilterSchema = z.enum(['menunggu', 'diposting', 'dilewati', 'gagal', 'semua']).default('semua');

const cardPatchSchema = z.object({
  status: z.enum(['menunggu', 'diposting', 'dilewati', 'gagal'], {
    error: 'Status kartu harus menunggu, diposting, dilewati, atau gagal.',
  }),
});

const sampleRequestSchema = z.object({
  count: z.coerce
    .number({ error: 'Jumlah contoh harus angka.' })
    .int('Jumlah contoh harus bilangan bulat.')
    .min(1, 'Minimal 1 contoh.')
    .max(10, 'Maksimal 10 contoh per permintaan.')
    .default(1),
  mode: z.enum(BROCHURE_MODES).optional(),
  package_id: z.string().uuid().optional(),
  area_id: z.string().uuid().optional(),
  promo_id: z.string().uuid().nullable().optional(),
  layout: z.enum(ALL_LAYOUT_IDS).optional(),
  palette: z.string().trim().min(1).max(40).optional(),
});

const brochureModeSchema = z.object({
  mode: z.enum(BROCHURE_MODES, {
    error: 'Mode brosur harus single, table, atau mixed.',
  }),
});

function enrichCard(supabase, row) {
  let previewUrl = null;
  let publicUrl = null;
  let fileName = null;

  if (row?.image_path) {
    const cleanRel = String(row.image_path).replace(/^\/+/, '');
    fileName = path.basename(cleanRel);
    previewUrl = `/${cleanRel}`;
    const { data: pub } = supabase.storage.from(BROCHURE_BUCKET).getPublicUrl(`cards/${fileName}`);
    publicUrl = pub?.publicUrl ?? null;
  }

  return {
    ...row,
    fileName,
    previewUrl,
    publicUrl,
  };
}

router.get('/brochure-mode', async (_req, res) => {
  const mode = await getBrochureMode();
  res.json({ mode });
});

router.put('/brochure-mode', async (req, res) => {
  const parsed = parseWithSchema(brochureModeSchema, req.body ?? {});
  const mode = await setBrochureMode(parsed.mode);
  console.log(`[cards] Mode brosur diubah ke: ${mode}`);
  res.json({ mode });
});

router.get('/', async (req, res) => {
  const statusFilter = parseWithSchema(cardStatusFilterSchema, req.query.status ?? 'semua');
  const supabase = getSupabase();

  let query = supabase
    .from('cards')
    .select(CARD_SELECT)
    .order('created_at', { ascending: false })
    .limit(100);

  if (statusFilter !== 'semua') {
    query = query.eq('status', statusFilter);
  }

  const { data, error } = await query;
  if (error) handleSupabaseError(error, 'cards', 'Gagal memuat antrean kartu.');

  res.json({ items: (data ?? []).map((row) => enrichCard(supabase, row)) });
});

router.patch('/:id', async (req, res) => {
  const id = parseUuid(req.params.id);
  const parsed = parseWithSchema(cardPatchSchema, req.body ?? {});
  const supabase = getSupabase();

  const updateFields = {
    status: parsed.status,
    posted_at: parsed.status === 'diposting' ? new Date().toISOString() : null,
  };
  if (parsed.status !== 'gagal') {
    updateFields.fail_reason = null;
  }

  const { data, error } = await supabase
    .from('cards')
    .update(updateFields)
    .eq('id', id)
    .select(CARD_SELECT)
    .maybeSingle();

  if (error) handleSupabaseError(error, 'cards', 'Gagal memperbarui status kartu.');
  if (!data) throw createHttpError(404, 'Kartu tidak ditemukan.');

  const enriched = enrichCard(supabase, data);
  console.log(`[cards] Status kartu ${id} -> ${parsed.status}`);
  emitEvent('card:updated', { card: enriched });
  res.json({ card: enriched });
});

router.post('/:id/regenerate', async (req, res) => {
  const id = parseUuid(req.params.id);
  const supabase = getSupabase();

  const { data: existing, error: fetchErr } = await supabase
    .from('cards')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (fetchErr) handleSupabaseError(fetchErr, 'cards', 'Gagal membaca data kartu.');
  if (!existing) throw createHttpError(404, 'Kartu tidak ditemukan.');

  const [settingsRes, pkgRes, areaRes, promoRes] = await Promise.all([
    supabase.from('settings').select('*').eq('id', 1).maybeSingle(),
    supabase.from('packages').select('*').eq('id', existing.package_id).maybeSingle(),
    supabase.from('areas').select('*').eq('id', existing.area_id).maybeSingle(),
    existing.promo_id
      ? supabase.from('promos').select('*').eq('id', existing.promo_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (settingsRes.error) handleSupabaseError(settingsRes.error, 'cards', 'Gagal membaca pengaturan.');
  if (pkgRes.error) handleSupabaseError(pkgRes.error, 'cards', 'Gagal membaca paket kartu.');
  if (areaRes.error) handleSupabaseError(areaRes.error, 'cards', 'Gagal membaca area kartu.');
  if (promoRes.error) handleSupabaseError(promoRes.error, 'cards', 'Gagal membaca promo kartu.');

  const settings = settingsRes.data ?? { seller_name: '', whatsapp: '', tone: 'santai' };
  const pkg = pkgRes.data;
  const area = areaRes.data;
  const promo = promoRes.data ?? null;

  if (!pkg || !area) {
    throw createHttpError(400, 'Data paket atau area untuk kartu ini sudah dihapus.');
  }

  let listing;
  let brochure;

  try {
    listing = await generateListing({
      pkg,
      area,
      promo,
      settings,
      avoidOpening: existing.description || undefined,
    });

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
    const failReason = err?.message || 'Gagal membuat ulang kartu.';
    const { data: failedRow } = await supabase
      .from('cards')
      .update({ status: 'gagal', fail_reason: failReason })
      .eq('id', id)
      .select(CARD_SELECT)
      .maybeSingle();

    if (failedRow) {
      emitEvent('card:updated', { card: enrichCard(supabase, failedRow) });
    }
    throw createHttpError(500, failReason);
  }

  const { data: updated, error: updateErr } = await supabase
    .from('cards')
    .update({
      layout: brochure.layout,
      palette: brochure.palette,
      headline: listing.headline,
      title: listing.title,
      description: listing.description,
      image_path: brochure.localPath,
      status: 'menunggu',
      fail_reason: null,
      posted_at: null,
    })
    .eq('id', id)
    .select(CARD_SELECT)
    .single();

  if (updateErr) handleSupabaseError(updateErr, 'cards', 'Gagal menyimpan kartu hasil buat ulang.');

  const enriched = enrichCard(supabase, updated);
  console.log(`[cards] Kartu dibuat ulang: ${id} (${brochure.layout}, ${brochure.palette})`);
  emitEvent('card:updated', { card: enriched });
  res.json({ card: enriched });
});

router.post('/sample-brochure', async (req, res) => {
  const input = parseWithSchema(sampleRequestSchema, req.body ?? {});
  const supabase = getSupabase();

  const [settingsRes, pkgRes, areaRes, promoRes] = await Promise.all([
    supabase.from('settings').select('*').eq('id', 1).maybeSingle(),
    supabase.from('packages').select('*').eq('active', true).order('price_monthly', { ascending: true }),
    supabase.from('areas').select('*').eq('active', true).order('name', { ascending: true }),
    supabase.from('promos').select('*').eq('active', true).order('text', { ascending: true }),
  ]);

  if (settingsRes.error) handleSupabaseError(settingsRes.error, 'cards', 'Gagal membaca pengaturan.');
  if (pkgRes.error) handleSupabaseError(pkgRes.error, 'cards', 'Gagal membaca daftar paket.');
  if (areaRes.error) handleSupabaseError(areaRes.error, 'cards', 'Gagal membaca daftar area.');
  if (promoRes.error) handleSupabaseError(promoRes.error, 'cards', 'Gagal membaca daftar promo.');

  const packages = pkgRes.data ?? [];
  const areas = areaRes.data ?? [];
  const promos = promoRes.data ?? [];
  const settings = settingsRes.data ?? { seller_name: '', whatsapp: '' };

  if (packages.length === 0 || areas.length === 0) {
    throw createHttpError(
      400,
      'Tambahkan minimal 1 paket aktif dan 1 area aktif di Pengaturan sebelum membuat contoh brosur.'
    );
  }

  const fixedPkg = input.package_id ? packages.find((p) => p.id === input.package_id) : null;
  const fixedArea = input.area_id ? areas.find((a) => a.id === input.area_id) : null;
  const fixedPromo = input.promo_id ? promos.find((pr) => pr.id === input.promo_id) : null;

  if (input.package_id && !fixedPkg) {
    throw createHttpError(404, 'Paket aktif tidak ditemukan.');
  }
  if (input.area_id && !fixedArea) {
    throw createHttpError(404, 'Area aktif tidak ditemukan.');
  }

  const brochures = [];
  for (let i = 0; i < input.count; i += 1) {
    const pkg = fixedPkg ?? packages[i % packages.length];
    const area = fixedArea ?? areas[i % areas.length];
    const promo =
      input.promo_id === null
        ? null
        : fixedPromo ?? (promos.length > 0 ? promos[i % promos.length] : null);

    const rendered = await renderBrochure({
      pkg,
      area,
      promo,
      settings,
      allPackages: packages,
      mode: input.mode,
      preferredLayout: input.layout,
      preferredPalette: input.palette,
      folder: 'samples',
      filePrefix: 'contoh',
      uploadToStorage: true,
    });
    brochures.push(rendered);
  }

  res.status(201).json({ brochures });
});

export default router;
