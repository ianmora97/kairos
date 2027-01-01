// A view is a plain module: compute a range, title it, render it.
import { addDays, addMonths, startOfDay, startOfMonth, startOfWeek, startOfYear, addDuration, type Duration, type Range } from '../date/date';
import { formatRange, formatWith, type Formatting } from '../date/format';
import type { Occurrence } from '../events/store';
import type { EventApi } from '../events/api';
import type { EventDef } from '../events/parse';
import type { Strings } from '../i18n/locales';
import type { CustomViewRender, DateFormat, DateUnit, Dependency, Options, ViewApi } from '../types';
import { renderCustom } from './custom';
import { virtualColumns } from './columns';
import { renderDayGrid } from './daygrid';
import { renderList } from './list';
import { renderMultiMonth } from './multimonth';
import type { Surface } from './surface';
import { renderTimeGrid } from './timegrid';
import { renderTimeline } from './timeline';
import type { Resource } from '../resources/tree';
import type { ResourceApi } from '../resources/store';

export interface ViewConfig {
  family: ViewFamily;
  duration: Duration;
  dayCount?: number;
  /** Where a custom view starts: `{days: 7}` is not aligned to weeks, `{weeks: 1}` is. */
  unit?: DateUnit;
}

export interface RangeSettings {
  firstDay: number;
  hidden: Set<number>; // weekdays, never all seven
  fixedWeekCount: boolean;
  /** Where the view starts, when its own length does not say. */
  align?: DateUnit;
}

export interface ViewRange {
  current: Range; // what the view is about (the month, the week)
  active: Range; // what it shows
}

export interface RenderContext {
  root: HTMLElement; // calendar element, for popovers
  container: HTMLElement; // empty element to render into
  options: Options; // with per-view overrides applied
  config: ViewConfig;
  range: ViewRange;
  view: ViewApi;
  locale: string;
  strings: Strings;
  fmt: (format: DateFormat, date: Date, end?: Date) => string;
  /** The week number of these days, as `weekNumberFormat` writes it. */
  weekText: (days: Date[]) => string;
  /** `nextDayThreshold` in milliseconds. */
  nextDay: number;
  /** Date headers of day grids and lists stick while the page scrolls. */
  stickyHead: boolean;
  hidden: Set<number>;
  today: Date;
  validRange: Range;
  occurrences: Occurrence[];
  /** Definitions shown inversely, including those with no occurrence in range. */
  inverse: EventDef[];
  compare: (a: Occurrence, b: Occurrence) => number;
  api: (def: EventDef) => EventApi;
  /** Returns what the host's callback option returned. */
  emit: (name: string, arg: unknown) => unknown;
  /** Follows eventClick: opens the event dialog unless `jsEvent` was default-prevented. */
  openDialog: (def: EventDef, el: HTMLElement, jsEvent: Event) => void;
  toInstant: (marker: Date) => Date;
  now: () => Date;
  /** Rendering for paper: everything, without scrolling or virtualization. */
  print: boolean;
  /** The resource columns to render, when there are too many for all of them. */
  columns?: { first: number; last: number; pad: number; width: number; total: number };
  /** A view drew new cells on its own, outside a full render. */
  drawn: () => void;
  /** Survives re-renders, for the scroll position and the dragged width of the resource area. */
  memory: {
    key?: string;
    top?: number;
    left?: number;
    area?: number;
    /** Dragged widths of the resource area's columns. */
    columns?: number[];
    /** Measured heights of the lane top and bottom content, by resource. */
    extras?: Map<string, [number, number]>;
    /** The tallest event element seen, for "as many as fit". */
    eventHeight?: number;
  };
  resources: Resource[];
  resourceApi: (resource: Resource) => ResourceApi;
  resourceById: (id?: string) => Resource | undefined;
  /** The number of the week made of these days. */
  weekOf: (days: Date[]) => number;
  colors: (def: EventDef, resourceId?: string) => { backgroundColor?: string; borderColor?: string; textColor?: string };
  /** Collapse state of a resource or group row. */
  expanded: (key: string) => boolean;
  toggle: (key: string) => void;
  rerender: () => void;
  /** Follows a nav link to a day or a week, or goes to a named view. */
  navigate: (type: string, date: Date, jsEvent: MouseEvent) => void;
  dependencies: Dependency[];
  removeDependency: (id: string) => void;
  /** Every event definition, for links whose end is outside the range. */
  defs: EventDef[];
  durations: { timed: Duration; allDay: Duration };
}

export interface ViewFamily {
  range(date: Date, config: ViewConfig, settings: RangeSettings): ViewRange;
  title(range: ViewRange, config: ViewConfig, formatting: Formatting, titleFormat?: DateFormat): string;
  render(context: RenderContext): Surface;
  /** The view scrolls its own body, so it gets a bounded height by default. */
  scrolls?: boolean;
  /** One month of this view gets a calendar-like aspect ratio. */
  monthRatio?: boolean;
  list?: boolean; // for the toolbar button label
  /** Events are placed by their resources. */
  resources?: boolean;
  timeGrid?: boolean;
  /** Drawn by the host; its button is named after the view. */
  custom?: boolean;
}

/** The unit a duration is counted in, which is also where its views start. */
export function unitOf({ years, months, days, ms }: Duration): DateUnit {
  if (years) return 'year';
  if (months) return 'month';
  return days && days % 7 === 0 && !ms ? 'week' : 'day';
}

function visibleDays(start: Date, count: number, hidden: Set<number>, step: 1 | -1): Date[] {
  const days: Date[] = [];
  for (let day = start; days.length < count; day = addDays(day, step)) {
    if (!hidden.has(day.getUTCDay())) days.push(day);
  }
  return days;
}

const dayGrid: ViewFamily = {
  range(date, { duration, dayCount, unit }, { firstDay, hidden, fixedWeekCount, align }) {
    const startOf = (unit: DateUnit) =>
      unit === 'year' ? startOfYear(date) : unit === 'month' ? startOfMonth(date) : unit === 'week' ? startOfWeek(date, firstDay) : startOfDay(date);
    if (dayCount) {
      const days = visibleDays(startOf(align ?? 'day'), dayCount, hidden, 1);
      const range = { start: days[0], end: addDays(days[days.length - 1], 1) };
      return { current: range, active: range };
    }
    const months = duration.years * 12 + duration.months;
    const start = startOf(align ?? unit ?? unitOf(duration));
    const current = { start, end: addDuration(start, duration) };

    let from = current.start;
    let to = current.end;
    if (months) {
      from = startOfWeek(from, firstDay);
      to = addDays(startOfWeek(addDays(to, -1), firstDay), 7);
      if (fixedWeekCount && months === 1) to = addDays(from, 42);
    }
    // Trim hidden days from both ends.
    while (from < to && hidden.has(from.getUTCDay())) from = addDays(from, 1);
    while (to > from && hidden.has(addDays(to, -1).getUTCDay())) to = addDays(to, -1);
    return { current, active: { start: from, end: to } };
  },

  title({ current }, { duration, dayCount }, formatting, titleFormat) {
    const { locale } = formatting;
    const first = current.start;
    const last = addDays(current.end, -1);
    const oneDay = +first === +last;
    let options: DateFormat = { year: 'numeric', month: oneDay ? 'long' : 'short', day: 'numeric' };
    const wholeYears = !dayCount && duration.years > 0 && !duration.months && !duration.days;
    const wholeMonths = !dayCount && !duration.years && duration.months > 0 && !duration.days;
    if (wholeYears) options = { year: 'numeric' };
    else if (wholeMonths) options = { year: 'numeric', month: 'long' };
    // A week is named by its month or months: "Dec 2026 – Jan 2027".
    const week = !dayCount && !duration.years && !duration.months && duration.days === 7;
    if (week && !titleFormat) {
      const month: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short' };
      return first.getUTCMonth() === last.getUTCMonth() ? formatWith(month, formatting, first) : formatRange(first, last, locale, month);
    }
    options = titleFormat ?? options;
    // A function always gets both ends.
    if (typeof options === 'function') return formatWith(options, formatting, first, oneDay ? undefined : last);
    if (oneDay || (wholeYears && duration.years === 1) || (wholeMonths && duration.months === 1)) {
      return formatWith(options, formatting, first);
    }
    return formatWith(options, formatting, first, last);
  },

  render: renderDayGrid,
  monthRatio: true,
};

const timeGrid: ViewFamily = { ...dayGrid, render: renderTimeGrid, scrolls: true, timeGrid: true };

// Lists and multi-month views show exactly their own period, without the padding weeks of a month grid.
const list: ViewFamily = {
  range(date, config, settings) {
    const { current } = dayGrid.range(date, config, settings);
    return { current, active: current };
  },
  title: dayGrid.title,
  render: renderList,
  list: true,
};
const multiMonth: ViewFamily = { range: list.range, title: dayGrid.title, render: renderMultiMonth };

const timeline: ViewFamily = { range: list.range, title: dayGrid.title, render: renderTimeline, scrolls: true };
const resourceTimeline: ViewFamily = { ...timeline, resources: true };
const resourceTimeGrid: ViewFamily = { ...timeGrid, render: virtualColumns(renderTimeGrid, 72, true), resources: true };
const resourceDayGrid: ViewFamily = { ...dayGrid, render: virtualColumns(renderDayGrid, 56, false), resources: true, monthRatio: false };

/** A view drawn by the host, over exactly its own period. */
export const customFamily = (draw: CustomViewRender): ViewFamily => ({
  range: list.range,
  title: dayGrid.title,
  render: (ctx) => renderCustom(ctx, draw),
  custom: true,
});

const preset = (duration: Partial<Duration>, family = dayGrid): ViewConfig => ({
  family,
  duration: { years: 0, months: 0, days: 0, ms: 0, ...duration },
});

export const VIEWS: Record<string, ViewConfig> = {
  dayGrid: preset({ days: 1 }),
  dayGridDay: preset({ days: 1 }),
  dayGridWeek: preset({ days: 7 }),
  dayGridMonth: preset({ months: 1 }),
  dayGridYear: preset({ years: 1 }),
  timeGrid: preset({ days: 1 }, timeGrid),
  timeGridDay: preset({ days: 1 }, timeGrid),
  timeGridWeek: preset({ days: 7 }, timeGrid),
  list: preset({ days: 1 }, list),
  listDay: preset({ days: 1 }, list),
  listWeek: preset({ days: 7 }, list),
  listMonth: preset({ months: 1 }, list),
  listYear: preset({ years: 1 }, list),
  multiMonth: preset({ months: 1 }, multiMonth),
  multiMonthYear: preset({ years: 1 }, multiMonth),
  timeline: preset({ days: 1 }, timeline),
  timelineDay: preset({ days: 1 }, timeline),
  timelineWeek: preset({ days: 7 }, timeline),
  timelineMonth: preset({ months: 1 }, timeline),
  timelineYear: preset({ years: 1 }, timeline),
  resourceTimeline: preset({ days: 1 }, resourceTimeline),
  resourceTimelineDay: preset({ days: 1 }, resourceTimeline),
  resourceTimelineWeek: preset({ days: 7 }, resourceTimeline),
  resourceTimelineMonth: preset({ months: 1 }, resourceTimeline),
  resourceTimelineYear: preset({ years: 1 }, resourceTimeline),
  resourceTimeGrid: preset({ days: 1 }, resourceTimeGrid),
  resourceTimeGridDay: preset({ days: 1 }, resourceTimeGrid),
  resourceTimeGridWeek: preset({ days: 7 }, resourceTimeGrid),
  resourceDayGrid: preset({ days: 1 }, resourceDayGrid),
  resourceDayGridDay: preset({ days: 1 }, resourceDayGrid),
  resourceDayGridWeek: preset({ days: 7 }, resourceDayGrid),
  resourceDayGridMonth: preset({ months: 1 }, resourceDayGrid),
};

/** Start date of the previous (-1) or next (+1) page. */
export function shiftDate(range: ViewRange, config: ViewConfig, hidden: Set<number>, sign: 1 | -1): Date {
  const { start, end } = range.current;
  if (config.dayCount) {
    return sign > 0 ? end : visibleDays(addDays(start, -1), config.dayCount, hidden, -1).pop()!;
  }
  const { years, months } = config.duration;
  if (years || months) return addMonths(start, sign * (years * 12 + months));
  return addDuration(start, config.duration, sign);
}
