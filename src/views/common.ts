// Pieces shared by the grid views: event elements, the day header and a row of day cells.
import { addDays, DAY_MS, overlaps, startOfDay, type Range } from '../date/date';
import { compactTime, format } from '../date/format';
import { editability } from '../interaction/actions';
import { businessIntervals } from '../interaction/constraints';
import { toClassNames } from '../events/parse';
import { addClasses, classes, hook, unmount } from '../render/hooks';
import type { Occurrence } from '../events/store';
import { assignLanes, daySpan, limitRows, sliceRow, type Segment } from '../layout/segments';
import { el, safeUrl, setContent } from '../render/dom';
import { openPopover } from '../render/popover';
import type { Content, DayCellArg, EventArg, EventDisplay } from '../types';
import type { RenderContext } from './registry';
import { inside, targetsOf, type Hit, type Span } from './surface';
import { decorate, resourceLabel } from './resource-area';
import type { Resource } from '../resources/tree';

export interface Item {
  occurrence: Occurrence;
  span: Range; // whole days
  display: EventDisplay;
  /** The resource row or column this copy of the event is drawn in. */
  resourceId?: string;
}

let eventIds = 0;

/** The occurrence behind each interactive event element. */
export const eventMeta = new WeakMap<Element, Occurrence>();

export function intersect(a: Range, b: Range): Range {
  return { start: a.start > b.start ? a.start : b.start, end: a.end < b.end ? a.end : b.end };
}

export const displayOf = (ctx: RenderContext, o: Occurrence): EventDisplay =>
  o.def.display ?? o.def.source?.display ?? ctx.options.eventDisplay ?? 'auto';

/** The days an occurrence is drawn on where days are whole. */
export function wholeDays(ctx: RenderContext, { def, start, end }: Occurrence): Range {
  return daySpan(start, end, def.allDay ? 0 : ctx.nextDay);
}

/** Ordered foreground and background items, cut to the days that may show events. */
export function collectItems(ctx: RenderContext, drawable: Range) {
  const items: Item[] = [];
  const backgrounds: Item[] = [];
  for (const occurrence of [...ctx.occurrences].sort(ctx.compare)) {
    const display = displayOf(ctx, occurrence);
    if (display === 'none' || display === 'inverse-background') continue;
    const span = intersect(wholeDays(ctx, occurrence), drawable);
    if (span.start >= span.end) continue;
    (display === 'background' ? backgrounds : items).push({ occurrence, span, display });
  }
  return { items, backgrounds };
}

/** Inverse background events, grouped by groupId, with the occurrences of each group. */
export function inverseGroups(ctx: RenderContext) {
  const groups = new Map<string, typeof ctx.inverse>();
  for (const def of ctx.inverse) {
    const key = def.groupId ? `group:${def.groupId}` : `uid:${def.uid}`;
    groups.set(key, [...(groups.get(key) ?? []), def]);
  }
  return [...groups.values()].map((defs) => ({
    def: defs[0],
    covered: ctx.occurrences.filter((o) => defs.includes(o.def.series ?? o.def)),
  }));
}

export type EventKind = 'segment' | 'timed' | 'bar' | 'background' | 'list';

export function createEvents(ctx: RenderContext) {
  const { options, locale, view } = ctx;
  const drawn = new Set<HTMLElement>();

  function element(
    item: Item,
    isStart: boolean,
    isEnd: boolean,
    kind: EventKind,
    mirror = false,
    listTime?: string, // list views word the time per day
  ): HTMLElement {
    const { def, start, end } = item.occurrence;
    const event = ctx.api(def);
    const background = kind === 'background';
    const timed = kind === 'timed';
    const list = kind === 'list';
    const bar = kind === 'bar';
    const timeOptions = options.eventTimeFormat ?? { hour: 'numeric', minute: '2-digit' };
    const showTime = !background && !def.allDay && (timed || isStart) && (options.displayEventTime ?? true);
    let timeText = showTime && !list ? ctx.fmt(timeOptions, start) : (listTime ?? '');
    if (timeText && !list && (options.displayEventEnd ?? (timed || (kind === 'segment' && ctx.config.duration.days === 1 && !ctx.config.dayCount)))) timeText += ` - ${ctx.fmt(timeOptions, end)}`;
    const rule = ctx.resourceById(item.resourceId ?? def.resourceIds[0]);
    const arg: EventArg = {
      event, view, timeText, isStart, isEnd, isMirror: mirror,
      isPast: end <= ctx.now(), isFuture: start > ctx.now(), isToday: start < addDays(ctx.today, 1) && end > ctx.today,
      resource: item.resourceId !== undefined && rule ? ctx.resourceApi(rule) : undefined,
    };
    // The time grid's axis already says morning or afternoon, and its columns are narrow.
    let shownTime = timeText;
    if (timed && timeText && !options.eventTimeFormat) {
      // Only the default format loses its AM and PM; a format of the host's is kept.
      const short = (date: Date) => compactTime(date, locale, timeOptions as Intl.DateTimeFormatOptions);
      shownTime = (options.displayEventEnd ?? true) ? `${short(start)} \u2013 ${short(end)}` : short(start);
    }

    const multiDay = item.span.end.getTime() - item.span.start.getTime() > DAY_MS;
    const block = !list && (timed || (bar && item.display !== 'list-item') || item.display === 'block' || (item.display === 'auto' && (def.allDay || multiDay)));
    const can = background || mirror || list ? { start: false, duration: false, resource: false } : editability(def, options, rule);
    const url = background || mirror ? null : safeUrl(def.url);
    const interactive = !!url || (options.eventInteractive ?? def.interactive ?? true);
    const names = [
      'kairos-event',
      background ? 'kairos-bg-event' : list ? 'kairos-list-event' : block ? 'kairos-block-event' : 'kairos-dot-event',
      timed && 'kairos-timed-event',
      bar && 'kairos-bar-event',
      isStart ? 'kairos-event-start' : 'kairos-event-continued',
      isEnd ? 'kairos-event-end' : 'kairos-event-continues',
      mirror && 'kairos-event-mirror',
      (can.start || (can.resource && item.resourceId !== undefined)) && 'kairos-event-draggable',
      ...(def.source?.classNames ?? []),
      ...def.classNames,
      ...toClassNames(rule?.eventClass),
    ]
      .filter(Boolean)
      .join(' ');

    const lastDay = addDays(daySpan(start, end).end, -1);
    const dateLabel = format(start, locale, { dateStyle: 'long' });
    const label = [
      timeText,
      def.title,
      +daySpan(start, end).start === +lastDay ? dateLabel : `${dateLabel} - ${format(lastDay, locale, { dateStyle: 'long' })}`,
    ]
      .filter(Boolean)
      .join(', ');

    const linkable = bar && !mirror && !!options.dependencyCreation && !!def.id;
    const node: HTMLElement =
      background || mirror
        ? // A titled background is content; an untitled one is only shading.
          el('div', { class: names, 'aria-hidden': mirror || !def.title || item.display === 'inverse-background' ? 'true' : null })
        : url
          ? el('a', { class: names, href: url, draggable: 'false', 'aria-label': label })
          : interactive
            ? el('div', { class: names, role: 'button', tabindex: 0, 'aria-label': label })
            : el('div', { class: names });

    const own = ctx.colors(def, item.resourceId);
    const colors = { bg: own.backgroundColor, border: own.borderColor, text: own.textColor };
    for (const [name, value] of Object.entries(colors)) {
      if (value) node.style.setProperty(`--kairos-event-${name}`, value);
    }

    const content = (background ? options.backgroundEventContent?.(arg) : undefined) ?? options.eventContent?.(arg);
    setContent(node, content, () => [
      ...(!background && !block && !list ? [el('span', { class: 'kairos-event-dot', 'aria-hidden': 'true' })] : []),
      ...(timeText || list ? [el('span', { class: 'kairos-event-time' }, shownTime)] : []),
      ...(list ? [el('span', { class: 'kairos-event-dot', 'aria-hidden': 'true' })] : []),
      // An inverse background shades the days the event does not cover, so its title does not belong there.
      el('span', { class: 'kairos-event-title' }, item.display === 'inverse-background' ? '' : def.title),
    ]);

    const parts = ['event', ...(background ? ['backgroundEvent'] : !block ? ['listItemEvent'] : ['blockEvent', timed ? 'columnEvent' : 'rowEvent'])];
    /** Classes and content of the pieces inside; `mount` runs the lifecycle hooks too. */
    const dress = (mount: boolean) => {
      hook(options, parts, node, arg, undefined, mount);
      addClasses(node.querySelector('.kairos-event-title'), classes(options, parts, 'Title', arg));
      addClasses(node.querySelector('.kairos-event-time'), classes(options, parts, 'Time', arg));
      for (const [side, edge] of [['Before', 'start'], ['After', 'end']] as const) {
        const wanted = classes(options, parts, side, arg);
        const own: Content = parts.includes('rowEvent') ? options[`rowEvent${side}Content`]?.(arg) : undefined;
        const filled = own !== undefined && own !== null;
        if (!wanted.length && !filled) continue;
        let piece = node.querySelector<HTMLElement>(filled ? `.kairos-event-${edge}-piece` : `.kairos-resizer-${edge}`);
        if (!piece) {
          piece = el('span', { class: `kairos-event-${edge}-piece`, 'aria-hidden': 'true' });
          node[side === 'Before' ? 'prepend' : 'append'](piece);
          if (filled) setContent(piece, own, () => '');
        }
        addClasses(piece, wanted);
      }
    };
    if (mirror) {
      dress(false);
      return node;
    }
    if (item.resourceId !== undefined) node.dataset.kairosResource = item.resourceId;
    if (!background) {
      eventMeta.set(node, item.occurrence);
      // Identity across renders, to restore focus.
      node.dataset.kairosKey = `e:${def.uid}:${def.recurrenceId ?? ''}:${item.resourceId ?? ''}`;
      const keys = [(can.start || (can.resource && item.resourceId !== undefined)) && 'm', can.duration && 'r', linkable && 'l'].filter(Boolean).join(' ');
      if (keys && interactive) node.setAttribute('aria-keyshortcuts', keys);
      if (linkable) {
        node.classList.add('kairos-linkable');
        for (const edge of ['start', 'end']) {
          node.append(el('span', { class: `kairos-link-handle kairos-link-handle-${edge}`, 'data-kairos-link': edge, 'aria-hidden': 'true' }));
        }
      }
      if (can.duration && block) {
        for (const [edge, show] of [['start', isStart], ['end', isEnd]] as const) {
          if (show && (edge === 'end' || options.eventResizableFromStart !== false)) node.append(el('span', { class: `kairos-resizer kairos-resizer-${edge}`, 'data-kairos-resize': edge, 'aria-hidden': 'true' }));
        }
      }
      const emit = (name: string) => (jsEvent: Event) => ctx.emit(name, { event, el: node, jsEvent, view });
      // A read-only event starts no gesture, so a long press on it still ends in a click.
      let touched: number | undefined;
      node.addEventListener('pointerdown', (e) => (touched = e.pointerType === 'touch' ? e.timeStamp : undefined));
      node.addEventListener('click', (jsEvent) => {
        emit('eventClick')(jsEvent);
        const held = jsEvent.detail > 0 && jsEvent.timeStamp - (touched ?? Infinity) >= (options.eventLongPressDelay ?? options.longPressDelay ?? 500);
        if (!held && interactive) ctx.openDialog(def, node, jsEvent);
      });
      node.addEventListener('mouseenter', emit('eventMouseEnter'));
      node.addEventListener('mouseleave', emit('eventMouseLeave'));
      if (!url && interactive) {
        node.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          node.click();
        });
      }
    }
    dress(true);
    drawn.add(node);
    return node;
  }

  /** For virtualized views: one event element leaves the page. */
  function release(node: HTMLElement): void {
    unmount(node);
    drawn.delete(node);
  }

  return { element, release, unmount: () => drawn.forEach(release) };
}

export type Events = ReturnType<typeof createEvents>;

/** "+N more" links and the popover they open; one popover per view. */
export function createMore(ctx: RenderContext) {
  let close: (() => void) | null = null;
  function link(spec: {
    date: Date; // wall clock; its day titles the popover
    num: number;
    text: string;
    key: string;
    all: () => Occurrence[];
    /** Those not shown. */
    hidden: () => Occurrence[];
    /** Segments are cut to the link's day. */
    clip?: boolean;
    anchor?: HTMLElement;
    items: () => HTMLElement[];
    resource?: Resource | null;
    /** A link beside time grid columns rather than under a row. */
    column?: boolean;
  }): HTMLButtonElement {
    const { date, num, text, anchor } = spec;
    const { view } = ctx;
    const resource = spec.resource ? ctx.resourceApi(spec.resource) : undefined;
    const long = ctx.options.moreLinkHint?.replace('$0', String(num)) ?? ctx.strings.more.replace('{n}', String(num));
    const node = el('button', {
      type: 'button',
      class: 'kairos-more',
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
      // A bare "+2" is spoken in full.
      'aria-label': text === long ? null : long,
      'data-kairos-key': spec.key,
    });
    setContent(node, ctx.options.moreLinkContent?.({ num, text, view, resource }), () => text);
    hook(ctx.options, ['moreLink', spec.column ? 'columnMoreLink' : 'rowMoreLink'], node, { num, text, view, resource });
    node.addEventListener('click', (jsEvent) => {
      const from = +startOfDay(date);
      const to = spec.clip === false ? Infinity : from + DAY_MS;
      const low = spec.clip === false ? -Infinity : from;
      const segment = ({ def, start, end }: Occurrence) => ({
        event: ctx.api(def),
        start: ctx.toInstant(new Date(Math.max(+start, low))),
        end: ctx.toInstant(new Date(Math.min(+end, to))),
        isStart: +start >= low,
        isEnd: +end <= to,
      });
      const all = spec.all();
      const arg = { date: ctx.toInstant(date), events: all.map((o) => ctx.api(o.def)), allSegs: all.map(segment), hiddenSegs: spec.hidden().map(segment), jsEvent, view, resource };
      const option = ctx.options.moreLinkClick as string | ((a: typeof arg) => unknown) | undefined;
      const returned = ctx.emit('moreLinkClick', arg);
      if (jsEvent.defaultPrevented) return;
      // A view to go to, named by the option or returned by the callback.
      const target = typeof option === 'string' ? option : returned;
      if (typeof target === 'string' && target !== 'popover') return ctx.navigate(target, date, jsEvent);
      close?.();
      const items = spec.items();
      node.setAttribute('aria-expanded', 'true');
      const title = ctx.fmt(ctx.options.popoverFormat ?? { dateStyle: 'long' }, date);
      const at = { date: ctx.toInstant(date), view, resource };
      const { options } = ctx;
      let box: HTMLElement | undefined;
      close = openPopover(ctx.root, anchor ?? node, node, title, ctx.strings.close, items, (el) => {
        options.popoverWillUnmount?.({ ...at, el });
        unmount(el);
        node.setAttribute('aria-expanded', 'false');
        close = null;
      }, [...toClassNames(options.popoverClassName), ...classes(options, ['popover'], '', at)]);
      box = ctx.root.querySelector<HTMLElement>(':scope > .kairos-popover:last-child') ?? undefined;
      if (!box) return;
      const closer = box.querySelector<HTMLElement>('.kairos-popover-close')!;
      addClasses(closer, classes(options, ['popoverClose'], '', at));
      const cross = options.popoverCloseContent?.(at);
      if (cross !== undefined && cross !== null) {
        closer.textContent = '';
        setContent(closer, cross, () => '');
      }
      // The popover's header and body count as a day header and a day cell.
      const day = startOfDay(date);
      const inside = { ...at, text: title, dayNumberText: format(day, ctx.locale, { day: 'numeric' }), isToday: +day === +ctx.today, isPast: day < ctx.today, isFuture: day > ctx.today, isOther: false, inPopover: true };
      const header = box.querySelector('.kairos-popover-header')!;
      hook(options, ['dayHeader'], header, inside, header.firstElementChild!, false);
      hook(options, ['dayCell'], box.querySelector('.kairos-popover-body')!, inside, undefined, false);
      options.popoverDidMount?.({ ...at, el: box });
    });
    return node;
  }
  return { link, close: () => close?.() };
}

/** With `navLinks`, turns the content of a day or week label into a link to that day or week. */
export function navLink(ctx: RenderContext, node: HTMLElement, type: 'day' | 'week', date: Date): void {
  if (!ctx.options.navLinks) return;
  const name = type === 'week' ? `${ctx.strings.weekLong} ${ctx.weekOf(Array.from({ length: 7 }, (_, i) => addDays(date, i)))}` : format(date, ctx.locale, { dateStyle: 'full' });
  const link = el('button', {
    type: 'button',
    class: 'kairos-nav-link',
    'aria-label': ctx.strings.goTo.replace('{name}', name),
    'data-kairos-key': `nav:${type}:${date.toISOString().slice(0, 10)}`,
  });
  link.append(...node.childNodes);
  link.addEventListener('click', (jsEvent) => ctx.navigate(type, date, jsEvent));
  node.append(link);
}

/** Days outside business hours, when shading is on. */
export function isOffDay(ctx: RenderContext, date: Date, hours = ctx.options.businessHours): boolean {
  return !!hours && !businessIntervals(hours, { start: date, end: addDays(date, 1) }).length;
}

/** Returns what runs the hooks once the header is filled. */
function headerHooks(ctx: RenderContext, cell: HTMLElement, date: Date, text: string, parts = ['dayHeader']): () => void {
  const arg = { date: ctx.toInstant(date), text, view: ctx.view, isToday: +date === +ctx.today, isPast: date < ctx.today, isFuture: date > ctx.today };
  return () => hook(ctx.options, parts, cell, arg);
}
export { headerHooks };

/** The week number of a day grid row (`inlineWeekNumber`) or of a time grid's axis (`weekNumberHeader`). */
export function fillWeekNumber(ctx: RenderContext, node: HTMLElement, days: Date[], part: 'inlineWeekNumber' | 'weekNumberHeader'): () => void {
  const arg = { num: ctx.weekOf(days), text: ctx.weekText(days), date: ctx.toInstant(days[0]), view: ctx.view };
  setContent(node, ctx.options[`${part}Content`]?.(arg) ?? ctx.options.weekNumberContent?.(arg), () => arg.text);
  return () => hook(ctx.options, ['weekNumber', part], node, arg);
}

/** Content and hooks of the now line. */
export function fillNow(ctx: RenderContext, node: HTMLElement, now: Date): void {
  const arg = { date: ctx.toInstant(now), view: ctx.view };
  const content = ctx.options.nowIndicatorLineContent?.(arg) ?? ctx.options.nowIndicatorContent?.(arg);
  if (content !== null && content !== undefined) setContent(node, content, () => '');
  const dot = classes(ctx.options, ['nowIndicatorDot'], '', arg);
  if (dot.length) node.append(el('span', { class: ['kairos-now-dot', ...dot].join(' ') }));
  hook(ctx.options, ['nowIndicator', 'nowIndicatorLine'], node, arg);
}

/** The mark of the now line on the time axis, made only when a hook asks for it. */
export function nowHeader(ctx: RenderContext, now: Date): HTMLElement | null {
  const options = ctx.options as Record<string, unknown>;
  if (!['Class', 'ClassNames', 'Content', 'DidMount'].some((end) => options[`nowIndicatorHeader${end}`] !== undefined)) return null;
  const node = el('div', { class: 'kairos-now-header', 'aria-hidden': 'true' });
  const arg = { date: ctx.toInstant(now), view: ctx.view };
  setContent(node, ctx.options.nowIndicatorHeaderContent?.(arg), () => '');
  hook(ctx.options, ['nowIndicatorHeader'], node, arg);
  return node;
}

/** `numbered` headers are dates (a time grid): the weekday over the day number. Otherwise they are just weekdays. */
export function dayHeader(ctx: RenderContext, days: Date[], lead: HTMLElement | null, numbered: boolean, span: number | number[] = 1): HTMLElement {
  // With virtualized columns under dates, each date covers the columns of it that are drawn.
  const spanOf = (i: number) => (typeof span === 'number' ? span : span[i]);
  const { options, locale, view } = ctx;
  const custom = options.dayHeaderFormat;
  const row = el(
    'div',
    { class: 'kairos-day-header', role: 'row' },
    lead,
    ...days.map((date, index) => {
      const span = spanOf(index);
      const text = custom
        ? ctx.fmt(custom, date)
        : format(date, locale, numbered ? { weekday: 'short', month: 'numeric', day: 'numeric' } : { weekday: 'short' });
      const today = numbered && +date === +ctx.today;
      const cell = el('div', {
        class: `kairos-day-header-cell${today ? ' kairos-day-today' : ''}`,
        role: 'columnheader',
        'aria-label': format(date, locale, numbered ? { dateStyle: 'full' } : { weekday: 'long' }),
        'aria-current': today ? 'date' : null,
      });
      if (span > 1) cell.style.gridColumn = `span ${span}`;
      const mounted = headerHooks(ctx, cell, date, text);
      // CSS shows the narrow or the short weekday, by the width of the column.
      setContent(cell, options.dayHeaderContent?.({ date: ctx.toInstant(date), text, view }), () => custom ? text : [
        el('span', { class: 'kairos-weekday-narrow', 'aria-hidden': 'true' }, format(date, locale, { weekday: 'narrow' })),
        el('span', { class: 'kairos-weekday' }, format(date, locale, { weekday: 'short' })),
        ...(numbered ? [el('span', { class: 'kairos-day-header-number' }, format(date, locale, { day: 'numeric' }))] : []),
      ]);
      if (numbered) navLink(ctx, cell, 'day', date);
      // A date over many resources stays in sight while they scroll.
      if (span > 1) {
        const label = el('span', { class: 'kairos-date-label' });
        label.append(...cell.childNodes);
        cell.append(label);
      }
      mounted();
      return cell;
    }),
  );
  const narrow = options.dayNarrowWidth;
  if (narrow !== undefined && typeof ResizeObserver === 'function') {
    row.classList.add('kairos-measured');
    // Collected with the row once a redraw drops it.
    new ResizeObserver(() => {
      const cell = row.querySelector<HTMLElement>(':scope > [role="columnheader"][aria-label]:not([data-resource-id])');
      if (cell?.offsetWidth) row.classList.toggle('kairos-narrow', cell.offsetWidth / spanOf(0) < narrow);
    }).observe(row);
  }
  return row;
}

/** The resource titles above the day columns of a resource view. */
export function resourceHeader(
  ctx: RenderContext,
  columns: { resource: Resource; day?: Date }[],
  span: number,
  lead: HTMLElement | null,
): HTMLElement {
  const label = (resource: Resource, day?: Date) => {
    const hook = ctx.options.resourceDayHeaderContent;
    if (!hook) return resourceLabel(ctx, resource);
    const text = resource.title;
    const node = el('span', { class: 'kairos-resource-title' });
    setContent(node, hook({ resource: ctx.resourceApi(resource), date: day && ctx.toInstant(day), text, view: ctx.view }), () => text);
    return node;
  };
  return el(
    'div',
    { class: 'kairos-day-header kairos-resource-header', role: 'row' },
    lead,
    ...columns.map(({ resource, day }) => {
      const cell = el('div', { class: 'kairos-day-header-cell', role: 'columnheader', 'data-resource-id': resource.id }, label(resource, day));
      cell.style.gridColumn = `span ${span}`;
      decorate(ctx, 'resourceDayHeader', cell, { resource: ctx.resourceApi(resource), date: day && ctx.toInstant(day), text: resource.title });
      return cell;
    }),
  );
}

interface RowOptions {
  days: Date[];
  items: Item[];
  backgrounds: Item[];
  lead: HTMLElement | null; // extra first column: week number or axis label
  numbers: boolean; // day numbers and other-month styling (day grid only)
  /** Repeats the days once per resource, side by side. */
  resources?: Resource[];
  /** Only these columns are drawn (dates above resources, virtualized). */
  window?: { first: number; last: number };
  /** Events are limited to the height of the row, so they are drawn by `fit()`. */
  fit?: boolean;
}

export interface DayRow {
  el: HTMLElement;
  /** Draws as many events as the row, now in the page, has room for. */
  fit(): void;
  /** True when the row has room for another number of events than it shows. */
  stale(): boolean;
  hit(x: number, y: number): Hit | null;
  mark(span: Span, occurrence?: Occurrence, invalid?: boolean): () => void;
  destroy(): void;
}

/** One row of day cells with background events, laned events and "+N more". */
export function dayRow(ctx: RenderContext, events: Events, { days, items, backgrounds, lead, numbers, resources, window, fit }: RowOptions): DayRow {
  const { options, locale, strings, view } = ctx;
  const { current } = ctx.range;
  const byMonth = numbers && (ctx.config.duration.months > 0 || ctx.config.duration.years > 0);
  const showOther = options.showNonCurrentDates ?? true;
  const offset = lead ? 2 : 1;
  const more = createMore(ctx);

  const place = (node: HTMLElement, seg: Segment<unknown>) => {
    node.style.gridColumn = `${seg.first + offset} / ${seg.last + offset + 1}`;
    return node;
  };
  const groups: (Resource | undefined)[] = resources ?? [undefined];
  const n = days.length;
  const from = window?.first ?? 0;
  const width = window ? window.last - window.first : groups.length * n;
  // Dates over resources: the resources of one day sit side by side.
  const above = groups.length > 1 && !!options.datesAboveResources;
  const dayOf = (col: number) => days[above ? Math.floor((col + from) / groups.length) : col % n];
  const groupOf = (col: number) => groups[above ? (col + from) % groups.length : Math.floor(col / n)];
  /** A slice of the days, as the columns of resource `g`. With dates above, one slice per day. */
  function spread<S extends Segment<unknown>>(seg: S, g: number): S[] {
    if (!above) return [{ ...seg, first: seg.first + g * n, last: seg.last + g * n }];
    return Array.from({ length: seg.last - seg.first + 1 }, (_, i) => {
      const day = seg.first + i;
      const column = day * groups.length + g - from;
      return { ...seg, first: column, last: column, isStart: seg.isStart && !i, isEnd: seg.isEnd && day === seg.last };
    }).filter((part) => part.first >= 0 && part.first < width);
  }
  /** Items by resource, so that many resources do not each scan every item. */
  const segmentsOf = (list: Item[], shared: boolean): Segment<Item>[][] => {
    const byResource = new Map<string, Item[]>();
    const loose: Item[] = [];
    if (resources) {
      for (const item of list) {
        const ids = item.resourceId !== undefined ? [item.resourceId] : item.occurrence.def.resourceIds;
        if (!ids.length && shared) loose.push(item);
        for (const id of ids) {
          const own = byResource.get(id);
          if (own) own.push(item);
          else byResource.set(id, [item]);
        }
      }
    }
    return groups.map((resource, g) =>
      (resource ? [...(byResource.get(resource.id) ?? []), ...loose] : list).flatMap((item) => {
        const seg = sliceRow(resource ? { ...item, resourceId: resource.id } : item, item.span, days);
        return seg ? spread(seg, g) : [];
      }),
    );
  };
  const laned = segmentsOf(items, false).flatMap((row) => assignLanes(row, options.eventOrderStrict));
  const limit = (value?: number | boolean) => (typeof value === 'number' ? value : Infinity);

  const cells = Array.from({ length: width }, (_, col) => {
    const date = dayOf(col);
    const resource = groupOf(col);
    const isOther = byMonth && !overlaps(current, { start: date, end: addDays(date, 1) });
    const disabled = date < ctx.validRange.start || date >= ctx.validRange.end;
    const blank = isOther && !showOther;
    const isToday = +date === +ctx.today;
    const opening = date.getUTCDate() === 1 && (ctx.config.duration.years || options.monthStartFormat);
    const dayNumberText = ctx.fmt(
      opening ? (options.monthStartFormat ?? { month: 'short', day: 'numeric' }) : (options.dayCellFormat ?? { day: 'numeric' }),
      date,
    );
    const arg: DayCellArg = { date: ctx.toInstant(date), dayNumberText, isToday, isPast: date < ctx.today, isFuture: date > ctx.today, isOther, view, resource: resource && ctx.resourceApi(resource) };
    const classes = [
      'kairos-day',
      isToday && !blank && 'kairos-day-today',
      isOther && 'kairos-day-other',
      disabled && 'kairos-day-disabled',
      isOffDay(ctx, date, resource?.businessHours ?? options.businessHours) && 'kairos-non-business',
    ];
    const cell = el('div', {
      class: classes.filter(Boolean).join(' '),
      role: 'gridcell',
      'data-kairos-cell': !blank,
      'data-kairos-key': blank ? null : `c:${date.toISOString().slice(0, 10)}:${resource?.id ?? ''}:a`,
      tabindex: blank ? null : -1,
      'data-date': date.toISOString().slice(0, 10),
      'data-resource-id': resource?.id,
      'aria-label': [format(date, locale, { dateStyle: 'full' }), resource?.title].filter(Boolean).join(', '),
      'aria-current': isToday ? 'date' : null,
      'aria-disabled': disabled ? 'true' : null,
    });
    if (numbers && !blank) {
      const number = el('div', { class: 'kairos-day-number' });
      setContent(number, options.dayCellTopContent?.(arg) ?? options.dayCellContent?.(arg), () => dayNumberText);
      navLink(ctx, number, 'day', date);
      cell.append(number);
      hook(options, ['dayCellTop'], number, arg);
    }
    // The all-day row of a time grid is not a day cell of its own.
    hook(options, ['dayCell'], cell, arg, false, numbers);
    return cell;
  });

  const bg = el('div', { class: 'kairos-week-bg', role: 'presentation' });

  const segments = el('div', { class: 'kairos-week-events', role: 'presentation' });
  // Events are laid out over the row but belong, for assistive technology, to the cell they start in.
  const owned: string[][] = cells.map(() => []);
  const own = (col: number, node: HTMLElement) => {
    node.id = `kairos-event-${++eventIds}`;
    owned[col].push(node.id);
  };
  // Timed ones belong to a time axis; inverse ones shade whole days.
  const shaded = backgrounds.filter((b) => b.display !== 'background' || b.occurrence.def.allDay);
  for (const seg of segmentsOf(shaded, true).flat()) {
    const node = place(events.element(seg.item, seg.isStart, seg.isEnd, 'background'), seg);
    if (!node.hasAttribute('aria-hidden')) own(seg.first, node);
    bg.append(node);
  }
  /** `capacity` is how many rows fit, counting the "+N more" link. */
  function fill(capacity: number): void {
    const { visible, hidden: overflow, limits } = limitRows(
      laned,
      width,
      limit(options.dayMaxEvents),
      // The all-day row of a time grid (no day numbers) has no height of its own: `true` is five rows there.
      Math.min(limit(options.dayMaxEventRows), capacity, !numbers && (options.dayMaxEvents === true || options.dayMaxEventRows === true) ? 5 : Infinity),
      options.eventSlicing,
    );
    for (const seg of visible) {
      const node = place(events.element(seg.item, seg.isStart, seg.isEnd, 'segment'), seg);
      own(seg.first, node);
      node.style.gridRow = String(seg.lane + 1);
      segments.append(node);
    }
    overflow.forEach((extra, col) => {
      if (!extra.length) return;
      const date = dayOf(col);
      const dayItems = () => laned.filter((s) => s.first <= col && s.last >= col);
      const link = more.link({
        date,
        num: extra.length,
        text: strings.more.replace('{n}', String(extra.length)),
        key: `more:${date.toISOString().slice(0, 10)}:${groupOf(col)?.id ?? ''}`,
        resource: groupOf(col),
        anchor: cells[col],
        all: () => dayItems().map((s) => s.item.occurrence),
        hidden: () => extra.map((s) => s.item.occurrence),
        items: () =>
          dayItems().map(({ item }) => {
            const node = events.element(item, item.span.start >= date, item.span.end <= addDays(date, 1), 'segment');
            node.dataset.kairosDay = date.toISOString();
            return node;
          }),
      });
      own(col, link);
      link.style.gridColumn = String(col + offset);
      link.style.gridRow = String(limits[col] + 1);
      segments.append(link);
    });
    owned.forEach((ids, col) => ids.length && cells[col].setAttribute('aria-owns', ids.join(' ')));
  }

  const row = el(
    'div',
    { class: 'kairos-week', role: 'presentation' },
    bg,
    el('div', { class: 'kairos-week-days', role: 'row' }, lead, ...cells),
    segments,
  );

  let rowHeight = 0;
  let used = Infinity;
  /** Measured with one real event, so that custom content and phone styles count. */
  function capacity(): number {
    const room = row.clientHeight;
    if (!room || !laned.length) return Infinity;
    if (!rowHeight) {
      const probe = events.element(laned[0].item, true, true, 'segment');
      segments.append(probe);
      rowHeight = Math.max(probe.offsetHeight || 20, ctx.memory.eventHeight ?? 0);
      probe.remove();
      events.release(probe);
    }
    const style = getComputedStyle(segments);
    const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
    // The 2 is the gap between rows.
    return Math.max(1, Math.floor((room - padding + 2) / (rowHeight + 2)));
  }
  if (!fit) fill(Infinity);

  return {
    el: row,
    fit: () => fill((used = capacity())),
    stale: () => capacity() !== used,
    hit(x, y) {
      const col = cells.findIndex((cell) => inside(cell, x, y));
      const date = dayOf(col);
      // Blank cells of other months are not targets.
      const blank = col >= 0 && !showOther && byMonth && !overlaps(current, { start: date, end: addDays(date, 1) });
      if (col < 0 || blank) return null;
      return { start: date, end: addDays(date, 1), allDay: true, resourceId: groupOf(col)?.id, el: cells[col] };
    },
    mark(span, occurrence, invalid) {
      const covered = daySpan(span.start, span.end);
      const seg = sliceRow(null, covered, days);
      if (!seg) return () => {};
      const targets = targetsOf(span, occurrence);
      const nodes: HTMLElement[] = [];
      groups.forEach((resource, g) => {
        if (resource && targets && !targets.includes(resource.id)) return;
        for (const part of spread(seg, g)) {
          let node: HTMLElement;
          if (occurrence) {
            const display = displayOf(ctx, occurrence);
            node = events.element({ occurrence, span: covered, display, resourceId: resource?.id }, part.isStart, part.isEnd, 'segment', true);
            const layer = el('div', { class: 'kairos-week-events kairos-week-mirror', role: 'presentation' }, node);
            row.append(layer);
            nodes.push(layer);
          } else {
            node = el('div', { class: 'kairos-highlight' });
            bg.append(node);
            nodes.push(node);
          }
          place(node, part);
          if (invalid) node.classList.add('kairos-invalid');
        }
      });
      return () => nodes.forEach((node) => node.remove());
    },
    destroy: () => more.close(),
  };
}
