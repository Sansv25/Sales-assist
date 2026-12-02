import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { config, hasLlmConfig, hasSupabaseConfig } from './config.js';
import './db.js';
import { sseHandler } from './events.js';
import { getSchedulerStatus, startScheduler, stopScheduler } from './scheduler.js';
import settingsRouter from './routes/settings.js';
import packagesRouter from './routes/packages.js';
import areasRouter from './routes/areas.js';
import promosRouter from './routes/promos.js';
import cardsRouter from './routes/cards.js';
import prospectsRouter from './routes/prospects.js';
import templatesRouter from './routes/templates.js';
import statsRouter from './routes/stats.js';
import heroesRouter from './routes/heroes.js';
import { OUTPUT_DIR, closeBrochureBrowser } from './services/brochure.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');

const app = express();

app.use(express.json({ limit: '5mb' }));
app.use(express.static(PUBLIC_DIR));
app.use('/output', express.static(OUTPUT_DIR));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'sales-assistant-marketplace',
    supabaseConfigured: hasSupabaseConfig(),
    llmConfigured: hasLlmConfig(),
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/events', sseHandler);
app.get('/api/scheduler/status', async (_req, res) => {
  const status = await getSchedulerStatus();
  res.json(status);
});

app.use('/api/settings', settingsRouter);
app.use('/api/packages', packagesRouter);
app.use('/api/areas', areasRouter);
app.use('/api/promos', promosRouter);
app.use('/api/cards', cardsRouter);
app.use('/api/prospects', prospectsRouter);
app.use('/api/templates', templatesRouter);
app.use('/api/stats', statsRouter);
app.use('/api/heroes', heroesRouter);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
});

app.use((err, _req, res, _next) => {
  const status = Number.isInteger(err?.status) ? err.status : 500;
  console.error(`[server] Error (${status}):`, err?.message ?? err);
  res.status(status).json({
    error: err?.message || 'Terjadi kesalahan pada server.',
  });
});

process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[server] Uncaught exception:', err);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    stopScheduler();
    await closeBrochureBrowser();
    process.exit(0);
  });
}

const server = app.listen(config.port, config.host, () => {
  console.log(`[server] Berjalan di http://${config.host}:${config.port}`);
  startScheduler();
});

server.on('error', (err) => {
  console.error('[server] Gagal menjalankan server:', err.message);
  process.exitCode = 1;
});

export { app, server };
