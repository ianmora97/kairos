// Pure math of moving, resizing and selecting, from the slot grabbed to the slot under the pointer.
import { addDays, addDuration, DAY_MS, startOfDay, type Duration } from '../date/date';
import { effectiveEnd, type EventDef } from '../events/parse';
import type { Resource } from '../resources/tree';
import type { Options } from '../types';
import type { Span } from '../views/surface';

/** The event's own flags win, then its resource's, its source's and the options. */
export function editability(def: EventDef, options: Options, resource?: Resource): { start: boolean; duration: boolean; resource: boolean } {
  const own = (key: 'startEditable' | 'durationEditable' | 'resourceEditable', ofResource?: boolean) =>
    def[key] ?? def.editable ?? ofResource ?? def.source?.[key] ?? def.source?.editable;
  return {
    start: own('startEditable', resource?.eventStartEditable ?? resource?.eventEditable) ?? options.eventStartEditable ?? options.editable ?? false,
    duration: own('durationEditable', resource?.eventDurationEditable ?? resource?.eventEditable) ?? options.eventDurationEditable ?? options.editable ?? false,
    resource: own('resourceEditable') ?? options.eventResourceEditable ?? options.editable ?? false,
  };
}

export interface Dates {
  start: Date;
  end: Date | null;
  allDay: boolean;
}

/** All-day events only move by whole days, also when the axis is made of times. */
function deltaOf(def: EventDef, from: Span, to: Span): number {
  return def.allDay ? +startOfDay(to.start) - +startOfDay(from.start) : +to.start - +from.start;
}

/** Puts the event on `to` instead of `from`, keeping its other resources. */
export function swapResource(ids: string[], from: string, to: string): string[] {
  return ids.includes(from) ? [...new Set(ids.map((id) => (id === from ? to : id)))] : [to];
}

export function moveDates(def: EventDef, from: Span, to: Span, maintainDuration?: boolean): Dates {
  // Between the all-day row and timed slots the event takes the target time and the default duration,
  // unless its length is maintained: then in whole days, rounded down, on the all-day side.
  if (from.allDay !== to.allDay) {
    const length = maintainDuration && def.end ? +def.end - +def.start : 0;
    const whole = to.allDay ? Math.floor(length / DAY_MS) * DAY_MS : length;
    return { start: to.start, end: whole ? new Date(+to.start + whole) : null, allDay: to.allDay };
  }
  const delta = deltaOf(def, from, to);
  const shift = (date: Date) => new Date(date.getTime() + delta);
  return { start: shift(def.start), end: def.end && shift(def.end), allDay: def.allDay };
}

export function resizeDates(
  def: EventDef,
  edge: 'start' | 'end',
  from: Span,
  to: Span,
  snap: number,
  durations: { timed: Duration; allDay: Duration },
): Dates {
  let start = def.start;
  let end = effectiveEnd(def, durations.timed, durations.allDay);
  const delta = from.allDay === to.allDay ? deltaOf(def, from, to) : 0;
  const least = def.allDay ? DAY_MS : snap || 1_800_000;
  if (edge === 'start') {
    start = new Date(Math.min(start.getTime() + delta, end.getTime() - least));
  } else {
    end = new Date(Math.max(end.getTime() + delta, start.getTime() + least));
  }
  return { start, end: delta ? end : def.end, allDay: def.allDay };
}

export function selectionSpan(from: Span, to: Span): Span {
  return {
    start: from.start < to.start ? from.start : to.start,
    end: from.end > to.end ? from.end : to.end,
    allDay: from.allDay,
    resourceId: from.resourceId,
  };
}

/** The range a dates object occupies, filling in a missing end. */
export function spanOf(dates: Dates, durations: { timed: Duration; allDay: Duration }): Span {
  const end = dates.end ?? addDuration(dates.start, dates.allDay ? durations.allDay : durations.timed);
  return dates.allDay
    ? { start: startOfDay(dates.start), end: end > dates.start ? end : addDays(dates.start, 1), allDay: true }
    : { start: dates.start, end, allDay: false };
}

export function toDuration(ms: number): Duration {
  const days = Math.trunc(ms / DAY_MS);
  return { years: 0, months: 0, days, ms: ms - days * DAY_MS };
}

/**
 * The same change for the other events sharing a groupId, so they move and resize together.
 * Recurring events are left out: their occurrences are always changed one by one.
 */
export function linkedDates(
  def: EventDef,
  next: Dates,
  defs: EventDef[],
  durations: { timed: Duration; allDay: Duration },
): [EventDef, Dates][] {
  if (!def.groupId || def.series || def.recur) return [];
  const endOf = (d: EventDef) => +effectiveEnd(d, durations.timed, durations.allDay);
  const startDelta = +next.start - +def.start;
  const endDelta = +spanOf(next, durations).end - endOf(def);
  return defs
    .filter((d) => d.uid !== def.uid && d.groupId === def.groupId && !d.recur)
    .map((other) => {
      const allDay = next.allDay === def.allDay ? other.allDay : next.allDay;
      let start = new Date(+other.start + startDelta);
      if (allDay) start = startOfDay(start);
      let end: Date | null = null;
      // A plain move of an event without an end keeps it that way.
      if (allDay === other.allDay && (other.end || startDelta !== endDelta)) end = new Date(endOf(other) + endDelta);
      return [other, { start, end: end && end > start ? end : null, allDay }];
    });
}
