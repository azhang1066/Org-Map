/**
 * Relationship calculator: describes how `otherId` is related to `homeId`,
 * phrased as "<other> is <home>'s ___", e.g. "2nd cousin once removed".
 */
import { genderWord, parentsOf, partnerLinksOf } from './model';
import type { FamilyTree, Gender, PartnerType } from './types';

export interface Relationship {
  /** Short label, e.g. "half-brother", "2nd cousin once removed", "mother-in-law". */
  label: string;
  kind: 'self' | 'blood' | 'partner' | 'marriage' | 'none';
  /** For blood relations: generations from each person up to the closest common ancestor. */
  distances?: { home: number; other: number };
  commonAncestors?: string[];
}

/** Map of ancestor id -> shortest number of generations up (self = 0). */
export function ancestorDepths(tree: FamilyTree, id: string): Map<string, number> {
  const depths = new Map<string, number>([[id, 0]]);
  const queue = [id];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const p of parentsOf(tree, cur)) {
      if (!depths.has(p)) {
        depths.set(p, depths.get(cur)! + 1);
        queue.push(p);
      }
    }
  }
  return depths;
}

export function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

function times(n: number): string {
  return n === 1 ? 'once' : n === 2 ? 'twice' : n === 3 ? 'thrice' : `${n} times`;
}

function greats(n: number): string {
  if (n <= 0) return '';
  if (n === 1) return 'great-';
  if (n === 2) return 'great-great-';
  return `${ordinal(n)} great-`;
}

/**
 * Pure kinship term for blood relatives.
 * @param up    generations from home up to the common ancestor
 * @param down  generations from the other person up to the common ancestor
 * @param half  whether they descend from only one of a couple
 * @param g     gender of the other person
 */
export function kinshipTerm(up: number, down: number, half: boolean, g: Gender): string {
  const h = half ? 'half-' : '';
  if (up === 0 && down === 0) return 'self';
  if (down === 0) {
    // other is an ancestor of home
    const base = genderWord(g, 'father', 'mother', 'parent');
    if (up === 1) return base;
    if (up === 2) return `grand${base}`;
    return `${greats(up - 2)}grand${base}`;
  }
  if (up === 0) {
    // other is a descendant of home
    const base = genderWord(g, 'son', 'daughter', 'child');
    if (down === 1) return base;
    if (down === 2) return `grand${base}`;
    return `${greats(down - 2)}grand${base}`;
  }
  if (up === 1 && down === 1) return `${h}${genderWord(g, 'brother', 'sister', 'sibling')}`;
  if (up === 1) {
    const base = genderWord(g, 'nephew', 'niece', 'nephew/niece');
    return `${h}${greats(down - 2)}${base}`;
  }
  if (down === 1) {
    const base = genderWord(g, 'uncle', 'aunt', 'aunt/uncle');
    return `${h}${greats(up - 2)}${base}`;
  }
  const degree = Math.min(up, down) - 1;
  const removed = Math.abs(up - down);
  const cousin = `${h}${ordinal(degree)} cousin`;
  return removed ? `${cousin} ${times(removed)} removed` : cousin;
}

interface Blood {
  up: number;
  down: number;
  half: boolean;
  common: string[];
}

export function bloodRelation(tree: FamilyTree, homeId: string, otherId: string): Blood | null {
  const a = ancestorDepths(tree, homeId);
  const b = ancestorDepths(tree, otherId);
  let best: Blood | null = null;
  for (const [anc, da] of a) {
    const db = b.get(anc);
    if (db === undefined) continue;
    if (!best || da + db < best.up + best.down) best = { up: da, down: db, half: false, common: [anc] };
    else if (da + db === best.up + best.down && da === best.up) best.common.push(anc);
  }
  if (!best) return null;
  // Collateral relatives through a single common ancestor are "half" relations, unless that
  // ancestor is one of the two people themselves (direct line) or had only one known parent
  // partner (we can't tell, so we only call it half when the ancestor has another partner).
  if (best.up > 0 && best.down > 0 && best.common.length === 1) {
    const anc = best.common[0];
    const coParentsHome = coParentsOnPath(tree, homeId, anc, best.up);
    const coParentsOther = coParentsOnPath(tree, otherId, anc, best.down);
    // Half if the two lines descend from the ancestor via different co-parents.
    best.half = [...coParentsHome].some((p) => !coParentsOther.has(p)) || [...coParentsOther].some((p) => !coParentsHome.has(p));
  }
  return best;
}

/**
 * The other parents (co-parents with `anc`) of the children of `anc` that lie on a path
 * from `id` up to `anc` (exactly `depth` generations).
 */
function coParentsOnPath(tree: FamilyTree, id: string, anc: string, depth: number): Set<string> {
  const result = new Set<string>();
  const walk = (cur: string, d: number) => {
    const ps = parentsOf(tree, cur);
    if (d === 1) {
      if (ps.includes(anc)) {
        const others = ps.filter((p) => p !== anc);
        if (others.length === 0) result.add('(unknown)');
        for (const o of others) result.add(o);
      }
      return;
    }
    for (const p of ps) walk(p, d - 1);
  };
  walk(id, depth);
  return result;
}

/** "husband", "ex-wife", "partner"... for someone of gender `g` in a partnership of `type`. */
function partnerNoun(type: PartnerType, g: Gender): string {
  if (type === 'married') return genderWord(g, 'husband', 'wife', 'spouse');
  if (type === 'divorced') return genderWord(g, 'ex-husband', 'ex-wife', 'ex-spouse');
  return 'partner';
}

function partnerWord(tree: FamilyTree, homeId: string, otherId: string): string | null {
  const link = partnerLinksOf(tree, homeId).find((l) => l.a === otherId || l.b === otherId);
  if (!link) return null;
  return partnerNoun(link.type, tree.people[otherId].gender);
}

const isSameRel = (b: Blood, up: number, down: number) => b.up === up && b.down === down;

export function relationship(tree: FamilyTree, homeId: string | null, otherId: string | null): Relationship | null {
  if (!homeId || !otherId || !tree.people[homeId] || !tree.people[otherId]) return null;
  if (homeId === otherId) return { label: 'Home person', kind: 'self' };
  const g = tree.people[otherId].gender;

  const blood = bloodRelation(tree, homeId, otherId);
  if (blood) {
    return {
      label: kinshipTerm(blood.up, blood.down, blood.half, g),
      kind: 'blood',
      distances: { home: blood.up, other: blood.down },
      commonAncestors: blood.common,
    };
  }

  const pw = partnerWord(tree, homeId, otherId);
  if (pw) return { label: pw, kind: 'partner' };

  // other is the partner of one of home's blood relatives
  for (const link of partnerLinksOf(tree, otherId)) {
    const p = link.a === otherId ? link.b : link.a;
    const b = bloodRelation(tree, homeId, p);
    if (!b) continue;
    if (b.down === 0 && b.up >= 1) {
      // partner of an ancestor who isn't an ancestor: step-parent
      const term = kinshipTerm(b.up, 0, false, g);
      return { label: `step${term}`.replace('stepgrand', 'step-grand'), kind: 'marriage' };
    }
    if (isSameRel(b, 0, 1) || isSameRel(b, 1, 1)) {
      // "in-law" only for a marriage; otherwise e.g. "son's partner", "sister's ex-husband".
      if (link.type === 'married') {
        const base = b.up === 0 ? genderWord(g, 'son', 'daughter', 'child') : genderWord(g, 'brother', 'sister', 'sibling');
        return { label: `${base}-in-law`, kind: 'marriage' };
      }
      const rel = kinshipTerm(b.up, b.down, b.half, tree.people[p].gender);
      return { label: `${rel}'s ${partnerNoun(link.type, g)}`, kind: 'marriage' };
    }
    return { label: `${kinshipTerm(b.up, b.down, false, g)} by marriage`, kind: 'marriage' };
  }

  // other is a blood relative of one of home's partners
  for (const link of partnerLinksOf(tree, homeId)) {
    const p = link.a === homeId ? link.b : link.a;
    const b = bloodRelation(tree, p, otherId);
    if (!b) continue;
    if (isSameRel(b, 1, 0) || isSameRel(b, 1, 1)) {
      // "in-law" only for a marriage; otherwise e.g. "partner's mother", "ex-wife's brother".
      if (link.type === 'married') return { label: `${kinshipTerm(b.up, b.down, false, g)}-in-law`, kind: 'marriage' };
      return { label: `${partnerNoun(link.type, tree.people[p].gender)}'s ${kinshipTerm(b.up, b.down, b.half, g)}`, kind: 'marriage' };
    }
    if (isSameRel(b, 0, 1)) return { label: `step${genderWord(g, 'son', 'daughter', 'child')}`, kind: 'marriage' };
    return { label: `partner's ${kinshipTerm(b.up, b.down, b.half, g)}`, kind: 'marriage' };
  }

  // step-siblings: a parent of other is partnered with a parent of home
  const homeParents = parentsOf(tree, homeId);
  for (const op of parentsOf(tree, otherId)) {
    for (const l of partnerLinksOf(tree, op)) {
      const pp = l.a === op ? l.b : l.a;
      if (homeParents.includes(pp)) {
        return { label: `step${genderWord(g, 'brother', 'sister', 'sibling')}`, kind: 'marriage' };
      }
    }
  }

  // Anything else connected through marriage somewhere along the way.
  return { label: 'No direct relation', kind: 'none' };
}
