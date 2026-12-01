// Family-tree layout. Couples connect at a small "union" dot; children hang from it.
import type { FamilyGraph } from './graph';

export type ViewMode = 'family' | 'descendants' | 'ancestors' | 'overview';

export interface LayoutNode { id: string; kind: 'person' | 'union'; x: number; y: number; w: number; h: number; status?: string }
export interface LayoutEdge {
  id: string; source: string; target: string; kind: 'partner' | 'child';
  former?: boolean; adoptive?: boolean; pending?: boolean;
  /** SVG path in flow coordinates */
  d: string;
}

export function visiblePeople(g: FamilyGraph, mode: ViewMode, focus: string | null, collapsed: Set<string>): Set<string> {
  let ids: Set<string>;
  if ((mode === 'descendants' || mode === 'ancestors') && focus && g.get(focus)) {
    ids = new Set([focus]);
    if (mode === 'descendants') {
      for (const d of g.descendantIds(focus)) ids.add(d);
      for (const id of [...ids]) for (const p of g.partnersOf(id)) ids.add(p.id);
    } else {
      for (const a of g.ancestorIds(focus)) ids.add(a);
    }
  } else ids = new Set(g.persons.keys());

  if (collapsed.size && mode !== 'ancestors') {
    const hidden = new Set<string>();
    for (const c of collapsed) if (ids.has(c)) for (const d of g.descendantIds(c)) hidden.add(d);
    // never hide anyone who is still reachable through a non-collapsed parent
    for (const h of [...hidden]) {
      if (g.parentsOf(h).some((p) => ids.has(p.id) && !hidden.has(p.id) && !collapsed.has(p.id))) hidden.delete(h);
    }
    for (const h of hidden) ids.delete(h);
    // drop married-in partners whose only connections are now hidden
    for (const id of [...ids]) {
      if (g.parentsOf(id).length) continue;
      const ps = g.partnersOf(id);
      if (ps.length && ps.every((p) => hidden.has(p.id)) && !g.childrenOf(id).some((c) => ids.has(c.id))) ids.delete(id);
    }
  }
  return ids;
}

// ---------------------------------------------------------------------------------------------
// Generational family-tree layout.
//  1. Partners (a couple, or a chain of remarriages) form one block, so spouses always sit together.
//  2. Every block gets a generation row; rows are ordered to minimise crossings (barycentre sweeps),
//     which keeps siblings next to each other.
//  3. Horizontal positions are solved row by row (isotonic regression): children are centred under
//     their parents and couples over their children, with even minimum spacing and no overlap.
//  4. Each family's links run on their own horizontal track ("lane"). Tracks are stacked so that no
//     family's drop line has to pass through another family's track; lines never lie on top of each other.
//  5. A child more than one row below their parents (e.g. menarikam) gets a reserved channel through the
//     rows in between, so no line passes through a person.
//  6. Where two families' lines must cross (some cousin marriages make that unavoidable), the horizontal
//     line bridges over the other with a small hop. Corners are rounded.
//  layout.stress.test.ts checks all of this on hundreds of random families.
// ---------------------------------------------------------------------------------------------
type Pt = [number, number];
interface Fam { key: string; parents: string[]; children: string[]; group: number }
interface Bus { f: Fam; gapRow: number; lo: number; hi: number; lane: number }

/** Manual adjustments an administrator made by dragging: person id → [dx, dy] from the automatic position. */
export type Offsets = Record<string, [number, number]>;

type LayoutOpts = { nodeW: number; nodeH: number; compact?: boolean; offsets?: Offsets; pins?: Offsets };

export function layoutTree(g: FamilyGraph, ids: Set<string>, opts: LayoutOpts): ReturnType<typeof layoutCore> {
  // Anchors (where an administrator dropped people) are measured from the automatic layout, so lay out once
  // without them, then again with the anchors placed and their rows re-arranged around them.
  const pinned = opts.pins && Object.keys(opts.pins).some((id) => ids.has(id)) ? opts.pins : null;
  if (!pinned) return layoutCore(g, ids, opts, null);
  const auto = layoutCore(g, ids, { ...opts, pins: undefined, offsets: undefined }, null);
  return layoutCore(g, ids, opts, { pins: pinned, auto });
}

function layoutCore(g: FamilyGraph, ids: Set<string>, opts: LayoutOpts,
  anchors: { pins: Offsets; auto: { centreOf: Map<string, number>; shift: number; basePos: Map<string, { x: number; y: number }> } } | null) {
  const W = opts.nodeW, H = opts.nodeH;
  const U = 10;                                 // union dot size
  const gap = Math.round(W * 0.5);              // between partners
  const sep = Math.round(W * 0.42);             // between neighbouring blocks
  const R = (W - 6) / 2;                        // avatar radius (avatar is W-6 wide, 3px from the top)
  const avatarCy = 3 + R;
  const LANE = 12;
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const byBirth = (x: string, y: string) => g.compareAge(x, y) || (g.get(x)?.birth_date ?? '9999').localeCompare(g.get(y)?.birth_date ?? '9999');

  // 1. partner pairs: recorded unions + implicit pairs (two parents of a child without a union record)
  const pairs = new Map<string, { a: string; b: string; status?: string; former?: boolean; pending?: boolean }>();
  for (const id of ids) {
    for (const pl of g.partnersOf(id)) {
      if (!ids.has(pl.id)) continue;
      const k = pairKey(id, pl.id);
      if (pairs.has(k)) continue;
      const st = pl.union.status;
      pairs.set(k, { a: pl.union.partner1_id, b: pl.union.partner2_id, status: st, former: st === 'divorced' || st === 'annulled' || st === 'separated', pending: pl.union._pending });
    }
  }
  const childParents = new Map<string, string[]>();
  for (const id of ids) {
    const ps = g.parentsOf(id).filter((p) => ids.has(p.id)).map((p) => p.id);
    if (!ps.length) continue;
    let chosen = ps.slice(0, 1);
    if (ps.length >= 2) {
      chosen = [ps[0], ps[1]];
      outer: for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
        if (pairs.has(pairKey(ps[i], ps[j]))) { chosen = [ps[i], ps[j]]; break outer; }
      }
      const k = pairKey(chosen[0], chosen[1]);
      if (!pairs.has(k)) pairs.set(k, { a: chosen[0], b: chosen[1] });
    }
    childParents.set(id, chosen);
  }

  // 2. partner blocks, ordered as a chain (the person with most partners ends up in the middle)
  const adj = new Map<string, string[]>();
  for (const { a, b } of pairs.values()) { adj.set(a, [...(adj.get(a) ?? []), b]); adj.set(b, [...(adj.get(b) ?? []), a]); }
  const groupOf = new Map<string, number>();
  const groups: string[][] = [];
  for (const id of [...ids].sort(byBirth)) {
    if (groupOf.has(id)) continue;
    const comp: string[] = [];
    const stack = [id];
    const seen = new Set([id]);
    while (stack.length) { const x = stack.pop()!; comp.push(x); for (const n of adj.get(x) ?? []) if (!seen.has(n)) { seen.add(n); stack.push(n); } }
    const start = comp.find((x) => (adj.get(x)?.length ?? 0) <= 1) ?? comp[0];
    const order: string[] = [];
    const vis = new Set<string>();
    const walk = (x: string) => { vis.add(x); order.push(x); for (const n of [...(adj.get(x) ?? [])].sort(byBirth)) if (!vis.has(n)) walk(n); };
    walk(start);
    for (const x of comp) if (!vis.has(x)) order.push(x);
    if (order.length === 2 && g.get(order[1])?.gender === 'male' && g.get(order[0])?.gender !== 'male') order.reverse();
    groups.push(order);
    for (const x of order) groupOf.set(x, groups.length - 1);
  }
  const WAY = 12;                               // width reserved for a waypoint (a long link's channel)
  const isWaypoint = new Set<string>();
  const width = (gi: number) => (isWaypoint.has(groups[gi][0]) ? WAY : groups[gi].length * W + (groups[gi].length - 1) * gap);
  const memberOff = (id: string) => {
    if (isWaypoint.has(id)) return 0;
    const gi = groupOf.get(id)!, j = groups[gi].indexOf(id);
    return j * (W + gap) + W / 2 - width(gi) / 2;
  };

  // families: one per set of parents, with its children
  const fams = new Map<string, Fam>();
  const famOfChild = new Map<string, Fam>();
  for (const [child, ps] of childParents) {
    const key = ps.length === 2 ? pairKey(ps[0], ps[1]) : 'solo:' + ps[0];
    let f = fams.get(key);
    if (!f) { f = { key, parents: ps, children: [], group: groupOf.get(ps[0])! }; fams.set(key, f); }
    f.children.push(child);
    famOfChild.set(child, f);
  }
  for (const f of fams.values()) f.children.sort(byBirth);
  const unionOff = (f: Fam) => f.parents.reduce((s, p) => s + memberOff(p), 0) / f.parents.length;

  // 3. generation rows (longest path from the oldest generation)
  let N = groups.length;
  const kids = Array.from({ length: N }, () => new Set<number>());
  const pars = Array.from({ length: N }, () => new Set<number>());
  for (const f of fams.values()) for (const c of f.children) {
    const cg = groupOf.get(c)!;
    if (cg !== f.group) { kids[f.group].add(cg); pars[cg].add(f.group); }
  }
  const rank = new Array<number>(N).fill(0);
  const indeg = pars.map((p) => p.size);
  const queue = indeg.map((d, i) => (d === 0 ? i : -1)).filter((i) => i >= 0);
  for (let qi = 0; qi < queue.length; qi++) {
    const x = queue[qi];
    for (const k of kids[x]) { rank[k] = Math.max(rank[k], rank[x] + 1); if (--indeg[k] === 0) queue.push(k); }
  }
  // siblings share a row; blocks without parents (people who married in) sit just above their children
  for (let pass = 0, changed = true; changed && pass < 60; pass++) {
    changed = false;
    for (const f of fams.values()) {
      const cgs = f.children.map((c) => groupOf.get(c)!).filter((cg) => cg !== f.group);
      if (!cgs.length) continue;
      const want = Math.max(rank[f.group] + 1, ...cgs.map((cg) => rank[cg]));
      for (const cg of cgs) if (rank[cg] < want) { rank[cg] = want; changed = true; }
    }
    for (let i = 0; i < N; i++) for (const k of kids[i]) if (rank[k] <= rank[i]) { rank[k] = rank[i] + 1; changed = true; }
    for (let i = 0; i < N; i++) if (!pars[i].size && kids[i].size) {
      const r = Math.min(...[...kids[i]].map((k) => rank[k])) - 1;
      if (r !== rank[i]) { rank[i] = r; changed = true; }
    }
  }
  const famsOfChildCount = (id: string) => [...fams.values()].filter((f) => f.parents.includes(id) || f.children.includes(id)).length;
  const minRank = Math.min(0, ...rank);
  for (let i = 0; i < N; i++) rank[i] -= minRank;
  // people not connected to anyone yet (e.g. just added) wait in a tidy row under the tree, not among the founders
  const lonely = [...Array(N).keys()].filter((i) => groups[i].length === 1 && !pars[i].size && !kids[i].size && !famsOfChildCount(groups[i][0]));
  if (lonely.length && lonely.length < N) {
    const bottom = Math.max(...[...Array(N).keys()].filter((i) => !lonely.includes(i)).map((i) => rank[i]));
    for (const i of lonely) rank[i] = bottom + 1;
  }
  // No empty rows: with cousin marriages the rules above can push a family many rows down; closing the empty
  // rows keeps every generation in the same order without leaving huge gaps (or very long links).
  {
    const used = [...new Set(rank.slice(0, N))].sort((x, y) => x - y);
    const dense = new Map(used.map((r, i) => [r, i]));
    for (let i = 0; i < N; i++) rank[i] = dense.get(rank[i])!;
  }
  const maxRank = Math.max(0, ...rank);

  // 3b. Long links: a child more than one row below their parents (e.g. an uncle who married his niece) gets
  // invisible waypoints in the rows between. They take part in ordering and spacing like a narrow person,
  // so the line runs down its own reserved channel instead of through other people.
  for (const f of [...fams.values()]) {
    f.children = f.children.map((c) => {
      const top = rank[f.group], bottom = rank[groupOf.get(c)!];
      if (bottom <= top + 1) return c;
      let prev = '', first = '';
      for (let r = top + 1; r < bottom; r++) {
        const id = `d:${f.key}>${c}@${r}`;
        isWaypoint.add(id);
        groups.push([id]); groupOf.set(id, groups.length - 1); rank.push(r);
        kids.push(new Set()); pars.push(new Set());
        const gi = groups.length - 1;
        if (prev) {
          const df: Fam = { key: 'w:' + prev, parents: [prev], children: [id], group: groupOf.get(prev)! };
          fams.set(df.key, df); famOfChild.set(id, df);
          kids[df.group].add(gi); pars[gi].add(df.group);
        } else { first = id; famOfChild.set(id, f); kids[f.group].add(gi); pars[gi].add(f.group); }
        prev = id;
      }
      const lf: Fam = { key: 'w:' + prev, parents: [prev], children: [c], group: groupOf.get(prev)! };
      fams.set(lf.key, lf); famOfChild.set(c, lf);
      const cg = groupOf.get(c)!;
      kids[lf.group].add(cg); pars[cg].add(lf.group);
      return first;
    });
  }
  N = groups.length;
  const rows: number[][] = Array.from({ length: maxRank + 1 }, () => []);

  const famsOfGroup = Array.from({ length: N }, () => [] as Fam[]);
  for (const f of fams.values()) famsOfGroup[f.group].push(f);

  // initial order: depth-first from the oldest blocks, children in birth order
  const placed = new Set<number>();
  const visit = (gi: number) => {
    if (placed.has(gi)) return;
    placed.add(gi);
    rows[rank[gi]].push(gi);
    const fs = [...famsOfGroup[gi]].sort((a, b) => unionOff(a) - unionOff(b));
    for (const f of fs) for (const c of f.children) visit(groupOf.get(c)!);
  };
  const roots = [...Array(N).keys()].filter((i) => !pars[i].size).sort((a, b) => rank[a] - rank[b] || byBirth(groups[a][0], groups[b][0]));
  for (const r of roots) visit(r);
  for (let i = 0; i < N; i++) visit(i);

  // 4. ordering sweeps (barycentre)
  const cx = new Array<number>(N).fill(0);
  const pack = (row: number[]) => { let x = 0; for (const gi of row) { cx[gi] = x + width(gi) / 2; x += width(gi) + sep; } };
  rows.forEach(pack);
  const unionX = (f: Fam) => cx[f.group] + unionOff(f);
  const childX = (c: string) => cx[groupOf.get(c)!] + memberOff(c);
  const parentFams = (gi: number) => groups[gi].map((m) => famOfChild.get(m)).filter((f): f is Fam => !!f && f.group !== gi);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);

  const sortRow = (row: number[], key: (gi: number) => number | null) => {
    const k = new Map(row.map((gi) => [gi, key(gi) ?? cx[gi]] as const));
    const idx = new Map(row.map((gi, i) => [gi, i] as const));
    row.sort((a, b) => k.get(a)! - k.get(b)! || idx.get(a)! - idx.get(b)!);
    pack(row);
  };
  for (let it = 0; it < 6; it++) {
    for (let r = 1; r <= maxRank; r++) sortRow(rows[r], (gi) => mean(parentFams(gi).map(unionX)));
    for (let r = maxRank - 1; r >= 0; r--) sortRow(rows[r], (gi) => mean(famsOfGroup[gi].flatMap((f) => f.children.map(childX))));
  }
  for (let r = 1; r <= maxRank; r++) sortRow(rows[r], (gi) => mean(parentFams(gi).map(unionX)));

  // transpose: swap neighbouring blocks when that removes crossings (siblings keep their birth order)
  const crossIn = (r: number) => {
    if (r < 0 || r >= maxRank) return 0;
    const es: [string, number, number][] = [];
    for (const gi of rows[r]) for (const f of famsOfGroup[gi]) for (const c of f.children) {
      if (rank[groupOf.get(c)!] === r + 1) es.push([f.key, unionX(f), childX(c)]);
    }
    let n = 0;
    for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) {
      if (es[i][0] !== es[j][0] && (es[i][1] - es[j][1]) * (es[i][2] - es[j][2]) < 0) n++;
    }
    return n;
  };
  const totalCrossings = () => { let n = 0; for (let r = 0; r < maxRank; r++) n += crossIn(r); return n; };
  const areSiblings = (a: number, b: number) => { const fb = parentFams(b); return parentFams(a).some((f) => fb.includes(f)); };
  // couples where both partners have parents: start with each partner on the side of their own family
  for (const row of rows) for (const gi of row) {
    const m = groups[gi];
    if (m.length !== 2) continue;
    const [fa, fb] = m.map((x) => famOfChild.get(x));
    if (fa && fb && fa.group !== gi && fb.group !== gi && unionX(fa) > unionX(fb)) m.reverse();
  }
  // Moves: swap neighbouring blocks, or flip a couple / remarriage chain end-to-end, whenever it removes crossings.
  const snapshot = () => ({ rows: rows.map((r) => [...r]), groups: groups.map((m) => [...m]) });
  let best = snapshot(), bestCrossings = totalCrossings();
  for (let it = 0; it < 16 && bestCrossings > 0; it++) {
    for (let r = 0; r <= maxRank; r++) {
      const row = rows[r];
      for (let i = 0; i + 1 < row.length; i++) {
        if (areSiblings(row[i], row[i + 1])) continue;
        const before = crossIn(r - 1) + crossIn(r);
        [row[i], row[i + 1]] = [row[i + 1], row[i]]; pack(row);
        const after = crossIn(r - 1) + crossIn(r);
        // odd rounds also accept neutral swaps, which lets a block travel past a neighbour to a better spot
        if (after < before || (after === before && it % 2 === 1)) continue;
        [row[i], row[i + 1]] = [row[i + 1], row[i]]; pack(row);
      }
      // sifting: try each block at every position in its row (siblings keep their birth order)
      for (const gi of [...row]) {
        const sibs = row.filter((x) => x !== gi && areSiblings(gi, x));
        const from = row.indexOf(gi);
        row.splice(from, 1);
        let bestAt = from, bestC = Infinity;
        for (let p = 0; p <= row.length; p++) {
          const ok = sibs.every((s) => (row.indexOf(s) < p) === (row.indexOf(s) < from));
          if (!ok) continue;
          row.splice(p, 0, gi); pack(row);
          const c = crossIn(r - 1) + crossIn(r);
          if (c < bestC || (c === bestC && p === from)) { bestC = c; bestAt = p; }
          row.splice(p, 1);
        }
        row.splice(bestAt, 0, gi); pack(row);
      }
      for (const gi of row) {
        if (groups[gi].length < 2) continue;
        const before = crossIn(r - 1) + crossIn(r);
        groups[gi].reverse();
        const afterFlip = crossIn(r - 1) + crossIn(r);
        if (afterFlip < before || (afterFlip === before && it % 2 === 1)) continue;
        groups[gi].reverse();
      }
    }
    const c = totalCrossings();
    if (c < bestCrossings) { bestCrossings = c; best = snapshot(); }
  }
  best.rows.forEach((r, i) => { rows[i] = r; pack(r); });
  best.groups.forEach((m, i) => { groups[i].splice(0, m.length, ...m); });

  // 4b. Where an administrator dropped someone, that sets their place in the row's order (between which
  // neighbours). The normal arrangement then runs with that order, so the row packs evenly with no gaps,
  // everyone stays close to their own family, and links take their shortest route.
  const pinX = new Map<number, number>(); // block -> wanted centre, in the automatic layout's coordinates
  if (anchors) {
    const { pins, auto } = anchors;
    const cs = [...auto.centreOf.values()];
    const lo = Math.min(...cs) - 2 * W, hi = Math.max(...cs) + 2 * W;
    for (let gi = 0; gi < N; gi++) {
      let pick: [number, string] | null = null;
      for (const id of groups[gi]) { const o = pins[id]; if (o && (!pick || Math.abs(o[0]) > Math.abs(pick[0]))) pick = [o[0], id]; }
      const c = pick && auto.centreOf.get(pick[1]);
      if (!pick || !pick[0] || c === undefined || c === null) continue;
      pinX.set(gi, Math.min(Math.max(c + pick[0], lo), hi) - memberOff(pick[1]));
    }
    if (pinX.size) for (const row of rows) {
      const key = (gi: number) => pinX.get(gi) ?? (auto.centreOf.get(groups[gi][0]) ?? cx[gi]) - memberOff(groups[gi][0]);
      row.sort((a, b) => key(a) - key(b));
      pack(row);
    }
  }

  // 5. x positions: closest to the desired centre while keeping order and even spacing
  const placeRow = (row: number[], desired: (gi: number) => [number, number] | null) => {
    if (!row.length) return;
    const off: number[] = [0];
    for (let i = 1; i < row.length; i++) off.push(off[i - 1] + (width(row[i - 1]) + width(row[i])) / 2 + sep);
    const y: number[] = [], w: number[] = [];
    row.forEach((gi, i) => { const d = desired(gi); y.push((d ? d[0] : cx[gi]) - off[i]); w.push(d ? d[1] : 0.05); });
    const a = isotonic(y, w);
    row.forEach((gi, i) => { cx[gi] = a[i] + off[i]; });
  };
  // siblings pack side by side, centred under the point between their parents
  const idealCentre = (gi: number, f: Fam) => {
    const sibs = [...new Set(f.children.map((c) => groupOf.get(c)!))].filter((x) => x !== f.group && rank[x] === rank[gi]).sort((a, b) => cx[a] - cx[b]);
    const total = sibs.reduce((s, x) => s + width(x), 0) + sep * (sibs.length - 1);
    let left = unionX(f) - total / 2;
    for (const x of sibs) { if (x === gi) return left + width(x) / 2; left += width(x) + sep; }
    return unionX(f);
  };
  const wantFromParents = (gi: number): [number, number] | null => {
    const ds = groups[gi].flatMap((m) => { const f = famOfChild.get(m); return f && f.group !== gi ? [idealCentre(gi, f)] : []; });
    const v = mean(ds);
    return v === null ? null : [v, ds.length];
  };
  const wantFromChildren = (gi: number): [number, number] | null => {
    const ds = famsOfGroup[gi].filter((f) => f.children.some((c) => groupOf.get(c) !== gi)).map((f) => {
      const xs = f.children.map(childX);
      return (Math.min(...xs) + Math.max(...xs)) / 2 - unionOff(f);
    });
    const v = mean(ds);
    return v === null ? null : [v, ds.length];
  };
  // Each block balances both pulls; sitting over its own children counts most, so couples stay centred
  // above their family and the siblings' row spreads out underneath as needed.
  const want = (gi: number): [number, number] | null => {
    const up = wantFromParents(gi), down = wantFromChildren(gi);
    if (!up) return down && [down[0], down[1] * 3];
    if (!down) return up;
    const wu = up[1], wd = down[1] * 3;
    return [(up[0] * wu + down[0] * wd) / (wu + wd), wu + wd];
  };
  const wantA = want, wantChildrenA = wantFromChildren;
  for (let it = 0; it < 60; it++) {
    for (let r = maxRank; r >= 0; r--) placeRow(rows[r], wantA);
    for (let r = 0; r <= maxRank; r++) placeRow(rows[r], wantA);
  }
  // final pass: centre couples exactly over their children wherever their row has room
  for (let r = maxRank - 1; r >= 0; r--) placeRow(rows[r], wantChildrenA);
  // the row of not-yet-connected people starts under the tree's left edge, in name order
  if (lonely.length && lonely.length < N) {
    const rest = [...Array(N).keys()].filter((i) => !lonely.includes(i));
    let x = Math.min(...rest.map((i) => cx[i] - width(i) / 2));
    const label = (i: number) => { const p = g.get(groups[i][0]); return `${p?.first_name ?? ''} ${p?.last_name ?? ''}`.toLowerCase(); };
    for (const i of [...lonely].sort((a, b) => label(a).localeCompare(label(b)))) { cx[i] = x + width(i) / 2; x += width(i) + sep; }
  }

  // 5b. Close empty corridors: wherever an empty vertical strip runs through every row, everything to its
  // right slides left until it is just one normal gap wide. Order and alignment within each side stay as they
  // are, so families keep their shape and only the links across the strip get shorter.
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    const items = () => [...Array(N).keys()].map((gi) => ({ gi, l: cx[gi] - width(gi) / 2, r: cx[gi] + width(gi) / 2, row: rank[gi] }));
    let its = items();
    const cuts = [...new Set(its.map((i) => i.r))].sort((a, b) => a - b);
    for (const edge of cuts) {
      const c = edge + 0.5;
      if (its.some((i) => i.l < c && i.r > c)) continue;
      const left = its.filter((i) => i.r <= c), right = its.filter((i) => i.l >= c);
      if (!left.length || !right.length) continue;
      let avail = Infinity, sharedRow = false;
      for (let r = 0; r <= maxRank; r++) {
        const lr = left.filter((i) => i.row === r), rr = right.filter((i) => i.row === r);
        if (!lr.length || !rr.length) continue;
        sharedRow = true;
        avail = Math.min(avail, Math.min(...rr.map((i) => i.l)) - Math.max(...lr.map((i) => i.r)) - sep);
      }
      // two parts that share no row at all are kept a little further apart, so they read as separate
      if (!sharedRow) avail = Math.min(...right.map((i) => i.l)) - Math.max(...left.map((i) => i.r)) - 2 * sep;
      if (avail > 1) {
        for (const i of right) cx[i.gi] -= avail;
        changed = true;
        its = items();
      }
    }
    if (!changed) break;
  }

  // 6. link lanes: families whose links share a gap get separate tracks when their spans overlap
  const buses: Bus[] = [];
  for (const f of fams.values()) {
    const childRows = f.children.map((c) => rank[groupOf.get(c)!]).filter((r) => r > rank[f.group]);
    if (!childRows.length) continue;
    const xs = [unionX(f), ...f.children.map(childX)];
    buses.push({ f, gapRow: Math.min(...childRows) - 1, lo: Math.min(...xs), hi: Math.max(...xs), lane: 0 });
  }
  // Stacking rule: a family's drop from its couple must not pass through a track below… so if X's couple
  // sits over Y's span, or one of Y's children sits under X's span, X's track goes above Y's.
  // It is a function of positions, so tracks are planned again from where people really are after a move.
  const CLEAR = 14;
  const stackLanes = (all: Bus[], uxOf: (f: Fam) => number, cxOf: (c: string) => number) => {
    const perGap = new Array<number>(maxRank + 1).fill(1);
    for (let r = 0; r <= maxRank; r++) {
      const bs = all.filter((b) => b.gapRow === r).sort((a, b) => a.lo - b.lo || a.hi - b.hi);
      const near = (a: Bus, b: Bus) => a.lo <= b.hi + CLEAR && b.lo <= a.hi + CLEAR;
      const inSpan = (x: number, b: Bus) => x >= b.lo - 2 && x <= b.hi + 2;
      // weight: breaking the rule normally costs one crossing; when X's drop is in line with one of Y's
      // child lines it would make the two lines run on top of each other, which must never happen
      const mustBeAbove = new Map<Bus, Map<Bus, number>>(bs.map((b) => [b, new Map<Bus, number>()]));
      for (const x of bs) for (const y of bs) {
        if (x === y || !near(x, y)) continue;
        const ux = uxOf(x.f);
        const inLine = y.f.children.some((c) => Math.abs(cxOf(c) - ux) < CLEAR);
        if (inLine) mustBeAbove.get(y)!.set(x, 1000);
        else if (inSpan(ux, y) || y.f.children.some((c) => inSpan(cxOf(c), x))) mustBeAbove.get(y)!.set(x, 1);
      }
      const done = new Set<Bus>();
      const assigned: Bus[] = [];
      while (done.size < bs.length) {
        const left = bs.filter((b) => !done.has(b));
        const pending = (b: Bus) => [...mustBeAbove.get(b)!].reduce((s, [x, w]) => s + (done.has(x) ? 0 : w), 0);
        // next: a family with nothing left that must go above it (if the rule is circular, the least-blocked one)
        const next = left.reduce((best, b) => (pending(b) < pending(best) ? b : best), left[0]);
        const floor = Math.max(-1, ...[...mustBeAbove.get(next)!.keys()].filter((x) => done.has(x)).map((x) => x.lane)) + 1;
        let lane = floor;
        while (assigned.some((a) => a.lane === lane && near(a, next))) lane++;
        next.lane = lane;
        done.add(next); assigned.push(next);
      }
      perGap[r] = Math.max(1, ...bs.map((b) => b.lane + 1));
    }
    return perGap;
  };
  const lanesPerGap = stackLanes(buses, unionX, childX);

  // 7. rows' vertical positions (gaps grow with the number of tracks they hold)
  const rowY: number[] = [0];
  const gapH = (r: number) => Math.max(Math.round(H * 0.5), 28 + (lanesPerGap[r] - 1) * LANE);
  for (let r = 1; r <= maxRank; r++) rowY.push(rowY[r - 1] + H + gapH(r - 1));
  const TOP = 20;
  // tracks share the gap evenly; if a move needs more tracks than the gap was built for, they move closer
  const busYIn = (b: Bus, lanes: number[]) => {
    const step = lanes[b.gapRow] > 1 ? Math.min(LANE, (gapH(b.gapRow) - 24) / (lanes[b.gapRow] - 1)) : LANE;
    return TOP + rowY[b.gapRow] + H + 12 + b.lane * step;
  };

  // 8. nodes & paths
  const lefts = [...Array(N).keys()].map((gi) => cx[gi] - width(gi) / 2);
  const shift = 20 - (lefts.length ? Math.min(...lefts) : 0);
  const centreOf = new Map<string, number>();
  groups.forEach((members, gi) => members.forEach((id) => centreOf.set(id, cx[gi] + memberOff(id))));
  const basePos = new Map<string, { x: number; y: number }>();
  const wayX = new Map<string, number>();
  groups.forEach((members, gi) => members.forEach((id) => {
    if (isWaypoint.has(id)) { wayX.set(id, cx[gi] + shift); return; }
    basePos.set(id, { x: cx[gi] + memberOff(id) - W / 2 + shift, y: TOP + rowY[rank[gi]] });
  }));

  // Drawing is cheap and separate from arranging, so links can follow a person while they are dragged.
  // `dragging`: people being moved right now; they follow the pointer exactly and are tidied when dropped.
  const route = (offsets: Offsets = {}, dragging: Set<string> = new Set()) => {
  const pos = new Map<string, LayoutNode>();
  for (const [id, b] of basePos) pos.set(id, { id, kind: 'person', x: b.x, y: b.y, w: W, h: H });
  // A couple (or a remarriage chain) moves as one, so partner lines stay short and never fold over each
  // other; children's links stretch to follow. The block uses the move of whichever partner was moved most.
  const blocks = groups.map((members) => members.filter((m) => pos.has(m))).filter((m) => m.length);
  const delta = new Map<string[], [number, number]>();
  for (const m of blocks) {
    const os = m.map((id) => offsets[id]).filter((o): o is [number, number] => !!o);
    if (!os.length) continue;
    delta.set(m, os.reduce((a, o) => (Math.hypot(o[0], o[1]) > Math.hypot(a[0], a[1]) ? o : a)));
  }
  // Manual positions stay tidy even after the family changes (new people shift the automatic layout):
  //  - within the tree's own area (a long drag, or a position saved before the family changed, is pulled back)
  //  - up and down only within the block's own generation band, so generations always read in order
  //  - never on top of anyone, and never dropped onto the line between two partners
  // Blocks being dragged right now follow the pointer exactly; they are tidied when dropped.
  const bx = [...basePos.values()].map((b) => b.x), byv = [...basePos.values()].map((b) => b.y);
  const minX = Math.min(...bx) - 2 * W, maxX = Math.max(...bx) + 2 * W;
  const minY = Math.min(...byv), maxY = Math.max(...byv) + H + 40;
  const band = Math.round(H * 0.4);
  const movedBlocks = [...delta.keys()];
  const isDragging = (m: string[]) => m.some((id) => dragging.has(id));
  const shift = (m: string[], dx: number, dy: number) => { for (const id of m) { const p = pos.get(id)!; p.x += dx; p.y += dy; } };
  for (const m of movedBlocks) {
    let [dx, dy] = delta.get(m)!;
    if (!isDragging(m)) {
      const xs = m.map((id) => basePos.get(id)!.x), y0 = basePos.get(m[0])!.y;
      dx = Math.min(Math.max(dx, minX - Math.min(...xs)), maxX - Math.max(...xs));
      dy = Math.min(Math.max(dy, Math.max(minY - y0, -band)), Math.min(maxY - y0, band));
    }
    shift(m, dx, dy);
  }
  const settledBlocks: string[][] = blocks.filter((m) => !delta.has(m) || isDragging(m));
  const blockSpan = (m: string[]) => { const xs = m.map((id) => pos.get(id)!.x); return { l: Math.min(...xs), r: Math.max(...xs), y: pos.get(m[0])!.y }; };
  // couple points (where a couple's line to their children starts) and child points, to keep them out of line
  // each couple point with that couple's own children (a remarried person has one point per marriage)
  const dotsOf = (m: string[], dx = 0) => m.slice(1).map((id, i) => {
    const a = m[i], kidsA = new Set(g.childrenOf(a).map((c) => c.id));
    return { x: (pos.get(a)!.x + pos.get(id)!.x) / 2 + W / 2 + dx, kids: new Set(g.childrenOf(id).map((c) => c.id).filter((c) => kidsA.has(c))) };
  });
  // reserved channels of links that skip a generation are occupied too
  const channels = [...wayX.entries()].map(([id, x]) => ({ x, y: TOP + rowY[rank[groupOf.get(id)!]] }));
  const blockFree = (m: string[], dx: number, spacing = sep) => {
    const a = blockSpan(m);
    if (channels.some((c) => Math.abs(c.y - a.y) < H && c.x > a.l + dx - sep && c.x < a.r + dx + W + sep)) return false;
    return settledBlocks.every((o) => {
      const b = blockSpan(o);
      if (Math.abs(a.y - b.y) < H + 4) {
        // the whole block, couple line included, must clear the other block (and its couple line)
        if (!(a.r + dx + W + spacing <= b.l || b.r + W + spacing <= a.l + dx)) return false;
        return true;
      }
      // one row apart: this couple's line must not drop straight onto someone else's child, and this block's
      // people must not sit straight under another couple's point, or two lines would run on top of each other
      if (b.y > a.y && b.y - a.y < 2 * (H + 4)) {
        if (dotsOf(m, dx).some((d) => o.some((id) => !d.kids.has(id) && Math.abs(pos.get(id)!.x + W / 2 - d.x) < CLEAR))) return false;
      }
      if (b.y < a.y && a.y - b.y < 2 * (H + 4)) {
        if (dotsOf(o).some((d) => m.some((id) => !d.kids.has(id) && Math.abs(pos.get(id)!.x + W / 2 + dx - d.x) < CLEAR))) return false;
      }
      return true;
    });
  };
  const blockByMember = new Map(blocks.flatMap((b) => b.map((id) => [id, b] as const)));
  // where a child's line comes from: their parents' couple point (or the single parent's centre)
  const familyPointOf = (child: string) => {
    for (const p of g.parentsOf(child)) {
      const b = blockByMember.get(p.id);
      if (!b) continue;
      const d = dotsOf(b).find((x) => x.kids.has(child));
      return d ? d.x : pos.get(p.id)!.x + W / 2;
    }
    return undefined;
  };
  const mutualInLine = (m: string[]) => blocks.some((o) => {
    if (o === m) return false;
    const below = (a: string[], b: string[]) => { const ya = pos.get(a[0])!.y, yb = pos.get(b[0])!.y; return yb > ya && yb - ya < 2 * (H + 4); };
    // pairs (couple point of the upper block, a person of the lower block who is not that couple's child)
    const pairs = (up: string[], low: string[]) => below(up, low) ? dotsOf(up).flatMap((d) => low.filter((id) => !d.kids.has(id) && Math.abs(pos.get(id)!.x + W / 2 - d.x) < CLEAR).map((id) => ({ d, id }))) : [];
    for (const { d, id } of [...pairs(o, m), ...pairs(m, o)]) {
      // the reverse: the lower person's family point straight above one of the upper couple's children
      const fp = familyPointOf(id);
      if (fp !== undefined && [...d.kids].some((k) => pos.has(k) && Math.abs(pos.get(k)!.x + W / 2 - fp) < CLEAR)) return true;
    }
    return false;
  });
  for (const m of movedBlocks) {
    if (isDragging(m)) continue;
    // a block that was only nudged up or down already has its place in the arrangement; only blocks moved
    // sideways by hand (not yet arranged) need sliding to a free spot
    if (delta.get(m)![0] === 0) {
      // At most a small sideways step, and only when two families' lines would block each other both ways
      // (one couple's point straight above the other's child, and the other way round). A one-way case is
      // handled by stacking their tracks.
      if (mutualInLine(m)) {
        const d = [6, -6, 12, -12, 18, -18].find((x) => blockFree(m, x, 6));
        if (d !== undefined) shift(m, d, 0);
      }
      settledBlocks.push(m);
      continue;
    }
    if (!blockFree(m, 0)) {
      for (let k = 1; k < 600; k++) {
        const dx = [k * 6, -k * 6].find((d) => blockFree(m, d));
        if (dx !== undefined) { shift(m, dx, 0); break; }
      }
    }
    settledBlocks.push(m);
  }
  const centreX = (id: string) => (isWaypoint.has(id) ? wayX.get(id)! : pos.get(id)!.x + W / 2);
  const rowTop = (id: string) => TOP + rowY[rank[groupOf.get(id)!]];

  // links are collected as orthogonal polylines first, so crossings can be bridged before drawing
  const raw: { e: Omit<LayoutEdge, 'd'>; owner: string; pts: Pt[] }[] = [];
  const unionNodes = new Map<string, LayoutNode>();
  const dotAt = new Map<string, Pt>();
  const ensureUnion = (key: string, partners: string[], meta?: { status?: string; former?: boolean; pending?: boolean }) => {
    const uid = 'u:' + key;
    if (dotAt.has(uid)) return uid;
    if (partners.length === 1) {
      const p = pos.get(partners[0])!;
      const pt: Pt = [centreX(partners[0]), p.y + H];
      dotAt.set(uid, pt);
      unionNodes.set(uid, { id: uid, kind: 'union', x: pt[0] - U / 2, y: pt[1] - U / 2, w: U, h: U, status: 'solo' });
      return uid;
    }
    const [a, b] = [...partners].sort((x, y) => centreX(x) - centreX(y));
    const pa = pos.get(a)!, pb = pos.get(b)!, gi = groupOf.get(a)!;
    const adjacent = Math.abs(groups[gi].indexOf(a) - groups[gi].indexOf(b)) === 1 && centreX(b) - centreX(a) > 2 * R + 8;
    const ux = (centreX(a) + centreX(b)) / 2;
    const common = { kind: 'partner' as const, former: meta?.former, pending: meta?.pending, target: uid };
    let pt: Pt;
    if (adjacent) {
      // side by side (if one was dragged higher or lower, the line steps between them)
      const ya = pa.y + avatarCy, yb = pb.y + avatarCy;
      pt = [ux, (ya + yb) / 2];
      raw.push({ e: { ...common, id: `e:${a}:${uid}`, source: a }, owner: uid, pts: [[centreX(a) + R + 2, ya], [ux, ya], pt] });
      raw.push({ e: { ...common, id: `e:${b}:${uid}`, source: b }, owner: uid, pts: [[centreX(b) - R - 2, yb], [ux, yb], pt] });
    } else {
      // partners with someone between them: link below the names
      const yb = Math.max(pa.y, pb.y) + H + 6;
      pt = [ux, yb];
      raw.push({ e: { ...common, id: `e:${a}:${uid}`, source: a }, owner: uid, pts: [[centreX(a), pa.y + H], [centreX(a), yb], pt] });
      raw.push({ e: { ...common, id: `e:${b}:${uid}`, source: b }, owner: uid, pts: [[centreX(b), pb.y + H], [centreX(b), yb], pt] });
    }
    dotAt.set(uid, pt);
    unionNodes.set(uid, { id: uid, kind: 'union', x: pt[0] - U / 2, y: pt[1] - U / 2, w: U, h: U, status: meta?.status });
    return uid;
  };
  for (const [k, pr] of pairs) ensureUnion(k, [pr.a, pr.b], pr);
  for (const f of fams.values()) if (!f.key.startsWith('w:')) ensureUnion(f.key, f.parents);
  // plan the tracks again from where everyone is now (after any moves), so each family's line is as short
  // as it can be and families still never share a track
  const uxNow = (f: Fam) => (f.key.startsWith('w:') ? wayX.get(f.parents[0])! : dotAt.get('u:' + f.key)![0]);
  const live = buses.map((b) => {
    const xs = [uxNow(b.f), ...b.f.children.map(centreX)];
    return { ...b, lo: Math.min(...xs), hi: Math.max(...xs), lane: 0 };
  });
  const lanesNow = stackLanes(live, uxNow, centreX);
  const busOf = new Map(live.map((b) => [b.f.key, b]));
  // the family's track, unless someone was dragged so far that it no longer lies between them
  // Where moves squeezed a gap (parents nudged down, children nudged up), the tracks of that gap share the
  // space that is left evenly, so families still keep separate tracks.
  const topOf = (c: string) => (isWaypoint.has(c) ? rowTop(c) : pos.get(c)!.y + 3);
  const fromOf = (f: Fam) => (f.key.startsWith('w:') ? rowTop(f.parents[0]) + H : dotAt.get('u:' + f.key)![1]);
  const squeeze = new Map<number, { lo: number; hi: number } | null>();
  for (let r = 0; r <= maxRank; r++) {
    const bs = live.filter((b) => b.gapRow === r);
    if (!bs.length) continue;
    const fits = bs.every((b) => { const y = busYIn(b, lanesNow); return y > fromOf(b.f) + 4 && y < Math.min(...b.f.children.map(topOf)) - 4; });
    if (fits) { squeeze.set(r, null); continue; }
    squeeze.set(r, { lo: Math.max(...bs.map((b) => fromOf(b.f))) + 6, hi: Math.min(...bs.flatMap((b) => b.f.children.map(topOf))) - 6 });
  }
  const busYOf = (f: Fam, fromY: number, toY: number) => {
    const b = busOf.get(f.key);
    if (!b) return (fromY + toY) / 2;
    const sq = squeeze.get(b.gapRow);
    if (sq && sq.hi > sq.lo) return sq.lo + ((b.lane + 0.5) * (sq.hi - sq.lo)) / lanesNow[b.gapRow];
    const y = busYIn(b, lanesNow);
    return y > fromY + 4 && y < toY - 4 ? y : (fromY + toY) / 2;
  };
  for (const f of fams.values()) {
    if (f.key.startsWith('w:')) continue;            // waypoint hops are drawn as part of the real child's link
    const uid = ensureUnion(f.key, f.parents);
    const [ux, uy] = dotAt.get(uid)!;
    for (const first of f.children) {
      // follow waypoints (if any) down to the real child
      const pts: Pt[] = [[ux, uy]];
      let cur = first, fam = f, fromY = uy;
      for (;;) {
        const tx = centreX(cur), top = isWaypoint.has(cur) ? rowTop(cur) : pos.get(cur)!.y + 3;
        const by = busYOf(fam, fromY, top);
        pts.push([pts[pts.length - 1][0], by], [tx, by], [tx, top]);
        if (!isWaypoint.has(cur)) break;
        pts.push([tx, top + H]);                     // straight down the reserved channel
        fam = fams.get('w:' + cur)!;
        fromY = top + H;
        cur = fam.children[0];
      }
      const child = cur;
      const ty = pos.get(child)!.y + 3;
      const adoptive = g.parentsOf(child).some((p) => f.parents.includes(p.id) && p.type !== 'biological');
      raw.push({ e: { id: `e:${uid}:${child}`, source: uid, target: child, kind: 'child', adoptive }, owner: uid, pts });
      // any further recorded parent (e.g. a third, step or adoptive parent) gets its own dashed link
      for (const extra of g.parentsOf(child).filter((p) => ids.has(p.id) && !f.parents.includes(p.id))) {
        const e = pos.get(extra.id)!;
        const ey = ty - 8, tx = centreX(child);
        raw.push({ e: { id: `e:${extra.id}:${child}`, source: extra.id, target: child, kind: 'child', adoptive: true }, owner: 'x:' + extra.id, pts: [[centreX(extra.id), e.y + H], [centreX(extra.id), ey], [tx, ey], [tx, ty]] });
      }
    }
  }

  // Bridges: where one family's horizontal line must cross another family's vertical line, it hops over it,
  // so the two can never be mistaken for a connection.
  const cleaned = raw.map((r) => cleanPath(r.pts));
  const verticals: { owner: string; x: number; lo: number; hi: number }[] = [];
  cleaned.forEach((pts, i) => {
    for (let k = 1; k < pts.length; k++) {
      const [x0, y0] = pts[k - 1], [x1, y1] = pts[k];
      if (Math.abs(x0 - x1) < 0.5) verticals.push({ owner: raw[i].owner, x: x0, lo: Math.min(y0, y1), hi: Math.max(y0, y1) });
    }
  });
  const edges: LayoutEdge[] = raw.map((r, i) => {
    const pts = cleaned[i];
    const hops: number[][] = [];
    for (let k = 1; k < pts.length; k++) {
      const [x0, y0] = pts[k - 1], [x1, y1] = pts[k];
      const xs: number[] = [];
      if (Math.abs(y0 - y1) < 0.5) {
        const lo = Math.min(x0, x1) + 10, hi = Math.max(x0, x1) - 10;
        for (const v of verticals) if (v.owner !== r.owner && v.x > lo && v.x < hi && y0 > v.lo + 1 && y0 < v.hi - 1) xs.push(v.x);
      }
      hops.push([...new Set(xs.map((x) => Math.round(x * 10) / 10))]);
    }
    return { ...r.e, d: roundedPath(pts, hops) };
  });
  return { nodes: [...pos.values(), ...unionNodes.values()], edges };
  };
  const blockOf = new Map<string, string[]>();
  for (const m of groups) if (!isWaypoint.has(m[0])) for (const id of m) blockOf.set(id, m);
  return { ...route(opts.offsets), route, basePos, centreOf, shift, blockOf,
    /** positions without any anchors: manual moves are saved relative to these */
    autoPos: anchors ? anchors.auto.basePos : basePos };
}

/** Weighted isotonic regression (pool-adjacent-violators): closest non-decreasing sequence to y. */
function isotonic(y: number[], w: number[]): number[] {
  const blocks: { v: number; w: number; n: number }[] = [];
  for (let i = 0; i < y.length; i++) {
    let b = { v: y[i], w: w[i], n: 1 };
    while (blocks.length && blocks[blocks.length - 1].v > b.v) {
      const p = blocks.pop()!;
      const tw = p.w + b.w;
      b = { v: (p.v * p.w + b.v * b.w) / tw, w: tw, n: p.n + b.n };
    }
    blocks.push(b);
  }
  return blocks.flatMap((b) => Array(b.n).fill(b.v));
}

/** Drops repeated points and middle points of straight runs. */
function cleanPath(input: Pt[]): Pt[] {
  const pts: Pt[] = [];
  for (const p of input) {
    const last = pts[pts.length - 1];
    if (last && Math.abs(last[0] - p[0]) < 0.5 && Math.abs(last[1] - p[1]) < 0.5) continue;
    if (pts.length >= 2) {
      const a = pts[pts.length - 2], b = last!;
      const vertical = Math.abs(a[0] - b[0]) < 0.5 && Math.abs(b[0] - p[0]) < 0.5;
      const horizontal = Math.abs(a[1] - b[1]) < 0.5 && Math.abs(b[1] - p[1]) < 0.5;
      if (vertical || horizontal) pts.pop();
    }
    pts.push(p);
  }
  return pts;
}

const HOP = 5;
/**
 * Orthogonal polyline with rounded corners. `hops[k]` lists x positions on segment k (a horizontal one)
 * where it bridges over another line with a small semicircle.
 */
function roundedPath(input: Pt[], hops: number[][] = [], radius = 8): string {
  const pts = hops.length ? input : cleanPath(input);
  if (pts.length < 2) return '';
  let d = `M${pts[0][0]},${pts[0][1]}`;
  // straight run along segment k up to point (ex, ey), bridging any hops on the way
  const run = (k: number, ex: number, ey: number) => {
    const [x0, y0] = pts[k], [x1] = pts[k + 1];
    const dir = Math.sign(x1 - x0);
    const xs = (hops[k] ?? []).filter((x) => (x - x0) * dir > 0 && (ex - x) * dir > HOP).sort((a, b) => (a - b) * dir);
    let last = -Infinity;
    for (const x of xs) {
      if (Math.abs(x - last) < HOP * 2 + 2) continue;   // hops too close together share one bridge
      d += ` L${x - dir * HOP},${y0} A${HOP},${HOP} 0 0 ${dir > 0 ? 1 : 0} ${x + dir * HOP},${y0}`;
      last = x;
    }
    d += ` L${ex},${ey}`;
  };
  for (let i = 1; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
    const l1 = Math.hypot(x1 - x0, y1 - y0), l2 = Math.hypot(x2 - x1, y2 - y1);
    const r = Math.min(radius, l1 / 2, l2 / 2);
    const ax = x1 - ((x1 - x0) / l1) * r, ay = y1 - ((y1 - y0) / l1) * r;
    const bx = x1 + ((x2 - x1) / l2) * r, by = y1 + ((y2 - y1) / l2) * r;
    run(i - 1, ax, ay);
    d += ` Q${x1},${y1} ${bx},${by}`;
  }
  const e = pts[pts.length - 1];
  run(pts.length - 2, e[0], e[1]);
  return d;
}
