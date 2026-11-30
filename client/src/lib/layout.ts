// Family-tree layout using dagre. Couples connect into a small "union" node; children hang from it.
import dagre from '@dagrejs/dagre';
import type { FamilyGraph } from './graph';

export type ViewMode = 'family' | 'descendants' | 'ancestors' | 'overview';

export interface LayoutNode { id: string; kind: 'person' | 'union'; x: number; y: number; w: number; h: number; status?: string }
export interface LayoutEdge { id: string; source: string; target: string; kind: 'partner' | 'child'; former?: boolean; adoptive?: boolean; pending?: boolean }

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

export function layoutTree(g: FamilyGraph, ids: Set<string>, opts: { nodeW: number; nodeH: number; compact?: boolean }) {
  // Strategy: every group of partners (a couple, or a chain of remarriages) becomes ONE block in dagre,
  // so spouses always sit side by side. Children hang from a small union dot between their parents.
  const U = 10;
  const gap = Math.round(opts.nodeW * 0.35);
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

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
  const childParents = new Map<string, string[]>(); // child → parents used for its union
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

  // 2. connected partner groups, ordered as a chain
  const adj = new Map<string, string[]>();
  for (const { a, b } of pairs.values()) { adj.set(a, [...(adj.get(a) ?? []), b]); adj.set(b, [...(adj.get(b) ?? []), a]); }
  const groupOf = new Map<string, number>();
  const groups: string[][] = [];
  const byBirth = (x: string, y: string) => (g.get(x)?.birth_date ?? '9999').localeCompare(g.get(y)?.birth_date ?? '9999');
  for (const id of [...ids].sort(byBirth)) {
    if (groupOf.has(id)) continue;
    const comp: string[] = [];
    const stack = [id];
    const seen = new Set([id]);
    while (stack.length) { const x = stack.pop()!; comp.push(x); for (const n of adj.get(x) ?? []) if (!seen.has(n)) { seen.add(n); stack.push(n); } }
    // order: walk from an endpoint (degree ≤ 1) so partners are adjacent; person with most partners ends up in the middle
    const start = comp.find((x) => (adj.get(x)?.length ?? 0) <= 1) ?? comp[0];
    const order: string[] = [];
    const vis = new Set<string>();
    const walk = (x: string) => { vis.add(x); order.push(x); for (const n of (adj.get(x) ?? []).sort(byBirth)) if (!vis.has(n)) walk(n); };
    walk(start);
    // put a man first in simple couples for a conventional look (purely cosmetic)
    if (order.length === 2 && g.get(order[1])?.gender === 'male' && g.get(order[0])?.gender !== 'male') order.reverse();
    const gi = groups.length;
    groups.push(order);
    for (const x of order) groupOf.set(x, gi);
  }

  // 3. dagre over groups
  const dg = new dagre.graphlib.Graph();
  dg.setGraph({ rankdir: 'TB', nodesep: Math.round(opts.nodeW * 0.6), ranksep: Math.round(opts.nodeH * 0.9), marginx: 20, marginy: 20, ranker: 'network-simplex' });
  dg.setDefaultEdgeLabel(() => ({}));
  groups.forEach((members, i) => dg.setNode('g' + i, { width: members.length * opts.nodeW + (members.length - 1) * gap, height: opts.nodeH }));
  const gEdges = new Map<string, number>();
  for (const [child, ps] of childParents) {
    const from = groupOf.get(ps[0])!, to = groupOf.get(child)!;
    if (from === to) continue;
    const k = from + '>' + to;
    gEdges.set(k, (gEdges.get(k) ?? 0) + 1);
  }
  for (const [k, w] of gEdges) { const [a, b] = k.split('>'); dg.setEdge('g' + a, 'g' + b, { weight: w, minlen: 1 }); }
  dagre.layout(dg);

  // 4. positions
  const pos = new Map<string, LayoutNode>();
  groups.forEach((members, i) => {
    const n = dg.node('g' + i);
    const left = n.x - n.width / 2;
    members.forEach((id, j) => pos.set(id, { id, kind: 'person', x: left + j * (opts.nodeW + gap), y: n.y - opts.nodeH / 2, w: opts.nodeW, h: opts.nodeH }));
  });

  const edges: LayoutEdge[] = [];
  const unionNodes = new Map<string, LayoutNode>();
  const unionFor = (partners: string[], meta?: { status?: string; former?: boolean; pending?: boolean }) => {
    const key = partners.length === 2 ? pairKey(partners[0], partners[1]) : 'solo:' + partners[0];
    const uid = 'u:' + key;
    if (unionNodes.has(uid)) return uid;
    const ps = partners.map((p) => pos.get(p)!);
    const cx = ps.reduce((s, p) => s + p.x + p.w / 2, 0) / ps.length;
    const bottom = Math.max(...ps.map((p) => p.y + p.h));
    unionNodes.set(uid, { id: uid, kind: 'union', x: cx - U / 2, y: bottom + Math.round(opts.nodeH * 0.22), w: U, h: U, status: meta?.status });
    for (const p of partners) edges.push({ id: `e:${p}:${uid}`, source: p, target: uid, kind: 'partner', former: meta?.former, pending: meta?.pending });
    return uid;
  };
  for (const pr of pairs.values()) unionFor([pr.a, pr.b], pr);
  for (const [child, ps] of childParents) {
    const uid = unionFor(ps.length === 2 ? ps : [ps[0]]);
    const adoptive = g.parentsOf(child).some((p) => ps.includes(p.id) && p.type !== 'biological');
    edges.push({ id: `e:${uid}:${child}`, source: uid, target: child, kind: 'child', adoptive });
    // additional recorded parents (e.g. a third, step or adoptive parent) get a direct line
    for (const extra of g.parentsOf(child).filter((p) => ids.has(p.id) && !ps.includes(p.id))) {
      edges.push({ id: `e:${extra.id}:${child}`, source: extra.id, target: child, kind: 'child', adoptive: true });
    }
  }
  return { nodes: [...pos.values(), ...unionNodes.values()], edges };
}
