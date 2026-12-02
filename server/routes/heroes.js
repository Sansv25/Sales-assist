/**
 * heroes.js — Route manajemen hero images untuk brosur
 * GET    /api/heroes          → list semua hero image di folder assets/heroes/
 * POST   /api/heroes/generate → generate hero baru via NVIDIA FLUX.1-dev
 * DELETE /api/heroes/:filename → hapus satu hero image
 */

import express from 'express';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateHeroImageWithMeta } from '../services/imageGen.js';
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

/** POST /api/heroes/generate — generate hero baru via NVIDIA API */
router.post('/generate', async (req, res, next) => {
  try {
    const { prompt, width, height, steps, cfg_scale, model, enhancePrompt } = req.body ?? {};
    if (!prompt || typeof prompt !== 'string' || prompt.trim().length < 5) {
      return res.status(400).json({ error: 'Field "prompt" wajib diisi (min 5 karakter).' });
    }

    await ensureHeroesDir();

    // Buat nama file unik: hero-<timestamp>.jpg
    const ts = Date.now();
    const filename = `hero-${ts}.jpg`;
    const destPath = path.join(HEROES_DIR, filename);

    // Generate via NVIDIA API (auto-enhance LLM & auto-fallback jika endpoint sibuk)
    const { buffer: imageBuffer, modelUsed, fallbackFrom, finalPrompt } = await generateHeroImageWithMeta({
      prompt: prompt.trim(),
      width: Number(width) || 1024,
      height: Number(height) || 1024,
      steps: steps ? Number(steps) : undefined,
      cfgScale: cfg_scale !== undefined ? Number(cfg_scale) : undefined,
      model: model || 'flux2-klein',
      enhancePrompt: enhancePrompt !== false,
    });

    await fs.writeFile(destPath, imageBuffer);
    console.log(`[heroes] Hero baru disimpan: ${filename} (${imageBuffer.length} bytes, model=${modelUsed})`);

    // Bersihkan cache agar brosur berikutnya pakai hero baru
    clearHeroCache();

    res.json({
      ok: true,
      filename,
      url: `/api/heroes/preview/${filename}`,
      size: imageBuffer.length,
      modelUsed,
      fallbackFrom,
      finalPrompt,
    });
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
