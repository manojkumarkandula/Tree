// DEMONSTRATION DATA — a fictional five-generation family used to try the app immediately.
// Every row is flagged is_demo = true and can be removed in Admin → Settings → "Remove demo data".
// It does not represent any real family.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, initDb } from './db.js';
import { logger } from './logger.js';

import { people, parents, unions, events } from './demo-data.js';

export async function loadDemoData() {
  const ids = Object.fromEntries(people.map((p) => [p.key, crypto.randomUUID()]));
  await db.tx(async (t) => {
    for (const p of people) {
      await t.query(
        `INSERT INTO persons(id, first_name, middle_name, last_name, nickname, alt_names, gender, birth_date, death_date, is_living,
           birth_place, current_location, nationality, occupation, biography, branch, is_demo, privacy)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,true,'public')`,
        [ids[p.key], p.first, p.middle || '', p.last, p.nickname || '', p.alt || '', p.gender, p.birth, p.death, !p.death,
          p.birth_place || '', p.current || '', p.nationality || '', p.occupation || '', p.bio || '',
          ['carlos', 'elena', 'maria', 'luis', 'ana', 'carmen', 'mateo'].includes(p.key) ? 'Rivera' : 'Hale'],
      );
    }
    for (const [a, b, type] of parents) {
      await t.query('INSERT INTO parent_child(id,parent_id,child_id,type) VALUES ($1,$2,$3,$4)', [crypto.randomUUID(), ids[a], ids[b], type || 'biological']);
    }
    for (const [a, b, status, date, place, end] of unions) {
      await t.query('INSERT INTO unions(id,partner1_id,partner2_id,status,marriage_date,marriage_place,end_date) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [crypto.randomUUID(), ids[a], ids[b], status, date, place, end || null]);
    }
    for (const [who, type, title, date, place, desc] of events) {
      await t.query('INSERT INTO events(id,person_id,type,title,event_date,place,description,is_demo) VALUES ($1,$2,$3,$4,$5,$6,$7,true)',
        [crypto.randomUUID(), who ? ids[who] : null, type, title, date, place, desc]);
    }
    await t.query(`INSERT INTO settings(key,value) VALUES ('demoSeeded','true') ON CONFLICT (key) DO UPDATE SET value='true'`);
  });
  return people.length;
}

export async function clearDemoData() {
  return db.tx(async (t) => {
    await t.query('DELETE FROM events WHERE is_demo');
    const { rows } = await t.query('DELETE FROM persons WHERE is_demo RETURNING id'); // cascades to demo relationships only
    return rows.length;
  });
}

/** Seeds demo data once, on first start of an empty database. */
export async function seedIfEmpty(enabled) {
  if (!enabled) return;
  const seeded = await db.query(`SELECT 1 FROM settings WHERE key='demoSeeded'`);
  const count = await db.query('SELECT count(*)::int AS n FROM persons');
  if (seeded.rows.length || count.rows[0].n > 0) return;
  const n = await loadDemoData();
  logger.info(`demo family seeded (${n} people) — remove it in Admin → Settings`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const { migrate } = await import('./migrate.js');
  await initDb();
  await migrate();
  logger.info(`added ${await loadDemoData()} demo people`);
  await db.close();
}
