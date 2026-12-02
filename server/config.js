import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(ROOT_DIR, '.env'), quiet: true });

function parsePort(rawValue, fallback = 3000) {
  const parsed = Number.parseInt(rawValue ?? '', 10);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535) {
    return parsed;
  }
  return fallback;
}

export const config = {
  host: '127.0.0.1',
  port: parsePort(process.env.PORT, 3000),
  supabaseUrl: (process.env.SUPABASE_URL ?? '').trim(),
  supabaseServiceKey: (process.env.SUPABASE_SERVICE_KEY ?? '').trim(),
  llmProvider: (process.env.LLM_PROVIDER ?? 'openai').trim().toLowerCase(),
  llmApiKey: (process.env.LLM_API_KEY ?? '').trim(),
  llmModel: (process.env.LLM_MODEL ?? 'gpt-4o-mini').trim(),
  imageApiKey: (process.env.IMAGE_API_KEY ?? '').trim(),
  imageApiModel: (process.env.IMAGE_API_MODEL ?? 'flux2-klein').trim(),
};

export function hasSupabaseConfig() {
  return Boolean(config.supabaseUrl && config.supabaseServiceKey);
}

export function hasLlmConfig() {
  return Boolean(config.llmProvider && config.llmApiKey && config.llmModel);
}
