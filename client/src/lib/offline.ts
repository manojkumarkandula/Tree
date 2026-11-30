// IndexedDB persistence: last synchronised tree snapshot + the pending-changes queue.
// Only data the current viewer is allowed to see is stored; credentials are never stored
// (the session lives in an httpOnly cookie the page cannot read).
import { openDB, type IDBPDatabase } from 'idb';
import type { TreeData, User } from './types';

export type OpType =
  | 'person.create' | 'person.update' | 'person.delete'
  | 'pc.create' | 'pc.update' | 'pc.delete'
  | 'union.create' | 'union.update' | 'union.delete'
  | 'event.create' | 'event.update' | 'event.delete';

export interface QueuedOp {
  qid: string;
  type: OpType;
  targetId?: string;
  body?: any;
  label: string;
  createdAt: string;
  status: 'pending' | 'syncing' | 'conflict' | 'failed' | 'auth';
  error?: string;
  serverCurrent?: any; // server version when a conflict was detected
  attempts: number;
}

let dbp: Promise<IDBPDatabase> | null = null;
function getDb() {
  dbp ??= openDB('family-heritage', 1, {
    upgrade(db) {
      db.createObjectStore('kv');
      db.createObjectStore('queue', { keyPath: 'qid' });
    },
  });
  return dbp;
}

export const store = {
  async getSnapshot(): Promise<TreeData | undefined> {
    try { return await (await getDb()).get('kv', 'snapshot'); } catch { return undefined; }
  },
  async setSnapshot(d: TreeData) { try { await (await getDb()).put('kv', d, 'snapshot'); } catch { /* storage full / private mode */ } },
  async clearSnapshot() { try { await (await getDb()).delete('kv', 'snapshot'); } catch { /* ignore */ } },
  async getUser(): Promise<User | null> { try { return (await (await getDb()).get('kv', 'user')) ?? null; } catch { return null; } },
  async setUser(u: User | null) { try { await (await getDb()).put('kv', u, 'user'); } catch { /* ignore */ } },
  async queue(): Promise<QueuedOp[]> {
    try { return ((await (await getDb()).getAll('queue')) as QueuedOp[]).sort((a, b) => a.createdAt.localeCompare(b.createdAt)); } catch { return []; }
  },
  async putOp(op: QueuedOp) { await (await getDb()).put('queue', op); },
  async removeOp(qid: string) { await (await getDb()).delete('queue', qid); },
};

export function opRequest(op: QueuedOp): { method: string; path: string; body?: any } {
  const id = op.targetId;
  switch (op.type) {
    case 'person.create': return { method: 'POST', path: '/persons', body: op.body };
    case 'person.update': return { method: 'PUT', path: `/persons/${id}`, body: op.body };
    case 'person.delete': return { method: 'DELETE', path: `/persons/${id}` };
    case 'pc.create': return { method: 'POST', path: '/parent-child', body: op.body };
    case 'pc.update': return { method: 'PATCH', path: `/parent-child/${id}`, body: op.body };
    case 'pc.delete': return { method: 'DELETE', path: `/parent-child/${id}` };
    case 'union.create': return { method: 'POST', path: '/unions', body: op.body };
    case 'union.update': return { method: 'PUT', path: `/unions/${id}`, body: op.body };
    case 'union.delete': return { method: 'DELETE', path: `/unions/${id}` };
    case 'event.create': return { method: 'POST', path: '/events', body: op.body };
    case 'event.update': return { method: 'PUT', path: `/events/${id}`, body: op.body };
    case 'event.delete': return { method: 'DELETE', path: `/events/${id}` };
  }
}

const blankPerson = {
  first_name: '', middle_name: '', last_name: '', legal_name: '', nickname: '', alt_names: '', gender: 'unknown' as const,
  birth_date: null, death_date: null, is_living: true, birth_place: '', current_location: '', nationality: '', occupation: '',
  biography: '', notes: '', branch: '', photo_id: null, privacy: 'public' as const, birth_order: null, is_demo: false, version: 1,
};

/** Applies queued (not yet synchronised) changes on top of the server snapshot, marking them `_pending`. */
export function applyQueue(base: TreeData, queue: QueuedOp[]): TreeData {
  if (!queue.length) return base;
  const d: TreeData = { ...base, persons: [...base.persons], parentChild: [...base.parentChild], unions: [...base.unions], events: [...base.events] };
  for (const op of queue) {
    const b = op.body ?? {};
    switch (op.type) {
      case 'person.create': {
        const { link, ...fields } = b;
        d.persons.push({ ...blankPerson, ...fields, _pending: true, _access: 'full' });
        if (link?.as === 'parent') d.parentChild.push({ id: 'local-' + op.qid, parent_id: b.id, child_id: link.personId, type: link.type || 'biological', _pending: true });
        if (link?.as === 'child') d.parentChild.push({ id: 'local-' + op.qid, parent_id: link.personId, child_id: b.id, type: link.type || 'biological', _pending: true });
        if (link?.as === 'spouse') d.unions.push({ id: 'local-' + op.qid, partner1_id: link.personId, partner2_id: b.id, status: link.unionStatus || 'married', marriage_date: null, marriage_place: '', end_date: null, notes: '', version: 1, _pending: true });
        break;
      }
      case 'person.update': {
        const { version, force, ...fields } = b;
        d.persons = d.persons.map((p) => (p.id === op.targetId ? { ...p, ...fields, _pending: true } : p));
        break;
      }
      case 'person.delete': {
        d.persons = d.persons.filter((p) => p.id !== op.targetId);
        d.parentChild = d.parentChild.filter((e) => e.parent_id !== op.targetId && e.child_id !== op.targetId);
        d.unions = d.unions.filter((u) => u.partner1_id !== op.targetId && u.partner2_id !== op.targetId);
        break;
      }
      case 'pc.create': d.parentChild.push({ notes: '', ...b, id: b.id, _pending: true }); break;
      case 'pc.update': d.parentChild = d.parentChild.map((e) => (e.id === op.targetId ? { ...e, ...b, _pending: true } : e)); break;
      case 'pc.delete': d.parentChild = d.parentChild.filter((e) => e.id !== op.targetId); break;
      case 'union.create': d.unions.push({ status: 'married', marriage_date: null, marriage_place: '', end_date: null, notes: '', version: 1, ...b, _pending: true }); break;
      case 'union.update': {
        const { version, force, ...fields } = b;
        d.unions = d.unions.map((u) => (u.id === op.targetId ? { ...u, ...fields, _pending: true } : u));
        break;
      }
      case 'union.delete': d.unions = d.unions.filter((u) => u.id !== op.targetId); break;
      case 'event.create': d.events.push({ person_id: null, place: '', description: '', event_date: null, ...b, _pending: true }); break;
      case 'event.update': d.events = d.events.map((e) => (e.id === op.targetId ? { ...e, ...b, _pending: true } : e)); break;
      case 'event.delete': d.events = d.events.filter((e) => e.id !== op.targetId); break;
    }
  }
  return d;
}
