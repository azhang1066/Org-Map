/**
 * Basic GEDCOM 5.5.1 import/export.
 *
 * Supported: INDI (NAME/GIVN/SURN, SEX, BIRT, DEAT, NOTE, FAMC/FAMS), FAM (HUSB, WIFE, CHIL,
 * MARR, DIV). Kinfold-specific details use underscore tags, which GEDCOM allows:
 *   _GENDER other           gender "other" (SEX is written as U)
 *   _PART / _END            start (unmarried partners) and end dates of a relationship
 *   _UNLINKED Y             two parents of a child who are not recorded as partners
 * A maiden name is written as a second NAME with "2 TYPE maiden".
 * Photos are not exported.
 */
import { parseDate } from './dates';
import { newId, normalizeTree, sortByBirth } from './model';
import type { FamilyTree, Gender, PartnerLink, Person } from './types';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export function toGedcomDate(value: string | undefined): string | null {
  const p = parseDate(value);
  if (!p) return null;
  if (p.month === undefined) return String(p.year);
  if (p.day === undefined) return `${MONTHS[p.month - 1]} ${p.year}`;
  return `${p.day} ${MONTHS[p.month - 1]} ${p.year}`;
}

/** Parse a GEDCOM date into our partial ISO format. Qualifiers (ABT, BEF, …) are dropped. */
export function fromGedcomDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const cleaned = value
    .toUpperCase()
    .replace(/@#D[A-Z ]+@/g, '')
    .replace(/\b(ABT|ABOUT|CAL|EST|BEF|AFT|BET|AND|FROM|TO|INT)\b/g, ' ')
    .replace(/\(.*\)/g, '')
    .trim();
  const m = /^(?:(\d{1,2})\s+)?(?:([A-Z]{3})\s+)?(\d{4})/.exec(cleaned);
  if (!m) return undefined;
  const [, d, mon, y] = m;
  if (!mon) return y;
  const mi = MONTHS.indexOf(mon);
  if (mi < 0) return y;
  const mm = String(mi + 1).padStart(2, '0');
  if (!d) return `${y}-${mm}`;
  return `${y}-${mm}-${d.padStart(2, '0')}`;
}

// ------------------------------------------------------------------ export

function escapeLine(text: string): string {
  // "@" must be doubled in GEDCOM line values.
  return text.replace(/@/g, '@@');
}

/** Emit a long or multi-line value using CONT/CONC continuation lines. */
function textLines(level: number, tag: string, text: string): string[] {
  const out: string[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    const chunks = escapeLine(line).match(/.{1,200}/gs) ?? [''];
    chunks.forEach((chunk, j) => {
      if (i === 0 && j === 0) out.push(`${level} ${tag} ${chunk}`.trimEnd());
      else if (j === 0) out.push(`${level + 1} CONT ${chunk}`.trimEnd());
      else out.push(`${level + 1} CONC ${chunk}`);
    });
  });
  return out;
}

function event(tag: string, date?: string, place?: string, forceY = false): string[] {
  const gd = toGedcomDate(date);
  if (!gd && !place) return forceY ? [`1 ${tag} Y`] : [];
  const out = [`1 ${tag}`];
  if (gd) out.push(`2 DATE ${gd}`);
  if (place) out.push(`2 PLAC ${escapeLine(place)}`);
  return out;
}

export function exportGedcom(tree: FamilyTree): string {
  const ids = Object.keys(tree.people);
  const indiRef = new Map(ids.map((id, i) => [id, `@I${i + 1}@`]));

  // One FAM per partner link, plus one per distinct set of parents with no partner link.
  interface Fam { ref: string; spouses: string[]; link?: PartnerLink; children: string[] }
  const fams: Fam[] = [];
  const famByKey = new Map<string, Fam>();
  const keyOf = (ps: string[]) => [...ps].sort().join('+');
  for (const link of tree.partners) {
    const f: Fam = { ref: `@F${fams.length + 1}@`, spouses: [link.a, link.b], link, children: [] };
    fams.push(f);
    famByKey.set(keyOf([link.a, link.b]), f);
  }
  const parentsByChild = new Map<string, string[]>();
  for (const l of tree.parentChild) {
    if (!parentsByChild.has(l.childId)) parentsByChild.set(l.childId, []);
    parentsByChild.get(l.childId)!.push(l.parentId);
  }
  for (const [child, ps] of parentsByChild) {
    const key = keyOf(ps);
    let f = famByKey.get(key);
    if (!f) {
      f = { ref: `@F${fams.length + 1}@`, spouses: ps, children: [] };
      fams.push(f);
      famByKey.set(key, f);
    }
    f.children.push(child);
  }

  const lines: string[] = [
    '0 HEAD',
    '1 SOUR KINFOLD',
    '2 NAME Kinfold family tree builder',
    '1 GEDC',
    '2 VERS 5.5.1',
    '2 FORM LINEAGE-LINKED',
    '1 CHAR UTF-8',
  ];

  for (const id of ids) {
    const p = tree.people[id];
    lines.push(`0 ${indiRef.get(id)} INDI`);
    lines.push(`1 NAME ${escapeLine(p.firstName)} /${escapeLine(p.lastName)}/`.replace(/\s+\//, ' /'));
    if (p.firstName) lines.push(`2 GIVN ${escapeLine(p.firstName)}`);
    if (p.goesBy) lines.push(`2 NICK ${escapeLine(p.goesBy)}`);
    if (p.lastName) lines.push(`2 SURN ${escapeLine(p.lastName)}`);
    if (p.maidenName) {
      lines.push(`1 NAME ${escapeLine(p.firstName)} /${escapeLine(p.maidenName)}/`);
      lines.push('2 TYPE maiden');
    }
    lines.push(`1 SEX ${p.gender === 'male' ? 'M' : p.gender === 'female' ? 'F' : 'U'}`);
    if (p.gender === 'other') lines.push('1 _GENDER other');
    lines.push(...event('BIRT', p.birthDate, p.birthPlace));
    if (!p.living) lines.push(...event('DEAT', p.deathDate, p.deathPlace, true));
    if (p.living && p.residence) lines.push(...event('RESI', undefined, p.residence));
    if (p.notes) lines.push(...textLines(1, 'NOTE', p.notes));
    for (const f of fams) {
      if (f.children.includes(id)) lines.push(`1 FAMC ${f.ref}`);
      if (f.spouses.includes(id) && (f.link || f.spouses.length === 2)) lines.push(`1 FAMS ${f.ref}`);
    }
  }

  for (const f of fams) {
    lines.push(`0 ${f.ref} FAM`);
    // HUSB/WIFE by gender where possible; otherwise in link order (GEDCOM 5.5.1 limitation).
    if (f.spouses.length === 2) {
      let [h, w] = f.spouses;
      const gh = tree.people[h].gender;
      const gw = tree.people[w].gender;
      if ((gh !== 'male' && gw === 'male') || (gh === 'female' && gw !== 'female')) [h, w] = [w, h];
      lines.push(`1 HUSB ${indiRef.get(h)}`, `1 WIFE ${indiRef.get(w)}`);
      if (!f.link) lines.push('1 _UNLINKED Y');
    } else if (f.spouses.length === 1) {
      const s = f.spouses[0];
      lines.push(`1 ${tree.people[s].gender === 'female' ? 'WIFE' : 'HUSB'} ${indiRef.get(s)}`);
    }
    for (const c of sortByBirth(tree, f.children)) lines.push(`1 CHIL ${indiRef.get(c)}`);
    const l = f.link;
    if (l) {
      if (l.type === 'married' || l.type === 'divorced') {
        lines.push(...event('MARR', l.startDate, undefined, true));
        if (l.type === 'divorced') lines.push(...event('DIV', l.endDate, undefined, true));
        else if (l.endDate) lines.push(...event('_END', l.endDate));
      } else {
        lines.push(...event('_PART', l.startDate, undefined, true));
        if (l.endDate) lines.push(...event('_END', l.endDate));
      }
    }
  }
  lines.push('0 TRLR');
  return lines.join('\n') + '\n';
}

// ------------------------------------------------------------------ import

interface Node {
  level: number;
  xref?: string;
  tag: string;
  value: string;
  children: Node[];
}

export function parseGedcomLines(text: string): Node[] {
  const roots: Node[] = [];
  const stack: Node[] = [];
  const src = text.replace(/^﻿/, '');
  for (const raw of src.split(/\r\n|\r|\n/)) {
    const line = raw.trimStart();
    if (!line.trim()) continue;
    const m = /^(\d+)\s+(?:(@[^@]+@)\s+)?(\S+)(?: (.*))?$/.exec(line);
    if (!m) continue;
    const node: Node = { level: Number(m[1]), xref: m[2], tag: m[3].toUpperCase(), value: m[4] ?? '', children: [] };
    while (stack.length && stack[stack.length - 1].level >= node.level) stack.pop();
    if (stack.length) stack[stack.length - 1].children.push(node);
    else roots.push(node);
    stack.push(node);
  }
  return roots;
}

const child = (n: Node, tag: string) => n.children.find((c) => c.tag === tag);
const kids = (n: Node, tag: string) => n.children.filter((c) => c.tag === tag);
const unescape = (v: string) => v.replace(/@@/g, '@');

function fullText(n: Node): string {
  let text = unescape(n.value);
  for (const c of n.children) {
    if (c.tag === 'CONT') text += '\n' + unescape(c.value);
    else if (c.tag === 'CONC') text += unescape(c.value);
  }
  return text;
}

function parseName(value: string): { given: string; surname: string } {
  const m = /^(.*?)\s*\/(.*?)\/\s*(.*)$/.exec(value);
  if (!m) return { given: value.trim(), surname: '' };
  const given = [m[1].trim(), m[3].trim()].filter(Boolean).join(' ');
  return { given, surname: m[2].trim() };
}

export function importGedcom(text: string): FamilyTree {
  const roots = parseGedcomLines(text);
  if (!roots.some((r) => r.tag === 'HEAD') && !roots.some((r) => r.tag === 'INDI')) {
    throw new Error('This does not look like a GEDCOM file.');
  }
  const people: Record<string, Person> = {};
  const idByRef = new Map<string, string>();
  const notesByRef = new Map<string, string>();
  for (const r of roots) if (r.tag === 'NOTE' && r.xref) notesByRef.set(r.xref, fullText(r));

  for (const r of roots) {
    if (r.tag !== 'INDI' || !r.xref) continue;
    const id = newId();
    idByRef.set(r.xref, id);
    const names = kids(r, 'NAME');
    const primary = names.find((n) => !['MAIDEN', 'BIRTH'].includes((child(n, 'TYPE')?.value ?? '').toUpperCase())) ?? names[0];
    const maiden = names.find((n) => n !== primary && ['MAIDEN', 'BIRTH'].includes((child(n, 'TYPE')?.value ?? '').toUpperCase()));
    let given = '';
    let surname = '';
    if (primary) {
      const pn = parseName(unescape(primary.value));
      given = child(primary, 'GIVN')?.value ? unescape(child(primary, 'GIVN')!.value) : pn.given;
      surname = child(primary, 'SURN')?.value ? unescape(child(primary, 'SURN')!.value) : pn.surname;
    }
    const sex = (child(r, 'SEX')?.value ?? '').trim().toUpperCase();
    let gender: Gender = sex === 'M' ? 'male' : sex === 'F' ? 'female' : 'unknown';
    if ((child(r, '_GENDER')?.value ?? '').toLowerCase() === 'other') gender = 'other';
    const birt = child(r, 'BIRT');
    const deat = child(r, 'DEAT');
    const noteParts = kids(r, 'NOTE').map((n) => (/^@[^@]+@$/.test(n.value) ? (notesByRef.get(n.value) ?? '') : fullText(n)));
    const p: Person = { id, firstName: given, lastName: surname, gender, living: !deat };
    const nick = primary && child(primary, 'NICK')?.value;
    if (nick) p.goesBy = unescape(nick);
    if (maiden) {
      const mn = parseName(unescape(maiden.value)).surname;
      if (mn && mn !== surname) p.maidenName = mn;
    }
    const bd = fromGedcomDate(birt && child(birt, 'DATE')?.value);
    if (bd) p.birthDate = bd;
    const bp = birt && child(birt, 'PLAC')?.value;
    if (bp) p.birthPlace = unescape(bp);
    const dd = fromGedcomDate(deat && child(deat, 'DATE')?.value);
    if (dd) p.deathDate = dd;
    const dp = deat && child(deat, 'PLAC')?.value;
    if (dp) p.deathPlace = unescape(dp);
    // The last RESI with a place is taken as the current residence.
    const resi = kids(r, 'RESI').map((n) => child(n, 'PLAC')?.value).filter(Boolean).pop();
    if (resi && p.living) p.residence = unescape(resi);
    const notes = noteParts.filter(Boolean).join('\n\n');
    if (notes) p.notes = notes;
    people[id] = p;
  }

  const parentChild: FamilyTree['parentChild'] = [];
  const partners: PartnerLink[] = [];
  const pcSeen = new Set<string>();
  for (const r of roots) {
    if (r.tag !== 'FAM') continue;
    const spouses = [...kids(r, 'HUSB'), ...kids(r, 'WIFE')]
      .map((n) => idByRef.get(n.value.trim()))
      .filter((x): x is string => Boolean(x));
    for (const c of kids(r, 'CHIL')) {
      const cid = idByRef.get(c.value.trim());
      if (!cid) continue;
      for (const s of spouses) {
        const key = `${s}>${cid}`;
        const existing = parentChild.filter((l) => l.childId === cid).length;
        if (pcSeen.has(key) || existing >= 2) continue;
        pcSeen.add(key);
        parentChild.push({ parentId: s, childId: cid });
      }
    }
    if (spouses.length === 2 && !child(r, '_UNLINKED')) {
      const marr = child(r, 'MARR');
      const div = child(r, 'DIV');
      const part = child(r, '_PART');
      const end = child(r, '_END');
      const link: PartnerLink = {
        id: newId('u'),
        a: spouses[0],
        b: spouses[1],
        type: div ? 'divorced' : marr ? 'married' : 'partner',
      };
      const start = fromGedcomDate((marr ?? part) && child((marr ?? part)!, 'DATE')?.value);
      if (start) link.startDate = start;
      const endDate = fromGedcomDate((div ?? end) && child((div ?? end)!, 'DATE')?.value);
      if (endDate) link.endDate = endDate;
      // A FAM with two spouses but no events is still a couple (e.g. unmarried parents).
      partners.push(link);
    }
  }

  const firstId = idByRef.values().next().value ?? null;
  return normalizeTree({ version: 1, people, parentChild, partners, homeId: firstId });
}
