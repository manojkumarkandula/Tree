import { describe, expect, it } from 'vitest';
import { FamilyGraph } from './graph';
import { layoutTree, visiblePeople } from './layout';
import { bridgesOf, checkLayout } from './layout.geom';

/**
 * Deterministic random families with the patterns real (Telugu) families have: several children, remarriage
 * and half-siblings, cousin marriages between branches, menarikam (a maternal uncle marrying his niece),
 * and unknown birth dates.
 */
export function randomFamily(seed: number, size = 50) {
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  const persons: any[] = [], pc: any[] = [], unions: any[] = [];
  const gen = new Map<string, number>();
  const married = new Set<string>();
  let n = 0;
  const add = (g: number, gender: string, year: number | null, parents: string[] = []) => {
    const id = 'p' + n++;
    persons.push({ id, first_name: id, last_name: '', gender, birth_date: year && rnd() > 0.25 ? String(year) : null, birth_order: null, death_date: null, is_living: true });
    gen.set(id, g);
    for (const p of parents) pc.push({ id: 'pc' + pc.length, parent_id: p, child_id: id, type: 'biological' });
    return id;
  };
  const genderOf = (id: string) => persons.find((p) => p.id === id).gender;
  const parentsOf = (id: string) => pc.filter((e) => e.child_id === id).map((e) => e.parent_id);
  const related = (a: string, b: string) => { // siblings, or parent and child
    const pa = parentsOf(a), pb = parentsOf(b);
    return pa.includes(b) || pb.includes(a) || pa.some((x) => pb.includes(x));
  };
  const couples: [string, string][] = [];
  const marry = (a: string, b: string, status = 'married') => {
    unions.push({ id: 'u' + unions.length, partner1_id: a, partner2_id: b, status });
    couples.push([a, b]); married.add(a); married.add(b);
  };
  marry(add(0, 'male', 1930), add(0, 'female', 1934));
  if (rnd() > 0.4) marry(add(0, 'male', 1932), add(0, 'female', 1935));
  for (let ci = 0; ci < couples.length && persons.length < size; ci++) {
    const [a, b] = couples[ci];
    const g = gen.get(a)!;
    if (g >= 4) continue;
    const kids = Math.floor(rnd() * 4) + (g === 0 ? 2 : 0);
    for (let k = 0; k < kids && persons.length < size; k++) {
      const year = 1930 + (g + 1) * 28 + k * 2;
      const kid = add(g + 1, rnd() > 0.5 ? 'male' : 'female', year, [a, b]);
      const r = rnd();
      if (r < 0.55) {
        const sp = add(g + 1, genderOf(kid) === 'male' ? 'female' : 'male', year);
        marry(kid, sp);
        if (rnd() < 0.12) { // remarriage, with children from both marriages
          unions[unions.length - 1].status = 'divorced';
          marry(kid, add(g + 1, genderOf(sp), year + 3));
        }
      } else if (r < 0.7) {
        // marries a cousin / someone from another branch already in the tree
        const cands = persons.filter((p) => gen.get(p.id) === g + 1 && !married.has(p.id) && p.gender !== genderOf(kid) && !related(kid, p.id));
        if (cands.length) marry(kid, cands[Math.floor(rnd() * cands.length)].id);
      }
    }
  }
  // menarikam: an unmarried man marries his sister's daughter
  for (const uncle of persons.filter((p) => p.gender === 'male' && !married.has(p.id))) {
    if (rnd() > 0.5) continue;
    const sisters = persons.filter((p) => p.gender === 'female' && p.id !== uncle.id && related(uncle.id, p.id) && !parentsOf(uncle.id).includes(p.id));
    const nieces = persons.filter((p) => p.gender === 'female' && !married.has(p.id) && sisters.some((sis) => parentsOf(p.id).includes(sis.id)));
    if (nieces.length) marry(uncle.id, nieces[0].id);
  }
  return new FamilyGraph({ persons, parentChild: pc, unions } as any);
}

const SIZES = [{ nodeW: 64, nodeH: 82 }, { nodeW: 56, nodeH: 74 }, { nodeW: 40, nodeH: 40 }];

describe('layout stays clean on random real-world families', () => {
  for (const size of SIZES) {
    it(`no overlapping links, no unbridged crossings, no links through people (${size.nodeW}px)`, () => {
      const problems: string[] = [];
      let bridges = 0;
      for (let seed = 1; seed <= 150; seed++) {
        const g = randomFamily(seed, 20 + (seed % 5) * 12);
        const lay = layoutTree(g, visiblePeople(g, 'family', null, new Set()), size);
        const r = checkLayout(lay.nodes, lay.edges);
        bridges += bridgesOf(lay.edges);
        for (const k of ['overlaps', 'crossings', 'through', 'nodeOverlaps'] as const) {
          if (r[k].length) problems.push(`seed ${seed} ${k}: ${r[k][0]}${r[k].length > 1 ? ` (+${r[k].length - 1})` : ''}`);
        }
      }
      expect(problems).toEqual([]);
      expect(bridges).toBeGreaterThan(0); // some families do need a bridge; they are drawn, not hidden
    }, 120_000);
  }

  it('never leaves empty rows or huge gaps between generations', () => {
    const tall: string[] = [];
    for (let seed = 1; seed <= 150; seed++) {
      const g = randomFamily(seed, 20 + (seed % 5) * 12);
      const lay = layoutTree(g, visiblePeople(g, 'family', null, new Set()), SIZES[0]);
      const ys = [...new Set(lay.nodes.filter((n) => n.kind === 'person').map((n) => n.y))].sort((a, b) => a - b);
      const gaps = ys.slice(1).map((y, i) => y - ys[i]);
      if (gaps.length && Math.max(...gaps) > 3 * 82) tall.push(`seed ${seed}: ${ys.join(',')}`);
    }
    expect(tall).toEqual([]);
  }, 120_000);

  it('leaves no empty strip running down the whole tree', () => {
    const wide: string[] = [];
    for (let seed = 1; seed <= 150; seed++) {
      const g = randomFamily(seed, 20 + (seed % 5) * 12);
      const lay = layoutTree(g, visiblePeople(g, 'family', null, new Set()), SIZES[0]);
      // everything that occupies a column: people, and vertical stretches of links
      const spans: [number, number][] = lay.nodes.filter((n) => n.kind === 'person').map((n) => [n.x, n.x + n.w]);
      for (const e of lay.edges) {
        const n = e.d.match(/-?[\d.]+/g)!.map(Number);
        for (let i = 0; i + 1 < n.length; i += 2) spans.push([n[i] - 1, n[i] + 1]);
      }
      spans.sort((a, b) => a[0] - b[0]);
      let reach = spans[0][1], worst = 0;
      for (const [l, r] of spans) { if (l > reach) worst = Math.max(worst, l - reach); reach = Math.max(reach, r); }
      if (worst > 3 * 64) wide.push(`seed ${seed}: empty strip ${Math.round(worst)}px`);
    }
    expect(wide).toEqual([]);
  }, 120_000);

  it('lays out a 300-person family quickly', () => {
    const g = randomFamily(7, 300);
    const t = performance.now();
    const lay = layoutTree(g, visiblePeople(g, 'family', null, new Set()), SIZES[0]);
    const ms = performance.now() - t;
    expect(checkLayout(lay.nodes, lay.edges).overlaps).toEqual([]);
    expect(ms).toBeLessThan(3000);
  }, 60_000);
});

describe('after people are moved by hand, links re-plan themselves', () => {
  it('random moves never make links overlap, people overlap, or leave a crossing without a bridge', () => {
    const problems: string[] = [];
    for (let seed = 1; seed <= 150; seed++) {
      const g = randomFamily(seed, 20 + (seed % 5) * 12);
      const base = layoutTree(g, visiblePeople(g, 'family', null, new Set()), SIZES[0]);
      let s = seed * 7919;
      const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
      const offsets: Record<string, [number, number]> = {};
      for (const id of base.basePos.keys()) if (rnd() < 0.2) offsets[id] = [Math.round((rnd() - 0.5) * 400), Math.round((rnd() - 0.5) * 60)];
      const lay = base.route(offsets);
      const r = checkLayout(lay.nodes, lay.edges);
      for (const k of ['overlaps', 'crossings', 'nodeOverlaps'] as const) {
        if (r[k].length) problems.push(`seed ${seed} ${k}: ${r[k][0]}${r[k].length > 1 ? ` (+${r[k].length - 1})` : ''}`);
      }
    }
    expect(problems).toEqual([]);
  }, 120_000);
});

describe('rows close up around dropped people (anchors)', () => {
  it('random drops keep links clean and nobody overlaps', () => {
    const problems: string[] = [];
    for (let seed = 1; seed <= 150; seed++) {
      const g = randomFamily(seed, 20 + (seed % 5) * 12);
      const ids = visiblePeople(g, 'family', null, new Set());
      const auto = layoutTree(g, ids, SIZES[0]);
      let s = seed * 104729;
      const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
      const pins: Record<string, [number, number]> = {};
      for (const id of auto.basePos.keys()) if (rnd() < 0.15) pins[id] = [Math.round((rnd() - 0.5) * 500), Math.round((rnd() - 0.5) * 50)];
      const lay = layoutTree(g, ids, { ...SIZES[0], pins });
      const drawn = lay.route(Object.fromEntries(Object.entries(pins).map(([id, o]) => [id, [0, o[1]] as [number, number]])));
      const r = checkLayout(drawn.nodes, drawn.edges);
      for (const k of ['overlaps', 'crossings', 'nodeOverlaps'] as const) {
        if (r[k].length) problems.push(`seed ${seed} ${k}: ${r[k][0]}${r[k].length > 1 ? ` (+${r[k].length - 1})` : ''}`);
      }
    }
    expect(problems).toEqual([]);
  }, 180_000);
});
