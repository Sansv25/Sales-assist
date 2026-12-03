import { z } from 'zod';
import { config, hasLlmConfig } from '../config.js';
import { formatRupiah } from './brochure.js';

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 2;

const OPENAI_COMPATIBLE_ENDPOINTS = {
  nvidia: 'https://integrate.api.nvidia.com/v1/chat/completions',
  openai: 'https://api.openai.com/v1/chat/completions',
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
};

const FORBIDDEN_CLAIMS = [
  'terbaik',
  'nomor 1',
  'no. 1',
  'no 1',
  'paling cepat',
  'garansi 100%',
  'unlimited',
  'testimoni',
];

const listingSchema = z.object({
  headline: z.string().trim().min(5, 'Headline terlalu pendek.').max(120, 'Headline maksimal 120 karakter.'),
  subheadline: z.string().trim().min(5, 'Subheadline terlalu pendek.').max(180, 'Subheadline maksimal 180 karakter.'),
  bullets: z
    .array(z.string().trim().min(3).max(160))
    .min(3, 'Minimal 3 poin keunggulan.')
    .max(5)
    .transform((arr) => arr.slice(0, 4)),
  title: z.string().trim().min(5, 'Judul terlalu pendek.').max(80, 'Judul maksimal 80 karakter.'),
  description: z
    .string()
    .trim()
    .min(20, 'Deskripsi terlalu pendek.')
    .max(2000, 'Deskripsi maksimal 2000 karakter.')
    .refine(
      (val) => {
        const lines = val
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        return lines.length >= 4 && lines.length <= 8;
      },
      { message: 'Deskripsi harus terdiri dari 4 sampai 8 baris.' }
    ),
});

const prospectDraftsSchema = z.object({
  comments: z
    .array(z.string().trim().min(5, 'Komentar terlalu pendek.').max(450, 'Komentar maksimal 450 karakter.'))
    .min(2, 'Harus menghasilkan minimal 2 variasi komentar.')
    .transform((arr) => arr.slice(0, 2)),
  dms: z
    .array(z.string().trim().min(15, 'DM terlalu pendek.').max(1200, 'DM maksimal 1200 karakter.'))
    .min(2, 'Harus menghasilkan minimal 2 variasi DM.')
    .transform((arr) => arr.slice(0, 2)),
});

function extractJsonObject(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new Error('Respons LLM kosong.');
  }

  let cleaned = rawText.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('Keluaran LLM bukan JSON yang valid.');
  }
}

function assertNoFabricatedClaims(outputText, sourceContext) {
  const outputLower = outputText.toLowerCase();
  const sourceLower = sourceContext.toLowerCase();

  for (const claim of FORBIDDEN_CLAIMS) {
    if (outputLower.includes(claim) && !sourceLower.includes(claim)) {
      throw new Error(`Keluaran LLM mengandung klaim di luar data input ("${claim}").`);
    }
  }
}

async function callOpenAiCompatible({
  endpoint,
  provider,
  apiKey,
  model,
  systemPrompt,
  userPrompt,
  timeoutMs,
  fetchImpl,
}) {
  const body = {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.3,
    max_tokens: 1200,
  };

  if (provider === 'nvidia' && /nemotron-3(\.5|-ultra)/i.test(model)) {
    body.chat_template_kwargs = { enable_thinking: false };
  }

  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} dari ${provider}: ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error(`Respons ${provider} tidak memiliki teks konten.`);
  }
  return content;
}

async function callGemini({ apiKey, model, systemPrompt, userPrompt, timeoutMs, fetchImpl }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: 1200,
        responseMimeType: 'application/json',
      },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} dari gemini: ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('Respons gemini tidak memiliki teks konten.');
  }
  return text;
}

async function callAnthropic({ apiKey, model, systemPrompt, userPrompt, timeoutMs, fetchImpl }) {
  const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 1200,
      temperature: 0.4,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} dari anthropic: ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const text = data?.content?.find((c) => c.type === 'text')?.text;
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('Respons anthropic tidak memiliki teks konten.');
  }
  return text;
}

async function invokeProvider({ systemPrompt, userPrompt, timeoutMs, fetchImpl }) {
  const provider = config.llmProvider;
  const apiKey = config.llmApiKey;
  const model = config.llmModel;

  if (!hasLlmConfig()) {
    throw new Error('Konfigurasi LLM (.env) belum lengkap: LLM_PROVIDER, LLM_API_KEY, atau LLM_MODEL kosong.');
  }

  const customBaseUrl = (process.env.LLM_BASE_URL ?? '').trim();
  if (customBaseUrl || OPENAI_COMPATIBLE_ENDPOINTS[provider]) {
    const endpoint = customBaseUrl
      ? `${customBaseUrl.replace(/\/+$/, '')}/chat/completions`
      : OPENAI_COMPATIBLE_ENDPOINTS[provider];
    return callOpenAiCompatible({
      endpoint,
      provider,
      apiKey,
      model,
      systemPrompt,
      userPrompt,
      timeoutMs,
      fetchImpl,
    });
  }

  if (provider === 'gemini') {
    return callGemini({ apiKey, model, systemPrompt, userPrompt, timeoutMs, fetchImpl });
  }
  if (provider === 'anthropic') {
    return callAnthropic({ apiKey, model, systemPrompt, userPrompt, timeoutMs, fetchImpl });
  }

  throw new Error(`Provider LLM tidak dikenal: ${provider}`);
}

async function callJsonWithRetry({
  label,
  systemPrompt,
  userPrompt,
  schema,
  validateExtra,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = fetch,
}) {
  let lastError = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const startedAt = Date.now();
    try {
      console.log(`[llm] ${label}: memanggil ${config.llmProvider} (${config.llmModel}) (percobaan ${attempt}/${MAX_ATTEMPTS})`);
      const promptForAttempt =
        attempt === 1
          ? userPrompt
          : `${userPrompt}\n\nCatatan perbaikan (percobaan sebelumnya ditolak karena: ${lastError?.message}): balas HANYA JSON valid persis sesuai skema.`;

      const rawText = await invokeProvider({
        systemPrompt,
        userPrompt: promptForAttempt,
        timeoutMs,
        fetchImpl,
      });
      const parsedJson = extractJsonObject(rawText);
      const result = schema.safeParse(parsedJson);
      if (!result.success) {
        const issue = result.error.issues?.[0];
        throw new Error(
          `Validasi skema gagal${issue?.path?.length ? ` (${issue.path.join('.')})` : ''}: ${issue?.message || 'format tidak sesuai'}`
        );
      }
      if (validateExtra) {
        validateExtra(result.data);
      }

      console.log(`[llm] ${label}: berhasil dalam ${Date.now() - startedAt} ms.`);
      return result.data;
    } catch (err) {
      const timeoutLabel = timeoutMs >= 1000 ? `${Math.round(timeoutMs / 1000)} detik` : `${timeoutMs} ms`;
      const msg = err?.name === 'TimeoutError' ? `Timeout melebihi ${timeoutLabel}.` : err?.message || 'Gagal memanggil LLM.';
      lastError = new Error(msg);
      console.warn(`[llm] ${label}: percobaan ${attempt} gagal (${msg})`);
    }
  }

  throw lastError;
}

export async function generateListing(input, options = {}) {
  const { pkg, area, promo, settings, avoidOpening } = input;
  const tone = settings?.tone === 'formal' ? 'formal dan profesional' : 'santai dan ramah';
  const targetLabel = pkg.target === 'kos' ? 'kos / kontrakan' : 'rumah';
  const installInfo =
    pkg.install_fee === 0
      ? 'Gratis biaya pasang'
      : pkg.install_fee !== null && pkg.install_fee !== undefined
        ? `Biaya pasang ${formatRupiah(pkg.install_fee)}`
        : 'Biaya pasang: tidak disebutkan (jangan mengarang angka)';

  const systemPrompt = [
    'Kamu penulis listing Facebook Marketplace untuk jasa internet WiFi di Bali.',
    'Gunakan HANYA fakta dari input (paket, kecepatan, harga, biaya pasang, area, promo, kontak).',
    'Jangan menambah angka, kecepatan lain, testimoni, atau klaim berlebihan (dilarang menulis: terbaik, nomor 1, paling cepat, garansi 100%, unlimited, gratis router kecuali tertulis di input).',
    `Bahasa Indonesia natural dengan gaya ${tone}.`,
    'Aturan panjang ketat:',
    '- headline: singkat dan jelas (maks 70 karakter)',
    '- subheadline: 1 kalimat ringkas (maks 110 karakter)',
    '- bullets: tepat 3 poin fakta singkat',
    '- title: maksimal 80 karakter (WAJIB <= 80 karakter)',
    '- description: tepat 4 sampai 8 baris teks (pisahkan tiap baris dengan newline \\n)',
    'Balas JSON saja: {"headline": "...", "subheadline": "...", "bullets": ["...","...","..."], "title": "... (maks 80 karakter)", "description": "... (4-8 baris)"}',
  ].join('\n');

  const inputLines = [
    `Nama Paket: ${pkg.name}`,
    `Kecepatan: ${pkg.speed_mbps} Mbps`,
    `Harga Bulanan: ${formatRupiah(pkg.price_monthly)}/bulan`,
    `Info Biaya Pasang: ${installInfo}`,
    `Target Pemasangan: ${targetLabel}`,
    pkg.notes ? `Catatan Paket: ${pkg.notes}` : null,
    `Area Target: ${area.name}`,
    area.notes ? `Catatan Area: ${area.notes}` : null,
    promo?.text ? `Promo: ${promo.text}` : 'Promo: tidak ada (jangan mengarang promo)',
    settings?.seller_name ? `Nama Usaha/Sales: ${settings.seller_name}` : null,
    settings?.whatsapp ? `WhatsApp Kontak: ${settings.whatsapp}` : null,
    avoidOpening ? `Variasi wajib: buat kalimat pembuka dan susunan deskripsi yang BERBEDA dari deskripsi sebelumnya ("${avoidOpening.slice(0, 120)}").` : null,
  ].filter(Boolean);

  const userPrompt = `Data listing WiFi:\n${inputLines.join('\n')}`;
  const sourceContext = inputLines.join(' ');

  return callJsonWithRetry({
    label: 'generateListing',
    systemPrompt,
    userPrompt,
    schema: listingSchema,
    timeoutMs: options.timeoutMs,
    fetchImpl: options.fetchImpl,
    validateExtra: (data) => {
      const combined = [data.headline, data.subheadline, ...data.bullets, data.title, data.description].join(' ');
      assertNoFabricatedClaims(combined, sourceContext);
    },
  });
}

export async function generateProspectDrafts(input, options = {}) {
  const { sourceText, label, tone = 'santai', packages = [], areas = [], settings = {} } = input;
  const toneText = tone === 'formal' ? 'formal dan sopan' : 'santai, ramah, dan sopan';

  const systemPrompt = [
    'Kamu membantu sales WiFi menulis balasan sopan untuk orang yang butuh internet.',
    'Tulis 2 variasi komentar (maks 2 kalimat per komentar) dan 2 variasi DM (3-5 kalimat per DM).',
    'Relevan dengan isi postingan, tidak memaksa/manipulatif, tidak mengaku punya data pribadi mereka,',
    'dan selalu minta izin terlebih dahulu sebelum mengirim detail paket.',
    'Gunakan hanya fakta paket/area/kontak dari konteks yang diberikan jika menyebut detail.',
    `Bahasa Indonesia natural dengan gaya ${toneText}.`,
    'Balas JSON saja: {"comments": ["...","..."], "dms": ["...","..."]}',
  ].join('\n');

  const pkgSummary = packages.length
    ? packages
        .slice(0, 5)
        .map((p) => `- ${p.name} (${p.speed_mbps} Mbps, ${formatRupiah(p.price_monthly)}/bln, target ${p.target})`)
        .join('\n')
    : '- (belum ada daftar paket spesifik)';

  const areaSummary = areas.length
    ? areas.slice(0, 8).map((a) => a.name).join(', ')
    : '(area belum dirinci)';

  const userPrompt = [
    label ? `Label prospek: ${label}` : null,
    `Teks postingan calon pelanggan:\n"""\n${sourceText.trim()}\n"""`,
    `Konteks paket tersedia:\n${pkgSummary}`,
    `Area layanan: ${areaSummary}`,
    settings?.seller_name ? `Nama sales/usaha: ${settings.seller_name}` : null,
  ]
    .filter(Boolean)
    .join('\n\n');

  const sourceContext = `${sourceText} ${pkgSummary} ${areaSummary} ${settings?.seller_name || ''}`;

  return callJsonWithRetry({
    label: 'generateProspectDrafts',
    systemPrompt,
    userPrompt,
    schema: prospectDraftsSchema,
    timeoutMs: options.timeoutMs,
    fetchImpl: options.fetchImpl,
    validateExtra: (data) => {
      const combined = [...data.comments, ...data.dms].join(' ');
      assertNoFabricatedClaims(combined, sourceContext);
    },
  });
}

const enhancedPromptSchema = z.object({
  prompt: z.string().trim().min(15).max(750),
});

const HERO_COMPOSITION_RULES = [
  'Write ONE single flowing paragraph in natural English prose (500-680 characters total, strictly under 720 characters; 4 concise sentences).',
  'Target layout: 1080x1080 square brochure where headline text covers the upper-left third and pricing tables cover the entire bottom half.',
  'Follow this exact 4-sentence foreground-first structure:',
  '1) Camera & foreground plane first: Start with "A 1:1 square aspect ratio, 24mm wide-angle lifestyle photograph taken 4 meters back across a broad, creamy out-of-focus [wooden tabletop / cafe counter / living room table / study desk] that fills the entire bottom half of the frame up to the middle."',
  '2) Subject & slim top anchor: "High in the upper-right quadrant behind the far edge of the table, a small-scale [SUBJECT], their heads close to the top border right beneath a slim wooden roof beam (or narrow bamboo eave / thin curtain valence) brushing the very top edge." Keep the top border element slim so subjects stay high.',
  '3) Upper-left negative space: "The entire upper-left side is calm, softly blurred sunlit tropical foliage (or soft warm wall bokeh / sheer linen bokeh) leaving clean layout space."',
  '4) Lighting & clean surfaces: "Warm Bali morning light, crisp focus on the subject, clean unmarked surfaces, blank screens, 1:1 square commercial lifestyle photography."',
  'Style constraints: write purely positive visual descriptions; omit bracketed section tags, omit percentage coordinates, omit camera tilt degree numbers (like 20 or 30 degrees), omit negative words (no/never/without), and omit quality buzzwords (photorealistic, 8k, masterpiece).',
].join('\n');

const HERO_IDEA_THEMES = [
  {
    foreground: 'wooden Bali cafe tabletop',
    subject: 'young Indonesian couple smiling together over an open laptop and iced coffee',
    topEdge: 'a slim wooden roof beam',
    leftBg: 'calm, softly blurred sunlit tropical foliage',
  },
  {
    foreground: 'teak villa desk surface',
    subject: 'Balinese creative freelancer typing cheerfully on a sleek laptop beside a ceramic mug',
    topEdge: 'a narrow bamboo eave',
    leftBg: 'calm, softly blurred sunlit palm leaves and warm cream wall bokeh',
  },
  {
    foreground: 'warm wooden kos study table',
    subject: 'Indonesian university student smiling while video-calling on a laptop with notebooks',
    topEdge: 'a thin curtain valence',
    leftBg: 'calm, softly blurred sunlit sheer white curtain bokeh',
  },
  {
    foreground: 'wide teak living room coffee table',
    subject: 'happy Indonesian family relaxing together on a sofa watching a tablet',
    topEdge: 'a slim timber ceiling beam',
    leftBg: 'calm, softly blurred warm sunlit living room wall bokeh',
  },
  {
    foreground: 'sleek matte desk surface',
    subject: 'young Indonesian gamer wearing a headset smiling at a glowing monitor setup',
    topEdge: 'a narrow minimalist wall shelf',
    leftBg: 'calm, softly blurred warm ambient studio wall bokeh',
  },
  {
    foreground: 'sunlit wooden terrace counter',
    subject: 'cheerful Indonesian woman working comfortably on a laptop with tropical garden behind',
    topEdge: 'a slim wooden pergola beam',
    leftBg: 'calm, softly blurred sunlit frangipani leaves and soft sky bokeh',
  },
];

function buildFallbackHeroPrompt({ topic = '', theme = HERO_IDEA_THEMES[0] } = {}) {
  const subject = topic.trim() || theme.subject;
  const prompt = [
    `A 1:1 square aspect ratio, 24mm wide-angle lifestyle photograph taken 4 meters back across a broad, creamy out-of-focus ${theme.foreground} that fills the entire bottom half of the frame up to the middle.`,
    `High in the upper-right quadrant behind the far edge of the table, a small-scale ${subject}, heads close to the top border right beneath ${theme.topEdge} brushing the very top edge.`,
    `The entire upper-left side is ${theme.leftBg} leaving clean layout space.`,
    'Warm Bali morning light, crisp focus on the subject, clean unmarked surfaces, blank screens, 1:1 square commercial lifestyle photography.',
  ].join(' ');
  return prompt.length <= 750 ? prompt : `${prompt.slice(0, 747).trimEnd()}...`;
}

/**
 * Menghasilkan ide prompt fotografi 1:1 siap pakai untuk model luar (Gemini/Imagen/FLUX)
 * dengan struktur foreground-first 24mm wide-angle (~4m) agar subjek berada di kuadran kanan atas.
 */
export async function generateHeroPromptIdea({ topic = '' } = {}, options = {}) {
  const randomTheme = HERO_IDEA_THEMES[Math.floor(Math.random() * HERO_IDEA_THEMES.length)];
  if (!hasLlmConfig()) {
    return buildFallbackHeroPrompt({ topic, theme: randomTheme });
  }

  const systemPrompt = [
    'You are a creative art director generating a ready-to-use 1:1 square photography prompt for an Indonesian fiber WiFi (ICONNET Bali) brochure hero.',
    HERO_COMPOSITION_RULES,
    'Reply ONLY with JSON: {"prompt":"..."}',
  ].join('\n');

  const cleanTopic = topic.trim();
  const userPrompt = cleanTopic.length >= 3
    ? `Create the 4-sentence foreground-first 24mm wide-angle 1:1 square photography prompt (500-680 chars, strictly under 720 chars) featuring this subject/setting: "${cleanTopic}".`
    : `Create the 4-sentence foreground-first 24mm wide-angle 1:1 square photography prompt (500-680 chars, strictly under 720 chars) inspired by: "${randomTheme.subject}" behind a "${randomTheme.foreground}".`;

  try {
    const data = await callJsonWithRetry({
      label: 'generateHeroPromptIdea',
      systemPrompt,
      userPrompt,
      schema: enhancedPromptSchema,
      timeoutMs: options.timeoutMs ?? 15_000,
      fetchImpl: options.fetchImpl,
    });
    return data.prompt;
  } catch (err) {
    console.warn(`[llm] generateHeroPromptIdea gagal, pakai fallback: ${err.message}`);
    return buildFallbackHeroPrompt({ topic: cleanTopic, theme: randomTheme });
  }
}

const groupPickSchema = z.object({
  selected: z.array(z.number().int()).max(20),
  reason: z.string().trim().max(400).optional(),
});

/**
 * Memilih grup Facebook yang cocok untuk listing WiFi. Hanya nama grup + jumlah anggota yang dikirim ke LLM.
 * groups: [{ id, name, members }]. Mengembalikan { ids, reason }.
 */
export async function pickGroupsWithLlm({ groups, area, target, title, maxGroups }, options = {}) {
  if (!hasLlmConfig()) throw new Error('LLM belum dikonfigurasi.');

  const systemPrompt = [
    'Kamu membantu penjual WiFi/internet rumahan di Bali memilih grup Facebook untuk memposting listing Marketplace.',
    `Pilih paling banyak ${maxGroups} grup dari daftar. Aturan:`,
    '- Utamakan RELEVANSI dulu: grup jual-beli umum, properti/kos/kontrakan/sewa, atau komunitas lokal Bali yang cocok dengan area listing.',
    '- Di antara yang relevan, pilih yang anggotanya lebih banyak.',
    '- Lewati grup yang tidak cocok untuk jasa internet: kendaraan (motor/mobil), lowongan kerja, hobi, hewan, game, politik, berita, konten dewasa, atau daerah lain di luar Bali.',
    '- Bila ragu, jangan dipilih. Lebih baik sedikit grup yang tepat.',
    'Balas JSON saja: {"selected":[id,...],"reason":"alasan singkat"}',
  ].join('\n');

  const list = groups.map((g) => `${g.id}. ${g.name} (${g.members} anggota)`).join('\n');
  const userPrompt = [
    `Listing: ${title || '(tanpa judul)'}`,
    `Target pelanggan: ${target || 'rumah'}`,
    `Area: ${area || 'Bali'}`,
    '',
    'Daftar grup:',
    list,
  ].join('\n');

  const data = await callJsonWithRetry({
    label: 'pickGroups',
    systemPrompt,
    userPrompt,
    schema: groupPickSchema,
    timeoutMs: options.timeoutMs ?? 20_000,
    fetchImpl: options.fetchImpl,
  });

  const valid = new Set(groups.map((g) => g.id));
  const ids = [...new Set(data.selected)].filter((id) => valid.has(id)).slice(0, maxGroups);
  return { ids, reason: data.reason ?? '' };
}
