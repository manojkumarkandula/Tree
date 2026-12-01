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
  const at = (lay: { nodes: { id: string; x: number; y: number; w: number; h: number }[] }, id: string) => lay.nodes.find((n) => n.id === id)!;
  const people = (lay: typeof base) => lay.nodes.filter((n) => n.kind === 'person');

  it('a move into empty space lands exactly where it was dropped, and only that person moves', () => {
    const moved = base.route({ peter: [100, 0] });
    expect(at(moved, 'peter').x - at(base, 'peter').x).toBe(100);
    expect(at(moved, 'michael').x).toBe(at(base, 'michael').x);
  });
  it('keeps every connection; the link stretches to the new spot', () => {
    const moved = base.route({ peter: [100, 0] });
    expect(moved.edges.map((e) => e.id).sort()).toEqual(base.edges.map((e) => e.id).sort());
    const n = at(moved, 'peter');
    const link = moved.edges.find((e) => e.kind === 'child' && e.target === 'peter')!;
    const end = link.d.match(/-?[\d.]+/g)!.map(Number).slice(-2);
    expect(end[0]).toBeCloseTo(n.x + n.w / 2);
    expect(end[1]).toBeCloseTo(n.y + 3);
  });
  it('dropping someone on top of another person nudges them to the nearest free spot', () => {
    const m = at(base, 'michael'), e = at(base, 'emily');
    const moved = base.route({ michael: [e.x - m.x, e.y - m.y] });
    const ps = people(moved);
    for (const a of ps) for (const b of ps) if (a !== b) expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, `${a.id}/${b.id}`).toBe(false);
  });
  it('a child cannot be placed above their parents', () => {
    const moved = base.route({ james: [0, -600] });
    expect(at(moved, 'james').y).toBeGreaterThan(at(moved, 'thomas').y + 82);
  });
  it('nobody can be left far outside the tree: a founder dragged far away is pulled back to the edge', () => {
    const moved = base.route({ rose: [-5000, -3000], william: [9000, 0] });
    const ps = people(base);
    const top = Math.min(...ps.map((n) => n.y)), left = Math.min(...ps.map((n) => n.x)), right = Math.max(...ps.map((n) => n.x));
    expect(at(moved, 'rose').y).toBeGreaterThanOrEqual(top);
    expect(at(moved, 'rose').x).toBeGreaterThanOrEqual(left - 2 * 64);
    expect(at(moved, 'william').x).toBeLessThanOrEqual(right + 2 * 64);
    // and the lines stay inside the tree's area too
    const ys = moved.edges.flatMap((e) => e.d.match(/-?[\d.]+/g)!.map(Number).filter((_, i) => i % 2 === 1));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(top - 1);
  });
  it('moved people stay within their own generation band', () => {
    const moved = base.route({ margaret: [0, -2500], arthur: [0, 2500] });
    expect(Math.abs(at(moved, 'margaret').y - at(base, 'margaret').y)).toBeLessThanOrEqual(82 * 0.4 + 1);
    expect(Math.abs(at(moved, 'arthur').y - at(base, 'arthur').y)).toBeLessThanOrEqual(82 * 0.4 + 1);
  });
  it('while being dragged, the person follows the pointer exactly', () => {
    const moved = base.route({ james: [0, -600] }, new Set(['james']));
    expect(at(moved, 'james').y - at(base, 'james').y).toBe(-600);
  });
  it('someone not yet connected to anyone waits in a tidy row under the tree', () => {
    const g2 = new FamilyGraph({ persons: [...persons, { id: 'new', first_name: 'New', gender: 'male', birth_date: null, is_living: true } as any], parentChild: pc, unions: us } as any);
    const lay = layoutTree(g2, visiblePeople(g2, 'family', null, new Set()), { nodeW: 64, nodeH: 82 });
    const others = lay.nodes.filter((n) => n.kind === 'person' && n.id !== 'new');
    expect(at(lay, 'new').y).toBeGreaterThan(Math.max(...others.map((n) => n.y)));
    expect(at(lay, 'new').x, 'starts under the tree, not off to one side').toBeCloseTo(Math.min(...others.map((n) => n.x)), 0);
  });
});

describe('row closes up around a dropped person (anchors)', () => {
  const ids = visiblePeople(g, 'family', null, new Set());
  const auto = layoutTree(g, ids, { nodeW: 64, nodeH: 82 });
  const x = (lay: typeof auto, id: string) => lay.nodes.find((n) => n.id === id)!.x;
  it('a person dropped past a neighbour takes the new place in the row, and the row re-packs evenly', () => {
    // move Michael to the far left of his row, past his siblings
    const dx = x(auto, 'olivia') - x(auto, 'michael') - 40;
    const lay = layoutTree(g, ids, { nodeW: 64, nodeH: 82, pins: { michael: [dx, 0] } });
    const row = lay.nodes.filter((n) => n.kind === 'person' && Math.abs(n.y - lay.nodes.find((m) => m.id === 'michael')!.y) < 1).sort((a, b) => a.x - b.x);
    const order = row.map((n) => n.id);
    expect(order.indexOf('michael'), 'now sits before Olivia').toBeLessThan(order.indexOf('olivia'));
    for (let i = 1; i < row.length; i++) expect(row[i].x - row[i - 1].x, 'no overlaps, even spacing').toBeGreaterThanOrEqual(64);
    const r = checkLayout(lay.nodes, lay.edges);
    expect(r.overlaps).toEqual([]);
    expect(r.nodeOverlaps).toEqual([]);
  });
  it('keeps everyone else close to their own family (links shrink back)', () => {
    const lay = layoutTree(g, ids, { nodeW: 64, nodeH: 82, pins: { peter: [64, 0] } });
    // people far from the move keep their place
    expect(Math.abs(x(lay, 'daniel') - x(auto, 'daniel'))).toBeLessThan(2);
  });
  it('without anchors, nothing changes', () => {
    const lay = layoutTree(g, ids, { nodeW: 64, nodeH: 82, pins: {} });
    expect(lay.nodes.map((n) => [n.id, n.x])).toEqual(auto.nodes.map((n) => [n.id, n.x]));
  });
});
