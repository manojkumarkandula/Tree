// Database adapter.
// Production: PostgreSQL via `pg` (DATABASE_URL).
// Local dev without Postgres: embedded PGlite (real Postgres compiled to WASM) persisted in ./.data/pglite
import path from 'node:path';
import fs from 'node:fs';
import { config } from './config.js';
import { logger } from './logger.js';

let impl = null;

async function createPg() {
  const { default: pg } = await import('pg');
  let host = '';
  try { host = new URL(config.databaseUrl).hostname; } catch { /* reported below */ }
  if (!/^postgres(ql)?:\/\//i.test(config.databaseUrl) || !host || host === 'base') {
    throw new Error('DATABASE_URL is not a valid connection string. It must look like postgresql://user:password@host/dbname — check for missing or extra characters.');
  }
  logger.info(`connecting to postgres at ${host}`);
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined,
    max: config.dbPoolMax,
  });
  pool.on('error', (err) => logger.error('pg pool error', { err: err.message }));
  return {
    kind: 'postgres',
    query: (text, params) => pool.query(text, params),
    exec: (text) => pool.query(text),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({ query: (t, p) => client.query(t, p), exec: (t) => client.query(t) });
        await client.query('COMMIT');
        return result;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

async function createPglite() {
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = config.pgliteDir === 'memory' ? undefined : path.resolve(config.pgliteDir);
  if (dir) fs.mkdirSync(dir, { recursive: true });
  const db = dir ? new PGlite(dir) : new PGlite();
  await db.waitReady;
  const wrap = (q) => ({
    query: async (t, p) => { const r = await q.query(t, p); return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length }; },
    exec: (t) => q.exec(t),
  });
  return {
    kind: 'pglite',
    ...wrap(db),
    exec: (text) => db.exec(text),
    tx: (fn) => db.transaction((t) => fn(wrap(t))),
    close: () => db.close(),
  };
}

export async function initDb() {
  if (impl) return impl;
  if (config.databaseUrl) {
    impl = await createPg();
  } else {
    if (config.isProd) logger.warn('DATABASE_URL not set in production — falling back to embedded PGlite (data is NOT durable on Render).');
    impl = await createPglite();
  }
  logger.info(`database ready (${impl.kind})`);
  return impl;
}

export const db = {
  query: (t, p) => impl.query(t, p),
  exec: (t) => impl.exec(t),
  tx: (fn) => impl.tx(fn),
  get kind() { return impl?.kind; },
  close: () => impl?.close(),
};
