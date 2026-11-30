import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db } from './db.js';
import { config } from './config.js';

export const COOKIE = 'fh_session';
const ROLE_RANK = { viewer: 1, editor: 2, admin: 3 };

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export const hashPassword = (pw) => bcrypt.hash(pw, 12);
export const verifyPassword = (pw, hash) => bcrypt.compare(pw, hash);

export function validatePasswordStrength(pw) {
  if (typeof pw !== 'string' || pw.length < 10) return 'Password must be at least 10 characters.';
  if (pw.length > 200) return 'Password is too long.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Password must contain letters and numbers.';
  return null;
}

export async function createSession(res, userId, userAgent = '') {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + config.sessionDays * 86400_000);
  await db.query('INSERT INTO sessions(token_hash, user_id, expires_at, user_agent) VALUES ($1,$2,$3,$4)', [
    sha256(token), userId, expires.toISOString(), String(userAgent).slice(0, 300),
  ]);
  res.cookie(COOKIE, token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'lax',
    expires,
    path: '/',
  });
}

export async function destroySession(req, res) {
  const token = req.cookies?.[COOKIE];
  if (token) await db.query('DELETE FROM sessions WHERE token_hash=$1', [sha256(token)]);
  res.clearCookie(COOKIE, { path: '/' });
}

/** Attaches req.user (or null). Never throws for anonymous visitors. */
export async function loadUser(req, _res, next) {
  req.user = null;
  const token = req.cookies?.[COOKIE];
  if (!token) return next();
  try {
    const { rows } = await db.query(
      `SELECT u.id, u.email, u.display_name, u.role, u.is_active, u.person_id
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash=$1 AND s.expires_at > now()`,
      [sha256(token)],
    );
    if (rows[0]?.is_active) req.user = rows[0];
    next();
  } catch (e) {
    next(e);
  }
}

export const hasRole = (user, role) => !!user && (ROLE_RANK[user.role] || 0) >= ROLE_RANK[role];

export function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'auth_required', message: 'Please sign in.' });
    if (!hasRole(req.user, role)) return res.status(403).json({ error: 'forbidden', message: `This action requires the ${role} role.` });
    next();
  };
}

/**
 * CSRF mitigation: state-changing API calls must carry a custom header, which
 * cross-site HTML forms cannot send. Combined with SameSite=Lax cookies.
 */
export function requireCsrfHeader(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'fetch') return res.status(403).json({ error: 'csrf', message: 'Missing request header.' });
  next();
}

export async function bootstrapAdminFromEnv(logger) {
  if (!config.adminEmail || !config.adminPassword) return;
  const { rows } = await db.query('SELECT count(*)::int AS n FROM users');
  if (rows[0].n > 0) return;
  const err = validatePasswordStrength(config.adminPassword);
  if (err) { logger.warn(`ADMIN_PASSWORD rejected: ${err}`); return; }
  await db.query('INSERT INTO users(id,email,password_hash,display_name,role) VALUES ($1,$2,$3,$4,$5)', [
    crypto.randomUUID(), config.adminEmail.toLowerCase().trim(), await hashPassword(config.adminPassword), 'Administrator', 'admin',
  ]);
  logger.info(`initial administrator created from ADMIN_EMAIL (${config.adminEmail})`);
}
