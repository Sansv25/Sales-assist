/**
 * imageGen.js — NVIDIA NIM Image Generation Service
 * Model utama: black-forest-labs/flux.2-klein-4b (~5 detik, cepat & stabil)
 * Cadangan cepat: black-forest-labs/flux-3-image-klein (~6 detik)
 * Legacy: flux.1-schnell, flux.1-dev (auto-fallback ke model aktif jika timeout)
 * Response format: { artifacts: [{ base64: "...", finish_reason: "SUCCESS" }] }
 */

import { config } from '../config.js';
import { enhanceHeroPrompt } from './llm.js';

const MODELS = {
  'flux2-klein': {
    url: 'https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.2-klein-4b',
    timeoutMs: 35000,
    buildPayload: ({ prompt, width, height }) => ({ prompt, width, height }),
  },
  'flux3-klein': {
    url: 'https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux-3-image-klein',
    timeoutMs: 35000,
    buildPayload: ({ prompt, width, height }) => ({ prompt, width, height }),
  },
  schnell: {
    url: 'https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-schnell',
    timeoutMs: 25000,
    buildPayload: ({ prompt, width, height, steps, cfgScale }) => ({
      prompt,
      mode: 'base',
      cfg_scale: cfgScale ?? 0,
      width,
      height,
      steps: steps ?? 4,
    }),
  },
  dev: {
    url: 'https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-dev',
    timeoutMs: 30000,
    buildPayload: ({ prompt, width, height, steps, cfgScale }) => ({
      prompt,
      mode: 'base',
      cfg_scale: cfgScale ?? 3.5,
      width,
      height,
      steps: steps ?? 20,
    }),
  },
};

const FALLBACK_ORDER = ['flux2-klein', 'flux3-klein'];

async function callNvidiaImageModel({ apiKey, prompt, width, height, steps, cfgScale, modelName }) {
  const modelCfg = MODELS[modelName] ?? MODELS['flux2-klein'];
  const payload = modelCfg.buildPayload({ prompt, width, height, steps, cfgScale });

  console.log(`[imageGen] Generate image ${modelName}: "${prompt.slice(0, 70)}..." (${width}x${height})`);

  let res;
  try {
    res = await fetch(modelCfg.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(modelCfg.timeoutMs),
    });
  } catch (err) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      throw new Error(`NVIDIA Image API (${modelName}) timeout (${Math.round(modelCfg.timeoutMs / 1000)}s)`);
    }
    throw err;
  }

  const body = await res.text();
  if (!res.ok) {
    throw new Error(`NVIDIA Image API (${modelName}) error ${res.status}: ${body.slice(0, 300)}`);
  }

  let json;
  try {
    json = JSON.parse(body);
  } catch (e) {
    throw new Error(`Gagal parse response JSON: ${e.message}. Body: ${body.slice(0, 200)}`);
  }

  const b64 = json?.artifacts?.[0]?.base64 ?? json?.b64_json ?? json?.image;
  if (!b64) {
    throw new Error(`Response tidak memiliki field base64. Keys: ${Object.keys(json).join(', ')}`);
  }

  const buffer = Buffer.from(b64, 'base64');
  console.log(`[imageGen] Berhasil (${modelName}). Buffer size: ${buffer.length} bytes`);
  return buffer;
}

/**
 * Generate an image via NVIDIA FLUX API beserta metadata model yang dipakai.
 * Mendukung auto-enhance prompt via NVIDIA LLM dan auto-fallback ke flux2-klein / flux3-klein.
 */
export async function generateHeroImageWithMeta({
  prompt,
  width = 1024,
  height = 1024,
  steps,
  cfgScale,
  model = config.imageApiModel || 'flux2-klein',
  enhancePrompt = true,
}) {
  const apiKey = config.imageApiKey;
  if (!apiKey) throw new Error('IMAGE_API_KEY tidak dikonfigurasi di .env');

  const finalPrompt = enhancePrompt ? await enhanceHeroPrompt(prompt) : prompt.trim();
  const requestedModel = MODELS[model] ? model : 'flux2-klein';
  const attemptQueue = [requestedModel, ...FALLBACK_ORDER.filter((m) => m !== requestedModel)];

  let lastError = null;
  for (let i = 0; i < attemptQueue.length; i += 1) {
    const candidate = attemptQueue[i];
    try {
      const buffer = await callNvidiaImageModel({
        apiKey,
        prompt: finalPrompt,
        width,
        height,
        steps: candidate === requestedModel ? steps : undefined,
        cfgScale: candidate === requestedModel ? cfgScale : undefined,
        modelName: candidate,
      });
      return {
        buffer,
        modelUsed: candidate,
        fallbackFrom: i > 0 ? requestedModel : null,
        finalPrompt,
      };
    } catch (err) {
      lastError = err;
      if (i < attemptQueue.length - 1) {
        console.warn(`[imageGen] Model ${candidate} gagal (${err.message}), mencoba ${attemptQueue[i + 1]}...`);
      }
    }
  }

  throw lastError;
}

/**
 * Generate an image via NVIDIA FLUX API.
 * @returns {Promise<Buffer>} - JPEG image buffer
 */
export async function generateHeroImage(opts) {
  const { buffer } = await generateHeroImageWithMeta(opts);
  return buffer;
}
