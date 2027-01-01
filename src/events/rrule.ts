// RFC 5545 recurrence rules, expanded over wall-clock markers.
import { addDays, DAY_MS, marker, startOfDay, startOfWeek } from '../date/date';
import { parseDate } from '../date/zone';
import type { DateInput, RRuleObject } from '../types';

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const FREQS = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY', 'HOURLY', 'MINUTELY', 'SECONDLY'] as const;
const UNITS: Partial<Record<string, number>> = { HOURLY: 3_600_000, MINUTELY: 60_000, SECONDLY: 1000 };
/** The most instances of a rule returned for one range, and the most steps taken for a sub-daily one. */
export const MAX_INSTANCES = 5000;
const MAX_STEPS = 500_000;
const PARTS = ['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'BYSETPOS', 'WKST', 'DTSTART', 'BYHOUR', 'BYMINUTE', 'BYSECOND'];

export interface Rule {
  freq: (typeof FREQS)[number];
  interval: number;
  count?: number;
  until?: number; // inclusive, marker time
  byday?: { nth: number; day: number }[];
  bymonthday?: number[];
  bymonth?: number[];
  bysetpos?: number[];
  /** Only in sub-daily rules. */
  byhour?: number[];
  byminute?: number[];
  bysecond?: number[];
  wkst: number;
}

/** Throws for rules that are invalid or use unsupported parts. */
export function parseRule(input: string | RRuleObject, zone: string): Rule {
  const parts: Record<string, unknown> = {};
  const pairs =
    typeof input === 'string'
      ? input.trim().replace(/^RRULE:/i, '').split(';').filter(Boolean).map((p) => p.split('='))
      : Object.entries(input);
  for (const [key, value] of pairs) {
    const name = String(key).toUpperCase();
    parts[name === 'BYWEEKDAY' ? 'BYDAY' : name] = value;
  }
  const fail = (what: string): never => {
    throw new Error(`Kairos: unsupported or invalid recurrence rule (${what})`);
  };
  const unknown = Object.keys(parts).find((name) => !PARTS.includes(name));
  if (unknown) fail(unknown);

  const list = (name: string): string[] | undefined => {
    const value = parts[name];
    if (value == null) return undefined;
    return (Array.isArray(value) ? value : String(value).split(',')).map((v) => String(v).trim().toUpperCase());
  };
  const integer = (value: unknown, name: string, min: number, max: number): number => {
    const n = Number(value);
    return Number.isInteger(n) && n >= min && n <= max && (n !== 0 || min === 0) ? n : fail(name);
  };
  // Repeats would multiply the work done for every day that is looked at.
  const unique = <T>(values: T[] | undefined) => values && [...new Set(values)];
  const integers = (name: string, min: number, max: number) => unique(list(name)?.map((v) => integer(v, name, min, max)));
  const weekday = (name: string) => {
    const day = DAYS.indexOf(name);
    return day < 0 ? fail(name) : day;
  };

  const freq = String(parts.FREQ).toUpperCase() as Rule['freq'];
  if (!FREQS.includes(freq)) fail(`FREQ=${freq}`);
  const odd = (UNITS[freq] ? ['BYSETPOS'] : ['BYHOUR', 'BYMINUTE', 'BYSECOND']).find((name) => parts[name] != null);
  if (odd) fail(`${odd} with FREQ=${freq}`);

  let until: number | undefined;
  if (parts.UNTIL != null) {
    const raw = parts.UNTIL as DateInput;
    // iCalendar writes dates as 19971224T000000Z.
    const text =
      typeof raw === 'string' ? raw.replace(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d))?/, (_, y, mo, d, h, mi, s) =>
        h ? `${y}-${mo}-${d}T${h}:${mi}:${s}` : `${y}-${mo}-${d}`) : raw;
    const parsed = parseDate(text, zone) ?? fail('UNTIL');
    until = +parsed.date + (parsed.dateOnly ? DAY_MS - 1 : 0);
  }

  return {
    freq,
    interval: integer(parts.INTERVAL ?? 1, 'INTERVAL', 1, 1e6),
    count: parts.COUNT == null ? undefined : integer(parts.COUNT, 'COUNT', 1, 1e6),
    until,
    byday: unique(list('BYDAY'))?.map((v) => {
      const match = /^([+-]?\d{1,2})?([A-Z]{2})$/.exec(v) ?? fail(`BYDAY=${v}`);
      return { nth: Number(match[1] ?? 0), day: weekday(match[2]) };
    }),
    bymonthday: integers('BYMONTHDAY', -31, 31),
    bymonth: integers('BYMONTH', 1, 12),
    bysetpos: integers('BYSETPOS', -366, 366),
    byhour: integers('BYHOUR', 0, 23),
    byminute: integers('BYMINUTE', 0, 59),
    bysecond: integers('BYSECOND', 0, 59),
    wkst: parts.WKST == null ? 1 : weekday(String(parts.WKST).toUpperCase()),
  };
}

/**
 * Start times (marker milliseconds) inside [from, to). With `strict`, `start` is the first
 * instance even when the rule does not generate it, as RFC 5545 defines DTSTART.
 */
export function expand(rule: Rule, start: Date, strict: boolean, from: number, to: number): number[] {
  const { freq, interval, count = Infinity, until = Infinity, bysetpos, wkst } = rule;
  let { byday, bymonthday, bymonth } = rule;
  const year = start.getUTCFullYear();
  const month = start.getUTCMonth();
  const time = +start - +startOfDay(start);

  // Parts the rule leaves out come from the start date.
  if (freq === 'WEEKLY') byday ??= [{ nth: 0, day: start.getUTCDay() }];
  if ((freq === 'MONTHLY' || freq === 'YEARLY') && !byday && !bymonthday) {
    bymonthday = [start.getUTCDate()];
    if (freq === 'YEARLY') bymonth ??= [month + 1];
  }

  const first = freq === 'WEEKLY' ? startOfWeek(start, wkst) : startOfDay(start);
  const size = freq === 'WEEKLY' ? 7 : 1;
  const period = (i: number): [Date, Date] => {
    const n = i * interval;
    if (freq === 'MONTHLY') return [marker(year, month + n), marker(year, month + n + 1)];
    if (freq === 'YEARLY') return [marker(year + n), marker(year + n + 1)];
    const begin = addDays(first, n * size);
    return [begin, addDays(begin, size)];
  };

  const matches = (date: Date): boolean => {
    const m = date.getUTCMonth();
    if (bymonth && !bymonth.includes(m + 1)) return false;
    const y = date.getUTCFullYear();
    if (bymonthday) {
      const day = date.getUTCDate();
      const length = marker(y, m + 1, 0).getUTCDate();
      if (!bymonthday.includes(day) && !bymonthday.includes(day - length - 1)) return false;
    }
    if (!byday) return true;
    return byday.some(({ nth, day }) => {
      if (date.getUTCDay() !== day) return false;
      if (!nth || freq === 'DAILY' || freq === 'WEEKLY') return true;
      // "2MO" counts inside the month, except in a yearly rule without BYMONTH.
      const monthly = freq === 'MONTHLY' || !!rule.bymonth;
      const begin = monthly ? marker(y, m) : marker(y);
      const end = monthly ? marker(y, m + 1) : marker(y + 1);
      return nth > 0
        ? Math.floor((+date - +begin) / (7 * DAY_MS)) + 1 === nth
        : -(Math.floor((+end - +date - DAY_MS) / (7 * DAY_MS)) + 1) === nth;
    });
  };

  const unit = UNITS[freq];
  if (unit) return subDaily(rule, start, strict, from, to, unit, matches);

  const result: number[] = [];
  let seen = 0;
  const add = (t: number) => {
    seen++;
    if (t >= from && t < to) result.push(t);
  };
  if (strict) add(+start);

  // COUNT is counted from the start; otherwise jump close to the requested window.
  let index = 0;
  if (count === Infinity && from > +start) {
    const at = new Date(from);
    const elapsed =
      freq === 'YEARLY'
        ? at.getUTCFullYear() - year
        : freq === 'MONTHLY'
          ? (at.getUTCFullYear() - year) * 12 + at.getUTCMonth() - month
          : (from - +first) / (size * DAY_MS);
    index = Math.max(0, Math.floor(elapsed / interval) - 1);
  }

  for (; seen < count; index++) {
    const [begin, end] = period(index);
    if (!(+begin < to && +begin <= until)) break; // also stops on out of range dates
    let found: number[] = [];
    for (let day = begin; day < end; day = addDays(day, 1)) if (matches(day)) found.push(+day + time);
    if (bysetpos) {
      const picked = new Set(bysetpos.map((p) => found[p > 0 ? p - 1 : found.length + p]));
      found = found.filter((t) => picked.has(t));
    }
    for (const t of found) {
      if (t < +start || (strict && t === +start)) continue;
      if (t > until || seen >= count) return result;
      if (result.length >= MAX_INSTANCES) return cut(freq, result);
      add(t);
    }
  }
  return result;
}

function cut(freq: string, result: number[]): number[] {
  console.warn(`Kairos: a ${freq} recurrence was cut to ${result.length} instances in this range`);
  return result;
}

/**
 * Hourly and faster rules. A BY part of a unit shorter than the frequency adds instances inside each
 * step; otherwise it filters them.
 * shortcut: steps are wall-clock, so a daylight saving change skips or repeats no extra instance.
 */
function subDaily(
  { freq, interval, count = Infinity, until = Infinity, byhour, byminute, bysecond }: Rule,
  start: Date,
  strict: boolean,
  from: number,
  to: number,
  unit: number,
  matches: (date: Date) => boolean,
): number[] {
  const first = +start;
  const base = Math.floor(first / unit) * unit;
  const step = unit * interval;
  const sorted = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);
  const minutes = freq === 'HOURLY' ? sorted(byminute ?? [start.getUTCMinutes()]) : [0];
  const seconds = freq === 'SECONDLY' ? [0] : sorted(bysecond ?? [start.getUTCSeconds()]);
  const offsets = minutes.flatMap((m) => seconds.map((s) => m * 60_000 + s * 1000 + (first % 1000)));
  const result: number[] = [];
  let seen = 0;
  if (strict) {
    seen++;
    if (first >= from && first < to) result.push(first);
  }
  let index = 0;
  if (count === Infinity && from > base) index = Math.max(0, Math.floor((from - base) / step) - 1);
  /** The first step at or after `time`. */
  const skip = (time: number) => Math.max(index + 1, Math.ceil((time - base) / step));
  for (let steps = 0; seen < count; steps++) {
    const time = base + index * step;
    if (!(time < to && time <= until)) return result;
    if (steps >= MAX_STEPS) break;
    const date = new Date(time);
    const midnight = +startOfDay(date);
    if (!matches(date)) index = skip(midnight + DAY_MS);
    else if (byhour && !byhour.includes(date.getUTCHours())) index = skip((Math.floor(time / 3_600_000) + 1) * 3_600_000);
    else if (freq !== 'HOURLY' && byminute && !byminute.includes(date.getUTCMinutes())) index = skip((Math.floor(time / 60_000) + 1) * 60_000);
    else {
      if (freq !== 'SECONDLY' || !bysecond || bysecond.includes(date.getUTCSeconds())) {
        for (const offset of offsets) {
          const t = time + offset;
          if (t < first || (strict && t === first)) continue;
          if (t > until || seen >= count) return result;
          seen++;
          if (t >= from && t < to) result.push(t);
        }
      }
      if (result.length >= MAX_INSTANCES) break;
      index++;
    }
  }
  return seen < count ? cut(freq, result) : result;
}
