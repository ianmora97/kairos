// A "marker" is a Date whose UTC fields hold the wall-clock time in the calendar's zone.
import type { DurationInput } from '../types';

export interface Duration {
  years: number;
  months: number;
  days: number;
  ms: number;
}

export interface Range {
  start: Date;
  end: Date; // exclusive
}

export const DAY_MS = 864e5;

export function marker(year: number, month = 0, day = 1, h = 0, m = 0, s = 0, ms = 0): Date {
  const date = new Date(Date.UTC(2000, 0, 1, h, m, s, ms));
  date.setUTCFullYear(year, month, day); // Date.UTC would read years 0-99 as 19xx
  return date;
}

export function parseDuration(input: DurationInput): Duration {
  if (typeof input === 'number') return { years: 0, months: 0, days: 0, ms: input };
  if (typeof input === 'string') {
    const match = /^(-)?(?:(\d+)\.)?(\d+):(\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?$/.exec(input.trim());
    if (!match) throw new Error(`Kairos: invalid duration "${input}"`);
    const [, minus, d = '0', h, m, s = '0', ms = '0'] = match;
    const sign = minus ? -1 : 1;
    return {
      years: 0,
      months: 0,
      days: sign * +d,
      ms: sign * (((+h * 60 + +m) * 60 + +s) * 1000 + +ms.padEnd(3, '0')),
    };
  }
  return {
    years: input.years ?? 0,
    months: input.months ?? 0,
    days: (input.weeks ?? 0) * 7 + (input.days ?? 0),
    ms:
      (((input.hours ?? 0) * 60 + (input.minutes ?? 0)) * 60 + (input.seconds ?? 0)) * 1000 +
      (input.milliseconds ?? (input as { ms?: number }).ms ?? 0),
  };
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** Adds months, clamping to the last day of the target month (Jan 31 + 1 month = Feb 28). */
export function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const last = marker(result.getUTCFullYear(), result.getUTCMonth() + 1, 0).getUTCDate();
  result.setUTCDate(Math.min(date.getUTCDate(), last));
  return result;
}

export function addDuration(date: Date, d: Duration, sign = 1): Date {
  const months = d.years * 12 + d.months;
  const shifted = months ? addMonths(date, sign * months) : date;
  return new Date(shifted.getTime() + sign * (d.days * DAY_MS + d.ms));
}

export function startOfDay(date: Date): Date {
  return new Date(Math.floor(date.getTime() / DAY_MS) * DAY_MS);
}

export function ceilDay(date: Date): Date {
  return new Date(Math.ceil(date.getTime() / DAY_MS) * DAY_MS);
}

export function startOfWeek(date: Date, firstDay: number): Date {
  return addDays(startOfDay(date), -((date.getUTCDay() - firstDay + 7) % 7));
}

export function startOfMonth(date: Date): Date {
  return marker(date.getUTCFullYear(), date.getUTCMonth());
}

export function startOfYear(date: Date): Date {
  return marker(date.getUTCFullYear());
}

/** A week belongs to the year that holds at least `minimalDays` of it. */
export function weekNumber(date: Date, firstDay: number, minimalDays: number): number {
  const anchor = addDays(startOfWeek(date, firstDay), 7 - minimalDays);
  return Math.floor((anchor.getTime() - startOfYear(anchor).getTime()) / (7 * DAY_MS)) + 1;
}

/** ISO 8601 week number: weeks start on Monday and belong to the year of their Thursday. */
export const isoWeek = (date: Date): number => weekNumber(date, 1, 4);

export function overlaps(a: Range, b: Range): boolean {
  return a.start < b.end && b.start < a.end;
}
