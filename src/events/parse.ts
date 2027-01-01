import { addDuration, ceilDay, marker, parseDuration, startOfDay, type Duration } from '../date/date';
import { assertZone, parseDate } from '../date/zone';
import type { ColorProps, Constraint, EventAllow, EventDisplay, EventInput, EventOverride, RRuleObject } from '../types';
import { parseICS } from './ics';
import { instance, shiftZone, type Recurrence } from './recurrence';
import { parseRule } from './rrule';

export interface SourceDefaults extends ColorProps {
  id?: string;
  display?: EventDisplay;
  classNames: string[];
  defaultAllDay?: boolean;
  editable?: boolean;
  overlap?: boolean;
  constraint?: Constraint;
  startEditable?: boolean;
  durationEditable?: boolean;
  resourceEditable?: boolean;
  allow?: EventAllow;
}

/** A stored event definition. Dates are wall-clock markers. */
export interface EventDef extends ColorProps {
  uid: number;
  id: string;
  groupId: string;
  title: string;
  start: Date;
  end: Date | null;
  allDay: boolean;
  display?: EventDisplay;
  url: string;
  classNames: string[];
  resourceIds: string[];
  editable?: boolean;
  startEditable?: boolean;
  durationEditable?: boolean;
  resourceEditable?: boolean;
  overlap?: boolean;
  constraint?: Constraint;
  allow?: EventAllow;
  interactive?: boolean;
  extendedProps: Record<string, unknown>;
  source?: SourceDefaults;
  /** Set on a recurring definition. */
  recur?: Recurrence;
  /** Set on one occurrence of it, together with its original start. */
  series?: EventDef;
  recurrenceId?: number;
}

export interface ParseContext {
  zone: string;
  defaultAllDay?: boolean;
}

const KNOWN = new Set(
  ('id groupId title start end allDay display color backgroundColor borderColor textColor url classNames ' +
    'resourceId resourceIds editable startEditable durationEditable resourceEditable extendedProps ' +
    'overlap constraint duration timeZone rrule exdate overrides daysOfWeek startTime endTime startRecur endRecur ' +
    'recurrenceId contrastColor allow interactive exrule className').split(' '),
);
const SIMPLE = ['daysOfWeek', 'startTime', 'endTime', 'startRecur', 'endRecur'] as const;
/** Properties an override may replace. */
const OVERRIDABLE = [
  'title', 'display', 'url', 'color', 'backgroundColor', 'borderColor', 'textColor',
  'editable', 'startEditable', 'durationEditable', 'resourceEditable', 'overlap', 'constraint', 'allow', 'interactive',
] as const;

const extras = (input: object) => Object.fromEntries(Object.entries(input).filter(([key]) => !KNOWN.has(key)));

function zoneOf(timeZone: unknown, fallback: string): string {
  if (typeof timeZone !== 'string') return fallback;
  try {
    assertZone(timeZone);
    return timeZone;
  } catch {
    console.warn(`Kairos: unknown time zone "${timeZone}"`);
    return fallback;
  }
}

function resourcesOf({ resourceId, resourceIds }: { resourceId?: unknown; resourceIds?: unknown }): string[] {
  if (Array.isArray(resourceIds)) return resourceIds.map(String);
  return resourceId != null ? [String(resourceId)] : [];
}

let uid = 0;
export const nextUid = () => ++uid;

export function toClassNames(value: string | string[] | undefined | void): string[] {
  return (Array.isArray(value) ? value : (value ?? '').split(' ')).filter(Boolean);
}

/** Applies the all-day rounding rules and drops an end that is not after the start. */
export function normalizeDates(start: Date, end: Date | null, allDay: boolean): { start: Date; end: Date | null } {
  if (allDay) {
    start = startOfDay(start);
    end = end && ceilDay(end);
  }
  // Also an end out of range, which compares as neither.
  if (end && !(end > start)) {
    console.warn('Kairos: event end is not after its start; the end was ignored');
    end = null;
  }
  return { start, end };
}

/** An `rrule` string with its own DTSTART (and EXDATE, EXRULE) lines, read as a calendar file is. */
function fromLines(input: EventInput): EventInput {
  const text = input.rrule;
  if (typeof text !== 'string' || !/^[ \t]*DTSTART/im.test(text)) return input;
  const [read] = parseICS(`BEGIN:VCALENDAR\nBEGIN:VEVENT\n${text.trim()}\nEND:VEVENT\nEND:VCALENDAR`);
  if (!read) return input;
  return {
    ...input,
    rrule: read.rrule,
    start: input.start ?? read.start,
    timeZone: input.timeZone ?? (read.timeZone as string | undefined),
    exdate: input.exdate ?? read.exdate,
    exrule: input.exrule ?? read.exrule,
  };
}

export function parseEvent(input: EventInput, ctx: ParseContext, source?: SourceDefaults): EventDef | null {
  input = fromLines(input);
  const zone = zoneOf(input.timeZone, ctx.zone);
  const read = (value: unknown) => (value == null ? null : parseDate(value as string, zone));
  const simple = SIMPLE.some((key) => input[key] != null);
  let start, end;
  if (simple) {
    // Without startRecur the series has no beginning; any early date serves as its anchor.
    const day = startOfDay(read(input.startRecur)?.date ?? marker(1900));
    const at = (time: EventInput['startTime']) => addDuration(day, parseDuration(time ?? 0));
    const dateOnly = input.startTime == null && input.endTime == null;
    start = { date: at(input.startTime), dateOnly };
    end = input.endTime == null ? null : { date: at(input.endTime), dateOnly };
  } else {
    start = read(input.start ?? (input.rrule as RRuleObject | undefined)?.dtstart);
    end = read(input.end);
    if (input.end != null && !end) console.warn('Kairos: invalid event end was ignored', { id: input.id });
  }
  if (!start) {
    console.warn('Kairos: event without a valid start was skipped', { id: input.id });
    return null;
  }
  const allDay =
    input.allDay ?? source?.defaultAllDay ?? ctx.defaultAllDay ?? (start.dateOnly && (end?.dateOnly ?? true));
  const until = end?.date ?? (input.duration == null ? null : addDuration(start.date, parseDuration(input.duration)));
  const toCalendar = (date: Date) => (allDay || zone === ctx.zone ? date : shiftZone(date, zone, ctx.zone));

  const def: EventDef = {
    uid: nextUid(),
    id: input.id == null ? '' : String(input.id),
    groupId: input.groupId == null ? '' : String(input.groupId),
    title: input.title == null ? '' : String(input.title),
    ...normalizeDates(toCalendar(start.date), until && toCalendar(until), allDay),
    allDay,
    display: input.display,
    color: input.color,
    backgroundColor: input.backgroundColor,
    borderColor: input.borderColor,
    textColor: input.textColor ?? input.contrastColor,
    url: input.url ?? '',
    classNames: toClassNames(input.classNames ?? (input.className as string | string[] | undefined)),
    resourceIds: resourcesOf(input),
    editable: input.editable,
    startEditable: input.startEditable,
    durationEditable: input.durationEditable,
    resourceEditable: input.resourceEditable,
    overlap: input.overlap,
    constraint: input.constraint,
    // A feed cannot send functions; anything else is not one.
    allow: typeof input.allow === 'function' ? input.allow : undefined,
    interactive: input.interactive,
    extendedProps: { ...extras(input), ...input.extendedProps },
    source,
  };
  if (simple || input.rrule != null) {
    try {
      recur(def, input, allDay ? startOfDay(start.date) : start.date, zone, ctx.zone);
    } catch (error) {
      console.warn('Kairos: the recurrence was ignored', error);
      def.recur = undefined;
    }
  }
  return def;
}

function recur(def: EventDef, input: EventInput, start: Date, zone: string, calendarZone: string): void {
  let rule;
  if (input.rrule != null) rule = parseRule(input.rrule, zone);
  else {
    const days = input.daysOfWeek?.map((d) => ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][d]);
    rule = parseRule(days?.length ? { freq: 'WEEKLY', byday: days } : { freq: 'DAILY' }, zone);
    const last = input.endRecur == null ? null : parseDate(input.endRecur, zone);
    if (last) rule.until = +startOfDay(last.date) - 1; // endRecur is exclusive
  }
  if (def.allDay && ['HOURLY', 'MINUTELY', 'SECONDLY'].includes(rule.freq)) throw new Error('Kairos: an all-day event cannot repeat by the hour or faster');
  const timeOfStart = +start - +startOfDay(start);
  /** The original start an exdate or recurrenceId refers to; a plain date means that day's instance. */
  const keyOf = (value: unknown): number | null => {
    const parsed = value == null ? null : parseDate(value as string, zone);
    if (!parsed) return null;
    if (def.allDay) return +startOfDay(parsed.date);
    return +parsed.date + (parsed.dateOnly ? timeOfStart : 0);
  };
  const exdates = input.exdate == null ? [] : Array.isArray(input.exdate) ? input.exdate : [input.exdate];
  def.recur = {
    rule,
    zone,
    start,
    strict: input.rrule != null,
    exdate: new Set(exdates.map(keyOf).filter((k): k is number => k !== null)),
    overrides: new Map(),
    cache: new Map(),
    exrules: [input.exrule ?? []].flat().map((each) => {
      const from = typeof each === 'object' && each.dtstart != null ? parseDate(each.dtstart, zone) : null;
      // A date without a time leaves out the instance of that day.
      return { rule: parseRule(each, zone), start: from ? new Date(+from.date + (from.dateOnly && !def.allDay ? timeOfStart : 0)) : start };
    }),
    input: Object.fromEntries(
      (['rrule', 'exrule', 'timeZone', ...SIMPLE] as const).filter((k) => input[k] != null).map((k) => [k, input[k]]),
    ),
  };
  for (const override of input.overrides ?? []) {
    const key = keyOf(override.recurrenceId);
    if (key === null) console.warn('Kairos: an override without a valid recurrenceId was ignored', { id: input.id });
    else def.recur.overrides.set(key, overridden(instance(def, key, calendarZone), override, zone, calendarZone));
  }
}

function overridden(base: EventDef, input: EventOverride, seriesZone: string, calendarZone: string): EventDef {
  const def: EventDef = { ...base, extendedProps: { ...base.extendedProps, ...extras(input), ...(input.extendedProps as object) } };
  const target = def as unknown as Record<string, unknown>;
  for (const key of OVERRIDABLE) if (input[key] !== undefined) target[key] = input[key];
  if (input.contrastColor !== undefined) def.textColor = input.contrastColor as string;
  const classes = input.classNames ?? input.className;
  if (classes !== undefined) def.classNames = toClassNames(classes as string | string[]);
  if (input.resourceIds !== undefined || input.resourceId != null) def.resourceIds = resourcesOf(input);

  const zone = zoneOf(input.timeZone, seriesZone);
  const start = input.start == null ? null : parseDate(input.start, zone);
  const end = input.end == null ? null : parseDate(input.end, zone);
  const allDay = input.allDay ?? start?.dateOnly ?? base.allDay;
  const toCalendar = (date: Date) => (allDay ? date : shiftZone(date, zone, calendarZone));
  const from = start ? toCalendar(start.date) : base.start;
  let to = end ? toCalendar(end.date) : null;
  if (!to && input.duration != null) to = addDuration(from, parseDuration(input.duration));
  if (!to && base.end && allDay === base.allDay) to = new Date(+from + +base.end - +base.start);
  return Object.assign(def, normalizeDates(from, to, allDay), { allDay });
}

export function effectiveEnd(def: EventDef, timed: Duration, allDay: Duration): Date {
  return def.end ?? addDuration(def.start, def.allDay ? allDay : timed);
}
