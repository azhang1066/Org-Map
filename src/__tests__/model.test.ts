import { describe, expect, it } from 'vitest';
import {
  addParentLink,
  addPartnerLink,
  addRelative,
  blankPerson,
  canAddParent,
  canAddPartner,
  childrenOf,
  defaultOtherParent,
  deletePerson,
  emptyTree,
  fullName,
  initials,
  normalizeTree,
  parentsOf,
  partnerLinkBetween,
  partnersOf,
  removeParentLink,
  removePartnerLink,
  setHome,
  siblingsOf,
  updatePartnerLink,
  upsertPerson,
  validatePerson,
} from '../model';
import type { FamilyTree, Person } from '../types';

const person = (id: string, extra: Partial<Person> = {}): Person =>
  blankPerson({ id, firstName: id.toUpperCase(), lastName: 'Test', ...extra });

/** Tree with the given people and no links. The first person is home. */
function withPeople(...ids: string[]): FamilyTree {
  return ids.reduce((t, id) => upsertPerson(t, person(id)), emptyTree());
}

/** mum + dad (married) with kids a and b; c is mum's child with step (divorced). */
function family(): FamilyTree {
  let t = withPeople('mum', 'dad', 'a', 'b', 'step', 'c');
  t = addPartnerLink(t, 'step', 'mum', 'divorced', { startDate: '1970' });
  t = addPartnerLink(t, 'mum', 'dad', 'married', { startDate: '1980' });
  for (const kid of ['a', 'b']) {
    t = addParentLink(t, 'mum', kid);
    t = addParentLink(t, 'dad', kid);
  }
  t = addParentLink(t, 'mum', 'c');
  t = addParentLink(t, 'step', 'c');
  return t;
}

describe('upsertPerson', () => {
  it('drops death fields for the living and residence for the dead', () => {
    let t = upsertPerson(emptyTree(), person('x', { living: true, deathDate: '2000', deathPlace: 'Leeds', residence: 'York' }));
    expect(t.people.x).not.toHaveProperty('deathDate');
    expect(t.people.x).not.toHaveProperty('deathPlace');
    expect(t.people.x.residence).toBe('York');

    t = upsertPerson(t, { ...t.people.x, living: false, deathDate: '2000' });
    expect(t.people.x).not.toHaveProperty('residence');
    expect(t.people.x.deathDate).toBe('2000');
  });

  it('removes empty optional fields but keeps empty names', () => {
    const t = upsertPerson(emptyTree(), person('x', { firstName: '', lastName: '', goesBy: '', notes: '', birthPlace: '' }));
    expect(t.people.x.firstName).toBe('');
    expect(t.people.x.lastName).toBe('');
    for (const k of ['goesBy', 'notes', 'birthPlace']) expect(t.people.x).not.toHaveProperty(k);
  });

  it('makes the first person home and keeps an existing home', () => {
    const t = withPeople('x', 'y');
    expect(t.homeId).toBe('x');
  });

  it('does not change the tree it was given', () => {
    const before = withPeople('x');
    const snapshot = structuredClone(before);
    const after = upsertPerson(before, { ...before.people.x, firstName: 'Changed' });
    expect(before).toEqual(snapshot);
    expect(after.people.x.firstName).toBe('Changed');
    expect(after.people).not.toBe(before.people);
  });
});

describe('deletePerson', () => {
  it('removes the person and every link to them', () => {
    const t = deletePerson(family(), 'mum');
    expect(t.people.mum).toBeUndefined();
    expect(t.parentChild.some((l) => l.parentId === 'mum' || l.childId === 'mum')).toBe(false);
    expect(t.partners.some((l) => l.a === 'mum' || l.b === 'mum')).toBe(false);
    expect(parentsOf(t, 'a')).toEqual(['dad']);
  });

  it('moves home to someone else, or to null when nobody is left', () => {
    let t = withPeople('x', 'y');
    t = deletePerson(t, 'x');
    expect(t.homeId).toBe('y');
    t = deletePerson(t, 'y');
    expect(t.homeId).toBeNull();
  });

  it('returns the same tree for an unknown id', () => {
    const t = family();
    expect(deletePerson(t, 'nobody')).toBe(t);
  });
});

describe('parent links', () => {
  it('adds and removes a link', () => {
    let t = withPeople('p', 'c');
    t = addParentLink(t, 'p', 'c');
    expect(parentsOf(t, 'c')).toEqual(['p']);
    expect(childrenOf(t, 'p')).toEqual(['c']);
    t = removeParentLink(t, 'p', 'c');
    expect(parentsOf(t, 'c')).toEqual([]);
  });

  it('refuses impossible links', () => {
    const t = family();
    expect(canAddParent(t, 'a', 'a')).toMatch(/own parent/);
    expect(canAddParent(t, 'mum', 'a')).toMatch(/Already/);
    expect(canAddParent(t, 'step', 'a')).toMatch(/at most 2/);
    expect(canAddParent(t, 'a', 'mum')).toMatch(/own ancestor/);
    expect(canAddParent(removeParentLink(t, 'step', 'c'), 'dad', 'c')).toBeNull();

    const partners = withPeople('x', 'y');
    expect(canAddParent(addPartnerLink(partners, 'x', 'y'), 'x', 'y')).toMatch(/Partners/);
    expect(() => addParentLink(t, 'a', 'mum')).toThrow(/own ancestor/);
  });

  it('lists children by birth date', () => {
    let t = withPeople('p');
    t = upsertPerson(t, person('late', { birthDate: '1990' }));
    t = upsertPerson(t, person('early', { birthDate: '1985-03' }));
    t = addParentLink(addParentLink(t, 'p', 'late'), 'p', 'early');
    expect(childrenOf(t, 'p')).toEqual(['early', 'late']);
  });
});

describe('partner links', () => {
  it('adds, updates and removes a link', () => {
    let t = withPeople('x', 'y');
    t = addPartnerLink(t, 'x', 'y', 'married', { startDate: '1990' });
    const link = partnerLinkBetween(t, 'y', 'x')!;
    expect(link).toMatchObject({ a: 'x', b: 'y', type: 'married', startDate: '1990' });

    t = updatePartnerLink(t, { ...link, type: 'divorced', endDate: '2000' });
    expect(partnerLinkBetween(t, 'x', 'y')).toMatchObject({ type: 'divorced', endDate: '2000' });

    t = removePartnerLink(t, link.id);
    expect(t.partners).toEqual([]);
  });

  it('refuses self, duplicate and ancestor partners', () => {
    const t = family();
    expect(canAddPartner(t, 'a', 'a')).toMatch(/themselves/);
    expect(canAddPartner(t, 'dad', 'mum')).toMatch(/already linked/);
    expect(canAddPartner(t, 'mum', 'a')).toMatch(/Ancestors/);
    expect(canAddPartner(t, 'a', 'dad')).toMatch(/Ancestors/);
    expect(canAddPartner(t, 'a', 'step')).toBeNull();
    expect(() => addPartnerLink(t, 'mum', 'dad')).toThrow();
  });

  it('orders partners by start date', () => {
    expect(partnersOf(family(), 'mum')).toEqual(['step', 'dad']);
  });
});

describe('queries', () => {
  it('marks half siblings', () => {
    const t = family();
    expect(siblingsOf(t, 'a')).toEqual(
      expect.arrayContaining([
        { id: 'b', half: false },
        { id: 'c', half: true },
      ]),
    );
    expect(siblingsOf(t, 'c').every((s) => s.half)).toBe(true);
    expect(siblingsOf(t, 'mum')).toEqual([]);
  });

  it('picks the latest non-divorced partner as the default other parent', () => {
    const t = family();
    expect(defaultOtherParent(t, 'mum')).toBe('dad');
    expect(defaultOtherParent(t, 'step')).toBe('mum'); // only a divorced partner: still offered
    expect(defaultOtherParent(t, 'a')).toBeNull();
  });

  it('names and initials prefer "goes by"', () => {
    const p = person('x', { firstName: 'Margaret', goesBy: 'Peggy', lastName: 'Hale' });
    expect(fullName(p)).toBe('Peggy Hale');
    expect(initials(p)).toBe('PH');
    expect(fullName(person('y', { firstName: '', lastName: '' }))).toBe('Unnamed');
    expect(fullName(undefined)).toBe('Unknown');
    expect(initials(person('z', { firstName: '', lastName: '' }))).toBe('?');
  });
});

describe('setHome', () => {
  it('changes home only to someone in the tree', () => {
    const t = withPeople('x', 'y');
    expect(setHome(t, 'y').homeId).toBe('y');
    expect(setHome(t, 'nobody')).toBe(t);
  });
});

describe('addRelative', () => {
  it('adds a second parent and partners them with the first', () => {
    let t = addParentLink(withPeople('kid', 'mum'), 'mum', 'kid');
    t = addRelative(t, 'parent', 'kid', person('dad'), { partnerWithExistingParent: true, partnerType: 'partner', partnerStart: '1979' });
    expect(parentsOf(t, 'kid').sort()).toEqual(['dad', 'mum']);
    expect(partnerLinkBetween(t, 'mum', 'dad')).toMatchObject({ type: 'partner', startDate: '1979' });
  });

  it('adds a partner', () => {
    const t = addRelative(withPeople('x'), 'partner', 'x', person('y'), { partnerType: 'divorced', partnerEnd: '2001' });
    expect(partnerLinkBetween(t, 'x', 'y')).toMatchObject({ type: 'divorced', endDate: '2001' });
    expect(partnerLinkBetween(t, 'x', 'y')).not.toHaveProperty('startDate');
  });

  it('adds a child with or without the other parent', () => {
    let t = addPartnerLink(withPeople('mum', 'dad'), 'mum', 'dad');
    t = addRelative(t, 'child', 'mum', person('k1'), { otherParentId: 'dad' });
    t = addRelative(t, 'child', 'mum', person('k2'), { otherParentId: null });
    expect(parentsOf(t, 'k1').sort()).toEqual(['dad', 'mum']);
    expect(parentsOf(t, 'k2')).toEqual(['mum']);
  });

  it('adds a sibling sharing the chosen parents, or all of them by default', () => {
    const t = family();
    const full = addRelative(t, 'sibling', 'a', person('s1'));
    expect(parentsOf(full, 's1').sort()).toEqual(['dad', 'mum']);
    const half = addRelative(t, 'sibling', 'a', person('s2'), { siblingParents: ['dad'] });
    expect(parentsOf(half, 's2')).toEqual(['dad']);
  });

  it('refuses a sibling for someone with no parents, and leaves the tree alone', () => {
    const t = withPeople('x');
    expect(() => addRelative(t, 'sibling', 'x', person('y'))).toThrow(/Add a parent first/);
    expect(t.people.y).toBeUndefined();
  });
});

describe('validatePerson', () => {
  it('accepts a minimal living person', () => {
    expect(validatePerson(person('x'))).toEqual({});
  });

  it('needs some name, but "goes by" alone is enough', () => {
    expect(validatePerson(person('x', { firstName: ' ', lastName: '' })).firstName).toBeDefined();
    expect(validatePerson(person('x', { firstName: '', lastName: '', goesBy: 'Peggy' }))).toEqual({});
    expect(validatePerson(person('x', { firstName: '', lastName: 'Hale' }))).toEqual({});
  });

  it('checks date formats', () => {
    const e = validatePerson(person('x', { living: false, birthDate: '1950-13', deathDate: '31/12/2000' }));
    expect(e.birthDate).toMatch(/YYYY/);
    expect(e.deathDate).toMatch(/YYYY/);
  });

  it('checks death comes after birth, at the shared precision', () => {
    expect(validatePerson(person('x', { living: false, birthDate: '1950-06', deathDate: '1949' })).deathDate).toMatch(/after/);
    expect(validatePerson(person('x', { living: false, birthDate: '1950-06', deathDate: '1950' }))).toEqual({});
  });

  it('refuses a death date for someone living', () => {
    expect(validatePerson(person('x', { living: true, deathDate: '2000' })).deathDate).toMatch(/living/);
  });
});

describe('normalizeTree', () => {
  it('throws on input that is not a tree', () => {
    expect(() => normalizeTree(null)).toThrow(/Not a family tree/);
    expect(() => normalizeTree('tree')).toThrow(/Not a family tree/);
    expect(() => normalizeTree({ partners: [] })).toThrow(/people/);
  });

  it('round-trips a valid tree unchanged', () => {
    const t = family();
    expect(normalizeTree(JSON.parse(JSON.stringify(t)))).toEqual(t);
  });

  it('repairs people: id from the key, string names, known gender, boolean living', () => {
    const t = normalizeTree({
      people: {
        k1: { id: 'wrong', firstName: 42, gender: 'robot', living: 1 },
        k2: { lastName: 'Hale', gender: 'female' },
        k3: null,
      },
    });
    expect(Object.keys(t.people)).toEqual(['k1', 'k2']);
    expect(t.people.k1).toMatchObject({ id: 'k1', firstName: '42', lastName: '', gender: 'unknown', living: true });
    expect(t.people.k2).toMatchObject({ id: 'k2', firstName: '', gender: 'female', living: false });
    expect(t.version).toBe(1);
  });

  it('drops links to missing people and links to oneself', () => {
    const t = normalizeTree({
      people: { a: { firstName: 'A' }, b: { firstName: 'B' } },
      parentChild: [
        { parentId: 'a', childId: 'b' },
        { parentId: 'a', childId: 'ghost' },
        { parentId: 'b', childId: 'b' },
        null,
      ],
      partners: [
        { id: 'u1', a: 'a', b: 'ghost', type: 'married' },
        { id: 'u2', a: 'a', b: 'a', type: 'married' },
      ],
    });
    expect(t.parentChild).toEqual([{ parentId: 'a', childId: 'b' }]);
    expect(t.partners).toEqual([]);
  });

  it('gives partner links an id and a known type', () => {
    const t = normalizeTree({
      people: { a: { firstName: 'A' }, b: { firstName: 'B' } },
      partners: [{ a: 'a', b: 'b', type: 'engaged' }],
    });
    expect(t.partners[0].id).toMatch(/^u_/);
    expect(t.partners[0].type).toBe('partner');
  });

  it('falls back to the first person when home is missing or unknown', () => {
    const people = { a: { firstName: 'A' }, b: { firstName: 'B' } };
    expect(normalizeTree({ people, homeId: 'b' }).homeId).toBe('b');
    expect(normalizeTree({ people, homeId: 'ghost' }).homeId).toBe('a');
    expect(normalizeTree({ people: {} }).homeId).toBeNull();
    expect(normalizeTree({ people: {}, parentChild: 'nope' }).parentChild).toEqual([]);
  });
});
