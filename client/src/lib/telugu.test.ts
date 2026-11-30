import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS data module shared with the server seed
import { people, parents, unions } from '../../../server/src/demo-data.js';
import { FamilyGraph } from './graph';
import { KinshipEngine } from './kinship';

function build(extra: { people?: any[]; parents?: [string, string, string?][]; unions?: [string, string, string][] } = {}, telugu = true) {
  const persons = [...people, ...(extra.people ?? [])].map((p: any) => ({ id: p.key, first_name: p.first, last_name: p.last, gender: p.gender, birth_date: p.birth, death_date: p.death, is_living: !p.death, birth_order: p.order ?? null } as any));
  const pc = [...parents, ...(extra.parents ?? [])].map(([a, b, t]: any, i: number) => ({ id: 'pc' + i, parent_id: a, child_id: b, type: t || 'biological' }));
  const us = [...unions, ...(extra.unions ?? [])].map(([a, b, s]: any, i: number) => ({ id: 'u' + i, partner1_id: a, partner2_id: b, status: s }));
  return new KinshipEngine(new FamilyGraph({ persons, parentChild: pc, unions: us } as any), { telugu });
}
const k = build();
const te = (ego: string, target: string) => k.describe(ego, target).display;

describe('Telugu kinship terms (James)', () => {
  it.each([
    ['thomas', "Nanna (father)"], ['maria', "Amma (mother)"],
    ['arthur', "Thatha (father's father)"], ['margaret', "Nanamma (father's mother)"], ['elena', "Ammamma (mother's mother)"],
    ['william', "Mutthatha (father's father's father)"],
    ['david', "Babai (father's younger brother)"], ['linda', "Pinni (father's younger brother's wife)"],
    ['susan', "Atthayya (father's younger sister)"], ['robert', "Mavayya (father's younger sister's husband)"],
    ['luis', "Mavayya (mother's younger brother)"], ['ana', "Atthayya (mother's younger brother's wife)"],
    ['michael', "Thammudu (younger brother)"], ['emily', "Chelli (younger sister)"],
    ['kevin', "Thammudu (father's younger brother's son)"], ['sophie', "Chelli (father's younger brother's daughter)"],
    ['ethan', "Bavamaridi (father's younger sister's son)"], ['carmen', "Maradalu (mother's younger brother's daughter)"],
    ['priya', "Bharya (wife)"], ['lily', "Kuthuru (daughter)"], ['leo', "Koduku (son)"],
    ['grace', "Menakodalu (younger sister's daughter)"], ['peter', "Babai (father's father's younger brother's son)"],
  ])('%s → %s', (t, want) => expect(te('james', t)).toBe(want));
});

describe('Telugu terms through marriage and further out', () => {
  it("wife uses in-law words for her husband's family", () => {
    expect(te('priya', 'thomas')).toBe("Mamagaru (husband's father)");
    expect(te('priya', 'maria')).toBe("Atthagaru (husband's mother)");
    expect(te('priya', 'michael')).toBe("Maridi (husband's younger brother)");
    expect(te('priya', 'emily')).toBe("Aadapaduchu (husband's younger sister)");
    expect(te('priya', 'david')).toBe("Chinna Mamagaru (husband's father's younger brother)");
  });
  it('grandchildren name great-grandparents, grand-uncles and parents\' cousins', () => {
    expect(te('lily', 'arthur')).toBe("Mutthatha (father's father's father)");
    expect(te('lily', 'david')).toBe("Thatha (father's father's younger brother)");
    expect(te('lily', 'michael')).toBe("Babai (father's younger brother)");
    expect(te('lily', 'kevin')).toBe("Babai (father's father's younger brother's son)");
    expect(te('lily', 'leo')).toBe("Thammudu (younger brother)");
  });
});

describe('step relations are named directly, not as a path', () => {
  const k2 = build({
    people: [
      { key: 'kid', first: 'Kid', last: 'X', gender: 'male', birth: '2000' },
      { key: 'mom', first: 'Mom', last: 'X', gender: 'female', birth: '1975' },
      { key: 'step', first: 'Step', last: 'Dad', gender: 'male', birth: '1970' },
      { key: 'stepbro', first: 'Uncle', last: 'Dad', gender: 'male', birth: '1974' },
      { key: 'gp', first: 'Gp', last: 'Dad', gender: 'male', birth: '1940' },
    ],
    parents: [['mom', 'kid'], ['gp', 'step'], ['gp', 'stepbro']],
    unions: [['mom', 'step', 'married']],
  });
  it("mother's husband's younger brother is Babai", () => {
    expect(k2.describe('kid', 'stepbro').display).toBe("Babai (mother's husband's younger brother)");
  });
  it("mother's husband is Savati Nanna", () => {
    expect(k2.describe('kid', 'step').telugu).toBe('Savati Nanna');
  });
});

describe('ages, gender and options', () => {
  it('shows both words when the birth order is unknown', () => {
    const k3 = build({
      people: [
        { key: 'a', first: 'A', last: 'Z', gender: 'male', birth: null }, { key: 'b', first: 'B', last: 'Z', gender: 'male', birth: null },
        { key: 'c', first: 'C', last: 'Z', gender: 'male', birth: '1990' }, { key: 'p', first: 'P', last: 'Z', gender: 'male', birth: null },
      ],
      parents: [['p', 'a'], ['p', 'b'], ['a', 'c']],
    });
    expect(k3.describe('c', 'b').telugu).toBe('Peddananna / Babai');
  });
  it("a sibling's child depends on the speaker's gender", () => {
    const k4 = build({
      people: [
        { key: 'bro', first: 'Bro', last: 'Q', gender: 'male', birth: '1980' }, { key: 'sis', first: 'Sis', last: 'Q', gender: 'female', birth: '1982' },
        { key: 'par', first: 'Par', last: 'Q', gender: 'male', birth: '1950' }, { key: 'boy', first: 'Boy', last: 'Q', gender: 'male', birth: '2010' },
      ],
      parents: [['par', 'bro'], ['par', 'sis'], ['bro', 'boy']],
    });
    expect(k4.describe('bro', 'boy').telugu).toBe('Koduku');
    expect(k4.describe('sis', 'boy').telugu).toBe('Menalludu');
  });
  it('English-only mode keeps the English label', () => {
    const en = build({}, false).describe('james', 'david');
    expect(en.telugu).toBeUndefined();
    expect(en.display).toBe('Paternal uncle');
  });
  it('names relatives without an exact word by generation, gender and age, marked as by relation', () => {
    const r = k.describe('james', 'karen'); // father's brother's ex-wife: one generation up, through a marriage
    expect(r.telugu).toBe('Pinni');
    expect(r.teluguNote).toBe('not by blood, but by relation');
    expect(r.display).toBe('Pinni (not by blood, but by relation)');
  });
  it('a far in-law of the next generation is still Kuthuru, not a long path', () => {
    const k5 = build({
      people: [
        { key: 'me', first: 'Me', last: 'Q', gender: 'male', birth: '1960' }, { key: 'sis', first: 'Sis', last: 'Q', gender: 'female', birth: '1962' },
        { key: 'pa', first: 'Pa', last: 'Q', gender: 'male', birth: '1930' }, { key: 'sh', first: 'Sh', last: 'R', gender: 'male', birth: '1958' },
        { key: 'shf', first: 'Shf', last: 'R', gender: 'male', birth: '1930' }, { key: 'aunt', first: 'Aunt', last: 'R', gender: 'female', birth: '1935' },
        { key: 'gp', first: 'Gp', last: 'R', gender: 'male', birth: '1900' }, { key: 'cous', first: 'Cous', last: 'S', gender: 'male', birth: '1965' },
        { key: 'cw', first: 'Cw', last: 'S', gender: 'female', birth: '1967' }, { key: 'girl', first: 'Girl', last: 'S', gender: 'female', birth: '1995' },
      ],
      parents: [['pa', 'me'], ['pa', 'sis'], ['shf', 'sh'], ['gp', 'shf'], ['gp', 'aunt'], ['aunt', 'cous'], ['cw', 'girl']],
      unions: [['sis', 'sh', 'married'], ['cous', 'cw', 'married']],
    });
    // sister's husband's father's sister's son's wife's daughter
    const r = k5.describe('me', 'girl');
    expect(r.display).toBe('Kuthuru (not by blood, but by relation)');
    expect(r.english).toContain('sister');
  });
});

describe('child number decides elder/younger when birth dates are missing', () => {
  const fam = (orderA: number | null, orderB: number | null) => build({
    people: [
      { key: 'gp', first: 'Gp', last: 'R', gender: 'male', birth: null },
      { key: 'a', first: 'A', last: 'R', gender: 'male', birth: null, order: orderA },
      { key: 'b', first: 'B', last: 'R', gender: 'male', birth: null, order: orderB },
      { key: 'kid', first: 'Kid', last: 'R', gender: 'male', birth: null },
    ],
    parents: [['gp', 'a'], ['gp', 'b'], ['a', 'kid']],
  });
  it("father's brother chosen as 1st child is Peddananna", () => expect(fam(2, 1).describe('kid', 'b').telugu).toBe('Peddananna'));
  it("father's brother chosen as 3rd child is Babai", () => expect(fam(2, 3).describe('kid', 'b').telugu).toBe('Babai'));
  it('a brother chosen as the elder is Anna', () => expect(fam(2, 1).describe('a', 'b').telugu).toBe('Anna'));
  it('a 1st child is eldest even when the other is unnumbered', () => expect(fam(null, 1).describe('kid', 'b').telugu).toBe('Peddananna'));
  it('unknown order still shows both words', () => expect(fam(null, 2).describe('kid', 'b').telugu).toBe('Peddananna / Babai'));
});

describe('every relative gets a Telugu word', () => {
  it('no connected pair in the demo family falls back to a long English path', () => {
    const missing: string[] = [];
    for (const a of people as any[]) for (const b of people as any[]) {
      if (a.key === b.key) continue;
      const r = k.describe(a.key, b.key);
      if (r.kind !== 'none' && !r.telugu) missing.push(`${a.key}→${b.key}: ${r.label}`);
    }
    expect(missing).toEqual([]);
  });
});
