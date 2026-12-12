import { describe, expect, it } from 'vitest';
import { searchPeople } from '../components/SearchBox';
import { blankPerson, upsertPerson } from '../model';
import { sampleTree } from '../sample';

const names = (ps: { firstName: string }[]) => ps.map((p) => p.firstName).sort();

describe('searchPeople', () => {
  it('finds people by name', () => {
    expect(names(searchPeople(sampleTree(), 'margaret'))).toEqual(['Margaret']);
  });

  it('finds people by where they live', () => {
    expect(names(searchPeople(sampleTree(), 'lyon'))).toEqual(['James', 'Sophie']);
    expect(names(searchPeople(sampleTree(), 'whitcombe leeds'))).toEqual(['Anna', 'David']);
  });

  it('finds people by the name they go by, and still by first name', () => {
    const tree = upsertPerson(sampleTree(), blankPerson({ id: 'x', firstName: 'Robert', goesBy: 'Bob', lastName: 'Zed' }));
    expect(searchPeople(tree, 'bob').map((p) => p.id)).toEqual(['x']);
    expect(searchPeople(tree, 'robert zed').map((p) => p.id)).toEqual(['x']);
  });

  it('ignores residence for people who have died', () => {
    const tree = upsertPerson(sampleTree(), blankPerson({ id: 'x', firstName: 'Zed', living: false, residence: 'Atlantis' }));
    expect(tree.people.x.residence).toBeUndefined();
    expect(searchPeople(tree, 'atlantis')).toEqual([]);
  });
});
