import { describe, expect, it } from 'vitest';
import { exportGedcom, fromGedcomDate, importGedcom, parseGedcomLines, toGedcomDate } from '../gedcom';
import { addParentLink, blankPerson, fullName, upsertPerson } from '../model';
import { sampleTree } from '../sample';
import type { FamilyTree } from '../types';

/** Describe a tree by names only, so trees with different ids can be compared. */
function canonical(tree: FamilyTree) {
  const name = (id: string) => fullName(tree.people[id]);
  const people = Object.values(tree.people)
    .map(({ id: _id, photo: _photo, ...rest }) => rest)
    .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`));
  const parentChild = tree.parentChild.map((l) => `${name(l.parentId)} -> ${name(l.childId)}`).sort();
  const partners = tree.partners
    .map((l) => `${[name(l.a), name(l.b)].sort().join(' & ')} ${l.type} ${l.startDate ?? ''}-${l.endDate ?? ''}`)
    .sort();
  return { people, parentChild, partners };
}

describe('GEDCOM dates', () => {
  it('converts both ways', () => {
    expect(toGedcomDate('1932')).toBe('1932');
    expect(toGedcomDate('1932-05')).toBe('MAY 1932');
    expect(toGedcomDate('1932-05-04')).toBe('4 MAY 1932');
    expect(toGedcomDate('garbage')).toBeNull();
    expect(fromGedcomDate('4 MAY 1932')).toBe('1932-05-04');
    expect(fromGedcomDate('MAY 1932')).toBe('1932-05');
    expect(fromGedcomDate('ABT 1932')).toBe('1932');
    expect(fromGedcomDate('BET 1900 AND 1905')).toBe('1900');
    expect(fromGedcomDate('')).toBeUndefined();
  });
});

describe('GEDCOM export', () => {
  const ged = exportGedcom(sampleTree());

  it('writes a valid 5.5.1 header and trailer', () => {
    expect(ged.startsWith('0 HEAD\n')).toBe(true);
    expect(ged).toContain('2 VERS 5.5.1');
    expect(ged).toContain('2 FORM LINEAGE-LINKED');
    expect(ged).toContain('1 CHAR UTF-8');
    expect(ged.trimEnd().endsWith('0 TRLR')).toBe(true);
  });

  it('writes individuals and families with the basic tags', () => {
    const roots = parseGedcomLines(ged);
    expect(roots.filter((r) => r.tag === 'INDI')).toHaveLength(22);
    expect(roots.filter((r) => r.tag === 'FAM').length).toBeGreaterThanOrEqual(8);
    expect(ged).toContain('1 NAME Harold /Whitcombe/');
    expect(ged).toContain('2 DATE 11 MAR 1928');
    expect(ged).toMatch(/1 DIV\n2 DATE 16 FEB 1990/);
    expect(ged).toMatch(/1 MARR\n2 DATE 14 JUN 1952/);
    expect(ged).toContain('2 TYPE maiden');
  });

  it('puts the husband in HUSB and the wife in WIFE', () => {
    const roots = parseGedcomLines(ged);
    const indi = new Map(roots.filter((r) => r.tag === 'INDI').map((r) => [r.xref!, r]));
    for (const fam of roots.filter((r) => r.tag === 'FAM')) {
      const h = fam.children.find((c) => c.tag === 'HUSB');
      const w = fam.children.find((c) => c.tag === 'WIFE');
      if (h) expect(indi.get(h.value)!.children.find((c) => c.tag === 'SEX')!.value).toBe('M');
      if (w) expect(indi.get(w.value)!.children.find((c) => c.tag === 'SEX')!.value).toBe('F');
    }
  });
});

describe('GEDCOM round-trip', () => {
  it('preserves people, parents and partnerships of the sample family', () => {
    const original = sampleTree();
    const back = importGedcom(exportGedcom(original));
    expect(canonical(back)).toEqual(canonical(original));
  });

  it('preserves tricky values: other gender, multi-line notes, @ signs, unlinked co-parents', () => {
    let tree = sampleTree();
    tree = upsertPerson(
      tree,
      blankPerson({
        id: 'alex',
        firstName: 'Alex',
        lastName: 'Rowe',
        gender: 'other',
        living: false,
        notes: 'Line one\nLine two with an @ sign\n\n' + 'x'.repeat(450),
      }),
    );
    tree = upsertPerson(tree, blankPerson({ id: 'kit', firstName: 'Kit', lastName: 'Rowe', birthDate: '2001-02' }));
    tree = addParentLink(tree, 'alex', 'kit');
    tree = addParentLink(tree, 'peggy', 'kit');
    const back = importGedcom(exportGedcom(tree));
    expect(canonical(back)).toEqual(canonical(tree));
  });

  it('preserves the name someone goes by', () => {
    const tree = upsertPerson(sampleTree(), blankPerson({ id: 'x', firstName: 'Robert', goesBy: 'Bob', lastName: 'Zed' }));
    const text = exportGedcom(tree);
    expect(text).toContain('2 NICK Bob');
    const back = Object.values(importGedcom(text).people).find((p) => p.lastName === 'Zed')!;
    expect(back.firstName).toBe('Robert');
    expect(back.goesBy).toBe('Bob');
    expect(fullName(back)).toBe('Bob Zed');
  });

  it('imports a hand-written file from another program', () => {
    const text = [
      '0 HEAD',
      '1 GEDC',
      '2 VERS 5.5.1',
      '0 @P1@ INDI',
      '1 NAME John /Smith/',
      '1 SEX M',
      '1 BIRT',
      '2 DATE ABT 1850',
      '2 PLAC Bristol',
      '1 DEAT',
      '2 DATE 3 JAN 1910',
      '0 @P2@ INDI',
      '1 NAME Mary /Jones/',
      '1 SEX F',
      '1 RESI',
      '2 PLAC Swansea',
      '1 RESI',
      '2 PLAC Cardiff',
      '0 @P3@ INDI',
      '1 NAME Thomas /Smith/',
      '1 SEX M',
      '1 NOTE @N1@',
      '0 @F1@ FAM',
      '1 HUSB @P1@',
      '1 WIFE @P2@',
      '1 CHIL @P3@',
      '1 MARR',
      '2 DATE 1875',
      '0 @N1@ NOTE A shared note',
      '1 CONT on two lines',
      '0 TRLR',
    ].join('\r\n');
    const tree = importGedcom(text);
    const byName = Object.fromEntries(Object.values(tree.people).map((p) => [p.firstName, p]));
    expect(byName.John).toMatchObject({ lastName: 'Smith', gender: 'male', birthDate: '1850', birthPlace: 'Bristol', deathDate: '1910-01-03', living: false });
    expect(byName.Mary.living).toBe(true);
    expect(byName.Mary.residence).toBe('Cardiff');
    expect(byName.Thomas.notes).toBe('A shared note\non two lines');
    expect(tree.partners).toHaveLength(1);
    expect(tree.partners[0]).toMatchObject({ type: 'married', startDate: '1875' });
    expect(tree.parentChild).toHaveLength(2);
  });

  it('rejects files that are not GEDCOM', () => {
    expect(() => importGedcom('hello world')).toThrow(/GEDCOM/);
  });
});
