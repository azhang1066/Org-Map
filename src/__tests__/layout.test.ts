import { describe, expect, it } from 'vitest';
import {
  assembleLayout,
  buildFamilies,
  buildUnits,
  DEFAULT_CONFIG,
  layoutTree,
  orderUnitMembers,
  visibleGenerations,
  type TreeLayout,
} from '../layout';
import { addParentLink, addPartnerLink, blankPerson, emptyTree, upsertPerson } from '../model';
import { sampleTree } from '../sample';
import type { FamilyTree } from '../types';

const cfg = DEFAULT_CONFIG;

function expectNoOverlaps(layout: TreeLayout) {
  const rows = new Map<number, { x: number; w: number; id: string }[]>();
  for (const b of Object.values(layout.boxes)) {
    if (!rows.has(b.y)) rows.set(b.y, []);
    rows.get(b.y)!.push(b);
  }
  for (const row of rows.values()) {
    row.sort((a, b) => a.x - b.x);
    for (let i = 1; i < row.length; i++) {
      expect(row[i].x, `${row[i - 1].id} overlaps ${row[i].id}`).toBeGreaterThanOrEqual(row[i - 1].x + row[i - 1].w);
    }
  }
}

describe('visibleGenerations', () => {
  it('assigns generations relative to the root', () => {
    const gens = visibleGenerations(sampleTree(), 'emily', 3, 3);
    expect(gens.get('emily')).toBe(0);
    expect(gens.get('daniel')).toBe(0); // partner
    expect(gens.get('james')).toBe(0); // sibling
    expect(gens.get('david')).toBe(-1);
    expect(gens.get('harold')).toBe(-2);
    expect(gens.get('irena')).toBe(-2);
    expect(gens.get('ava')).toBe(1);
    expect(gens.get('priya')).toBe(0); // cousin through aunt Susan
    expect(gens.get('gary')).toBe(-1); // aunt's ex-husband
    expect(gens.size).toBe(Object.keys(sampleTree().people).length);
  });

  it('respects the generation window', () => {
    const gens = visibleGenerations(sampleTree(), 'emily', 1, 0);
    expect(gens.has('david')).toBe(true);
    expect(gens.has('harold')).toBe(false);
    expect(gens.has('ava')).toBe(false);
    // Aunt Susan is reachable only through the grandparents, who are outside the window.
    expect(gens.has('susan')).toBe(false);
    for (const g of gens.values()) expect(g).toBeGreaterThanOrEqual(-1);
  });

  it('returns an empty map for an unknown root', () => {
    expect(visibleGenerations(sampleTree(), 'nobody', 2, 2).size).toBe(0);
  });
});

describe('units', () => {
  it('keeps a remarried person between their ex and current partner', () => {
    const tree = sampleTree();
    expect(orderUnitMembers(tree, ['susan', 'raj', 'gary'])).toEqual(['gary', 'susan', 'raj']);
  });

  it('puts couples side by side in one unit', () => {
    const tree = sampleTree();
    const units = buildUnits(tree, visibleGenerations(tree, 'emily', 3, 3));
    const da = units.find((u) => u.members.includes('david'))!;
    expect(da.members).toEqual(['david', 'anna']);
    expect(units.find((u) => u.members.includes('peggy'))!.members).toEqual(['peggy']);
  });

  it('groups children by their pair of parents (half-siblings in separate families)', () => {
    const tree = sampleTree();
    const gens = visibleGenerations(tree, 'emily', 3, 3);
    const fams = buildFamilies(tree, gens, buildUnits(tree, gens));
    const liam = fams.find((f) => f.childIds.includes('liam'))!;
    const priya = fams.find((f) => f.childIds.includes('priya'))!;
    expect(liam.parentIds.sort()).toEqual(['gary', 'susan']);
    expect(priya.parentIds.sort()).toEqual(['raj', 'susan']);
    expect(liam.id).not.toBe(priya.id);
    const hd = fams.find((f) => f.parentIds.includes('harold'))!;
    expect(hd.childIds).toEqual(['peggy', 'david', 'susan']); // birth order
  });
});

describe('layoutTree', () => {
  it('lays out the sample with generations in rows and no overlaps', async () => {
    const tree = sampleTree();
    const layout = await layoutTree(tree, 'emily', 3, 3);
    expect(Object.keys(layout.boxes)).toHaveLength(Object.keys(tree.people).length);
    const rowH = cfg.cardH + cfg.rowGap;
    for (const b of Object.values(layout.boxes)) expect(b.y).toBe((b.gen - layout.minGen) * rowH);
    expect(layout.boxes.harold.y).toBeLessThan(layout.boxes.david.y);
    expect(layout.boxes.david.y).toBeLessThan(layout.boxes.emily.y);
    expect(layout.boxes.emily.y).toBeLessThan(layout.boxes.ava.y);
    expectNoOverlaps(layout);
  });

  it('places partners next to each other with a connector between them', async () => {
    const layout = await layoutTree(sampleTree(), 'emily', 3, 3);
    const { david, anna } = layout.boxes;
    expect(david.y).toBe(anna.y);
    expect(anna.x - (david.x + david.w)).toBe(cfg.partnerGap);
    const line = layout.partners.find((p) => p.a === 'david' && p.b === 'anna')!;
    expect(line.adjacent).toBe(true);
    expect(line.d).toBe(`M${david.x + david.w},${david.y + cfg.cardH / 2} H${anna.x}`);
  });

  it('hangs children from the couple connector', async () => {
    const layout = await layoutTree(sampleTree(), 'emily', 3, 3);
    const fam = layout.families.find((f) => f.childIds.includes('emily'))!;
    const { david, anna, emily } = layout.boxes;
    expect(fam.junction.x).toBe((david.x + david.w / 2 + anna.x + anna.w / 2) / 2);
    expect(fam.junction.y).toBe(david.y + cfg.cardH / 2);
    expect(fam.busY).toBeGreaterThan(david.y + cfg.cardH);
    expect(fam.busY).toBeLessThan(emily.y);
    expect(fam.d).toContain(`M${emily.x + emily.w / 2},${fam.busY} V${emily.y}`);
  });

  it('keeps children reasonably close to their parents', async () => {
    const layout = await layoutTree(sampleTree(), 'emily', 3, 3);
    for (const f of layout.families) {
      for (const c of f.childIds) {
        const cx = layout.boxes[c].x + cfg.cardW / 2;
        expect(Math.abs(cx - f.junction.x), `${c} drifts from parents`).toBeLessThan(1200);
      }
    }
  });

  it('handles a single person and a freshly added parent, partner and child', async () => {
    let tree: FamilyTree = emptyTree();
    const me = blankPerson({ id: 'me', firstName: 'Solo', gender: 'female' });
    tree = upsertPerson(tree, me);
    let layout = await layoutTree(tree, 'me', 2, 2);
    expect(Object.keys(layout.boxes)).toEqual(['me']);
    expect(layout.families).toHaveLength(0);

    tree = upsertPerson(tree, blankPerson({ id: 'mum', firstName: 'Mum', gender: 'female' }));
    tree = addParentLink(tree, 'mum', 'me');
    tree = upsertPerson(tree, blankPerson({ id: 'pat', firstName: 'Pat', gender: 'male' }));
    tree = addPartnerLink(tree, 'me', 'pat', 'married');
    tree = upsertPerson(tree, blankPerson({ id: 'kid', firstName: 'Kid' }));
    tree = addParentLink(tree, 'me', 'kid');
    tree = addParentLink(tree, 'pat', 'kid');

    layout = await layoutTree(tree, 'me', 2, 2);
    const b = layout.boxes;
    expect(b.mum.y).toBeLessThan(b.me.y);
    expect(b.kid.y).toBeGreaterThan(b.me.y);
    expect(b.pat.y).toBe(b.me.y);
    expect(layout.partners).toHaveLength(1);
    expect(layout.families.map((f) => f.parentIds.length).sort()).toEqual([1, 2]);
    expectNoOverlaps(layout);
  });

  it('assembleLayout separates overlapping units in a row', () => {
    const tree = sampleTree();
    const gens = visibleGenerations(tree, 'emily', 0, 0);
    const units = buildUnits(tree, gens);
    const fams = buildFamilies(tree, gens, units);
    const xs = new Map(units.map((u) => [u.id, 0])); // everyone stacked at x = 0
    const layout = assembleLayout(tree, units, fams, xs);
    expectNoOverlaps(layout);
  });
});
