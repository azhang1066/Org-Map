import { compareDates, isValidDate, parseDate } from './dates';
import type { FamilyTree, Gender, PartnerLink, PartnerType, Person } from './types';

export const MAX_PARENTS = 2;

export function newId(prefix = 'p'): string {
  const rnd =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rnd}`;
}

export function emptyTree(): FamilyTree {
  return { version: 1, people: {}, parentChild: [], partners: [], homeId: null };
}

export function blankPerson(overrides: Partial<Person> = {}): Person {
  return {
    id: newId(),
    firstName: '',
    lastName: '',
    gender: 'unknown',
    living: true,
    ...overrides,
  };
}

// ---------------------------------------------------------------- queries

export function parentsOf(tree: FamilyTree, id: string): string[] {
  return tree.parentChild.filter((l) => l.childId === id && tree.people[l.parentId]).map((l) => l.parentId);
}

export function childrenOf(tree: FamilyTree, id: string): string[] {
  const kids = tree.parentChild.filter((l) => l.parentId === id && tree.people[l.childId]).map((l) => l.childId);
  return sortByBirth(tree, kids);
}

export function partnerLinksOf(tree: FamilyTree, id: string): PartnerLink[] {
  return tree.partners
    .filter((l) => (l.a === id || l.b === id) && tree.people[l.a] && tree.people[l.b])
    .sort((x, y) => compareDates(x.startDate ?? '9999', y.startDate ?? '9999'));
}

export function partnersOf(tree: FamilyTree, id: string): string[] {
  return partnerLinksOf(tree, id).map((l) => (l.a === id ? l.b : l.a));
}

export function partnerLinkBetween(tree: FamilyTree, a: string, b: string): PartnerLink | undefined {
  return tree.partners.find((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
}

/** Siblings sharing at least one parent. `half` is true when they share exactly one. */
export function siblingsOf(tree: FamilyTree, id: string): { id: string; half: boolean }[] {
  const mine = new Set(parentsOf(tree, id));
  if (mine.size === 0) return [];
  const result = new Map<string, boolean>();
  for (const p of mine) {
    for (const c of childrenOf(tree, p)) {
      if (c === id || result.has(c)) continue;
      const theirs = parentsOf(tree, c);
      const shared = theirs.filter((x) => mine.has(x)).length;
      const full = shared === mine.size && shared === theirs.length && shared === 2;
      result.set(c, !full);
    }
  }
  return sortByBirth(tree, [...result.keys()]).map((c) => ({ id: c, half: result.get(c)! }));
}

export function sortByBirth(tree: FamilyTree, ids: string[]): string[] {
  return [...ids].sort((a, b) => {
    const da = tree.people[a]?.birthDate;
    const db = tree.people[b]?.birthDate;
    if (da && db) return compareDates(da, db) || a.localeCompare(b);
    if (da) return -1;
    if (db) return 1;
    return 0;
  });
}

/** True if `ancestor` is a (strict) ancestor of `id`. */
export function isAncestor(tree: FamilyTree, ancestor: string, id: string): boolean {
  const seen = new Set<string>();
  const stack = parentsOf(tree, id);
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === ancestor) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    stack.push(...parentsOf(tree, cur));
  }
  return false;
}

/** The first name to show: "Goes by" if set, otherwise the first name. */
export function displayFirstName(p: Person): string {
  return p.goesBy?.trim() || p.firstName;
}

export function fullName(p: Person | undefined): string {
  if (!p) return 'Unknown';
  const name = [displayFirstName(p), p.lastName].filter(Boolean).join(' ').trim();
  return name || 'Unnamed';
}

export function initials(p: Person): string {
  const a = displayFirstName(p).trim()[0] ?? '';
  const b = p.lastName.trim()[0] ?? '';
  return (a + b).toUpperCase() || '?';
}

export function genderWord(g: Gender, male: string, female: string, neutral: string): string {
  return g === 'male' ? male : g === 'female' ? female : neutral;
}

// ---------------------------------------------------------------- validation

export type PersonErrors = Partial<Record<keyof Person, string>>;

export function validatePerson(p: Person): PersonErrors {
  const errors: PersonErrors = {};
  if (!p.firstName.trim() && !p.lastName.trim() && !p.goesBy?.trim()) errors.firstName = 'Enter at least a first or last name.';
  if (!isValidDate(p.birthDate)) errors.birthDate = 'Use YYYY, YYYY-MM or YYYY-MM-DD.';
  if (!isValidDate(p.deathDate)) errors.deathDate = 'Use YYYY, YYYY-MM or YYYY-MM-DD.';
  if (p.birthDate && p.deathDate && parseDate(p.birthDate) && parseDate(p.deathDate)) {
    if (compareDates(p.deathDate, p.birthDate) < 0) errors.deathDate = 'Death date must be after the birth date.';
  }
  if (p.living && p.deathDate) errors.deathDate = 'A living person cannot have a death date.';
  return errors;
}

/** Returns an error message if `parentId` cannot become a parent of `childId`. */
export function canAddParent(tree: FamilyTree, parentId: string, childId: string): string | null {
  if (parentId === childId) return 'A person cannot be their own parent.';
  const current = parentsOf(tree, childId);
  if (current.includes(parentId)) return 'Already a parent of this person.';
  if (current.length >= MAX_PARENTS) return `A person can have at most ${MAX_PARENTS} parents.`;
  if (isAncestor(tree, childId, parentId)) return 'That would make someone their own ancestor.';
  if (partnerLinkBetween(tree, parentId, childId)) return 'Partners cannot be parent and child.';
  return null;
}

export function canAddPartner(tree: FamilyTree, a: string, b: string): string | null {
  if (a === b) return 'A person cannot partner with themselves.';
  if (partnerLinkBetween(tree, a, b)) return 'They are already linked as partners.';
  if (isAncestor(tree, a, b) || isAncestor(tree, b, a)) return 'Ancestors and descendants cannot be partners.';
  return null;
}

// ---------------------------------------------------------------- mutations (pure)

export function upsertPerson(tree: FamilyTree, person: Person): FamilyTree {
  const clean: Person = { ...person };
  if (clean.living) {
    delete clean.deathDate;
    delete clean.deathPlace;
  } else {
    delete clean.residence;
  }
  for (const key of Object.keys(clean) as (keyof Person)[]) {
    if (clean[key] === '' && key !== 'firstName' && key !== 'lastName') delete clean[key];
  }
  const people = { ...tree.people, [person.id]: clean };
  return { ...tree, people, homeId: tree.homeId ?? person.id };
}

export function deletePerson(tree: FamilyTree, id: string): FamilyTree {
  if (!tree.people[id]) return tree;
  const people = { ...tree.people };
  delete people[id];
  const parentChild = tree.parentChild.filter((l) => l.parentId !== id && l.childId !== id);
  const partners = tree.partners.filter((l) => l.a !== id && l.b !== id);
  let homeId = tree.homeId;
  if (homeId === id) homeId = Object.keys(people)[0] ?? null;
  return { ...tree, people, parentChild, partners, homeId };
}

export function addParentLink(tree: FamilyTree, parentId: string, childId: string): FamilyTree {
  const err = canAddParent(tree, parentId, childId);
  if (err) throw new Error(err);
  return { ...tree, parentChild: [...tree.parentChild, { parentId, childId }] };
}

export function removeParentLink(tree: FamilyTree, parentId: string, childId: string): FamilyTree {
  return {
    ...tree,
    parentChild: tree.parentChild.filter((l) => !(l.parentId === parentId && l.childId === childId)),
  };
}

export function addPartnerLink(
  tree: FamilyTree,
  a: string,
  b: string,
  type: PartnerType = 'married',
  extra: Partial<PartnerLink> = {},
): FamilyTree {
  const err = canAddPartner(tree, a, b);
  if (err) throw new Error(err);
  const link: PartnerLink = { id: newId('u'), a, b, type, ...extra };
  return { ...tree, partners: [...tree.partners, link] };
}

export function updatePartnerLink(tree: FamilyTree, link: PartnerLink): FamilyTree {
  return { ...tree, partners: tree.partners.map((l) => (l.id === link.id ? link : l)) };
}

export function removePartnerLink(tree: FamilyTree, linkId: string): FamilyTree {
  return { ...tree, partners: tree.partners.filter((l) => l.id !== linkId) };
}

export function setHome(tree: FamilyTree, id: string): FamilyTree {
  return tree.people[id] ? { ...tree, homeId: id } : tree;
}

/** Normalise and sanity-check data loaded from JSON/localStorage. Throws on garbage. */
export function normalizeTree(raw: unknown): FamilyTree {
  if (!raw || typeof raw !== 'object') throw new Error('Not a family tree file.');
  const r = raw as Partial<FamilyTree>;
  if (!r.people || typeof r.people !== 'object') throw new Error('Missing "people".');
  const people: Record<string, Person> = {};
  for (const [id, p] of Object.entries(r.people)) {
    if (!p || typeof p !== 'object') continue;
    const g = (p as Person).gender;
    people[id] = {
      ...(p as Person),
      id,
      firstName: String((p as Person).firstName ?? ''),
      lastName: String((p as Person).lastName ?? ''),
      gender: g === 'male' || g === 'female' || g === 'other' ? g : 'unknown',
      living: Boolean((p as Person).living),
    };
  }
  const parentChild = (Array.isArray(r.parentChild) ? r.parentChild : []).filter(
    (l) => l && people[l.parentId] && people[l.childId] && l.parentId !== l.childId,
  );
  const partners = (Array.isArray(r.partners) ? r.partners : [])
    .filter((l) => l && people[l.a] && people[l.b] && l.a !== l.b)
    .map((l) => ({ ...l, id: l.id || newId('u'), type: (['married', 'divorced', 'partner'] as const).includes(l.type) ? l.type : 'partner' }));
  const homeId = r.homeId && people[r.homeId] ? r.homeId : (Object.keys(people)[0] ?? null);
  return { version: 1, people, parentChild, partners, homeId };
}

// ---------------------------------------------------------------- adding relatives

export type Relation = 'parent' | 'partner' | 'child' | 'sibling';

export interface AddOptions {
  /** child: the anchor's partner who is the other parent (null = unknown). */
  otherParentId?: string | null;
  /** parent: also link the new parent as partner of the existing parent. */
  partnerWithExistingParent?: boolean;
  /** partner (or parent partnering the existing parent): link type and dates. */
  partnerType?: PartnerType;
  partnerStart?: string;
  partnerEnd?: string;
  /** sibling: which of the anchor's parents the new sibling shares. */
  siblingParents?: string[];
}

/** Add `person` to the tree as `relation` of `anchorId`. Pure; throws on invalid links. */
export function addRelative(
  tree: FamilyTree,
  relation: Relation,
  anchorId: string,
  person: Person,
  opts: AddOptions = {},
): FamilyTree {
  let t = upsertPerson(tree, person);
  const extra: Partial<PartnerLink> = {};
  if (opts.partnerStart) extra.startDate = opts.partnerStart;
  if (opts.partnerEnd) extra.endDate = opts.partnerEnd;
  switch (relation) {
    case 'parent': {
      const existing = parentsOf(tree, anchorId);
      t = addParentLink(t, person.id, anchorId);
      if (opts.partnerWithExistingParent && existing.length === 1 && !partnerLinkBetween(t, existing[0], person.id)) {
        t = addPartnerLink(t, existing[0], person.id, opts.partnerType ?? 'married', extra);
      }
      return t;
    }
    case 'partner':
      return addPartnerLink(t, anchorId, person.id, opts.partnerType ?? 'married', extra);
    case 'child':
      t = addParentLink(t, anchorId, person.id);
      if (opts.otherParentId) t = addParentLink(t, opts.otherParentId, person.id);
      return t;
    case 'sibling': {
      const shared = opts.siblingParents ?? parentsOf(tree, anchorId);
      if (shared.length === 0) throw new Error('Add a parent first, so the sibling has someone to share.');
      for (const p of shared) t = addParentLink(t, p, person.id);
      return t;
    }
  }
}

/** Sensible default "other parent" for a new child: the latest non-divorced partner. */
export function defaultOtherParent(tree: FamilyTree, id: string): string | null {
  const links = partnerLinksOf(tree, id);
  const current = [...links].reverse().find((l) => l.type !== 'divorced') ?? links[links.length - 1];
  return current ? (current.a === id ? current.b : current.a) : null;
}

export function oppositeGender(g: Gender): Gender {
  return g === 'male' ? 'female' : g === 'female' ? 'male' : 'unknown';
}
