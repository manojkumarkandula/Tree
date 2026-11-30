// Dynamic relationship engine.
// Every answer is computed from the graph; nothing is hard-coded per person.
// `describe(ego, target)` answers: "What is TARGET to EGO?"  (e.g. "Paternal uncle")
import { FamilyGraph, shortName } from './graph';
import type { Gender, Union } from './types';
import { teluguTerm } from './telugu';

export type RelKind = 'self' | 'blood' | 'spouse' | 'in-law' | 'step' | 'connected' | 'none';

export interface PathStep {
  personId: string;
  /** What this person is to the previous person in the path ("father", "brother", "wife"...). Empty for the first. */
  rel: string;
  edge: 'start' | 'up' | 'down' | 'spouse' | 'sibling';
}

export interface Relationship {
  kind: RelKind;
  label: string;          // "Paternal uncle"
  chain: string;          // "father's brother"
  sentence: string;       // "David Hale is James Hale's paternal uncle."
  commonAncestors: string[];
  path: PathStep[];
  alternatives: PathStep[][];
  notes: string[];
  degree?: number;        // genetic separation in generations (dA + dB) for blood relatives
  /** Telugu kinship word in English letters ("Babai"), when one applies. */
  telugu?: string;
  /** Exact relationship in plain English, used with the Telugu word ("father's younger brother"). */
  english?: string;
  /** True when `telugu` is the general word for a distant relative (shown on its own, without the long path). */
  teluguGeneral?: boolean;
  /** "not by blood, but by relation": only when a close-family word names someone who is not that by blood. */
  teluguNote?: string;
  /** What to show: "Babai (father's younger brother)", or the English label when there is no Telugu word. */
  display: string;
}

export interface KinshipOptions { telugu?: boolean }

interface Anc { depth: number; paths: string[][] } // paths go ego → … → ancestor

const MAX_DEPTH = 25;
const MAX_PATHS = 6;

const g3 = (g: Gender, m: string, f: string, n: string) => (g === 'male' ? m : g === 'female' ? f : n);
const ordinal = (n: number) => ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'][n] ?? `${n}th`;
const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
function greats(n: number) {
  if (n <= 0) return '';
  if (n <= 2) return 'great-'.repeat(n);
  return `${n}× great-`;
}

export function ancestorTerm(depth: number, g: Gender) {
  if (depth === 1) return g3(g, 'father', 'mother', 'parent');
  return greats(depth - 2) + g3(g, 'grandfather', 'grandmother', 'grandparent');
}
export function descendantTerm(depth: number, g: Gender) {
  if (depth === 1) return g3(g, 'son', 'daughter', 'child');
  return greats(depth - 2) + g3(g, 'grandson', 'granddaughter', 'grandchild');
}
function uncleTerm(dA: number, g: Gender) {
  // dA = generations from ego up to common ancestor (≥2); target is a child of that ancestor
  const base = g3(g, 'uncle', 'aunt', "parent's sibling");
  if (dA === 2) return base;
  if (dA === 3) return g3(g, 'great-uncle', 'great-aunt', "grandparent's sibling");
  return greats(dA - 2) + base;
}
function nephewTerm(dB: number, g: Gender) {
  const base = g3(g, 'nephew', 'niece', "sibling's child");
  if (dB === 2) return base;
  if (dB === 3) return g3(g, 'grandnephew', 'grandniece', "sibling's grandchild");
  return greats(dB - 3) + g3(g, 'grandnephew', 'grandniece', "sibling's grandchild");
}
const spouseTerm = (g: Gender, u?: Union, targetDeceased = false) => {
  const s = u?.status;
  if (s === 'engaged') return g3(g, 'fiancé', 'fiancée', 'fiancé(e)');
  if (s === 'partnership') return 'partner';
  const base = g3(g, 'husband', 'wife', 'spouse');
  if (s === 'divorced' || s === 'annulled') return 'ex-' + base;
  if (s === 'separated') return `${base} (separated)`;
  if (targetDeceased && (s === 'widowed' || s === 'married')) return `late ${base}`;
  return base;
};
const isFormer = (u?: Union) => u?.status === 'divorced' || u?.status === 'annulled';

export class KinshipEngine {
  private ancCache = new Map<string, Map<string, Anc>>();
  private relCache = new Map<string, Relationship>();
  constructor(readonly g: FamilyGraph, readonly opts: KinshipOptions = {}) {}

  // ---------- ancestry ----------
  ancestors(id: string): Map<string, Anc> {
    const hit = this.ancCache.get(id);
    if (hit) return hit;
    const out = new Map<string, Anc>([[id, { depth: 0, paths: [[id]] }]]);
    let frontier = [id];
    for (let d = 1; d <= MAX_DEPTH && frontier.length; d++) {
      const next: string[] = [];
      for (const x of frontier) {
        for (const p of this.g.kinParents(x)) {
          const ext = out.get(x)!.paths.map((path) => [...path, p.id]);
          const cur = out.get(p.id);
          if (!cur) { out.set(p.id, { depth: d, paths: ext.slice(0, MAX_PATHS) }); next.push(p.id); }
          else if (cur.depth === d) cur.paths.push(...ext.slice(0, MAX_PATHS - cur.paths.length));
        }
      }
      frontier = next;
    }
    this.ancCache.set(id, out);
    return out;
  }

  /** Lowest common (kin) ancestors of a and b, with generation distances. */
  commonAncestors(a: string, b: string) {
    const A = this.ancestors(a), B = this.ancestors(b);
    const common = [...A.keys()].filter((k) => B.has(k));
    if (!common.length) return [];
    // Lowest = not an ancestor of another common ancestor
    const lowest = common.filter((c) => !common.some((d) => d !== c && this.ancestors(d).has(c)));
    const scored = lowest.map((c) => ({ id: c, dA: A.get(c)!.depth, dB: B.get(c)!.depth }));
    const best = Math.min(...scored.map((s) => s.dA + s.dB));
    return scored.filter((s) => s.dA + s.dB === best).sort((x, y) => genderOrder(this.g.get(x.id)?.gender) - genderOrder(this.g.get(y.id)?.gender));
  }

  // ---------- blood relation ----------
  private blood(a: string, b: string): Omit<Relationship, 'sentence' | 'display'> | null {
    const lcas = this.commonAncestors(a, b);
    if (!lcas.length) return null;
    const { dA, dB } = lcas[0];
    const target = this.g.get(b)!;
    const gender = target.gender;
    const A = this.ancestors(a), B = this.ancestors(b);
    const pathsVia = (c: string) => {
      const out: PathStep[][] = [];
      for (const up of A.get(c)!.paths) for (const down of B.get(c)!.paths) {
        out.push(this.toSteps([...up, ...down.slice(0, -1).reverse()]));
      }
      return out;
    };
    const allPaths = lcas.flatMap((l) => pathsVia(l.id));
    const egoPath = A.get(lcas[0].id)!.paths[0];
    const side = dA >= 2 ? this.side(a, egoPath[1]) : '';
    const notes: string[] = [];
    const adoptive = this.pathHasAdoption(allPaths[0]);
    if (adoptive) notes.push('This relationship runs through a legal adoption.');

    let label: string;
    if (dA === 0) {
      label = descendantTerm(dB, gender);
      if (dB === 1 && this.edgeType(a, b) === 'adoptive') label = 'adopted ' + label;
    } else if (dB === 0) {
      label = ancestorTerm(dA, gender);
      if (dA === 1 && this.edgeType(b, a) === 'adoptive') label = 'adoptive ' + label;
      else if (side) label = `${side} ${label}`;
    } else {
      const topA = egoPath[dA - 1];
      const topB = B.get(lcas[0].id)!.paths[0][dB - 1];
      const half = this.g.isHalfSibling(topA, topB) ? 'half-' : '';
      if (dA === 1 && dB === 1) label = half + g3(gender, 'brother', 'sister', 'sibling');
      else if (dB === 1) label = `${side ? side + ' ' : ''}${half}${uncleTerm(dA, gender)}`;
      else if (dA === 1) label = half + nephewTerm(dB, gender);
      else {
        const degree = Math.min(dA, dB) - 1, removed = Math.abs(dA - dB);
        label = `${side ? side + ' ' : ''}${half}${ordinal(degree)} cousin${removed ? ' ' + times(removed) + ' removed' : ''}`;
        if (removed) notes.push(dA > dB ? `${shortName(target)} belongs to an older generation (${removed} up).` : `${shortName(target)} belongs to a younger generation (${removed} down).`);
      }
      if (half) notes.push('Half relation: the connecting siblings share only one parent.');
    }
    if (lcas.length > 1 || dA + dB > 0) {
      notes.unshift(`Common ancestor${lcas.length > 1 ? 's' : ''}: ${lcas.map((l) => shortName(this.g.get(l.id))).join(' & ')}`);
    }
    const [path, ...alternatives] = dedupePaths(allPaths);
    return {
      kind: 'blood', label: cap(label), chain: chainText(path), commonAncestors: lcas.map((l) => l.id),
      path, alternatives: alternatives.slice(0, 4), notes, degree: dA + dB,
    };
  }

  private edgeType(parent: string, child: string) {
    return this.g.parentsOf(child).find((p) => p.id === parent)?.type;
  }
  private pathHasAdoption(path?: PathStep[]) {
    if (!path) return false;
    for (let i = 1; i < path.length; i++) {
      const prev = path[i - 1].personId, cur = path[i].personId;
      const t = path[i].edge === 'up' ? this.edgeType(cur, prev) : path[i].edge === 'down' ? this.edgeType(prev, cur) : undefined;
      if (t === 'adoptive') return true;
    }
    return false;
  }
  /** paternal / maternal, from the gender of ego's parent on the path */
  private side(ego: string, parentId: string) {
    const p = this.g.get(parentId);
    if (!this.g.kinParents(ego).some((x) => x.id === parentId)) return '';
    return p?.gender === 'male' ? 'paternal' : p?.gender === 'female' ? 'maternal' : '';
  }

  /** Converts a list of person ids into labelled steps, merging parent→child hops into sibling hops. */
  toSteps(ids: string[]): PathStep[] {
    const steps: PathStep[] = [{ personId: ids[0], rel: '', edge: 'start' }];
    for (let i = 1; i < ids.length; i++) {
      const prev = ids[i - 1], cur = ids[i];
      const p = this.g.get(cur);
      const gd = p?.gender ?? 'unknown';
      if (this.g.parentsOf(prev).some((x) => x.id === cur)) steps.push({ personId: cur, rel: ancestorTerm(1, gd), edge: 'up' });
      else if (this.g.childrenOf(prev).some((x) => x.id === cur)) steps.push({ personId: cur, rel: descendantTerm(1, gd), edge: 'down' });
      else {
        const u = this.g.partnersOf(prev).find((x) => x.id === cur)?.union;
        steps.push({ personId: cur, rel: spouseTerm(gd, u), edge: 'spouse' });
      }
    }
    // merge "parent then child" into "sibling"
    const merged: PathStep[] = [steps[0]];
    for (let i = 1; i < steps.length; i++) {
      const s = steps[i], last = merged[merged.length - 1];
      if (s.edge === 'down' && last.edge === 'up' && merged.length >= 2) {
        const before = merged[merged.length - 2].personId;
        merged.pop();
        const half = this.g.isHalfSibling(before, s.personId) ? 'half-' : '';
        const gd = this.g.get(s.personId)?.gender ?? 'unknown';
        merged.push({ personId: s.personId, rel: half + g3(gd, 'brother', 'sister', 'sibling'), edge: 'sibling' });
      } else merged.push(s);
    }
    return merged;
  }

  // ---------- main entry ----------
  describe(ego: string, target: string): Relationship {
    const key = ego + '|' + target;
    const hit = this.relCache.get(key);
    if (hit) return hit;
    const r = this.compute(ego, target);
    this.relCache.set(key, r);
    return r;
  }

  private compute(ego: string, target: string): Relationship {
    const E = this.g.get(ego), T = this.g.get(target);
    const name = (id: string) => shortName(this.g.get(id));
    const finish = (r: Omit<Relationship, 'sentence' | 'display'>): Relationship => {
      const te = this.opts.telugu && r.kind !== 'none' ? teluguTerm(this.g, r.path) : null;
      const display = !te ? r.label : te.note ? `${te.term} (${te.note})` : te.general ? te.term : `${te.term} (${te.english})`;
      return {
        ...r, telugu: te?.term, english: te?.english, teluguNote: te?.note, teluguGeneral: te?.general, display,
        sentence: r.kind === 'none'
          ? `No recorded connection between ${name(target)} and ${name(ego)}.`
          : te ? `${name(target)} is ${name(ego)}'s ${display}.`
          : `${name(target)} is ${name(ego)}'s ${r.label.toLowerCase()}.`,
      };
    };
    if (!E || !T) return finish(none());
    if (ego === target) return { ...none(), kind: 'self', label: 'You', display: 'You', chain: '', sentence: `This is ${name(ego)}.`, path: [{ personId: ego, rel: '', edge: 'start' }] };

    // 1. Direct recorded non-kin parent links (step / foster / guardian)
    const directParent = this.g.parentsOf(ego).find((p) => p.id === target && !['biological', 'adoptive'].includes(p.type));
    if (directParent) {
      const word = ancestorTerm(1, T.gender);
      const label = directParent.type === 'step' ? 'step' + word : directParent.type === 'foster' ? 'foster ' + word : 'guardian';
      return finish({ ...none(), kind: 'step', label: cap(label), chain: label, path: [{ personId: ego, rel: '', edge: 'start' }, { personId: target, rel: label, edge: 'up' }], notes: [`Recorded as a ${directParent.type} relationship.`] });
    }
    const directChild = this.g.childrenOf(ego).find((c) => c.id === target && !['biological', 'adoptive'].includes(c.type));
    if (directChild) {
      const word = descendantTerm(1, T.gender);
      const label = directChild.type === 'step' ? 'step' + word : directChild.type === 'foster' ? 'foster ' + word : 'ward';
      return finish({ ...none(), kind: 'step', label: cap(label), chain: label, path: [{ personId: ego, rel: '', edge: 'start' }, { personId: target, rel: label, edge: 'down' }], notes: [`Recorded as a ${directChild.type} relationship.`] });
    }

    // 2. Blood (and adoptive) kinship
    const blood = this.blood(ego, target);
    const spouseLink = this.g.partnersOf(ego).filter((p) => p.id === target).map((p) => p.union);
    if (blood) {
      if (spouseLink.length) blood.notes.push(`Also recorded as ${name(ego)}'s ${spouseTerm(T.gender, latest(spouseLink), !T.is_living)}.`);
      return finish(blood);
    }

    // 3. Spouse / partner
    if (spouseLink.length) {
      const u = latest(spouseLink);
      const label = spouseTerm(T.gender, u, !T.is_living);
      const notes = spouseLink.length > 1 ? [`${spouseLink.length} marriage records between them.`] : [];
      return finish({ ...none(), kind: 'spouse', label: cap(label), chain: label, path: this.toSteps([ego, target]), notes });
    }

    // 4. Target is the spouse of one of ego's blood relatives
    const viaRelative = this.g.partnersOf(target)
      .map((pl) => ({ pl, r: pl.id === ego ? null : this.blood(ego, pl.id) }))
      .filter((x): x is { pl: typeof x.pl; r: NonNullable<typeof x.r> } => !!x.r)
      .sort((x, y) => (x.r.degree ?? 99) - (y.r.degree ?? 99) || Number(isFormer(x.pl.union)) - Number(isFormer(y.pl.union)))[0];
    if (viaRelative) {
      const { pl, r } = viaRelative;
      const label = this.spouseOfRelativeLabel(r, T.gender, pl.union);
      const path = [...r.path, { personId: target, rel: spouseTerm(T.gender, pl.union), edge: 'spouse' as const }];
      const kind: RelKind = /step/i.test(label) ? 'step' : 'in-law';
      return finish({ ...none(), kind, label: cap(label), chain: chainText(path), path, notes: [`Through marriage to ${name(pl.id)} (${name(ego)}'s ${r.label.toLowerCase()}).`] });
    }

    // 4b. Step-siblings: child of a parent's partner, with no shared parent
    for (const par of this.g.kinParents(ego)) {
      for (const sp of this.g.partnersOf(par.id)) {
        if (this.g.kinParents(ego).some((x) => x.id === sp.id)) continue;
        if (this.g.kinChildren(sp.id).some((c) => c.id === target)) {
          const label = (isFormer(sp.union) ? 'former ' : '') + g3(T.gender, 'stepbrother', 'stepsister', 'step-sibling');
          const path = this.toSteps([ego, par.id, sp.id, target]);
          return finish({ ...none(), kind: 'step', label: cap(label), chain: chainText(path), path, notes: [`${name(target)} is the child of ${name(sp.id)}, partner of ${name(ego)}'s ${ancestorTerm(1, this.g.get(par.id)!.gender)}.`] });
        }
      }
    }

    // 5. Target is a blood relative of ego's spouse
    const viaSpouse = this.g.partnersOf(ego)
      .map((pl) => ({ pl, r: pl.id === target ? null : this.blood(pl.id, target) }))
      .filter((x): x is { pl: typeof x.pl; r: NonNullable<typeof x.r> } => !!x.r)
      .sort((x, y) => (x.r.degree ?? 99) - (y.r.degree ?? 99) || Number(isFormer(x.pl.union)) - Number(isFormer(y.pl.union)))[0];
    if (viaSpouse) {
      const { pl, r } = viaSpouse;
      const sp = this.g.get(pl.id)!;
      const label = this.relativeOfSpouseLabel(r, T.gender, sp.gender, pl.union);
      const path = [{ personId: ego, rel: '', edge: 'start' as const }, { personId: pl.id, rel: spouseTerm(sp.gender, pl.union), edge: 'spouse' as const }, ...r.path.slice(1)];
      const kind: RelKind = /step/i.test(label) ? 'step' : 'in-law';
      return finish({ ...none(), kind, label: cap(label), chain: chainText(path), path, notes: [`Through ${name(ego)}'s ${spouseTerm(sp.gender, pl.union)}, ${name(pl.id)}.`] });
    }

    // 6. Any other connection: describe the shortest path honestly without inventing a kinship term
    const paths = this.shortestPaths(ego, target);
    if (!paths.length) return finish(none());
    const [path, ...alternatives] = paths;
    const chain = chainText(path);
    return finish({
      ...none(), kind: 'connected', label: cap(chain), chain, path, alternatives,
      notes: ['There is no standard kinship term for this connection, so the path is described step by step.'],
    });
  }

  private spouseOfRelativeLabel(r: Omit<Relationship, 'sentence' | 'display'>, g: Gender, u: Union) {
    const former = isFormer(u) ? 'former ' : '';
    const relLabel = r.label.toLowerCase();
    const first = r.path[1];
    const blood = r.path.length;
    if (blood === 2 && first.edge === 'up') return former + 'step' + ancestorTerm(1, g); // parent's spouse
    if (r.path.every((s, i) => i === 0 || s.edge === 'up') && blood === 3) return former + 'step-' + ancestorTerm(2, g);
    if (blood === 2 && first.edge === 'down') return former + g3(g, 'son-in-law', 'daughter-in-law', 'child-in-law');
    if (blood === 2 && first.edge === 'sibling') return former + g3(g, 'brother-in-law', 'sister-in-law', 'sibling-in-law');
    if (r.path.every((s, i) => i === 0 || s.edge === 'down')) return former + descendantTerm(blood - 1, g) + '-in-law';
    if (/uncle|aunt|parent's sibling/.test(relLabel)) return `${former}${relLabel.replace(/(uncle|aunt|parent's sibling)/, g3(g, 'uncle', 'aunt', "parent's sibling's spouse"))} (by marriage)`;
    if (/nephew|niece|sibling's child/.test(relLabel)) return former + relLabel.replace(/(nephew|niece|sibling's child)/, g3(g, 'nephew-in-law', 'niece-in-law', 'sibling\'s child-in-law'));
    return `${former}${relLabel}'s ${spouseTerm(g, u)}`.replace(/ex-/, '');
  }

  private relativeOfSpouseLabel(r: Omit<Relationship, 'sentence' | 'display'>, g: Gender, spouseGender: Gender, u: Union) {
    const former = isFormer(u) ? 'former ' : '';
    const n = r.path.length;
    const allUp = r.path.every((s, i) => i === 0 || s.edge === 'up');
    const allDown = r.path.every((s, i) => i === 0 || s.edge === 'down');
    if (allUp) return former + ancestorTerm(n - 1, g) + '-in-law';
    if (allDown) return former + 'step' + (n === 2 ? '' : '-') + descendantTerm(n - 1, g);
    if (n === 2 && r.path[1].edge === 'sibling') return former + g3(g, 'brother-in-law', 'sister-in-law', 'sibling-in-law');
    const sp = g3(spouseGender, 'husband', 'wife', 'spouse');
    return `${former}${isFormer(u) ? 'ex-' + sp : sp}'s ${r.label.toLowerCase()}`.replace(/^former ex-/, 'ex-');
  }

  /** Shortest paths over every edge type (parent, child, partner). Returns up to 5 distinct paths. */
  shortestPaths(a: string, b: string, maxExtra = 1, limit = 5): PathStep[][] {
    const neighbours = (x: string) => [
      ...this.g.parentsOf(x).map((p) => p.id),
      ...this.g.childrenOf(x).map((c) => c.id),
      ...this.g.partnersOf(x).map((p) => p.id),
    ];
    // BFS for distance from b
    const dist = new Map<string, number>([[b, 0]]);
    let frontier = [b];
    while (frontier.length && !dist.has(a)) {
      const next: string[] = [];
      for (const x of frontier) for (const n of neighbours(x)) if (!dist.has(n)) { dist.set(n, dist.get(x)! + 1); next.push(n); }
      frontier = next;
    }
    if (!dist.has(a)) return [];
    const best = dist.get(a)!;
    const results: string[][] = [];
    let budget = 20000;
    const dfs = (x: string, path: string[]) => {
      if (results.length >= limit * 3 || --budget < 0) return;
      if (x === b) { results.push([...path]); return; }
      if (path.length - 1 >= best + maxExtra) return;
      for (const n of neighbours(x)) {
        if (path.includes(n)) continue;
        const remain = dist.get(n);
        if (remain === undefined || path.length + remain > best + maxExtra) continue;
        path.push(n); dfs(n, path); path.pop();
      }
    };
    dfs(a, [a]);
    results.sort((x, y) => x.length - y.length);
    return dedupePaths(results.map((p) => this.toSteps(p))).slice(0, limit);
  }

  /** Map of every person → label relative to ego (used for perspective badges on the tree). */
  labelsFor(ego: string): Map<string, Relationship> {
    const out = new Map<string, Relationship>();
    for (const id of this.g.persons.keys()) out.set(id, this.describe(ego, id));
    return out;
  }
}

function genderOrder(g?: Gender) { return g === 'male' ? 0 : g === 'female' ? 1 : 2; }
function latest(us: Union[]) {
  return [...us].sort((a, b) => Number(isFormer(a)) - Number(isFormer(b)) || (b.marriage_date ?? '').localeCompare(a.marriage_date ?? ''))[0];
}
function none(): Omit<Relationship, 'sentence' | 'display'> {
  return { kind: 'none', label: 'No known relation', chain: '', commonAncestors: [], path: [], alternatives: [], notes: [] };
}
export function chainText(path: PathStep[]) {
  return path.slice(1).map((s) => s.rel).join("'s ");
}
function dedupePaths(paths: PathStep[][]) {
  const seen = new Set<string>();
  return paths.filter((p) => { const k = p.map((s) => s.personId).join('>'); if (seen.has(k)) return false; seen.add(k); return true; });
}
