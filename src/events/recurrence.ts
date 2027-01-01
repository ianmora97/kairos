// Turns a recurring definition into per-occurrence definitions for a range.
import { DAY_MS, type Range } from '../date/date';
import { fromInstant, toInstant } from '../date/zone';
import type { EventDef } from './parse';
import { expand, type Rule } from './rrule';

export interface Recurrence {
  rule: Rule;
  zone: string; // the wall clock that stays fixed across daylight saving changes
  start: Date; // DTSTART in `zone`
  strict: boolean; // DTSTART is an instance even if the rule does not match it
  /** Keys are original start times in `zone`. */
  exdate: Set<number>;
  exrules: { rule: Rule; start: Date }[];
  overrides: Map<number, EventDef>;
  cache: Map<number, EventDef>; // keeps one object per occurrence between renders
  input: Record<string, unknown>; // for toPlainObject
}

/** Properties that a change to the whole series also applies to its overrides. */
const SHARED = [
  'id', 'groupId', 'title', 'display', 'url', 'classNames', 'color', 'backgroundColor', 'borderColor', 'textColor',
  'editable', 'startEditable', 'durationEditable', 'resourceEditable', 'overlap', 'constraint', 'allow', 'interactive', 'extendedProps', 'resourceIds',
] as const;

export function shiftZone(date: Date, from: string, to: string): Date {
  return fromInstant(toInstant(date, from), to);
}

/** The occurrence that originally starts at `key`, ignoring overrides. */
export function instance(series: EventDef, key: number, zone: string): EventDef {
  const recur = series.recur!;
  let def = recur.cache.get(key);
  if (!def) {
    const length = series.end ? +series.end - +series.start : 0;
    const at = (time: number) => (series.allDay ? new Date(time) : shiftZone(new Date(time), recur.zone, zone));
    const start = at(key);
    let end = length ? at(key + length) : null;
    if (end && end <= start) end = new Date(+start + length);
    def = { ...series, recur: undefined, series, recurrenceId: key, start, end };
    recur.cache.set(key, def);
  }
  return def;
}

/** Definitions that may occur in `range`; the caller checks the overlap. */
export function expandSeries(series: EventDef, range: Range, zone: string, length: number): EventDef[] {
  const { rule, start, strict, exdate, overrides } = series.recur!;
  // Two days of margin cover any difference between the two zones. Sub-daily rules are capped, so
  // their window is converted exactly, with an hour of slack for daylight saving.
  const fine = ['HOURLY', 'MINUTELY', 'SECONDLY'].includes(series.recur!.rule.freq);
  const window = fine
    ? ([+shiftZone(range.start, zone, series.recur!.zone) - length - 3_600_000, +shiftZone(range.end, zone, series.recur!.zone) + 3_600_000] as const)
    : ([+range.start - length - 2 * DAY_MS, +range.end + 2 * DAY_MS] as const);
  const keys = expand(rule, start, strict, ...window);
  const excluded = new Set(series.recur!.exrules.flatMap((x) => expand(x.rule, x.start, false, ...window)));
  const result = keys.filter((k) => !exdate.has(k) && !excluded.has(k) && !overrides.has(k)).map((k) => instance(series, k, zone));
  // An override may have been moved into the range from anywhere.
  for (const [key, def] of overrides) if (!exdate.has(key)) result.push(def);
  return result;
}

/** A fresh recurrence after the series itself changed; `before` is its previous state. */
export function rebase(before: EventDef, def: EventDef, zone: string): Recurrence {
  const old = def.recur!;
  const start =
    def.start === before.start ? old.start : def.allDay ? def.start : shiftZone(def.start, zone, old.zone);
  const delta = +start - +old.start;
  const changed = Object.fromEntries(SHARED.filter((k) => def[k] !== before[k]).map((k) => [k, def[k]]));
  return {
    ...old,
    start,
    cache: new Map(),
    exdate: new Set([...old.exdate].map((t) => t + delta)),
    exrules: old.exrules.map((x) => ({ rule: x.rule, start: new Date(+x.start + delta) })),
    overrides: new Map([...old.overrides].map(([k, o]) => [k + delta, { ...o, ...changed, recurrenceId: k + delta }])),
  };
}
