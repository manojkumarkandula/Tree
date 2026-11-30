import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { logger } from './logger.js';
import { db, initDb } from './db.js';
import { migrate } from './migrate.js';
import { loadUser, requireCsrfHeader, bootstrapAdminFromEnv } from './auth.js';
import { seedIfEmpty } from './seed.js';
import { family } from './routes/family.js';
import { account } from './routes/account.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const clientDist = path.join(root, 'client', 'dist');

export async function createApp() {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
        workerSrc: ["'self'"],
        manifestSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: config.isProd ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  }));
  app.use(compression());
  app.use(cookieParser());
  app.use(express.json({ limit: '256kb' }));

  const api = express.Router();
  api.use(rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-7', legacyHeaders: false }));
  api.use(requireCsrfHeader);
  api.use(loadUser);
  api.get('/health', async (_req, res) => {
    await db.query('SELECT 1');
    res.json({ ok: true, database: db.kind, time: new Date().toISOString() });
  });
  api.use(account);
  api.use(family);
  api.use((_req, res) => res.status(404).json({ error: 'not_found', message: 'Unknown API endpoint.' }));
  app.use('/api', api);

  // Static PWA build
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist, {
      index: false,
      setHeaders(res, file) {
        const name = path.basename(file);
        if (name === 'sw.js' || name.startsWith('workbox-') || name === 'manifest.webmanifest' || name.endsWith('.html')) {
          res.set('Cache-Control', 'no-cache');
        } else if (file.includes(`${path.sep}assets${path.sep}`)) {
          res.set('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
      res.set('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => res.type('text').send('API running. Build the client with `npm run build` or run `npm run dev:client`.'));
  }

  // Error handler — never leak internals
  app.use((err, req, res, _next) => {
    if (err.status && err.code) return res.status(err.status).json({ error: err.code, message: err.message, ...err.extra });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'too_large', message: 'Upload is too large.' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json', message: 'Malformed JSON.' });
    if (err.code === '23505') return res.status(409).json({ error: 'duplicate', message: 'This record already exists.' });
    if (err.code === '23503') return res.status(400).json({ error: 'invalid_reference', message: 'A referenced record does not exist.' });
    if (err.code === '23514') return res.status(400).json({ error: 'invalid', message: 'The data violates a database rule.' });
    logger.error('unhandled error', { path: req.path, method: req.method, err: err.message, stack: config.isProd ? undefined : err.stack });
    res.status(500).json({ error: 'server_error', message: 'Something went wrong. Please try again.' });
  });
  return app;
}

export async function start() {
  await initDb();
  await migrate();
  await bootstrapAdminFromEnv(logger);
  await seedIfEmpty(config.seedDemo);
  const app = await createApp();
  const server = app.listen(config.port, () => logger.info(`Family Heritage listening on http://localhost:${config.port}`));
  const sweep = setInterval(() => db.query('DELETE FROM sessions WHERE expires_at < now()').catch(() => {}), 3600_000);
  const shutdown = async (sig) => {
    logger.info(`${sig} received, shutting down`);
    clearInterval(sweep);
    server.close(async () => { await db.close(); process.exit(0); });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (e) => logger.error('unhandledRejection', { err: String(e?.stack || e) }));
  return server;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  start().catch((e) => { logger.error('startup failed', { err: e.stack || e.message }); process.exit(1); });
}
