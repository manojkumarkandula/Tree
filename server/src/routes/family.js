import { Router } from 'express';
import express from 'express';
import { db } from '../db.js';
import { config } from '../config.js';
import { requireRole, hasRole } from '../auth.js';
import {
  parse, personCreate, personUpdate, parentChildCreate, parentChildUpdate, unionCreate, unionUpdate,
  eventCreate, eventUpdate, mergeSchema, personFields,
} from '../schemas.js';
import {
  getSettings, audit, projectPerson, PERSON_PUBLIC_COLS, addParentChild, addUnion, HttpError, isAncestor,
} from '../services.js';

export const family = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const editor = requireRole('editor');
const admin = requireRole('admin');

// ---------- Whole-tree snapshot (used for rendering, the relationship engine and offline cache) ----------
family.get('/tree', wrap(async (req, res) => {
  const settings = await getSettings();
  if (!settings.allowPublicView && !req.user) return res.status(401).json({ error: 'auth_required', message: 'This family tree is private. Please sign in.' });
  const [persons, pc, unions, events] = await Promise.all([
    db.query(`SELECT ${PERSON_PUBLIC_COLS} FROM persons WHERE deleted_at IS NULL ORDER BY birth_date NULLS LAST, last_name, first_name`),
    db.query(`SELECT pc.id, pc.parent_id, pc.child_id, pc.type, pc.notes FROM parent_child pc
                JOIN persons a ON a.id=pc.parent_id AND a.deleted_at IS NULL
                JOIN persons b ON b.id=pc.child_id AND b.deleted_at IS NULL`),
    db.query(`SELECT u.* FROM unions u
                JOIN persons a ON a.id=u.partner1_id AND a.deleted_at IS NULL
                JOIN persons b ON b.id=u.partner2_id AND b.deleted_at IS NULL`),
    db.query(`SELECT e.* FROM events e LEFT JOIN persons p ON p.id=e.person_id
               WHERE e.person_id IS NULL OR p.deleted_at IS NULL ORDER BY e.event_date NULLS LAST`),
  ]);
  const projected = persons.rows.map((p) => projectPerson(p, req.user, settings));
  const access = new Map(projected.map((p) => [p.id, p._access]));
  const visibleEvents = events.rows.filter((e) => !e.person_id || access.get(e.person_id) === 'full');
  const unionsOut = unions.rows.map((u) => {
    const hidden = !req.user && (access.get(u.partner1_id) !== 'full' || access.get(u.partner2_id) !== 'full');
    return hidden ? { ...u, marriage_place: '', notes: '', marriage_date: u.marriage_date?.slice(0, 4) ?? null, end_date: u.end_date?.slice(0, 4) ?? null } : u;
  });
  res.set('Cache-Control', 'no-store');
  res.json({
    persons: projected,
    parentChild: pc.rows,
    unions: unionsOut,
    events: visibleEvents,
    settings,
    viewerRole: req.user?.role ?? 'public',
    generatedAt: new Date().toISOString(),
  });
}));

family.get('/persons/:id', wrap(async (req, res) => {
  const settings = await getSettings();
  const { rows } = await db.query(`SELECT ${PERSON_PUBLIC_COLS}, deleted_at, merged_into FROM persons WHERE id=$1`, [req.params.id]);
  const p = rows[0];
  if (!p || (p.deleted_at && !hasRole(req.user, 'editor'))) return res.status(404).json({ error: 'not_found', message: 'Person not found.' });
  res.json(projectPerson(p, req.user, settings));
}));

// ---------- Person CRUD ----------
const PERSON_COLS = Object.keys(personFields);

family.post('/persons', editor, wrap(async (req, res) => {
  const data = parse(personCreate, req.body, res);
  if (!data) return;
  const result = await db.tx(async (t) => {
    const id = data.id || crypto.randomUUID();
    const exists = await t.query('SELECT 1 FROM persons WHERE id=$1', [id]);
    if (exists.rows.length) throw new HttpError(409, 'duplicate', 'A person with this id already exists.');
    const cols = PERSON_COLS.filter((c) => data[c] !== undefined);
    if (data.death_date && data.is_living === undefined) { cols.push('is_living'); data.is_living = false; }
    const vals = cols.map((c) => data[c]);
    const { rows } = await t.query(
      `INSERT INTO persons(id${cols.map((c) => ',' + c).join('')}) VALUES ($1${cols.map((_, i) => ',$' + (i + 2)).join('')}) RETURNING ${PERSON_PUBLIC_COLS}`,
      [id, ...vals],
    );
    await audit(t, req.user, 'person', id, 'create', null, rows[0]);
    let link = null;
    if (data.link) {
      const { as, personId, type, unionStatus } = data.link;
      if (as === 'parent') link = { parentChild: await addParentChild(t, req.user, { parent_id: id, child_id: personId, type }) };
      if (as === 'child') link = { parentChild: await addParentChild(t, req.user, { parent_id: personId, child_id: id, type }) };
      if (as === 'spouse') link = { union: await addUnion(t, req.user, { partner1_id: personId, partner2_id: id, status: unionStatus || 'married' }) };
    }
    return { person: rows[0], link };
  });
  res.status(201).json(result);
}));

family.put('/persons/:id', editor, wrap(async (req, res) => {
  const data = parse(personUpdate, req.body, res);
  if (!data) return;
  const out = await db.tx(async (t) => {
    const cur = (await t.query(`SELECT ${PERSON_PUBLIC_COLS} FROM persons WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`, [req.params.id])).rows[0];
    if (!cur) throw new HttpError(404, 'not_found', 'Person not found.');
    if (data.version && data.version !== cur.version && !data.force) {
      throw new HttpError(409, 'conflict', 'This profile was changed by someone else after you loaded it.', { current: cur });
    }
    const cols = PERSON_COLS.filter((c) => data[c] !== undefined);
    if (!cols.length) return cur;
    const sets = cols.map((c, i) => `${c}=$${i + 2}`).join(', ');
    const { rows } = await t.query(
      `UPDATE persons SET ${sets}, version=version+1, updated_at=now() WHERE id=$1 RETURNING ${PERSON_PUBLIC_COLS}`,
      [req.params.id, ...cols.map((c) => data[c])],
    );
    await audit(t, req.user, 'person', req.params.id, data.force ? 'update(force)' : 'update', cur, rows[0]);
    return rows[0];
  });
  res.json(out);
}));

// Soft delete: the person disappears from the tree, but no other person or record is touched.
// Their relationship rows are kept (hidden) so an administrator can restore everything.
family.delete('/persons/:id', editor, wrap(async (req, res) => {
  await db.tx(async (t) => {
    const cur = (await t.query(`SELECT ${PERSON_PUBLIC_COLS} FROM persons WHERE id=$1 AND deleted_at IS NULL`, [req.params.id])).rows[0];
    if (!cur) throw new HttpError(404, 'not_found', 'Person not found.');
    await t.query('UPDATE persons SET deleted_at=now(), version=version+1 WHERE id=$1', [req.params.id]);
    await audit(t, req.user, 'person', req.params.id, 'delete', cur, null);
  });
  res.json({ ok: true });
}));

family.get('/persons-deleted', admin, wrap(async (_req, res) => {
  const { rows } = await db.query(`SELECT id, first_name, last_name, deleted_at, merged_into FROM persons WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 200`);
  res.json(rows);
}));

family.post('/persons/:id/restore', admin, wrap(async (req, res) => {
  const { rows } = await db.query('UPDATE persons SET deleted_at=NULL, merged_into=NULL, version=version+1 WHERE id=$1 AND deleted_at IS NOT NULL RETURNING id', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'not_found', message: 'No deleted person with that id.' });
  await audit(db, req.user, 'person', req.params.id, 'restore', null, null);
  res.json({ ok: true });
}));

// ---------- Relationships ----------
family.post('/parent-child', editor, wrap(async (req, res) => {
  const data = parse(parentChildCreate, req.body, res);
  if (!data) return;
  const row = await db.tx((t) => addParentChild(t, req.user, data));
  res.status(201).json(row);
}));

family.patch('/parent-child/:id', editor, wrap(async (req, res) => {
  const data = parse(parentChildUpdate, req.body, res);
  if (!data) return;
  const cur = (await db.query('SELECT * FROM parent_child WHERE id=$1', [req.params.id])).rows[0];
  if (!cur) return res.status(404).json({ error: 'not_found', message: 'Relationship not found.' });
  const { rows } = await db.query('UPDATE parent_child SET type=coalesce($2,type), notes=coalesce($3,notes) WHERE id=$1 RETURNING *', [req.params.id, data.type ?? null, data.notes ?? null]);
  await audit(db, req.user, 'parent_child', req.params.id, 'update', cur, rows[0]);
  res.json(rows[0]);
}));

family.delete('/parent-child/:id', editor, wrap(async (req, res) => {
  const cur = (await db.query('DELETE FROM parent_child WHERE id=$1 RETURNING *', [req.params.id])).rows[0];
  if (!cur) return res.status(404).json({ error: 'not_found', message: 'Relationship not found.' });
  await audit(db, req.user, 'parent_child', req.params.id, 'delete', cur, null);
  res.json({ ok: true });
}));

family.post('/unions', editor, wrap(async (req, res) => {
  const data = parse(unionCreate, req.body, res);
  if (!data) return;
  const row = await db.tx((t) => addUnion(t, req.user, data));
  res.status(201).json(row);
}));

family.put('/unions/:id', editor, wrap(async (req, res) => {
  const data = parse(unionUpdate, req.body, res);
  if (!data) return;
  const out = await db.tx(async (t) => {
    const cur = (await t.query('SELECT * FROM unions WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0];
    if (!cur) throw new HttpError(404, 'not_found', 'Marriage record not found.');
    if (data.version && data.version !== cur.version && !data.force) throw new HttpError(409, 'conflict', 'This marriage record was changed by someone else.', { current: cur });
    const cols = ['status', 'marriage_date', 'marriage_place', 'end_date', 'notes'].filter((c) => data[c] !== undefined);
    if (!cols.length) return cur;
    const { rows } = await t.query(
      `UPDATE unions SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(', ')}, version=version+1, updated_at=now() WHERE id=$1 RETURNING *`,
      [req.params.id, ...cols.map((c) => data[c])],
    );
    await audit(t, req.user, 'union', req.params.id, 'update', cur, rows[0]);
    return rows[0];
  });
  res.json(out);
}));

family.delete('/unions/:id', editor, wrap(async (req, res) => {
  const cur = (await db.query('DELETE FROM unions WHERE id=$1 RETURNING *', [req.params.id])).rows[0];
  if (!cur) return res.status(404).json({ error: 'not_found', message: 'Marriage record not found.' });
  await audit(db, req.user, 'union', req.params.id, 'delete', cur, null);
  res.json({ ok: true });
}));

// ---------- Events ----------
family.post('/events', editor, wrap(async (req, res) => {
  const d = parse(eventCreate, req.body, res);
  if (!d) return;
  const id = d.id || crypto.randomUUID();
  const { rows } = await db.query(
    'INSERT INTO events(id,person_id,type,title,event_date,place,description) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
    [id, d.person_id ?? null, d.type, d.title, d.event_date ?? null, d.place || '', d.description || ''],
  );
  await audit(db, req.user, 'event', id, 'create', null, rows[0]);
  res.status(201).json(rows[0]);
}));

family.put('/events/:id', editor, wrap(async (req, res) => {
  const d = parse(eventUpdate, req.body, res);
  if (!d) return;
  const cur = (await db.query('SELECT * FROM events WHERE id=$1', [req.params.id])).rows[0];
  if (!cur) return res.status(404).json({ error: 'not_found', message: 'Event not found.' });
  const cols = ['person_id', 'type', 'title', 'event_date', 'place', 'description'].filter((c) => d[c] !== undefined);
  if (!cols.length) return res.json(cur);
  const { rows } = await db.query(`UPDATE events SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(', ')} WHERE id=$1 RETURNING *`, [req.params.id, ...cols.map((c) => d[c])]);
  await audit(db, req.user, 'event', req.params.id, 'update', cur, rows[0]);
  res.json(rows[0]);
}));

family.delete('/events/:id', editor, wrap(async (req, res) => {
  const cur = (await db.query('DELETE FROM events WHERE id=$1 RETURNING *', [req.params.id])).rows[0];
  if (!cur) return res.status(404).json({ error: 'not_found', message: 'Event not found.' });
  await audit(db, req.user, 'event', req.params.id, 'delete', cur, null);
  res.json({ ok: true });
}));

// ---------- Photos (stored in PostgreSQL → persistent across Render deploys, no ephemeral disk) ----------
const MAGIC = [
  { mime: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/png', test: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { mime: 'image/webp', test: (b) => b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP' },
];

family.post('/photos', editor, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: config.maxPhotoBytes }), wrap(async (req, res) => {
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || buf.length < 16) return res.status(400).json({ error: 'invalid', message: 'Upload a JPEG, PNG or WebP image.' });
  const kind = MAGIC.find((m) => m.test(buf));
  if (!kind) return res.status(400).json({ error: 'invalid', message: 'File content is not a supported image.' });
  const id = crypto.randomUUID();
  await db.query('INSERT INTO photos(id,mime,data,size_bytes) VALUES ($1,$2,$3,$4)', [id, kind.mime, buf, buf.length]);
  await audit(db, req.user, 'photo', id, 'upload', null, { size: buf.length, mime: kind.mime });
  res.status(201).json({ id, url: `/api/photos/${id}` });
}));

family.get('/photos/:id', wrap(async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(404).end();
  if (!req.user) {
    // Anonymous visitors may only load photos attached to a person whose profile is public to them.
    const settings = await getSettings();
    const { rows } = await db.query('SELECT privacy, is_living FROM persons WHERE photo_id=$1 AND deleted_at IS NULL', [req.params.id]);
    const ok = rows.some((p) => projectPerson({ ...p, id: '' }, null, settings)._access === 'full');
    if (!ok) return res.status(404).end();
  }
  const { rows } = await db.query('SELECT mime, data FROM photos WHERE id=$1', [req.params.id]);
  if (!rows[0]) return res.status(404).end();
  res.set('Content-Type', rows[0].mime);
  res.set('Cache-Control', req.user ? 'private, max-age=86400' : 'public, max-age=86400');
  res.set('X-Content-Type-Options', 'nosniff');
  res.send(Buffer.from(rows[0].data));
}));

// ---------- Duplicates & merge ----------
const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');

family.get('/duplicates', editor, wrap(async (_req, res) => {
  const { rows } = await db.query(`SELECT id, first_name, last_name, nickname, birth_date, gender, birth_place FROM persons WHERE deleted_at IS NULL`);
  const pairs = [];
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i], b = rows[j];
      if (!norm(a.first_name) || norm(a.first_name) !== norm(b.first_name)) continue;
      let score = 40;
      if (norm(a.last_name) === norm(b.last_name)) score += 30;
      const ya = a.birth_date?.slice(0, 4), yb = b.birth_date?.slice(0, 4);
      if (ya && yb) score += ya === yb ? 25 : Math.abs(ya - yb) <= 1 ? 10 : -40;
      if (a.gender !== 'unknown' && b.gender !== 'unknown' && a.gender !== b.gender) score -= 50;
      if (a.birth_place && norm(a.birth_place) === norm(b.birth_place)) score += 5;
      if (score >= 70) pairs.push({ a, b, score: Math.min(score, 100) });
    }
  }
  res.json(pairs.sort((x, y) => y.score - x.score).slice(0, 100));
}));

// Merge `removeId` into `keepId`: moves relationships (skipping duplicates and anything that would create
// a cycle), fills empty fields on the kept profile, then soft-deletes the merged profile with a pointer.
family.post('/persons/merge', editor, wrap(async (req, res) => {
  const d = parse(mergeSchema, req.body, res);
  if (!d) return;
  if (d.keepId === d.removeId) return res.status(400).json({ error: 'invalid', message: 'Choose two different people.' });
  const report = await db.tx(async (t) => {
    const [keep, rem] = await Promise.all([d.keepId, d.removeId].map(async (id) => (await t.query(`SELECT ${PERSON_PUBLIC_COLS} FROM persons WHERE id=$1 AND deleted_at IS NULL`, [id])).rows[0]));
    if (!keep || !rem) throw new HttpError(404, 'not_found', 'Person not found.');
    const skipped = [];
    const pcs = (await t.query('SELECT * FROM parent_child WHERE parent_id=$1 OR child_id=$1', [rem.id])).rows;
    for (const pc of pcs) {
      const parent = pc.parent_id === rem.id ? keep.id : pc.parent_id;
      const child = pc.child_id === rem.id ? keep.id : pc.child_id;
      await t.query('DELETE FROM parent_child WHERE id=$1', [pc.id]);
      const dup = (await t.query('SELECT 1 FROM parent_child WHERE parent_id=$1 AND child_id=$2', [parent, child])).rows.length;
      if (parent === child || dup || (await isAncestor(t, child, parent))) { skipped.push({ kind: 'parent_child', row: pc }); continue; }
      await t.query('INSERT INTO parent_child(id,parent_id,child_id,type,notes) VALUES ($1,$2,$3,$4,$5)', [pc.id, parent, child, pc.type, pc.notes]);
    }
    const us = (await t.query('SELECT * FROM unions WHERE partner1_id=$1 OR partner2_id=$1', [rem.id])).rows;
    for (const u of us) {
      const p1 = u.partner1_id === rem.id ? keep.id : u.partner1_id;
      const p2 = u.partner2_id === rem.id ? keep.id : u.partner2_id;
      const dup = (await t.query('SELECT 1 FROM unions WHERE id<>$3 AND ((partner1_id=$1 AND partner2_id=$2) OR (partner1_id=$2 AND partner2_id=$1))', [p1, p2, u.id])).rows.length;
      if (p1 === p2 || dup) { await t.query('DELETE FROM unions WHERE id=$1', [u.id]); skipped.push({ kind: 'union', row: u }); continue; }
      await t.query('UPDATE unions SET partner1_id=$2, partner2_id=$3, version=version+1 WHERE id=$1', [u.id, p1, p2]);
    }
    await t.query('UPDATE events SET person_id=$1 WHERE person_id=$2', [keep.id, rem.id]);
    const fill = PERSON_COLS.filter((c) => !['gender', 'is_living', 'privacy'].includes(c) && (keep[c] === '' || keep[c] === null) && rem[c]);
    if (keep.gender === 'unknown' && rem.gender !== 'unknown') fill.push('gender');
    if (fill.length) await t.query(`UPDATE persons SET ${fill.map((c, i) => `${c}=$${i + 2}`).join(', ')} WHERE id=$1`, [keep.id, ...fill.map((c) => rem[c])]);
    await t.query('UPDATE persons SET version=version+1, updated_at=now() WHERE id=$1', [keep.id]);
    await t.query('UPDATE persons SET deleted_at=now(), merged_into=$2, version=version+1 WHERE id=$1', [rem.id, keep.id]);
    await audit(t, req.user, 'person', keep.id, 'merge', rem, { keepId: keep.id, filledFields: fill, skipped });
    return { keepId: keep.id, removedId: rem.id, filledFields: fill, skipped: skipped.length };
  });
  res.json(report);
}));

// ---------- Change history ----------
family.get('/history', editor, wrap(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const params = [];
  let where = '';
  if (req.query.entityId) { params.push(String(req.query.entityId)); where = `WHERE entity_id=$1`; }
  params.push(limit);
  const { rows } = await db.query(`SELECT * FROM change_log ${where} ORDER BY id DESC LIMIT $${params.length}`, params);
  res.json(rows);
}));
