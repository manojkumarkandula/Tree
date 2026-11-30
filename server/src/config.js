import 'dotenv/config';

const env = process.env;
const isProd = env.NODE_ENV === 'production';

export const config = {
  isProd,
  port: Number(env.PORT || 3000),
  databaseUrl: env.DATABASE_URL || '',
  databaseSsl: env.DATABASE_SSL === 'true',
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
