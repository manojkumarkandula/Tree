import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS data module shared with the server seed
import { people, parents, unions } from '../../../server/src/demo-data.js';
import { FamilyGraph } from './graph';
import { layoutTree, visiblePeople } from './layout';

const persons = people.map((p: any) => ({ id: p.key, first_name: p.first, last_name: p.last, gender: p.gender, birth_date: p.birth, death_date: p.death, is_living: !p.death } as any));
const pc = parents.map(([a, b, t]: any, i: number) => ({ id: 'pc' + i, parent_id: a, child_id: b, type: t || 'biological' }));
const us = unions.map(([a, b, s]: any, i: number) => ({ id: 'u' + i, partner1_id: a, partner2_id: b, status: s }));
const g = new FamilyGraph({ persons, parentChild: pc, unions: us } as any);

/** Horizontal segments of an orthogonal SVG path (corners are short quadratic curves). */
function horizontals(d: string) {
  // points: M/L targets and the end point of each Q corner
  const pts = [...d.matchAll(/([MLQ])([^MLQ]+)/g)].map((m) => {
    const nums = m[2].trim().split(/[ ,]+/).map(Number);
    return [nums[nums.length - 2], nums[nums.length - 1]];
  });
  const segs: { y: number; lo: number; hi: number }[] = [];
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    if (Math.abs(y0 - y1) < 0.5 && Math.abs(x0 - x1) > 1) segs.push({ y: y0, lo: Math.min(x0, x1), hi: Math.max(x0, x1) });
  }
  return segs;
}

for (const size of [{ nodeW: 64, nodeH: 82 }, { nodeW: 56, nodeH: 74 }, { nodeW: 40, nodeH: 40 }]) {
  describe(`layout ${size.nodeW}px`, () => {
    const lay = layoutTree(g, visiblePeople(g, 'family', null, new Set()), size);
    const people = lay.nodes.filter((n) => n.kind === 'person');

    it('places everyone exactly once', () => expect(people.length).toBe(persons.length));

    it('never overlaps two people', () => {
      for (const a of people) for (const b of people) {
        if (a === b) continue;
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap, `${a.id} overlaps ${b.id}`).toBe(false);
      }
    });

    it('keeps siblings on the same row and children below parents', () => {
      const y = new Map(people.map((p) => [p.id, p.y]));
      for (const [a, b] of parents as [string, string][]) expect(y.get(b)!).toBeGreaterThan(y.get(a)!);
      expect(y.get('luis')).toBe(y.get('maria'));
      expect(y.get('james')).toBe(y.get('michael'));
    });

    it("never runs two families' links along the same track", () => {
      const byFamily = new Map<string, { y: number; lo: number; hi: number }[]>();
      for (const e of lay.edges.filter((x) => x.kind === 'child')) {
        const fam = e.source;
        byFamily.set(fam, [...(byFamily.get(fam) ?? []), ...horizontals(e.d)]);
      }
      const fams = [...byFamily.entries()];
      for (let i = 0; i < fams.length; i++) for (let j = i + 1; j < fams.length; j++) {
        for (const s of fams[i][1]) for (const t of fams[j][1]) {
          const sameTrack = Math.abs(s.y - t.y) < 1 && s.lo < t.hi - 1 && t.lo < s.hi - 1;
          expect(sameTrack, `${fams[i][0]} and ${fams[j][0]} share a track at y=${s.y}`).toBe(false);
        }
      }
    });

    it("never crosses one family's links with another's", () => {
      const segs = (d: string) => {
        const pts = [...d.matchAll(/([MLQ])([^MLQ]+)/g)].map((m) => { const n = m[2].trim().split(/[ ,]+/).map(Number); return [n[n.length - 2], n[n.length - 1]]; });
        const v: { x: number; lo: number; hi: number }[] = [], h: { y: number; lo: number; hi: number }[] = [];
        for (let i = 1; i < pts.length; i++) {
          const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
          if (Math.abs(x0 - x1) < 0.5 && Math.abs(y0 - y1) > 1) v.push({ x: x0, lo: Math.min(y0, y1), hi: Math.max(y0, y1) });
          if (Math.abs(y0 - y1) < 0.5 && Math.abs(x0 - x1) > 1) h.push({ y: y0, lo: Math.min(x0, x1), hi: Math.max(x0, x1) });
        }
        return { v, h };
      };
      const fam = new Map<string, { v: any[]; h: any[] }>();
      for (const e of lay.edges.filter((x) => x.kind === 'child')) {
        const s = segs(e.d), cur = fam.get(e.source) ?? { v: [], h: [] };
        fam.set(e.source, { v: [...cur.v, ...s.v], h: [...cur.h, ...s.h] });
      }
      const crossings: string[] = [];
      for (const [a, A] of fam) for (const [b, B] of fam) {
        if (a === b) continue;
        for (const v of A.v) for (const h of B.h) {
          if (v.x > h.lo + 1 && v.x < h.hi - 1 && h.y > v.lo + 1 && h.y < v.hi - 1) crossings.push(`${a} × ${b}`);
        }
      }
      expect(crossings).toEqual([]);
    });

    it("places every couple's link point above its own children", () => {
      const x = new Map(people.map((p) => [p.id, p.x + p.w / 2]));
      const dots = new Map(lay.nodes.filter((n) => n.kind === 'union').map((n) => [n.id, n.x + n.w / 2]));
      const kidsOf = new Map<string, number[]>();
      for (const e of lay.edges.filter((x) => x.kind === 'child' && x.source.startsWith('u:'))) kidsOf.set(e.source, [...(kidsOf.get(e.source) ?? []), x.get(e.target)!]);
      for (const [uid, xs] of kidsOf) {
        const ux = dots.get(uid)!;
        expect(ux, `${uid} sits outside its children`).toBeGreaterThanOrEqual(Math.min(...xs) - size.nodeW / 2);
        expect(ux, `${uid} sits outside its children`).toBeLessThanOrEqual(Math.max(...xs) + size.nodeW / 2);
      }
    });
  });
}

describe('layout uses the chosen child number', () => {
  it('orders siblings by child number when birth dates are unknown', () => {
    const ps = [
      { id: 'p', first_name: 'P', gender: 'male', birth_date: null },
      { id: 'x', first_name: 'X', gender: 'male', birth_date: null, birth_order: 3 },
      { id: 'y', first_name: 'Y', gender: 'male', birth_date: null, birth_order: 1 },
      { id: 'z', first_name: 'Z', gender: 'male', birth_date: null, birth_order: 2 },
    ] as any[];
    const g2 = new FamilyGraph({ persons: ps, parentChild: ['x', 'y', 'z'].map((c, i) => ({ id: 'e' + i, parent_id: 'p', child_id: c, type: 'biological' })), unions: [] } as any);
    const lay = layoutTree(g2, visiblePeople(g2, 'family', null, new Set()), { nodeW: 64, nodeH: 82 });
    const x = (id: string) => lay.nodes.find((n) => n.id === id)!.x;
    expect(x('y')).toBeLessThan(x('z'));
    expect(x('z')).toBeLessThan(x('x'));
  });
});
