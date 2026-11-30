import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS data module shared with the server seed
import { people, parents, unions } from '../../../server/src/demo-data.js';
import { FamilyGraph } from './graph';
import { layoutTree, visiblePeople } from './layout';
import { bridgesOf, checkLayout } from './layout.geom';

const persons = people.map((p: any) => ({ id: p.key, first_name: p.first, last_name: p.last, gender: p.gender, birth_date: p.birth, death_date: p.death, is_living: !p.death } as any));
const pc = parents.map(([a, b, t]: any, i: number) => ({ id: 'pc' + i, parent_id: a, child_id: b, type: t || 'biological' }));
const us = unions.map(([a, b, s]: any, i: number) => ({ id: 'u' + i, partner1_id: a, partner2_id: b, status: s }));
const g = new FamilyGraph({ persons, parentChild: pc, unions: us } as any);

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

    it('never overlaps, crosses or runs links through people', () => {
      const r = checkLayout(lay.nodes, lay.edges);
      expect(r.overlaps).toEqual([]);
      expect(r.crossings).toEqual([]);
      expect(r.through).toEqual([]);
      expect(bridgesOf(lay.edges), 'the demo family needs no bridges at all').toBe(0);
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

describe('manual positions (admin drag)', () => {
  const ids = visiblePeople(g, 'family', null, new Set());
  const base = layoutTree(g, ids, { nodeW: 64, nodeH: 82 });
  const moved = base.route({ james: [150, 40] });
  it('moves only that person', () => {
    const a = new Map(base.nodes.map((n) => [n.id, n])), b = new Map(moved.nodes.map((n) => [n.id, n]));
    expect(b.get('james')!.x - a.get('james')!.x).toBe(150);
    expect(b.get('james')!.y - a.get('james')!.y).toBe(40);
    expect(b.get('michael')!.x).toBe(a.get('michael')!.x);
  });
  it('keeps every connection; the links stretch to the new spot', () => {
    expect(moved.edges.map((e) => e.id).sort()).toEqual(base.edges.map((e) => e.id).sort());
    const n = moved.nodes.find((x) => x.id === 'james')!;
    const toJames = moved.edges.find((e) => e.kind === 'child' && e.target === 'james')!;
    const end = toJames.d.match(/-?[\d.]+/g)!.map(Number).slice(-2);
    expect(end[0]).toBeCloseTo(n.x + n.w / 2);
    expect(end[1]).toBeCloseTo(n.y + 3);
  });
});
