export type Gender = 'male' | 'female' | 'other' | 'unknown';

export interface Person {
  id: string;
  firstName: string;
  /** Name they're known by (nickname); shown instead of firstName when set. */
  goesBy?: string;
  lastName: string;
  maidenName?: string;
  gender: Gender;
  /** Partial ISO date: "1932", "1932-05" or "1932-05-14". */
  birthDate?: string;
  birthPlace?: string;
  deathDate?: string;
  deathPlace?: string;
  living: boolean;
  /** Where the person currently lives (living people only). */
  residence?: string;
  /** Data URL. */
  photo?: string;
  notes?: string;
}

export interface ParentChildLink {
  parentId: string;
  childId: string;
}

export type PartnerType = 'married' | 'divorced' | 'partner';

export interface PartnerLink {
  id: string;
  a: string;
  b: string;
  type: PartnerType;
  startDate?: string;
  endDate?: string;
}

export interface FamilyTree {
  version: 1;
  people: Record<string, Person>;
  parentChild: ParentChildLink[];
  partners: PartnerLink[];
  homeId: string | null;
}
