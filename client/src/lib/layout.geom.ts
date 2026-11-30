// Geometry checks for the tree layout (used by tests): overlapping links, crossings, links through people.
import type { LayoutEdge, LayoutNode } from './layout';

export interface Seg { owner: string; x0: number; y0: number; x1: number; y1: number; edge: string }

/** Orthogonal segments of a routed path (corner curves are replaced by their corner point). */
export function segmentsOf(e: LayoutEdge, owner: string): Seg[] {
  // a bridge (A command) is a deliberate gap: the line hops over whatever it crosses there
  const pts: ([number, number] | null)[] = [];
  for (const m of e.d.matchAll(/([MLQA])([^MLQA]+)/g)) {
    const n = m[2].trim().split(/[ ,]+/).map(Number);
    if (m[1] === 'Q') pts.push([n[0], n[1]]);
    if (m[1] === 'A') pts.push(null);
    pts.push([n[n.length - 2], n[n.length - 1]]);
  }
  const out: Seg[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (!a || !b) continue;
    const [x0, y0] = a, [x1, y1] = b;
    if (Math.abs(x0 - x1) < 0.01 && Math.abs(y0 - y1) < 0.01) continue;
    out.push({ owner, x0, y0, x1, y1, edge: e.id });
  }
  return out;
}

/** Number of bridges drawn (hops over another family's line). */
export const bridgesOf = (edges: LayoutEdge[]) => edges.reduce((n, e) => n + (e.d.match(/A/g)?.length ?? 0), 0);

const isH = (s: Seg) => Math.abs(s.y0 - s.y1) < 0.5;
const isV = (s: Seg) => Math.abs(s.x0 - s.x1) < 0.5;
const lo = (a: number, b: number) => Math.min(a, b);
const hi = (a: number, b: number) => Math.max(a, b);

/** Which family/couple a link belongs to: links of the same owner may share lines. */
export function ownerOf(e: LayoutEdge) {
  if (e.kind === 'partner') return e.target;            // the couple's union
  if (e.source.startsWith('u:')) return e.source;       // a family's child links
  return 'extra:' + e.source;                           // extra (step/third) parent link
}

export function checkLayout(nodes: LayoutNode[], edges: LayoutEdge[]) {
  const segs = edges.flatMap((e) => segmentsOf(e, ownerOf(e)));
  const overlaps: string[] = [], crossings: string[] = [], through: string[] = [];
  const marks: [number, number][] = [];
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const a = segs[i], b = segs[j];
    if (a.owner === b.owner) continue;
    if (isH(a) && isH(b) && Math.abs(a.y0 - b.y0) < 2) {
      if (lo(hi(a.x0, a.x1), hi(b.x0, b.x1)) - hi(lo(a.x0, a.x1), lo(b.x0, b.x1)) > 1) { overlaps.push(`${a.owner} = ${b.owner} (h @y${a.y0.toFixed(0)})`); marks.push([hi(lo(a.x0, a.x1), lo(b.x0, b.x1)), a.y0]); }
    } else if (isV(a) && isV(b) && Math.abs(a.x0 - b.x0) < 2) {
      if (lo(hi(a.y0, a.y1), hi(b.y0, b.y1)) - hi(lo(a.y0, a.y1), lo(b.y0, b.y1)) > 1) { overlaps.push(`${a.owner} = ${b.owner} (v @x${a.x0.toFixed(0)})`); marks.push([a.x0, hi(lo(a.y0, a.y1), lo(b.y0, b.y1))]); }
    } else if (isH(a) !== isH(b)) {
      const h = isH(a) ? a : b, v = isH(a) ? b : a;
      if (v.x0 > lo(h.x0, h.x1) + 1 && v.x0 < hi(h.x0, h.x1) - 1 && h.y0 > lo(v.y0, v.y1) + 1 && h.y0 < hi(v.y0, v.y1) - 1) { crossings.push(`${h.owner} x ${v.owner}`); marks.push([v.x0, h.y0]); }
    }
  }
  const people = nodes.filter((n) => n.kind === 'person');
  for (const s of segs) {
    const e = edges.find((x) => x.id === s.edge)!;
    for (const p of people) {
      if (p.id === e.source || p.id === e.target) continue;
      if (e.kind === 'partner' && e.target.includes(p.id)) continue;
      const m = 3;
      const bx0 = p.x + m, bx1 = p.x + p.w - m, by0 = p.y + m, by1 = p.y + p.h - m;
      if (hi(s.x0, s.x1) > bx0 && lo(s.x0, s.x1) < bx1 && hi(s.y0, s.y1) > by0 && lo(s.y0, s.y1) < by1) { through.push(`${s.owner} through ${p.id}`); marks.push([p.x + p.w / 2, p.y + p.h / 2]); }
    }
  }
  const nodeOverlaps: string[] = [];
  for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) {
    const a = people[i], b = people[j];
    if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) nodeOverlaps.push(`${a.id} / ${b.id}`);
  }
  return { overlaps, crossings, through, nodeOverlaps, marks };
}
