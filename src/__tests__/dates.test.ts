import { describe, expect, it } from 'vitest';
import { compareDates, formatDate, isValidDate, lifespan, parseDate, yearOf } from '../dates';

describe('parseDate', () => {
  it('reads year, month and day precision', () => {
    expect(parseDate('1932')).toEqual({ year: 1932, month: undefined, day: undefined });
    expect(parseDate('1932-05')).toEqual({ year: 1932, month: 5, day: undefined });
    expect(parseDate('1932-05-14')).toEqual({ year: 1932, month: 5, day: 14 });
    expect(parseDate(' 1932-05 ')).toEqual({ year: 1932, month: 5, day: undefined });
  });

  it('rejects empty, malformed and impossible dates', () => {
    expect(parseDate(undefined)).toBeNull();
    expect(parseDate(null)).toBeNull();
    expect(parseDate('')).toBeNull();
    expect(parseDate('32')).toBeNull();
    expect(parseDate('1932-5')).toBeNull();
    expect(parseDate('14/05/1932')).toBeNull();
    expect(parseDate('1932-00')).toBeNull();
    expect(parseDate('1932-13')).toBeNull();
    expect(parseDate('1932-04-31')).toBeNull();
    expect(parseDate('1932-01-00')).toBeNull();
  });

  it('knows leap years', () => {
    expect(parseDate('2000-02-29')).not.toBeNull();
    expect(parseDate('2024-02-29')).not.toBeNull();
    expect(parseDate('1900-02-29')).toBeNull();
    expect(parseDate('2023-02-29')).toBeNull();
  });
});

describe('isValidDate', () => {
  it('accepts an empty value (dates are optional)', () => {
    expect(isValidDate(undefined)).toBe(true);
    expect(isValidDate('')).toBe(true);
  });

  it('matches parseDate otherwise', () => {
    expect(isValidDate('1950-02-28')).toBe(true);
    expect(isValidDate('1950-02-30')).toBe(false);
    expect(isValidDate('about 1950')).toBe(false);
  });
});

describe('yearOf', () => {
  it('returns the year or null', () => {
    expect(yearOf('1985-07-01')).toBe(1985);
    expect(yearOf('1985')).toBe(1985);
    expect(yearOf(undefined)).toBeNull();
    expect(yearOf('nonsense')).toBeNull();
  });
});

describe('compareDates', () => {
  it('orders by year, then month, then day', () => {
    expect(compareDates('1950', '1960')).toBeLessThan(0);
    expect(compareDates('1960', '1950')).toBeGreaterThan(0);
    expect(compareDates('1950-03', '1950-11')).toBeLessThan(0);
    expect(compareDates('1950-03-20', '1950-03-02')).toBeGreaterThan(0);
    expect(compareDates('1950-03-02', '1950-03-02')).toBe(0);
  });

  it('treats dates as equal at the shared precision', () => {
    expect(compareDates('1950', '1950-04-02')).toBe(0);
    expect(compareDates('1950-04', '1950-04-30')).toBe(0);
    expect(compareDates('1950-04', '1951')).toBeLessThan(0);
  });

  it('returns 0 when either date is invalid', () => {
    expect(compareDates('bad', '1950')).toBe(0);
    expect(compareDates('1950', '')).toBe(0);
  });

  it('sorts mixed precisions stably by year', () => {
    const sorted = ['1990-06', '1932', '1960-01-15', '1932-12-31'].sort(compareDates);
    expect(sorted.map((d) => d.slice(0, 4))).toEqual(['1932', '1932', '1960', '1990']);
  });
});

describe('formatDate', () => {
  it('shows each precision', () => {
    expect(formatDate('1932')).toBe('1932');
    expect(formatDate('1932-05')).toBe('May 1932');
    expect(formatDate('1932-05-04')).toBe('4 May 1932');
    expect(formatDate('1932-12-25')).toBe('25 Dec 1932');
  });

  it('passes invalid text through and empties a missing value', () => {
    expect(formatDate('around 1900')).toBe('around 1900');
    expect(formatDate(undefined)).toBe('');
    expect(formatDate(null)).toBe('');
  });
});

describe('lifespan', () => {
  it('covers each combination of known dates', () => {
    expect(lifespan('1932-05', '2010', false)).toBe('1932–2010');
    expect(lifespan('1985', undefined, true)).toBe('b. 1985');
    expect(lifespan('1932', undefined, false)).toBe('1932–?');
    expect(lifespan(undefined, '2010-01-01', false)).toBe('?–2010');
    expect(lifespan(undefined, undefined, true)).toBe('');
    expect(lifespan(undefined, undefined, false)).toBe('Deceased');
  });
});
