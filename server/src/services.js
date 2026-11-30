// Shared data helpers: settings, audit log, privacy projection, graph integrity checks.
import { db } from './db.js';

export const DEFAULT_SETTINGS = {
  siteName: 'Family Heritage',
  tagline: 'Explore Your Family Heritage',
  hideLivingFromPublic: false,
  allowPublicView: true,
  positions: {},
};

export async function getSettings(q = db) {
  const { rows } = await q.query('SELECT key, value FROM settings');
  const s = { ...DEFAULT_SETTINGS };
  for (const r of rows) s[r.key] = r.value;
  return s;
}

export async function audit(q, user, entity, entityId, action, before, after) {
  await q.query(
    'INSERT INTO change_log(user_id, user_email, entity, entity_id, action, before, after) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [user?.id ?? null, user?.email ?? 'system', entity, String(entityId), action,
      before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null],
  );
}

const PERSON_PUBLIC_COLS = `id, first_name, middle_name, last_name, legal_name, nickname, alt_names, gender,
  birth_date, death_date, is_living, birth_place, current_location, nationality, occupation, biography,
  notes, branch, photo_id, privacy, birth_order, is_demo, version, created_at, updated_at`;
export { PERSON_PUBLIC_COLS };

/**
 * Projects a person row for the current viewer.
 * Signed-in users (any role) see everything. Anonymous visitors:
 *  - public  : full profile (living people may be reduced to "limited" via settings)
 *  - limited : name, gender, living flag, birth year only
 *  - private : anonymous placeholder (keeps the tree structure intact)
 */
export function projectPerson(p, viewer, settings) {
  if (viewer) return { ...p, _access: 'full' };
  let level = p.privacy;
  if (level === 'public' && settings.hideLivingFromPublic && p.is_living) level = 'limited';
  if (level === 'public') {
    const { notes, ...rest } = p; // internal notes are for signed-in family only
    return { ...rest, notes: '', _access: 'full' };
  }
  if (level === 'limited') {
    return {
      id: p.id, first_name: p.first_name, middle_name: '', last_name: p.last_name, legal_name: '', nickname: p.nickname,
      alt_names: '', gender: p.gender, birth_date: p.birth_date ? p.birth_date.slice(0, 4) : null,
      death_date: p.death_date ? p.death_date.slice(0, 4) : null, is_living: p.is_living, birth_place: '',
      current_location: '', nationality: '', occupation: '', biography: '', notes: '', branch: p.branch,
      photo_id: null, privacy: p.privacy, birth_order: p.birth_order, is_demo: p.is_demo, version: p.version, updated_at: p.updated_at, _access: 'limited',
    };
  }
  return {
    id: p.id, first_name: 'Private', middle_name: '', last_name: 'Person', legal_name: '', nickname: '', alt_names: '',
    gender: p.gender, birth_date: null, death_date: null, is_living: p.is_living, birth_place: '', current_location: '',
    nationality: '', occupation: '', biography: '', notes: '', branch: '', photo_id: null, privacy: 'private', birth_order: p.birth_order,
    is_demo: p.is_demo, version: p.version, updated_at: p.updated_at, _access: 'private',
  };
}

/** True when `ancestorId` is (transitively) a parent of `personId`. */
export async function isAncestor(q, ancestorId, personId) {
  const { rows } = await q.query(
    `WITH RECURSIVE anc(pid) AS (
        SELECT parent_id FROM parent_child WHERE child_id = $1
        UNION
        SELECT pc.parent_id FROM parent_child pc JOIN anc ON pc.child_id = anc.pid
     ) SELECT 1 FROM anc WHERE pid = $2 LIMIT 1`,
    [personId, ancestorId],
  );
  return rows.length > 0;
}

export async function personExists(q, id) {
  const { rows } = await q.query('SELECT 1 FROM persons WHERE id=$1 AND deleted_at IS NULL', [id]);
  return rows.length > 0;
}

export class HttpError extends Error {
  constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; this.extra = extra; }
}

/** Validates and inserts a parent→child edge (bidirectional by construction: one row serves both directions). */
export async function addParentChild(q, user, { id, parent_id, child_id, type = 'biological', notes = '' }) {
  if (parent_id === child_id) throw new HttpError(400, 'invalid', 'A person cannot be their own parent.');
  if (!(await personExists(q, parent_id)) || !(await personExists(q, child_id))) throw new HttpError(404, 'not_found', 'Person not found.');
  const dup = await q.query('SELECT id FROM parent_child WHERE parent_id=$1 AND child_id=$2', [parent_id, child_id]);
  if (dup.rows.length) throw new HttpError(409, 'duplicate', 'This parent–child relationship already exists.', { id: dup.rows[0].id });
  const rev = await q.query('SELECT 1 FROM parent_child WHERE parent_id=$1 AND child_id=$2', [child_id, parent_id]);
  if (rev.rows.length || (await isAncestor(q, child_id, parent_id))) {
    throw new HttpError(422, 'cycle', 'This would create a circular relationship (a person would become their own ancestor).');
  }
  const unionCheck = await q.query(
    `SELECT 1 FROM unions WHERE (partner1_id=$1 AND partner2_id=$2) OR (partner1_id=$2 AND partner2_id=$1)`, [parent_id, child_id]);
  if (unionCheck.rows.length) throw new HttpError(422, 'invalid', 'Spouses cannot also be recorded as parent and child.');
  const newId = id || crypto.randomUUID();
  const { rows } = await q.query(
    'INSERT INTO parent_child(id,parent_id,child_id,type,notes) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [newId, parent_id, child_id, type, notes || ''],
  );
  await audit(q, user, 'parent_child', newId, 'create', null, rows[0]);
  return rows[0];
}

export async function addUnion(q, user, data) {
  const { id, partner1_id, partner2_id } = data;
  if (partner1_id === partner2_id) throw new HttpError(400, 'invalid', 'A person cannot marry themselves.');
  if (!(await personExists(q, partner1_id)) || !(await personExists(q, partner2_id))) throw new HttpError(404, 'not_found', 'Person not found.');
  if ((await isAncestor(q, partner1_id, partner2_id)) || (await isAncestor(q, partner2_id, partner1_id))) {
    throw new HttpError(422, 'invalid', 'An ancestor and descendant cannot be recorded as partners.');
  }
  const dup = await q.query(
    `SELECT id FROM unions WHERE ((partner1_id=$1 AND partner2_id=$2) OR (partner1_id=$2 AND partner2_id=$1))
       AND coalesce(marriage_date,'') = coalesce($3,'')`,
    [partner1_id, partner2_id, data.marriage_date ?? null],
  );
  if (dup.rows.length) throw new HttpError(409, 'duplicate', 'This marriage record already exists.', { id: dup.rows[0].id });
  const newId = id || crypto.randomUUID();
  const { rows } = await q.query(
    `INSERT INTO unions(id,partner1_id,partner2_id,status,marriage_date,marriage_place,end_date,notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [newId, partner1_id, partner2_id, data.status || 'married', data.marriage_date ?? null, data.marriage_place || '', data.end_date ?? null, data.notes || ''],
  );
  await audit(q, user, 'union', newId, 'create', null, rows[0]);
  return rows[0];
}
