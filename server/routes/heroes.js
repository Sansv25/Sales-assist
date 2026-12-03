/**
 * heroes.js — Route manajemen hero images untuk brosur
 * GET    /api/heroes          → list semua hero image di folder assets/heroes/
 * POST   /api/heroes/upload   → unggah foto hero buatan model AI di luar aplikasi (body mentah image/*)
 * DELETE /api/heroes/:filename → hapus satu hero image
 */

import express from 'express';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateHeroPromptIdea } from '../services/llm.js';
import { clearHeroCache } from '../services/brochure.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HEROES_DIR = path.resolve(__dirname, '../../templates/brochure/assets/heroes');

const router = express.Router();

/** Pastikan folder ada */
async function ensureHeroesDir() {
  await fs.mkdir(HEROES_DIR, { recursive: true });
}

/** GET /api/heroes — list semua file hero */
router.get('/', async (_req, res, next) => {
  try {
    await ensureHeroesDir();
    const files = await fs.readdir(HEROES_DIR);
    const heroes = files
      .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
      .map((f) => ({
        filename: f,
        url: `/api/heroes/preview/${f}`,
      }));
    res.json({ heroes });
  } catch (err) {
    next(err);
  }
});

/** GET /api/heroes/preview/:filename — tampilkan gambar */
router.get('/preview/:filename', (req, res, next) => {
  try {
    const safe = path.basename(req.params.filename);
    const filePath = path.join(HEROES_DIR, safe);
    if (!fsSync.existsSync(filePath)) {
      return res.status(404).json({ error: 'File tidak ditemukan.' });
    }
    res.sendFile(filePath);
  } catch (err) {
    next(err);
  }
});

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Deteksi tipe dari isi file (bukan dari nama/header), supaya file palsu ditolak. */
function sniffImageExt(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

/** POST /api/heroes/upload — simpan satu foto hero (JPG/PNG/WebP, maks 10 MB) */
router.post('/upload', express.raw({ type: UPLOAD_TYPES, limit: MAX_UPLOAD_BYTES }), async (req, res, next) => {
  try {
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      return res.status(400).json({ error: 'Kirim file gambar JPG, PNG, atau WebP (maks 10 MB).' });
    }
    const ext = sniffImageExt(buf);
    if (!ext) {
      return res.status(400).json({ error: 'Isi file bukan gambar JPG/PNG/WebP yang valid.' });
    }

    await ensureHeroesDir();
    const filename = `hero-${Date.now()}-${Math.floor(Math.random() * 1000)}.${ext}`;
    await fs.writeFile(path.join(HEROES_DIR, filename), buf);
    clearHeroCache();
    console.log(`[heroes] Foto hero diunggah: ${filename} (${buf.length} bytes)`);

    res.status(201).json({ ok: true, filename, url: `/api/heroes/preview/${filename}`, size: buf.length });
  } catch (err) {
    next(err);
  }
});

/** POST /api/heroes/suggest-prompt — generate ide prompt foto 1:1 dengan posisi objek kanan atas */
router.post('/suggest-prompt', async (req, res, next) => {
  try {
    const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
    const prompt = await generateHeroPromptIdea({ topic });
    res.json({ ok: true, prompt });
  } catch (err) {
    next(err);
  }
});

/** DELETE /api/heroes/:filename — hapus hero image */
router.delete('/:filename', async (req, res, next) => {
  try {
    const safe = path.basename(req.params.filename);
    const filePath = path.join(HEROES_DIR, safe);
    if (!fsSync.existsSync(filePath)) {
      return res.status(404).json({ error: 'File tidak ditemukan.' });
    }
    await fs.unlink(filePath);
    clearHeroCache();
    console.log(`[heroes] Hero dihapus: ${safe}`);
    res.json({ ok: true, deleted: safe });
  } catch (err) {
    next(err);
  }
});

export default router;
