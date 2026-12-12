/** Dates are stored as partial ISO strings: "YYYY", "YYYY-MM" or "YYYY-MM-DD". */

const PARTIAL_DATE = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

export interface DateParts {
  year: number;
  month?: number;
  day?: number;
}

export function parseDate(value: string | undefined | null): DateParts | null {
  if (!value) return null;
  const m = PARTIAL_DATE.exec(value.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = m[2] ? Number(m[2]) : undefined;
  const day = m[3] ? Number(m[3]) : undefined;
  if (month !== undefined && (month < 1 || month > 12)) return null;
  if (day !== undefined) {
    const max = new Date(Date.UTC(year, month!, 0)).getUTCDate();
    if (day < 1 || day > max) return null;
  }
  return { year, month, day };
}

export function isValidDate(value: string | undefined | null): boolean {
  return !value || parseDate(value) !== null;
}

export function yearOf(value: string | undefined | null): number | null {
  return parseDate(value)?.year ?? null;
}

/**
 * Compare two partial dates. Returns negative if a is before b, positive if after,
 * and 0 if equal or indistinguishable at the shared precision ("1950" vs "1950-04-02").
 */
export function compareDates(a: string, b: string): number {
  const pa = parseDate(a);
  const pb = parseDate(b);
  if (!pa || !pb) return 0;
  if (pa.year !== pb.year) return pa.year - pb.year;
  if (pa.month === undefined || pb.month === undefined) return 0;
  if (pa.month !== pb.month) return pa.month - pb.month;
  if (pa.day === undefined || pb.day === undefined) return 0;
  return pa.day - pb.day;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDate(value: string | undefined | null): string {
  const p = parseDate(value);
  if (!p) return value ?? '';
  if (p.month === undefined) return String(p.year);
  if (p.day === undefined) return `${MONTHS_SHORT[p.month - 1]} ${p.year}`;
  return `${p.day} ${MONTHS_SHORT[p.month - 1]} ${p.year}`;
}

/** "1932–2010", "b. 1985", "1932–?" (deceased, unknown death), or "" */
export function lifespan(birth: string | undefined, death: string | undefined, living: boolean): string {
  const b = yearOf(birth);
  const d = yearOf(death);
  if (b !== null && d !== null) return `${b}–${d}`;
  if (b !== null) return living ? `b. ${b}` : `${b}–?`;
  if (d !== null) return `?–${d}`;
  return living ? '' : 'Deceased';
}
