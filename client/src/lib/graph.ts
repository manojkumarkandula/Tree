// In-memory family graph built from structured relationship records.
// One parent_child row = one directed edge; it serves both directions (parent→children, child→parents).
import type { FamilyEvent, ParentChild, ParentType, Person, TreeData, Union } from './types';

export interface ParentLink { id: string; type: ParentType; edgeId: string }
export interface PartnerLink { id: string; union: Union }

export class FamilyGraph {
  readonly persons = new Map<string, Person>();
  readonly parents = new Map<string, ParentLink[]>();
  readonly children = new Map<string, ParentLink[]>();
  readonly partners = new Map<string, PartnerLink[]>();
  readonly events: FamilyEvent[];
  private _gen: Map<string, number> | null = null;

  constructor(data: Pick<TreeData, 'persons' | 'parentChild' | 'unions'> & { events?: FamilyEvent[] }) {
    for (const p of data.persons) this.persons.set(p.id, p);
    const seen = new Set<string>();
    for (const e of data.parentChild as ParentChild[]) {
      const key = e.parent_id + '>' + e.child_id;
      if (seen.has(key) || !this.persons.has(e.parent_id) || !this.persons.has(e.child_id)) continue;
      seen.add(key);
      push(this.parents, e.child_id, { id: e.parent_id, type: e.type, edgeId: e.id });
      push(this.children, e.parent_id, { id: e.child_id, type: e.type, edgeId: e.id });
    }
    for (const u of data.unions) {
      if (!this.persons.has(u.partner1_id) || !this.persons.has(u.partner2_id)) continue;
      push(this.partners, u.partner1_id, { id: u.partner2_id, union: u });
      push(this.partners, u.partner2_id, { id: u.partner1_id, union: u });
    }
    this.events = data.events ?? [];
  }

  get(id: string) { return this.persons.get(id); }
  parentsOf(id: string) { return this.parents.get(id) ?? []; }
  childrenOf(id: string) { return this.children.get(id) ?? []; }
  partnersOf(id: string) { return this.partners.get(id) ?? []; }
  /** Parents that confer kinship (biological + legal adoption). Step/foster/guardian links are direct-only. */
  kinParents(id: string) { return this.parentsOf(id).filter((p) => p.type === 'biological' || p.type === 'adoptive'); }
  kinChildren(id: string) { return this.childrenOf(id).filter((p) => p.type === 'biological' || p.type === 'adoptive'); }

  siblingsOf(id: string): { id: string; half: boolean; viaStep: boolean }[] {
    const mine = this.kinParents(id).map((p) => p.id);
    const out = new Map<string, { id: string; half: boolean; viaStep: boolean }>();
    for (const pid of mine) {
      for (const c of this.kinChildren(pid)) {
        if (c.id === id || out.has(c.id)) continue;
        out.set(c.id, { id: c.id, half: this.isHalfSibling(id, c.id), viaStep: false });
      }
    }
    return this.sortByAge([...out.values()]);
  }

  /** True when the two people have at least one recorded parent in common. */
  shareParent(a: string, b: string) {
    const pa = new Set(this.parentsOf(a).map((p) => p.id));
    return this.parentsOf(b).some((p) => pa.has(p.id));
  }

  /**
   * -1 if a is older than b, 1 if younger, 0 if unknown.
   * Between siblings the chosen child number (1st, 2nd…) decides; otherwise birth dates, compared at their shared precision.
   */
  compareAge(a: string, b: string) {
    const A = this.get(a), B = this.get(b);
    if (!A || !B) return 0;
    if ((A.birth_order || B.birth_order) && A.birth_order !== B.birth_order && this.shareParent(a, b)) {
      if (A.birth_order && B.birth_order) return A.birth_order < B.birth_order ? -1 : 1;
      // only one is numbered: the 1st child is still the eldest of all
      if (A.birth_order === 1) return -1;
      if (B.birth_order === 1) return 1;
    }
    const x = A.birth_date, y = B.birth_date;
    if (!x || !y) return 0;
    const n = Math.min(x.length, y.length);
    const p = x.slice(0, n), q = y.slice(0, n);
    return p < q ? -1 : p > q ? 1 : 0;
  }

  /** Siblings sorted eldest first (child number, then birth date; unknown last). */
  sortByAge<T extends { id: string }>(list: T[]): T[] {
    return [...list].sort((x, y) => this.compareAge(x.id, y.id) || (this.get(x.id)?.birth_date ?? '9999').localeCompare(this.get(y.id)?.birth_date ?? '9999'));
  }

  isHalfSibling(a: string, b: string) {
    const pa = new Set(this.kinParents(a).map((p) => p.id));
    const pb = new Set(this.kinParents(b).map((p) => p.id));
    const shared = [...pa].filter((x) => pb.has(x)).length;
    if (shared === 0) return false;
    // Full siblings share every known parent. If either has a parent the other doesn't, they are half-siblings.
    return pa.size > shared || pb.size > shared;
  }

  /** Generation index (0 = oldest known generation). Spouses are aligned to the same generation. */
  generations(): Map<string, number> {
    if (this._gen) return this._gen;
    const gen = new Map<string, number>();
    const ids = [...this.persons.keys()];
    for (const id of ids) gen.set(id, 0);
    // Longest-path layering over parent edges (graph is acyclic by server validation; guard anyway)
    for (let pass = 0; pass < 4; pass++) {
      let changed = false;
      for (let i = 0; i < ids.length + 1; i++) {
        let moved = false;
        for (const id of ids) {
          for (const p of this.parentsOf(id)) {
            const g = (gen.get(p.id) ?? 0) + 1;
            if (g > (gen.get(id) ?? 0)) { gen.set(id, g); moved = true; changed = true; }
          }
        }
        if (!moved) break;
      }
      // Align parentless partners (married-in people) with their spouse's generation
      for (const id of ids) {
        if (this.parentsOf(id).length) continue;
        const ps = this.partnersOf(id).map((p) => gen.get(p.id) ?? 0);
        if (ps.length) {
          const g = Math.max(...ps);
          if (g !== gen.get(id)) { gen.set(id, g); changed = true; }
        }
      }
      if (!changed) break;
    }
    const min = Math.min(0, ...gen.values());
    if (min < 0) for (const [k, v] of gen) gen.set(k, v - min);
    this._gen = gen;
    return gen;
  }

  ancestorIds(id: string, max = 50): Set<string> {
    const out = new Set<string>();
    let frontier = [id];
    for (let d = 0; d < max && frontier.length; d++) {
      const next: string[] = [];
      for (const x of frontier) for (const p of this.parentsOf(x)) if (!out.has(p.id)) { out.add(p.id); next.push(p.id); }
      frontier = next;
    }
    return out;
  }

  descendantIds(id: string, max = 50): Set<string> {
    const out = new Set<string>();
    let frontier = [id];
    for (let d = 0; d < max && frontier.length; d++) {
      const next: string[] = [];
      for (const x of frontier) for (const c of this.childrenOf(x)) if (!out.has(c.id)) { out.add(c.id); next.push(c.id); }
      frontier = next;
    }
    return out;
  }
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const a = m.get(k);
  if (a) a.push(v); else m.set(k, [v]);
}

// ---------- display helpers ----------
export const fullName = (p?: Person | null) =>
  !p ? 'Unknown' : [p.first_name, p.middle_name, p.last_name].filter(Boolean).join(' ') || p.nickname || 'Unnamed';
export const shortName = (p?: Person | null) => (!p ? 'Unknown' : [p.first_name || p.nickname, p.last_name].filter(Boolean).join(' ') || 'Unnamed');
export const year = (d?: string | null) => (d ? d.slice(0, 4) : '');
export function lifespan(p: Person) {
  const b = year(p.birth_date), d = year(p.death_date);
  if (!b && !d) return p.is_living ? '' : 'Deceased';
  if (!p.is_living || d) return `${b || '?'} – ${d || '?'}`;
  return `b. ${b}`;
}
export function formatDate(d?: string | null) {
  if (!d) return '';
  const [y, m, day] = d.split('-');
  if (!m) return y;
  const month = new Date(Number(y), Number(m) - 1, 1).toLocaleString(undefined, { month: 'short' });
  return day ? `${Number(day)} ${month} ${y}` : `${month} ${y}`;
}
export function ageOf(p: Person): number | null {
  if (!p.birth_date) return null;
  const end = p.death_date ? new Date(p.death_date.padEnd(10, '-01').slice(0, 10)) : p.is_living ? new Date() : null;
  if (!end) return null;
  const b = new Date(p.birth_date.padEnd(10, '-01').slice(0, 10));
  let a = end.getFullYear() - b.getFullYear();
  if (end.getMonth() < b.getMonth() || (end.getMonth() === b.getMonth() && end.getDate() < b.getDate())) a--;
  return a >= 0 && a < 130 ? a : null;
}
