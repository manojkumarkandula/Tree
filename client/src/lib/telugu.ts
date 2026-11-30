// Telugu kinship terms (written in English letters).
//
// A relationship path ("mother → husband → brother") is reduced to basic steps, then matched against the
// table below. Telugu distinguishes elder/younger siblings and father's/mother's side, so birth dates
// are compared where they matter; if a date is missing both possible words are shown ("Peddananna / Babai").
// Terms differ between regions and families — adjust TERMS to match how your family speaks.
import type { FamilyGraph } from './graph';
import type { PathStep } from './kinship';
import type { Gender } from './types';

type Code = 'F' | 'M' | 'S' | 'D' | 'H' | 'W' | 'B' | 'Z';
interface Step { code: Code; from: string; to: string; step?: boolean; former?: boolean }

/** A string, or [word if target is older than ego, word if younger]. */
type Term = string | [string, string];

// Keys: steps from ego, space-separated. B/Z may carry e (elder) / y (younger) relative to the previous person.
// Prefix "m:" / "f:" for words that depend on ego's gender. Keys without e/y match any age.
const TERMS: Record<string, Term> = {
  F: 'Nanna', M: 'Amma', S: 'Koduku', D: 'Kuthuru', H: 'Bharta', W: 'Bharya',
  eB: 'Anna', yB: 'Thammudu', eZ: 'Akka', yZ: 'Chelli',

  'F F': 'Thatha', 'M F': 'Thatha', 'F M': 'Nanamma', 'M M': 'Ammamma',
  'S S': 'Manavadu', 'D S': 'Manavadu', 'S D': 'Manavaralu', 'D D': 'Manavaralu',

  // Father's side
  'F eB': 'Peddananna', 'F yB': 'Babai', 'F eB W': 'Peddamma', 'F yB W': 'Pinni',
  'F Z': 'Atthayya', 'F Z H': 'Mavayya',
  // Mother's side
  'M eZ': 'Peddamma', 'M yZ': 'Pinni', 'M eZ H': 'Peddananna', 'M yZ H': 'Babai',
  'M B': 'Mavayya', 'M B W': 'Atthayya',

  // Cousins: parallel cousins are called brother/sister, cross cousins Bava/Vadina...
  'F B S': ['Anna', 'Thammudu'], 'F B D': ['Akka', 'Chelli'],
  'M Z S': ['Anna', 'Thammudu'], 'M Z D': ['Akka', 'Chelli'],
  'F Z S': ['Bava', 'Bavamaridi'], 'M B S': ['Bava', 'Bavamaridi'],
  'F Z D': ['Vadina', 'Maradalu'], 'M B D': ['Vadina', 'Maradalu'],

  // Siblings' families
  'eB W': 'Vadina', 'yB W': 'Maradalu', 'eZ H': 'Bava', 'yZ H': 'Maridi',
  'm:B S': 'Koduku', 'm:B D': 'Kuthuru', 'm:Z S': 'Menalludu', 'm:Z D': 'Menakodalu',
  'f:B S': 'Menalludu', 'f:B D': 'Menakodalu', 'f:Z S': 'Koduku', 'f:Z D': 'Kuthuru',

  // Children's families
  'S W': 'Kodalu', 'D H': 'Alludu',
  'S W F': 'Viyyankudu', 'S W M': 'Viyyapuralu', 'D H F': 'Viyyankudu', 'D H M': 'Viyyapuralu',

  // Spouse's family
  'W F': 'Mamagaru', 'W M': 'Atthagaru', 'H F': 'Mamagaru', 'H M': 'Atthagaru',
  'W eB': 'Bava', 'W yB': 'Bavamaridi', 'W eZ': 'Vadina', 'W yZ': 'Maradalu',
  'H eB': 'Bava', 'H yB': 'Maridi', 'H eZ': 'Vadina', 'H yZ': 'Aadapaduchu',
  'W Z H': 'Thodalludu', 'H B W': 'Thodikodalu',
};

const WORD: Record<Code, string> = { F: 'father', M: 'mother', S: 'son', D: 'daughter', H: 'husband', W: 'wife', B: 'brother', Z: 'sister' };
const isParent = (c: Code) => c === 'F' || c === 'M';
const isChild = (c: Code) => c === 'S' || c === 'D';
const isSib = (c: Code) => c === 'B' || c === 'Z';
const isParentOf = (g: FamilyGraph, parent: string, child: string) => g.parentsOf(child).some((p) => p.id === parent && p.type !== 'step');
const byGender = (g: Gender, m: Code, f: Code): Code | null => (g === 'male' ? m : g === 'female' ? f : null);

/** -1 if a is older than b, 1 if younger, 0 if unknown (child number between siblings, else birth dates). */
const compareAge = (g: FamilyGraph, a: string, b: string) => g.compareAge(a, b);

export interface TeluguTerm {
  term: string;
  /** exact path in English ("father's younger brother") */
  english: string;
  /** true when the word is the generation-and-age word for a distant relative rather than an exact kinship term */
  general?: boolean;
  /** only for a close-family word used for someone who is not that by blood ("Kuthuru" for a far in-law) */
  note?: string;
}

// Words that name one's own close family. Used for a far relative by marriage they need the note, because
// she is technically not one's daughter even though Telugu custom calls her that.
const CLOSE = new Set(['Koduku', 'Kuthuru', 'Anna', 'Thammudu', 'Akka', 'Chelli', 'Manavadu', 'Manavaralu', 'Muni manavadu', 'Muni manavaralu']);

/**
 * Telugu word for how `target` (end of path) relates to ego (start). Exact kinship terms where they exist;
 * every other relative still gets the word the family would use for someone of that generation, gender and age
 * ("Kuthuru"), marked as "not by blood, but by relation" (or "distant blood relative").
 */
export function teluguTerm(g: FamilyGraph, path: PathStep[]): TeluguTerm | null {
  return exactTerm(g, path) ?? generalTerm(g, path);
}

const STEP_WORD: Record<PathStep['edge'], string> = { start: '', up: 'parent', down: 'child', spouse: 'spouse', sibling: 'sibling' };

function generalTerm(g: FamilyGraph, path: PathStep[]): TeluguTerm | null {
  if (path.length < 2) return null;
  const ego = path[0].personId, target = path[path.length - 1].personId;
  let gen = 0, blood = true;
  for (let i = 1; i < path.length; i++) {
    const s = path[i], from = path[i - 1].personId;
    if (s.edge === 'up') gen++;
    if (s.edge === 'down') gen--;
    if (s.edge === 'spouse') blood = false;
    const t = s.edge === 'up' ? g.parentsOf(from).find((p) => p.id === s.personId)?.type
      : s.edge === 'down' ? g.parentsOf(s.personId).find((p) => p.id === from)?.type : undefined;
    if (t && t !== 'biological' && t !== 'adoptive') blood = false;
  }
  const tg = g.get(target)?.gender;
  const pick = (m: string, f: string) => (tg === 'male' ? m : tg === 'female' ? f : `${m} / ${f}`);
  const byAge = (vs: string, older: string, younger: string) => {
    const c = compareAge(g, target, vs);
    return c < 0 ? older : c > 0 ? younger : `${older} / ${younger}`;
  };
  // which side the relation comes through: ego's father, mother, or spouse
  const first = path[1];
  const side = first.edge === 'up' ? g.get(first.personId)?.gender : first.edge === 'spouse' ? 'spouse' : null;
  let term: string;
  if (gen >= 3) term = pick('Mutthatha', 'Mutthavva');
  else if (gen === 2) term = pick('Thatha', side === 'male' ? 'Nanamma' : 'Ammamma');
  else if (gen === 1) {
    const parent = first.edge === 'up' ? first.personId : null;
    const male = side === 'male' && parent ? byAge(parent, 'Peddananna', 'Babai') : 'Mavayya';
    const female = parent && (side === 'male' || side === 'female') ? byAge(parent, 'Peddamma', 'Pinni') : 'Atthayya';
    term = pick(male, female);
  } else if (gen === 0) term = pick(byAge(ego, 'Anna', 'Thammudu'), byAge(ego, 'Akka', 'Chelli'));
  else if (gen === -1) term = pick('Koduku', 'Kuthuru');
  else if (gen === -2) term = pick('Manavadu', 'Manavaralu');
  else term = pick('Muni manavadu', 'Muni manavaralu');
  const english = path.slice(1).map((s) => s.rel || STEP_WORD[s.edge]).join("'s ");
  const close = term.split(' / ').some((w) => CLOSE.has(w));
  return { term, english, general: true, note: !blood && close ? 'not by blood, but by relation' : undefined };
}

function exactTerm(g: FamilyGraph, path: PathStep[]): TeluguTerm | null {
  if (path.length < 2) return null;
  const ego = path[0].personId;
  const egoG = g.get(ego)?.gender;

  // 1. Basic steps
  const raw: Step[] = [];
  for (let i = 1; i < path.length; i++) {
    const s = path[i], from = path[i - 1].personId, to = s.personId;
    const gd = g.get(to)?.gender ?? 'unknown';
    const code = s.edge === 'up' ? byGender(gd, 'F', 'M') : s.edge === 'down' ? byGender(gd, 'S', 'D')
      : s.edge === 'spouse' ? byGender(gd, 'H', 'W') : byGender(gd, 'B', 'Z');
    if (!code) return null;
    const linkType = s.edge === 'up' ? g.parentsOf(from).find((p) => p.id === to)?.type
      : s.edge === 'down' ? g.parentsOf(to).find((p) => p.id === from)?.type : undefined;
    if (linkType === 'foster' || linkType === 'guardian') return null;
    raw.push({ code, from, to, step: linkType === 'step', former: s.edge === 'spouse' && /^(ex-|former)/.test(s.rel) });
  }

  // 2. Normalise: parent's child → sibling, mother's husband → father, father's wife → mother, spouse's child → child
  let steps = raw.map((s) => ({ ...s }));
  for (let changed = true; changed;) {
    changed = false;
    for (let i = 0; i + 1 < steps.length; i++) {
      const a = steps[i], b = steps[i + 1];
      let rep: Step[] | null = null;
      if (isParent(a.code) && isChild(b.code)) {
        rep = b.to === a.from ? [] : [{ code: b.code === 'S' ? 'B' : 'Z', from: a.from, to: b.to }];
      } else if ((a.code === 'M' && b.code === 'H') || (a.code === 'F' && b.code === 'W')) {
        if (!b.former) rep = [{ code: b.code === 'H' ? 'F' : 'M', from: a.from, to: b.to, step: !isParentOf(g, b.to, a.from) }];
      } else if ((a.code === 'H' || a.code === 'W') && isChild(b.code) && !a.former) {
        rep = [{ code: b.code, from: a.from, to: b.to, step: !isParentOf(g, a.from, b.to) }];
      }
      if (rep) { steps.splice(i, 2, ...rep); changed = true; break; }
    }
  }
  if (!steps.length || steps.some((s) => s.former && steps.length > 1)) return null;

  const target = steps[steps.length - 1].to;
  const english = englishChain(g, raw);

  // A single step reached through a step-parent link
  if (steps.length === 1 && steps[0].step && isParent(steps[0].code)) {
    return { term: steps[0].code === 'F' ? 'Savati Nanna' : 'Savati Amma', english };
  }
  if (steps.length === 1 && steps[0].former) return { term: steps[0].code === 'H' ? 'Maaji Bharta' : 'Maaji Bharya', english };

  const term = resolve(g, steps);
  return term ? { term, english } : null;
}

function lookup(g: FamilyGraph, steps: Step[], egoG: Gender | undefined, ego: string, target: string): string | null {
  const codes = steps.map((s) => s.code);
  const targetG = g.get(target)?.gender;

  // Generic patterns that the table does not list one by one
  if (codes.every(isParent) && codes.length >= 3) return targetG === 'male' ? 'Mutthatha' : 'Mutthavva';
  if (codes.every(isChild) && codes.length >= 3) return targetG === 'male' ? 'Muni manavadu' : 'Muni manavaralu';
  if (codes.length >= 3 && isParent(codes[0]) && isParent(codes[1]) && isSib(codes[2]) && codes.length <= 4) {
    const grandma = codes[0] === 'F' ? 'Nanamma' : 'Ammamma';
    const tail = codes.slice(2).join(' ');
    if (tail === 'B' || tail === 'Z H') return 'Thatha';
    if (tail === 'Z' || tail === 'B W') return grandma;
  }

  // Siblings carry elder/younger relative to the person before them; unknown ages try both
  const ages = steps.map((s) => (isSib(s.code) ? compareAge(g, s.to, s.from) : 0));
  const unknown = steps.map((s, i) => (isSib(s.code) && ages[i] === 0 ? i : -1)).filter((i) => i >= 0);
  if (unknown.length > 2) return null;
  const vsEgo = compareAge(g, target, ego);
  const found = new Set<string>();
  for (let mask = 0; mask < 1 << unknown.length; mask++) {
    const parts = steps.map((s, i) => {
      if (!isSib(s.code)) return s.code;
      const k = unknown.indexOf(i);
      const older = k >= 0 ? !(mask & (1 << k)) : ages[i] < 0;
      return (older ? 'e' : 'y') + s.code;
    });
    const key = parts.join(' ');
    const plain = codes.join(' ');
    const sx = egoG === 'male' ? 'm:' : egoG === 'female' ? 'f:' : 'x:';
    const t = TERMS[sx + key] ?? TERMS[key] ?? TERMS[sx + plain] ?? TERMS[plain];
    if (!t) return null;
    if (typeof t === 'string') found.add(t);
    else if (vsEgo < 0) found.add(t[0]);
    else if (vsEgo > 0) found.add(t[1]);
    else { found.add(t[0]); found.add(t[1]); }
  }
  return found.size ? [...found].join(' / ') : null;
}

// Relatives further out are named from a nearer relative's point of view:
// father's cousin-brother is called like father's brother, husband's Babai becomes Chinna Mamagaru, and so on.
const SAME = ['Thatha', 'Nanamma', 'Ammamma', 'Mutthatha', 'Mutthavva', 'Mavayya', 'Atthayya', 'Koduku', 'Kuthuru', 'Menalludu', 'Menakodalu', 'Manavadu', 'Manavaralu'];
const VIA_SPOUSE = (spouse: Code): Record<string, string> => ({
  ...Object.fromEntries(SAME.map((w) => [w, w])),
  Babai: 'Chinna Mamagaru', Peddananna: 'Pedda Mamagaru', Pinni: 'Chinna Atthagaru', Peddamma: 'Pedda Atthagaru',
  Anna: 'Bava', Akka: 'Vadina', Thammudu: spouse === 'H' ? 'Maridi' : 'Bavamaridi', Chelli: spouse === 'H' ? 'Aadapaduchu' : 'Maradalu',
});
const VIA_PARENT: Record<'F' | 'M', Record<string, string>> = {
  F: { Anna: 'Peddananna', Thammudu: 'Babai', Akka: 'Atthayya', Chelli: 'Atthayya', Vadina: 'Atthayya', Maradalu: 'Atthayya',
    Peddananna: 'Thatha', Babai: 'Thatha', Mavayya: 'Thatha', Atthayya: 'Nanamma', Peddamma: 'Nanamma', Pinni: 'Nanamma',
    Thatha: 'Mutthatha', Nanamma: 'Mutthavva', Ammamma: 'Mutthavva' },
  M: { Anna: 'Mavayya', Thammudu: 'Mavayya', Bava: 'Mavayya', Bavamaridi: 'Mavayya', Akka: 'Peddamma', Chelli: 'Pinni', Vadina: 'Peddamma', Maradalu: 'Pinni',
    Peddananna: 'Thatha', Babai: 'Thatha', Mavayya: 'Thatha', Atthayya: 'Ammamma', Peddamma: 'Ammamma', Pinni: 'Ammamma',
    Thatha: 'Mutthatha', Nanamma: 'Mutthavva', Ammamma: 'Mutthavva' },
};
const BROTHERLIKE = ['Anna', 'Thammudu'], SISTERLIKE = ['Akka', 'Chelli'];

function mapTerm(term: string | null, dict: (w: string) => string | undefined) {
  if (!term) return null;
  const out = new Set<string>();
  for (const w of term.split(' / ')) { const m = dict(w); if (!m) return null; out.add(m); }
  return [...out].join(' / ');
}

function resolve(g: FamilyGraph, steps: Step[]): string | null {
  const ego = steps[0].from, target = steps[steps.length - 1].to;
  const egoG = g.get(ego)?.gender;
  const direct = lookup(g, steps, egoG, ego, target);
  if (direct || steps.length < 2) return direct;
  const first = steps[0].code, last = steps[steps.length - 1].code;
  if (first === 'H' || first === 'W') {
    const d = VIA_SPOUSE(first);
    const t = mapTerm(resolve(g, steps.slice(1)), (w) => d[w]);
    if (t) return t;
  }
  if (first === 'F' || first === 'M') {
    const t = mapTerm(resolve(g, steps.slice(1)), (w) => VIA_PARENT[first][w]);
    if (t) return t;
  }
  if (last === 'S' || last === 'D') {
    const son = last === 'S', male = egoG === 'male';
    const t = mapTerm(resolve(g, steps.slice(0, -1)), (w) => {
      if (BROTHERLIKE.includes(w)) return male ? (son ? 'Koduku' : 'Kuthuru') : (son ? 'Menalludu' : 'Menakodalu');
      if (SISTERLIKE.includes(w)) return male ? (son ? 'Menalludu' : 'Menakodalu') : (son ? 'Koduku' : 'Kuthuru');
      if (['Koduku', 'Kuthuru', 'Menalludu', 'Menakodalu'].includes(w)) return son ? 'Manavadu' : 'Manavaralu';
      return undefined;
    });
    if (t) return t;
  }
  return null;
}

/** "mother's husband's younger brother" — elder/younger added where birth dates allow. */
function englishChain(g: FamilyGraph, raw: Step[]) {
  return raw.map((s) => {
    let w = WORD[s.code];
    if (isSib(s.code)) {
      const c = compareAge(g, s.to, s.from);
      if (c) w = (c < 0 ? 'elder ' : 'younger ') + w;
    }
    if (s.former) w = 'ex-' + w;
    return w;
  }).join("'s ");
}
