// Integration tests: spawns the real server against a throw-away embedded Postgres (PGlite) directory.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 3950 + Math.floor(Math.random() * 40);
const BASE = `http://localhost:${PORT}/api`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fh-test-'));
const ADMIN = { email: 'admin@test.local', password: 'Admin-pass-12345' };
let proc;

function startServer() {
  return new Promise((resolve, reject) => {
    proc = spawn(process.execPath, ['server/src/index.js'], {
      env: { ...process.env, PORT: String(PORT), PGLITE_DIR: dataDir, DATABASE_URL: '', ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password, SEED_DEMO_DATA: 'true', NODE_ENV: 'test' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    const onData = (d) => { out += d; if (out.includes('listening')) resolve(); };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', (d) => { out += d; });
    proc.on('exit', (c) => c && reject(new Error('server exited: ' + out)));
    setTimeout(() => reject(new Error('timeout starting server: ' + out)), 60000);
  });
}
const stopServer = () => new Promise((r) => { proc.once('exit', r); proc.kill('SIGTERM'); });

class Client {
  cookie = '';
  async req(method, p, body, { csrf = true } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (csrf) headers['x-requested-with'] = 'fetch';
    if (this.cookie) headers.cookie = this.cookie;
    const res = await fetch(BASE + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  get(p) { return this.req('GET', p); }
  post(p, b, o) { return this.req('POST', p, b, o); }
  put(p, b) { return this.req('PUT', p, b); }
  del(p) { return this.req('DELETE', p); }
}

const anon = new Client();
const admin = new Client();
const P = (first, extra = {}) => ({ first_name: first, last_name: 'Test', gender: 'unknown', ...extra });

before(async () => {
  await startServer();
  const r = await admin.post('/auth/login', ADMIN);
  assert.equal(r.status, 200, JSON.stringify(r.body));
});
after(async () => { await stopServer(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test('public visitors can view the tree without logging in', async () => {
  const r = await anon.get('/tree');
  assert.equal(r.status, 200);
  assert.ok(r.body.persons.length >= 30, 'demo family is seeded');
  assert.equal(r.body.viewerRole, 'public');
});

test('public visitors cannot modify data', async () => {
  assert.equal((await anon.post('/persons', P('Intruder'))).status, 401);
  assert.equal((await anon.post('/parent-child', { parent_id: crypto.randomUUID(), child_id: crypto.randomUUID() })).status, 401);
});

test('state-changing requests without the CSRF header are refused', async () => {
  const r = await admin.post('/persons', P('NoHeader'), { csrf: false });
  assert.equal(r.status, 403);
});

test('logging in does not grant editing: viewer role is read-only', async () => {
  const mk = await admin.post('/users', { email: 'viewer@test.local', password: 'Viewer-pass-123', role: 'viewer' });
  assert.equal(mk.status, 201);
  const viewer = new Client();
  assert.equal((await viewer.post('/auth/login', { email: 'viewer@test.local', password: 'Viewer-pass-123' })).status, 200);
  assert.equal((await viewer.post('/persons', P('Nope'))).status, 403);
  assert.equal((await viewer.get('/users')).status, 403);
});

test('wrong password is rejected with a generic message', async () => {
  const c = new Client();
  const r = await c.post('/auth/login', { email: ADMIN.email, password: 'wrong-password-1' });
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'invalid_credentials');
});

test('admins can save tree positions; others cannot', async () => {
  const p = (await admin.post('/persons', P('Moved'))).body.person;
  const ok = await admin.put('/settings', { positions: { [p.id]: [120, -40] } });
  assert.equal(ok.status, 200);
  assert.deepEqual((await admin.get('/tree')).body.settings.positions[p.id], [120, -40]);
  assert.equal((await admin.put('/settings', { positions: { 'not-an-id': [1, 2] } })).status, 400);
  const anon = new Client();
  assert.ok([401, 403].includes((await anon.put('/settings', { positions: {} })).status));
});

test('child number (birth order) is saved, updated and validated', async () => {
  const p = (await admin.post('/persons', P('Second', { birth_order: 2 }))).body.person;
  assert.equal(p.birth_order, 2);
  const up = await admin.put(`/persons/${p.id}`, { birth_order: null, version: p.version });
  assert.equal(up.body.birth_order, null);
  assert.equal((await admin.post('/persons', P('Bad', { birth_order: 0 }))).status, 400);
});

test('adding a person and connecting parents/children is bidirectional', async () => {
  const parent = (await admin.post('/persons', P('Parent', { gender: 'female' }))).body.person;
  const child = (await admin.post('/persons', { ...P('Child'), link: { as: 'child', personId: parent.id } })).body;
  assert.ok(child.link.parentChild);
  const t = (await admin.get('/tree')).body;
  const edge = t.parentChild.find((e) => e.parent_id === parent.id && e.child_id === child.person.id);
  assert.ok(edge, 'one structured record links both people');
  const dup = await admin.post('/parent-child', { parent_id: parent.id, child_id: child.person.id });
  assert.equal(dup.status, 409, 'duplicate relationship rejected');
});

test('circular parent-child relationships are prevented', async () => {
  const a = (await admin.post('/persons', P('Gran'))).body.person;
  const b = (await admin.post('/persons', { ...P('Mum'), link: { as: 'child', personId: a.id } })).body.person;
  const c = (await admin.post('/persons', { ...P('Kid'), link: { as: 'child', personId: b.id } })).body.person;
  const r = await admin.post('/parent-child', { parent_id: c.id, child_id: a.id });
  assert.equal(r.status, 422);
  assert.equal(r.body.error, 'cycle');
  assert.equal((await admin.post('/parent-child', { parent_id: a.id, child_id: a.id })).status, 400);
  assert.equal((await admin.post('/unions', { partner1_id: a.id, partner2_id: c.id })).status, 422, 'ancestor cannot be spouse');
});

test('multiple spouses / marriages are supported', async () => {
  const p = (await admin.post('/persons', P('Multi', { gender: 'male' }))).body.person;
  const s1 = (await admin.post('/persons', { ...P('First'), link: { as: 'spouse', personId: p.id, unionStatus: 'divorced' } })).body.person;
  const s2 = (await admin.post('/persons', { ...P('Second'), link: { as: 'spouse', personId: p.id } })).body.person;
  const t = (await admin.get('/tree')).body;
  const mine = t.unions.filter((u) => u.partner1_id === p.id || u.partner2_id === p.id);
  assert.equal(mine.length, 2);
  assert.ok(mine.some((u) => u.status === 'divorced'));
  assert.ok([s1.id, s2.id].every((id) => mine.some((u) => u.partner2_id === id)));
});

test('unknown or incomplete information is accepted, invalid data is rejected', async () => {
  const r = await admin.post('/persons', { nickname: 'Granny Unknown' });
  assert.equal(r.status, 201);
  assert.equal(r.body.person.birth_date, null);
  const partial = await admin.post('/persons', P('Partial', { birth_date: '1931-04' }));
  assert.equal(partial.status, 201);
  assert.equal((await admin.post('/persons', P('Bad', { birth_date: '31/04/1931' }))).status, 400);
  assert.equal((await admin.post('/persons', {})).status, 400, 'needs some name');
  assert.equal((await admin.post('/persons', P('X', { gender: 'robot' }))).status, 400);
});

test('stale edits are detected (no silent overwrite) and can be forced', async () => {
  const p = (await admin.post('/persons', P('Versioned'))).body.person;
  const ok = await admin.put(`/persons/${p.id}`, { occupation: 'Baker', version: p.version });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.version, p.version + 1);
  const stale = await admin.put(`/persons/${p.id}`, { occupation: 'Smith', version: p.version });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.current.occupation, 'Baker');
  const forced = await admin.put(`/persons/${p.id}`, { occupation: 'Smith', version: p.version, force: true });
  assert.equal(forced.status, 200);
  assert.equal(forced.body.occupation, 'Smith');
});

test('deleting a person does not destroy unrelated records and can be restored', async () => {
  const a = (await admin.post('/persons', P('Keep'))).body.person;
  const b = (await admin.post('/persons', { ...P('Remove'), link: { as: 'child', personId: a.id } })).body.person;
  const c = (await admin.post('/persons', { ...P('Grandkid'), link: { as: 'child', personId: b.id } })).body.person;
  assert.equal((await admin.del(`/persons/${b.id}`)).status, 200);
  let t = (await admin.get('/tree')).body;
  assert.ok(t.persons.some((p) => p.id === a.id) && t.persons.some((p) => p.id === c.id), 'others untouched');
  assert.ok(!t.persons.some((p) => p.id === b.id));
  assert.equal((await admin.post(`/persons/${b.id}/restore`)).status, 200);
  t = (await admin.get('/tree')).body;
  assert.ok(t.parentChild.some((e) => e.parent_id === b.id && e.child_id === c.id), 'relationships come back with the restore');
});

test('duplicates can be merged safely', async () => {
  const parent = (await admin.post('/persons', P('Dad'))).body.person;
  const x = (await admin.post('/persons', { ...P('Dupe', { birth_date: '1970' }), link: { as: 'child', personId: parent.id } })).body.person;
  const y = (await admin.post('/persons', P('Dupe', { birth_date: '1970', occupation: 'Pilot' }))).body.person;
  const dups = (await admin.get('/duplicates')).body;
  assert.ok(dups.some((d) => [d.a.id, d.b.id].includes(x.id) && [d.a.id, d.b.id].includes(y.id)));
  const m = await admin.post('/persons/merge', { keepId: x.id, removeId: y.id });
  assert.equal(m.status, 200);
  const t = (await admin.get('/tree')).body;
  const kept = t.persons.find((p) => p.id === x.id);
  assert.equal(kept.occupation, 'Pilot', 'empty field filled from merged profile');
  assert.ok(!t.persons.some((p) => p.id === y.id));
});

test('private profiles are masked for public visitors', async () => {
  const p = (await admin.post('/persons', P('Secret', { privacy: 'private', occupation: 'Spy', birth_date: '1990-01-01' }))).body.person;
  const pub = (await anon.get('/tree')).body.persons.find((x) => x.id === p.id);
  assert.equal(pub.first_name, 'Private');
  assert.equal(pub.occupation, '');
  assert.equal(pub.birth_date, null);
  const full = (await admin.get('/tree')).body.persons.find((x) => x.id === p.id);
  assert.equal(full.occupation, 'Spy');
});

test('every change is recorded in the audit history', async () => {
  const h = await admin.get('/history?limit=500');
  assert.equal(h.status, 200);
  assert.ok(h.body.some((r) => r.action === 'merge'));
  assert.ok(h.body.some((r) => r.action === 'update(force)'));
});

test('data persists across a server restart (redeploy)', async () => {
  const p = (await admin.post('/persons', P('Durable'))).body.person;
  await stopServer();
  await startServer();
  const t = (await anon.get('/tree')).body;
  assert.ok(t.persons.some((x) => x.id === p.id));
  const seeded = t.persons.filter((x) => x.is_demo).length;
  assert.equal(seeded, 32, 'demo data is not seeded twice');
});
