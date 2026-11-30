import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS data module shared with the server seed
import { people, parents, unions } from '../../../server/src/demo-data.js';
import { FamilyGraph } from './graph';
import { KinshipEngine } from './kinship';
import type { Person } from './types';

function build(extra?: { parents?: [string, string, string?][]; unions?: [string, string, string][] ; people?: any[] }) {
  const all = [...people, ...(extra?.people ?? [])];
  const persons: Person[] = all.map((p: any) => ({
    id: p.key, first_name: p.first, middle_name: '', last_name: p.last, legal_name: '', nickname: '', alt_names: '',
    gender: p.gender, birth_date: p.birth, death_date: p.death, is_living: !p.death, birth_place: '', current_location: '',
    nationality: '', occupation: '', biography: '', notes: '', branch: '', photo_id: null, privacy: 'public', is_demo: true, version: 1,
  }));
  const pc = [...parents, ...(extra?.parents ?? [])].map(([a, b, t]: any, i: number) => ({ id: 'pc' + i, parent_id: a, child_id: b, type: t || 'biological' }));
  const us = [...unions, ...(extra?.unions ?? [])].map(([a, b, s]: any, i: number) => ({
    id: 'u' + i, partner1_id: a, partner2_id: b, status: s, marriage_date: null, marriage_place: '', end_date: null, notes: '', version: 1,
  }));
  const g = new FamilyGraph({ persons, parentChild: pc, unions: us });
  return new KinshipEngine(g);
}

const k = build();
const rel = (ego: string, target: string) => k.describe(ego, target).label;

describe('perspective: James (generation 4)', () => {
  const cases: [string, string][] = [
    ['thomas', 'Father'], ['maria', 'Mother'], ['arthur', 'Paternal grandfather'], ['margaret', 'Paternal grandmother'],
    ['carlos', 'Maternal grandfather'], ['elena', 'Maternal grandmother'], ['william', 'Paternal great-grandfather'],
    ['david', 'Paternal uncle'], ['susan', 'Paternal aunt'], ['luis', 'Maternal uncle'], ['henry', 'Paternal great-uncle'],
    ['emily', 'Sister'], ['michael', 'Brother'], ['kevin', 'Paternal first cousin'], ['carmen', 'Maternal first cousin'],
    ['peter', 'Paternal first cousin once removed'], ['lily', 'Daughter'], ['leo', 'Son'], ['grace', 'Niece'],
    ['priya', 'Wife'], ['lucas', 'Brother-in-law'], ['robert', 'Paternal uncle (by marriage)'], ['ana', 'Maternal aunt (by marriage)'],
    ['linda', 'Paternal aunt (by marriage)'], ['karen', 'Former paternal aunt (by marriage)'],
    ['james', 'You'], ['mateo', 'Maternal first cousin'],
  ];
  for (const [t, label] of cases) it(`${t} → ${label}`, () => expect(rel('james', t)).toBe(label));
});

describe('perspective changes the description of the same person', () => {
  it('Thomas sees the same people differently', () => {
    expect(rel('thomas', 'arthur')).toBe('Father');
    expect(rel('thomas', 'james')).toBe('Son');
    expect(rel('thomas', 'david')).toBe('Brother');
    expect(rel('thomas', 'susan')).toBe('Sister');
    expect(rel('thomas', 'lily')).toBe('Granddaughter');
    expect(rel('thomas', 'peter')).toBe('Paternal first cousin');
    expect(rel('thomas', 'elena')).toBe('Mother-in-law');
    expect(rel('thomas', 'luis')).toBe('Brother-in-law');
    expect(rel('thomas', 'priya')).toBe('Daughter-in-law');
  });
  it('Lily (generation 5)', () => {
    expect(rel('lily', 'thomas')).toBe('Paternal grandfather');
    expect(rel('lily', 'arthur')).toBe('Paternal great-grandfather');
    expect(rel('lily', 'william')).toBe('Paternal great-great-grandfather');
    expect(rel('lily', 'emily')).toBe('Paternal aunt');
    expect(rel('lily', 'david')).toBe('Paternal great-uncle');
    expect(rel('lily', 'grace')).toBe('Paternal first cousin');
    expect(rel('lily', 'kevin')).toBe('Paternal first cousin once removed');
    expect(rel('lily', 'leo')).toBe('Brother');
  });
  it('Elders see descendants', () => {
    expect(rel('william', 'lily')).toBe('Great-great-granddaughter');
    expect(rel('henry', 'james')).toBe('Grandnephew');
    expect(rel('carlos', 'mateo')).toBe('Grandson');
  });
});

describe('half, step, adoptive and multiple marriages', () => {
  it('half-siblings from different marriages', () => {
    expect(rel('kevin', 'sophie')).toBe('Half-sister');
    expect(rel('sophie', 'daniel')).toBe('Half-brother');
  });
  it('step relations', () => {
    expect(rel('kevin', 'linda')).toBe('Stepmother');
    expect(rel('daniel', 'david')).toBe('Stepfather');
    expect(rel('david', 'daniel')).toBe('Stepson');
    expect(rel('kevin', 'daniel')).toBe('Stepbrother');
  });
  it('ex-spouses', () => {
    expect(rel('david', 'karen')).toBe('Ex-wife');
    expect(rel('david', 'linda')).toBe('Wife');
  });
  it('adoption', () => {
    expect(rel('mateo', 'luis')).toBe('Adoptive father');
    expect(rel('luis', 'mateo')).toBe('Adopted son');
    expect(k.describe('james', 'mateo').notes.join(' ')).toMatch(/adoption/);
  });
  it('deceased spouse', () => {
    expect(rel('elena', 'carlos')).toBe('Late husband');
  });
});

describe('relationship finder details', () => {
  it('common ancestors for cousins are both grandparents', () => {
    const r = k.describe('james', 'kevin');
    expect(r.commonAncestors.sort()).toEqual(['arthur', 'margaret'].sort());
    expect(r.chain).toBe("father's brother's son");
    expect(r.path.map((s) => s.personId)).toEqual(['james', 'thomas', 'david', 'kevin']);
  });
  it('distant connections are described as a path, never invented', () => {
    const r = k.describe('priya', 'carmen');
    expect(r.kind).toBe('in-law');
    expect(r.label).toBe("Husband's maternal first cousin");
    const far = k.describe('karen', 'ana');
    expect(far.kind).toBe('connected');
    expect(far.path.length).toBeGreaterThan(2);
  });
  it('unconnected people', () => {
    const k2 = build({ people: [{ key: 'stranger', first: 'Sam', last: 'Doe', gender: 'unknown', birth: null, death: null }] });
    const r = k2.describe('james', 'stranger');
    expect(r.kind).toBe('none');
    expect(r.label).toBe('No known relation');
  });
  it('incomplete data: unknown gender and single known parent', () => {
    const k2 = build({ people: [{ key: 'kid', first: 'Kid', last: 'X', gender: 'unknown', birth: null, death: null }], parents: [['michael', 'kid']] });
    expect(k2.describe('james', 'kid').label).toBe("Sibling's child");
    expect(k2.describe('kid', 'michael').label).toBe('Father');
    expect(k2.describe('kid', 'thomas').label).toBe('Paternal grandfather');
  });
});

describe('generations', () => {
  it('aligns married-in spouses to their partner generation', () => {
    const gen = k.g.generations();
    expect(gen.get('william')).toBe(0);
    expect(gen.get('arthur')).toBe(1);
    expect(gen.get('margaret')).toBe(1);
    expect(gen.get('priya')).toBe(3);
    expect(gen.get('lily')).toBe(4);
  });
});
