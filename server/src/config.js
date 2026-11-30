import 'dotenv/config';

const env = process.env;

/**
 * Accepts a connection string pasted with common extras — surrounding quotes, `psql '…'`, `DATABASE_URL=…`,
 * spaces or line breaks — and returns just the postgres:// URL. Returns '' when none is set.
 */
export function cleanDatabaseUrl(raw = '') {
  let s = String(raw).trim();
  if (!s) return '';
  const m = s.match(/postgres(?:ql)?:\/\/[^\s'"`]+/i);
  if (m) s = m[0];
  // The ssl option below already handles encryption; drop sslmode/channel_binding so `pg` does not warn or override it.
  try {
    const u = new URL(s);
    for (const k of ['sslmode', 'channel_binding', 'uselibpqcompat']) u.searchParams.delete(k);
    s = u.toString();
  } catch { /* leave as is; startup reports a clear error */ }
  return s;
}

const isProd = env.NODE_ENV === 'production';

export const config = {
  isProd,
  port: Number(env.PORT || 3000),
  databaseUrl: cleanDatabaseUrl(env.DATABASE_URL),
  // SSL: on when DATABASE_SSL=true or the pasted URL asked for it (e.g. Neon's ?sslmode=require)
  databaseSsl: env.DATABASE_SSL === 'true' || /sslmode=(require|verify|prefer)/i.test(env.DATABASE_URL || ''),
  dbPoolMax: Number(env.DB_POOL_MAX || 10),
  pgliteDir: env.PGLITE_DIR || '.data/pglite',
  sessionDays: Number(env.SESSION_DAYS || 30),
  cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : isProd,
  // Initial administrator bootstrap (optional). Used once, when no users exist.
  adminEmail: env.ADMIN_EMAIL || '',
  adminPassword: env.ADMIN_PASSWORD || '',
  // If set, the web-based first-run setup requires this token (strongly recommended in production).
  setupToken: env.SETUP_TOKEN || '',
  seedDemo: env.SEED_DEMO_DATA === 'true', // off unless explicitly enabled (used by the test suite)
  maxPhotoBytes: Number(env.MAX_PHOTO_BYTES || 1_500_000),
  trustProxy: env.TRUST_PROXY ? Number(env.TRUST_PROXY) : (isProd ? 1 : 0),
};
