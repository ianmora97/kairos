// The only place where wall-clock markers and real instants are converted.
import type { DateInput } from '../types';
import { marker } from './date';

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(zone: string): Intl.DateTimeFormat {
  let fmt = formatters.get(zone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, // throws RangeError for unknown zones
      hourCycle: 'h23',
      era: 'short',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(zone, fmt);
  }
  return fmt;
}

export function assertZone(zone: string): void {
  if (zone !== 'local' && zone !== 'UTC') formatter(zone);
}

/** Offset of the zone (wall minus UTC, in ms) at a real instant. */
export function offsetAt(time: number, zone: string): number {
  if (zone === 'UTC') return 0;
  if (zone === 'local') return -new Date(time).getTimezoneOffset() * 60000;
  const p: Record<string, string> = {};
  for (const part of formatter(zone).formatToParts(time)) p[part.type] = part.value;
  const year = p.era === 'BC' ? 1 - +p.year : +p.year;
  const wall = marker(year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second).getTime();
  return wall - Math.floor(time / 1000) * 1000;
}

export function fromInstant(instant: Date | number, zone: string): Date {
  const time = +instant;
  return new Date(time + offsetAt(time, zone));
}

/** Nonexistent wall times move forward; ambiguous ones take the earlier instant. */
export function toInstant(wall: Date, zone: string): Date {
  const time = wall.getTime();
  // shortcut: assumes at most one transition within a day of the wall time, true for real zones.
  const before = offsetAt(time - 864e5, zone);
  const after = offsetAt(time + 864e5, zone);
  const valid = [time - before, time - after].filter((t) => t + offsetAt(t, zone) === time);
  return new Date(valid.length ? Math.min(...valid) : time - before);
}

const ISO = /^(\d{4})-(\d\d)(?:-(\d\d))?(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d+))?)?\s*(Z|[+-]\d\d(?::?\d\d)?)?)?$/i;

export interface ParsedDate {
  date: Date; // marker
  dateOnly: boolean;
}

/** Returns null for anything that is not a valid date. */
export function parseDate(input: DateInput, zone: string): ParsedDate | null {
  if (typeof input !== 'string') {
    const time = +input;
    // About the year 10,000, as far as strings go; beyond what `Date` holds, formatting throws.
    return Math.abs(time) <= 2.6e14 ? { date: fromInstant(time, zone), dateOnly: false } : null;
  }
  const match = ISO.exec(input.trim());
  if (!match) return null;
  const [, y, mo, d = '01', h, mi = '0', s = '0', frac = '0', offset] = match;
  const wall = marker(+y, +mo - 1, +d, +(h ?? 0), +mi, +s, +frac.padEnd(3, '0').slice(0, 3));
  // Reject overflow such as 2026-02-30 or 25:00.
  if (wall.getUTCMonth() !== +mo - 1 || wall.getUTCDate() !== +d || +(h ?? 0) > 23 || +mi > 59 || +s > 59) return null;
  if (h === undefined) return { date: wall, dateOnly: true };
  if (!offset) {
    // Round trip so that wall times inside a daylight saving gap are normalized.
    return { date: fromInstant(toInstant(wall, zone), zone), dateOnly: false };
  }
  let minutes = 0;
  if (offset.toUpperCase() !== 'Z') {
    const digits = offset.slice(1).replace(':', '');
    minutes = (offset[0] === '-' ? -1 : 1) * (+digits.slice(0, 2) * 60 + +(digits.slice(2) || 0));
  }
  return { date: fromInstant(wall.getTime() - minutes * 60000, zone), dateOnly: false };
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** ISO 8601 string: date only for all-day values, otherwise with the zone's offset. */
export function toISO(wall: Date, zone: string, allDay: boolean): string {
  const day = wall.toISOString().slice(0, 10);
  if (allDay) return day;
  const instant = toInstant(wall, zone);
  const local = fromInstant(instant, zone);
  const base = local.toISOString().slice(0, 19);
  if (zone === 'UTC') return `${base}Z`;
  const minutes = Math.round((local.getTime() - instant.getTime()) / 60000);
  const abs = Math.abs(minutes);
  return `${base}${minutes < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}
