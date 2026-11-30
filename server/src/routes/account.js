import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { db } from '../db.js';
import { config } from '../config.js';
import {
  createSession, destroySession, hashPassword, verifyPassword, validatePasswordStrength, requireRole,
} from '../auth.js';
import { parse, loginSchema, setupSchema, userCreate, userUpdate, settingsUpdate } from '../schemas.js';
import { audit, getSettings, HttpError } from '../services.js';
import { loadDemoData, clearDemoData } from '../seed.js';

export const account = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const admin = requireRole('admin');

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'rate_limited', message: 'Too many attempts. Please wait 15 minutes and try again.' },
});

let _dummy;
const dummyHash = async () => (_dummy ??= await hashPassword('not-a-real-password-0'));
const publicUser = (u) => u && ({ id: u.id, email: u.email, display_name: u.display_name, role: u.role, person_id: u.person_id });

account.get('/auth/me', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ user: publicUser(req.user) });
});

account.get('/auth/setup-status', wrap(async (_req, res) => {
  const { rows } = await db.query('SELECT count(*)::int AS n FROM users');
  res.json({ needsSetup: rows[0].n === 0, tokenRequired: !!config.setupToken });
}));

// First-run: create the initial administrator. Only works while there are zero users.
account.post('/auth/setup', authLimiter, wrap(async (req, res) => {
  const d = parse(setupSchema, req.body, res);
  if (!d) return;
  if (config.setupToken && d.setup_token !== config.setupToken) return res.status(403).json({ error: 'forbidden', message: 'Invalid setup token.' });
  if (config.isProd && !config.setupToken) return res.status(403).json({ error: 'forbidden', message: 'Set SETUP_TOKEN (or ADMIN_EMAIL/ADMIN_PASSWORD) in the environment to enable first-run setup in production.' });
  const pwErr = validatePasswordStrength(d.password);
  if (pwErr) return res.status(400).json({ error: 'validation', message: pwErr });
  const user = await db.tx(async (t) => {
    await t.query('LOCK TABLE users IN EXCLUSIVE MODE').catch(() => {});
    const { rows } = await t.query('SELECT count(*)::int AS n FROM users');
    if (rows[0].n > 0) throw new HttpError(409, 'already_setup', 'Setup has already been completed.');
    const id = crypto.randomUUID();
    const ins = await t.query('INSERT INTO users(id,email,password_hash,display_name,role) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [id, d.email.toLowerCase(), await hashPassword(d.password), d.display_name || 'Administrator', 'admin']);
    await audit(t, ins.rows[0], 'user', id, 'setup-admin', null, { email: d.email });
    return ins.rows[0];
  });
  await createSession(res, user.id, req.get('user-agent'));
  res.status(201).json({ user: publicUser(user) });
}));

account.post('/auth/login', authLimiter, wrap(async (req, res) => {
  const d = parse(loginSchema, req.body, res);
  if (!d) return;
  const generic = { error: 'invalid_credentials', message: 'Email or password is incorrect.' };
  const u = (await db.query('SELECT * FROM users WHERE email=$1', [d.email.toLowerCase()])).rows[0];
  if (!u) { await verifyPassword(d.password, await dummyHash()); return res.status(401).json(generic); } // equalise timing
  if (u.locked_until && new Date(u.locked_until) > new Date()) return res.status(423).json({ error: 'locked', message: 'Account temporarily locked after repeated failures. Try again later.' });
  const ok = await verifyPassword(d.password, u.password_hash);
  if (!ok || !u.is_active) {
    const fails = u.failed_logins + 1;
    await db.query('UPDATE users SET failed_logins=$2, locked_until=$3 WHERE id=$1',
      [u.id, fails >= 8 ? 0 : fails, fails >= 8 ? new Date(Date.now() + 15 * 60_000).toISOString() : null]);
    return res.status(401).json(generic);
  }
  await db.query('UPDATE users SET failed_logins=0, locked_until=NULL, last_login_at=now() WHERE id=$1', [u.id]);
  await createSession(res, u.id, req.get('user-agent'));
  res.json({ user: publicUser(u) });
}));

account.post('/auth/logout', wrap(async (req, res) => {
  await destroySession(req, res);
  res.json({ ok: true });
}));

account.post('/auth/change-password', requireRole('viewer'), authLimiter, wrap(async (req, res) => {
  const { current, next: nextPw } = req.body || {};
  const u = (await db.query('SELECT * FROM users WHERE id=$1', [req.user.id])).rows[0];
  if (!(await verifyPassword(String(current || ''), u.password_hash))) return res.status(400).json({ error: 'invalid', message: 'Current password is incorrect.' });
  const err = validatePasswordStrength(nextPw);
  if (err) return res.status(400).json({ error: 'validation', message: err });
  await db.query('UPDATE users SET password_hash=$2 WHERE id=$1', [u.id, await hashPassword(nextPw)]);
  await db.query('DELETE FROM sessions WHERE user_id=$1', [u.id]);
  await createSession(res, u.id, req.get('user-agent'));
  await audit(db, req.user, 'user', u.id, 'change-password', null, null);
  res.json({ ok: true });
}));

// ---------- User & permission management (admin) ----------
account.get('/users', admin, wrap(async (_req, res) => {
  const { rows } = await db.query('SELECT id,email,display_name,role,is_active,person_id,created_at,last_login_at FROM users ORDER BY created_at');
  res.json(rows);
}));

account.post('/users', admin, wrap(async (req, res) => {
  const d = parse(userCreate, req.body, res);
  if (!d) return;
  const err = validatePasswordStrength(d.password);
  if (err) return res.status(400).json({ error: 'validation', message: err });
  const exists = await db.query('SELECT 1 FROM users WHERE email=$1', [d.email.toLowerCase()]);
  if (exists.rows.length) return res.status(409).json({ error: 'duplicate', message: 'A user with this email already exists.' });
  const id = crypto.randomUUID();
  const { rows } = await db.query('INSERT INTO users(id,email,password_hash,display_name,role) VALUES ($1,$2,$3,$4,$5) RETURNING id,email,display_name,role,is_active,created_at',
    [id, d.email.toLowerCase(), await hashPassword(d.password), d.display_name || '', d.role]);
  await audit(db, req.user, 'user', id, 'create', null, rows[0]);
  res.status(201).json(rows[0]);
}));

account.patch('/users/:id', admin, wrap(async (req, res) => {
  const d = parse(userUpdate, req.body, res);
  if (!d) return;
  const cur = (await db.query('SELECT id,email,display_name,role,is_active,person_id FROM users WHERE id=$1', [req.params.id])).rows[0];
  if (!cur) return res.status(404).json({ error: 'not_found', message: 'User not found.' });
  if (cur.id === req.user.id && ((d.role && d.role !== 'admin') || d.is_active === false)) {
    return res.status(400).json({ error: 'invalid', message: 'You cannot demote or deactivate your own account.' });
  }
  if (d.password !== undefined) {
    const err = validatePasswordStrength(d.password);
    if (err) return res.status(400).json({ error: 'validation', message: err });
    await db.query('UPDATE users SET password_hash=$2 WHERE id=$1', [cur.id, await hashPassword(d.password)]);
    await db.query('DELETE FROM sessions WHERE user_id=$1', [cur.id]);
  }
  const cols = ['display_name', 'role', 'is_active', 'person_id'].filter((c) => d[c] !== undefined);
  let row = cur;
  if (cols.length) {
    row = (await db.query(`UPDATE users SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(', ')} WHERE id=$1 RETURNING id,email,display_name,role,is_active,person_id`,
      [cur.id, ...cols.map((c) => d[c])])).rows[0];
  }
  if (d.is_active === false || d.role) await db.query('DELETE FROM sessions WHERE user_id=$1', [cur.id]);
  await audit(db, req.user, 'user', cur.id, 'update', cur, { ...row, passwordChanged: d.password !== undefined });
  res.json(row);
}));

account.delete('/users/:id', admin, wrap(async (req, res) => {
  if (req.params.id === req.user.id) return res.status(400).json({ error: 'invalid', message: 'You cannot delete your own account.' });
  const cur = (await db.query('DELETE FROM users WHERE id=$1 RETURNING id,email,role', [req.params.id])).rows[0];
  if (!cur) return res.status(404).json({ error: 'not_found', message: 'User not found.' });
  await audit(db, req.user, 'user', cur.id, 'delete', cur, null);
  res.json({ ok: true });
}));

// ---------- Application settings ----------
account.get('/settings', wrap(async (_req, res) => res.json(await getSettings())));

account.put('/settings', admin, wrap(async (req, res) => {
  const d = parse(settingsUpdate, req.body, res);
  if (!d) return;
  const before = await getSettings();
  for (const [k, v] of Object.entries(d)) {
    await db.query('INSERT INTO settings(key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [k, JSON.stringify(v)]);
  }
  const after = await getSettings();
  await audit(db, req.user, 'settings', 'app', 'update', before, after);
  res.json(after);
}));

// ---------- Demonstration data & backup (admin) ----------
account.post('/admin/demo/clear', admin, wrap(async (req, res) => {
  const n = await clearDemoData();
  await audit(db, req.user, 'demo', 'all', 'clear', null, { removed: n });
  res.json({ removed: n });
}));

account.post('/admin/demo/load', admin, wrap(async (req, res) => {
  const n = await loadDemoData();
  await audit(db, req.user, 'demo', 'all', 'load', null, { added: n });
  res.json({ added: n });
}));

account.get('/admin/export', admin, wrap(async (_req, res) => {
  const [persons, pc, unions, events] = await Promise.all(['persons', 'parent_child', 'unions', 'events'].map((t) => db.query(`SELECT * FROM ${t}`)));
  res.set('Content-Disposition', `attachment; filename="family-export-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json({ exportedAt: new Date().toISOString(), persons: persons.rows, parentChild: pc.rows, unions: unions.rows, events: events.rows });
}));

account.get('/admin/stats', admin, wrap(async (_req, res) => {
  const q = async (s) => (await db.query(s)).rows[0].n;
  res.json({
    users: await q('SELECT count(*)::int n FROM users'),
    persons: await q('SELECT count(*)::int n FROM persons WHERE deleted_at IS NULL'),
    deleted: await q('SELECT count(*)::int n FROM persons WHERE deleted_at IS NOT NULL'),
    changes: await q('SELECT count(*)::int n FROM change_log'),
    photos: await q('SELECT count(*)::int n FROM photos'),
    demo: await q('SELECT count(*)::int n FROM persons WHERE is_demo AND deleted_at IS NULL'),
    database: db.kind,
  });
}));
