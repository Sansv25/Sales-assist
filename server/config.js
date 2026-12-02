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

function parseBool(rawValue, fallback = false) {
  if (rawValue === undefined || rawValue === '') return fallback;
  return ['1', 'true', 'ya', 'yes'].includes(String(rawValue).trim().toLowerCase());
}

function parseIntInRange(rawValue, fallback, min, max) {
  const parsed = Number.parseInt(rawValue ?? '', 10);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

function parseList(rawValue) {
  return String(rawValue ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

// Kondisi: "Baru" dan "New" dianggap sama, supaya jalan di Facebook berbahasa Indonesia maupun Inggris.
function expandCondition(list) {
  const out = [...list];
  const lower = out.map((x) => x.toLowerCase());
  if (lower.includes('baru') && !lower.includes('new')) out.push('New');
  if (lower.includes('new') && !lower.includes('baru')) out.push('Baru');
  return out;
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
  // Bot upload Marketplace (Puppeteer)
  botProfileDir: path.join(ROOT_DIR, '.bot-profile'),
  botAutoPublish: parseBool(process.env.BOT_AUTO_PUBLISH, false),
  botMaxPerDay: parseIntInRange(process.env.BOT_MAX_PER_DAY, 5, 1, 50),
  botMinGapMin: parseIntInRange(process.env.BOT_MIN_GAP_MINUTES, 20, 1, 600),
  botMaxGapMin: parseIntInRange(process.env.BOT_MAX_GAP_MINUTES, 40, 1, 600),
  botCategory: String(process.env.BOT_CATEGORY ?? '').trim().toLowerCase() === 'none'
    ? []
    : parseList(process.env.BOT_CATEGORY || 'Miscellaneous'),
  botCondition: expandCondition(parseList(process.env.BOT_CONDITION || 'New,Baru')),
  botLocation: (process.env.BOT_LOCATION ?? '').trim(),
  botTagsEnabled: String(process.env.BOT_TAGS ?? 'auto').trim().toLowerCase() !== 'off',
  botTagsExtra: parseList(process.env.BOT_TAGS_EXTRA),
  botMaxTags: parseIntInRange(process.env.BOT_MAX_TAGS, 10, 1, 20),
  botGroupsEnabled: String(process.env.BOT_GROUPS ?? 'auto').trim().toLowerCase() !== 'off',
  botMaxGroups: parseIntInRange(process.env.BOT_MAX_GROUPS, 5, 1, 20),
  botGroupMinMembers: parseIntInRange(process.env.BOT_GROUP_MIN_MEMBERS, 5000, 0, 100000000),
};

export function hasSupabaseConfig() {
  return Boolean(config.supabaseUrl && config.supabaseServiceKey);
}

export function hasLlmConfig() {
  return Boolean(config.llmProvider && config.llmApiKey && config.llmModel);
}
