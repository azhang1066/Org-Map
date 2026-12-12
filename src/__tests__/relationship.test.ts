import { describe, expect, it } from 'vitest';
import { addParentLink, addPartnerLink, blankPerson, upsertPerson } from '../model';
import { kinshipTerm, ordinal, relationship } from '../relationship';
import { sampleTree } from '../sample';
import type { FamilyTree, Gender } from '../types';

const rel = (tree: FamilyTree, home: string, other: string) => relationship(tree, home, other)?.label;

describe('kinshipTerm', () => {
  it.each<[number, number, boolean, Gender, string]>([
    [1, 0, false, 'male', 'father'],
    [2, 0, false, 'female', 'grandmother'],
    [3, 0, false, 'male', 'great-grandfather'],
    [5, 0, false, 'female', '3rd great-grandmother'],
    [0, 1, false, 'unknown', 'child'],
    [0, 3, false, 'male', 'great-grandson'],
    [1, 1, false, 'female', 'sister'],
    [1, 1, true, 'male', 'half-brother'],
    [1, 2, false, 'female', 'niece'],
    [1, 3, false, 'male', 'great-nephew'],
    [2, 1, false, 'male', 'uncle'],
    [3, 1, false, 'female', 'great-aunt'],
    [2, 2, false, 'other', '1st cousin'],
    [3, 3, false, 'male', '2nd cousin'],
    [3, 4, false, 'male', '2nd cousin once removed'],
    [4, 3, false, 'male', '2nd cousin once removed'],
    [2, 4, false, 'female', '1st cousin twice removed'],
    [5, 5, true, 'female', 'half-4th cousin'],
  ])('up %i, down %i, half %s, %s -> %s', (up, down, half, g, expected) => {
    expect(kinshipTerm(up, down, half, g)).toBe(expected);
  });

  it('formats ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal)).toEqual([
      '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st',
    ]);
  });
});

describe('relationship (sample family)', () => {
  const tree = sampleTree();

  it('finds direct line relatives', () => {
    expect(rel(tree, 'emily', 'emily')).toBe('Home person');
    expect(rel(tree, 'emily', 'david')).toBe('father');
    expect(rel(tree, 'emily', 'irena')).toBe('grandmother');
    expect(rel(tree, 'emily', 'ava')).toBe('daughter');
    expect(rel(tree, 'harold', 'theo')).toBe('great-grandson');
  });

  it('finds siblings, half-siblings, aunts, nieces and cousins', () => {
    expect(rel(tree, 'emily', 'james')).toBe('brother');
    expect(rel(tree, 'liam', 'priya')).toBe('half-sister');
    expect(rel(tree, 'emily', 'susan')).toBe('aunt');
    expect(rel(tree, 'emily', 'piotr')).toBe('uncle');
    expect(rel(tree, 'peggy', 'emily')).toBe('niece');
    expect(rel(tree, 'emily', 'priya')).toBe('1st cousin');
    expect(rel(tree, 'emily', 'marek')).toBe('1st cousin');
    expect(rel(tree, 'ava', 'marek')).toBe('1st cousin once removed');
    expect(rel(tree, 'ava', 'theo')).toBe('1st cousin');
    expect(rel(tree, 'ava', 'peggy')).toBe('great-aunt');
  });

  it('finds partners and in-laws', () => {
    expect(rel(tree, 'emily', 'daniel')).toBe('husband');
    expect(rel(tree, 'susan', 'gary')).toBe('ex-husband');
    expect(rel(tree, 'james', 'sophie')).toBe('partner');
    expect(rel(tree, 'daniel', 'david')).toBe('father-in-law');
    expect(rel(tree, 'daniel', 'james')).toBe('brother-in-law');
    expect(rel(tree, 'david', 'daniel')).toBe('son-in-law');
    // James and Sophie are partners, not married, so no "in-law".
    expect(rel(tree, 'emily', 'sophie')).toBe("brother's partner");
    expect(rel(tree, 'sophie', 'emily')).toBe("partner's sister");
    expect(rel(tree, 'sophie', 'david')).toBe("partner's father");
    expect(rel(tree, 'emily', 'raj')).toBe('uncle by marriage');
    expect(rel(tree, 'priya', 'gary')).toBe('stepfather');
    expect(rel(tree, 'raj', 'liam')).toBe('stepson');
  });

  it('only uses in-law terms for marriages', () => {
    // Susan divorced Gary: he is her parents' ex-son-in-law, not a son-in-law.
    expect(rel(tree, 'harold', 'gary')).toBe("daughter's ex-husband");
    expect(rel(tree, 'gary', 'harold')).toBe("ex-wife's father");
    let t = sampleTree();
    t = { ...t, partners: t.partners.map((l) => (l.id === 'u_js' ? { ...l, type: 'married' as const } : l)) };
    expect(rel(t, 'emily', 'sophie')).toBe('sister-in-law');
    expect(rel(t, 'sophie', 'david')).toBe('father-in-law');
  });

  it('builds a 2nd cousin once removed', () => {
    // Emily and Marek are 1st cousins, so Ava (Emily's daughter) and Olek (Marek's son)
    // are 2nd cousins, and Ava vs Marek's granddaughter is 2nd cousin once removed.
    let t = sampleTree();
    t = upsertPerson(t, blankPerson({ id: 'olek', firstName: 'Olek', lastName: 'Kowalczyk', gender: 'male' }));
    t = addParentLink(t, 'marek', 'olek');
    t = upsertPerson(t, blankPerson({ id: 'zofia', firstName: 'Zofia', lastName: 'Kowalczyk', gender: 'female' }));
    t = addParentLink(t, 'olek', 'zofia');
    expect(rel(t, 'ava', 'olek')).toBe('2nd cousin');
    expect(rel(t, 'ava', 'zofia')).toBe('2nd cousin once removed');
    expect(rel(t, 'zofia', 'ava')).toBe('2nd cousin once removed');
    expect(rel(t, 'emily', 'zofia')).toBe('1st cousin twice removed');
  });

  it('detects step-siblings and unrelated people', () => {
    let t = sampleTree();
    // Raj brings a son from an earlier relationship.
    t = upsertPerson(t, blankPerson({ id: 'arun', firstName: 'Arun', lastName: 'Mehta', gender: 'male' }));
    t = addParentLink(t, 'raj', 'arun');
    expect(rel(t, 'liam', 'arun')).toBe('stepbrother');
    t = upsertPerson(t, blankPerson({ id: 'x', firstName: 'Stranger', gender: 'unknown' }));
    expect(rel(t, 'emily', 'x')).toBe('No direct relation');
    t = addPartnerLink(t, 'x', 'peggy', 'partner');
    expect(rel(t, 'emily', 'x')).toBe('aunt/uncle by marriage');
  });

  it('returns null for missing people', () => {
    expect(relationship(tree, null, 'emily')).toBeNull();
    expect(relationship(tree, 'emily', 'ghost')).toBeNull();
  });
});
