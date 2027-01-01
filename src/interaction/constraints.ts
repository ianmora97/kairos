// Pure rules deciding whether an event or selection may occupy a range. Dates are wall-clock markers.
import { addDays, DAY_MS, overlaps, parseDuration, startOfDay, type Range } from '../date/date';
import type { BusinessHours, BusinessHoursInput, DurationInput } from '../types';

const WORK_WEEK: BusinessHours = { daysOfWeek: [1, 2, 3, 4, 5], startTime: '09:00', endTime: '17:00' };

export function timeOfDay(input: DurationInput): number {
  const { days, ms } = parseDuration(input);
  return days * DAY_MS + ms;
}

/** Business time inside (or touching) `range`, sorted, with adjacent intervals merged. */
export function businessIntervals(input: BusinessHoursInput | undefined, range: Range): Range[] {
  if (!input) return [];
  const rules = input === true ? [WORK_WEEK] : Array.isArray(input) ? input : [input];
  const found: Range[] = [];
  // Starts a day early for rules that run past midnight (endTime above 24:00).
  for (let day = addDays(startOfDay(range.start), -1); day < range.end; day = addDays(day, 1)) {
    for (const { daysOfWeek, startTime = '00:00', endTime = '24:00' } of rules) {
      if (daysOfWeek && !daysOfWeek.includes(day.getUTCDay())) continue;
      const start = new Date(+day + timeOfDay(startTime));
      const end = new Date(+day + timeOfDay(endTime));
      if (end > start && overlaps({ start, end }, range)) found.push({ start, end });
    }
  }
  const merged: Range[] = [];
  for (const next of found.sort((a, b) => +a.start - +b.start)) {
    const last = merged[merged.length - 1];
    if (last && next.start <= last.end) {
      if (next.end > last.end) last.end = next.end;
    } else merged.push(next);
  }
  return merged;
}

export interface Candidate extends Range {
  allDay: boolean;
  /** The resource being judged. */
  resourceId?: string;
}

export interface Other<T> extends Range {
  groupId: string;
  data: T;
}

export interface Rules<T> {
  validRange: Range;
  overlap?: boolean | ((other: T) => boolean);
  /** "businessHours", the groupId of events to stay inside, or business hours rules. */
  constraint?: string | BusinessHours | BusinessHours[] | { from: Date; to: Date };
  businessHours?: BusinessHoursInput;
  /** Every other event that can collide with or contain the candidate. */
  others: Other<T>[];
}

const contains = (outer: Range, inner: Range) => outer.start <= inner.start && outer.end >= inner.end;

export function isAllowed<T>(candidate: Candidate, rules: Rules<T>): boolean {
  if (!contains(rules.validRange, candidate)) return false;

  const { overlap = true, constraint } = rules;
  if (overlap !== true) {
    for (const other of rules.others) {
      if (overlaps(other, candidate) && (overlap === false || !overlap(other.data))) return false;
    }
  }

  if (constraint === undefined) return true;
  if (typeof constraint === 'string' && constraint !== 'businessHours') {
    return rules.others.some((other) => other.groupId === constraint && contains(other, candidate));
  }
  if (typeof constraint === 'object' && 'from' in constraint) return candidate.start >= constraint.from && candidate.end <= constraint.to;
  let hours = constraint === 'businessHours' ? rules.businessHours || true : constraint;
  // A rule naming resources is for those only; naming just resources, it holds at any time on them.
  if (typeof hours === 'object') {
    const all = [hours].flat();
    const named = (rule: BusinessHours) => rule.resourceIds ?? (rule.resourceId === undefined ? undefined : [rule.resourceId]);
    if (all.some(named)) {
      hours = all.filter((rule) => !named(rule) || named(rule)!.map(String).includes(candidate.resourceId!));
      if (!hours.length) return false;
    }
  }
  const intervals = businessIntervals(hours, candidate);
  if (!candidate.allDay) return intervals.some((i) => contains(i, candidate));
  // An all-day range only needs business time on each of its days.
  for (let day = candidate.start; day < candidate.end; day = addDays(day, 1)) {
    if (!intervals.some((i) => overlaps(i, { start: day, end: addDays(day, 1) }))) return false;
  }
  return true;
}
