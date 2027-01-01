import { addDays, DAY_MS, overlaps, startOfDay, type Range } from '../date/date';
import { format, hourLabel } from '../date/format';
import { businessIntervals, timeOfDay } from '../interaction/constraints';
import type { Occurrence } from '../events/store';
import { daySpan } from '../layout/segments';
import { gaps, layoutColumns, overflowGroups } from '../layout/timegrid';
import { el, setContent } from '../render/dom';
import { hook, unmount } from '../render/hooks';
import { collectItems, createEvents, createMore, dayHeader, dayRow, displayOf, fillNow, fillWeekNumber, nowHeader, intersect, inverseGroups, navLink, resourceHeader, type Item } from './common';
import { rowsOf } from './resource-area';
import type { DayCellArg } from '../types';
import type { RenderContext } from './registry';
import { sizeColumns } from './columns';
import { findCell, inside, targetsOf, type KeyGrid, type Span, type Surface } from './surface';

const NOW_TICK = 60_000;

export function renderTimeGrid(ctx: RenderContext): Surface {
  const { container, options, strings, hidden, locale, view, memory } = ctx;
  const { active } = ctx.range;

  const days: Date[] = [];
  for (let d = active.start; d < active.end; d = addDays(d, 1)) if (!hidden.has(d.getUTCDay())) days.push(d);

  const min = timeOfDay(options.slotMinTime ?? '00:00');
  const max = timeOfDay(options.slotMaxTime ?? '24:00');
  const slot = timeOfDay(options.slotDuration ?? '00:30');
  const snap = timeOfDay(options.snapDuration ?? slot);
  const slotPx = Math.max(29, options.slotMinHeight ?? 0); // 29 is --kairos-slot-height
  if (!(max > min && slot > 0 && snap > 0)) throw new Error('Kairos: invalid slot settings');
  const length = max - min;
  const labelEvery = timeOfDay(options.slotLabelInterval ?? Math.max(slot, 3_600_000));
  const columnRange = (day: Date): Range => ({ start: new Date(+day + min), end: new Date(+day + max) });
  const percent = (ms: number) => `${(ms / length) * 100}%`;

  const events = createEvents(ctx);
  const { items, backgrounds } = collectItems(ctx, ctx.validRange);
  const inverse = inverseGroups(ctx);

  // ---- Header and all-day row

  const week = ctx.weekOf(days);
  const corner = el('div', { class: 'kairos-axis', role: 'columnheader', 'aria-label': options.weekNumbers ? `${strings.weekLong} ${week}` : null });
  const weekMounted = options.weekNumbers ? fillWeekNumber(ctx, corner, days, 'weekNumberHeader') : null;
  // A resource view repeats the days once per resource.
  const all = ctx.config.family.resources ? rowsOf(ctx, false).flatMap((r) => (r.resource ? [r.resource] : [])) : undefined;
  // With dates above, the virtualized columns are dates and resources together, not resources.
  const window = ctx.columns;
  const above = !!all && !!options.datesAboveResources;
  const resources = window && !above ? all!.slice(window.first, window.last) : all;
  const groups = resources ?? [undefined];
  let slotsOfDay = above
    ? days.flatMap((day) => groups.map((resource) => ({ day, resource })))
    : groups.flatMap((resource) => days.map((day) => ({ day, resource })));
  if (above && window) slotsOfDay = slotsOfDay.slice(window.first, window.last);
  const headers = () => {
    const axis = () => el('div', { class: 'kairos-axis' });
    const shown = options.dayHeaders ?? true;
    if (above) {
      const dates = days.filter((day) => slotsOfDay.some((s) => s.day === day));
      const spans = dates.map((day) => slotsOfDay.filter((s) => s.day === day).length);
      return [
        shown && dayHeader(ctx, dates, corner, true, spans),
        resourceHeader(ctx, slotsOfDay.map(({ day, resource }) => ({ day, resource: resource! })), 1, axis()),
      ];
    }
    const columns = resources?.map((resource) => ({ resource, day: days.length === 1 ? days[0] : undefined }));
    return [columns && resourceHeader(ctx, columns, days.length, axis()), shown && dayHeader(ctx, slotsOfDay.map((c) => c.day), corner, true)];
  };
  if (options.weekNumbers) navLink(ctx, corner, 'week', days[0]);
  weekMounted?.();
  const head = el(
    'div',
    { class: 'kairos-timegrid-head', role: 'presentation' },
    ...headers().filter((row) => !!row),
  );
  const allDayLabel = () => {
    const text = strings.allDay.charAt(0).toLocaleUpperCase(locale) + strings.allDay.slice(1);
    const label = el('div', { class: 'kairos-axis', role: 'rowheader' });
    setContent(label, options.allDayHeaderContent?.({ text, view }) ?? options.allDayContent?.({ text, view }), () => text);
    hook(options, ['allDay', 'allDayHeader'], label, { text, view });
    return label;
  };
  const allDay =
    (options.allDaySlot ?? true)
      ? dayRow(ctx, events, {
          days,
          items: items.filter((i) => i.occurrence.def.allDay),
          backgrounds: backgrounds.filter((i) => i.occurrence.def.allDay),
          lead: allDayLabel(),
          numbers: false,
          resources,
          window: above ? window : undefined,
        })
      : null;
  if (allDay) {
    allDay.el.classList.add('kairos-allday');
    head.append(allDay.el);
  }

  // ---- Slot lines with their labels

  const slots = el('div', { class: 'kairos-slots', role: 'presentation', 'aria-hidden': 'true' });
  for (let time = min; time < max; time += slot) {
    const labelled = (time - min) % labelEvery === 0;
    const axis = el('div', { class: 'kairos-axis' });
    const date = new Date(+days[0] + time);
    if (labelled) {
      const format = [options.slotHeaderFormat].flat().pop();
      const text = format ? ctx.fmt(format, date) : hourLabel(date, locale);
      const label = el('span', { class: 'kairos-slot-label' });
      const arg = { date: ctx.toInstant(date), text, view };
      setContent(label, options.slotHeaderContent?.(arg) ?? options.slotLabelContent?.(arg), () => text);
      axis.append(label);
      hook(options, ['slotLabel'], label, arg);
      hook(options, ['slotHeader'], axis, arg, label);
    }
    const row = el('div', { class: `kairos-slot${labelled ? '' : ' kairos-slot-minor'}` }, axis);
    const part = Math.min(slot, max - time) / slot;
    const height = options.slotMinHeight ? `max(var(--kairos-slot-height), ${options.slotMinHeight}px)` : 'var(--kairos-slot-height)';
    row.style.flex = `${part} 0 calc(${height} * ${part})`;
    const lane = { date: ctx.toInstant(date), view };
    const content = options.slotLaneContent?.(lane);
    if (content !== null && content !== undefined) {
      const box = el('div', { class: 'kairos-slot-lane' });
      setContent(box, content, () => '');
      row.append(box);
    }
    slots.append(row);
    hook(options, ['slotLane'], row, lane);
  }

  // ---- Day columns

  /** An absolutely positioned block for `range`, cut to the column. */
  const block = (node: HTMLElement, range: Range, column: Range) => {
    const cut = intersect(range, column);
    node.style.top = percent(+cut.start - +column.start);
    node.style.height = percent(+cut.end - +cut.start);
    return node;
  };
  const itemFor = (occurrence: Occurrence, display = displayOf(ctx, occurrence), resourceId?: string): Item => ({
    occurrence,
    span: occurrence,
    display,
    resourceId,
  });
  const timedElement = (item: Item, column: Range, mirror = false) => {
    const { start, end } = item.occurrence;
    const node = block(events.element(item, start >= column.start, end <= column.end, 'timed', mirror), item.occurrence, column);
    // Too short for two lines: title and time share one.
    const short = options.eventShortHeight;
    if (short === undefined ? +end - +start <= slot * 1.5 : ((+end - +start) / slot) * slotPx < short) node.classList.add('kairos-event-short');
    if (options.eventMinHeight !== undefined) node.style.minHeight = `${options.eventMinHeight}px`;
    return node;
  };

  // Timed items by resource, so that many resources do not each scan every event.
  const timedItems = items.filter((i) => !i.occurrence.def.allDay);
  const byResource = new Map<string, Item[]>();
  if (resources) {
    for (const item of timedItems) {
      for (const id of item.occurrence.def.resourceIds) {
        const own = byResource.get(id);
        if (own) own.push(item);
        else byResource.set(id, [item]);
      }
    }
  }
  const belongs = (ids: string[], id?: string) => id === undefined || !ids.length || ids.includes(id);

  // ---- Crowded columns

  // Where many events overlap in a narrow column, the ones that would be slivers collapse into "+N".
  const narrowest = ctx.print ? 0 : (options.eventStackMinWidth ?? 32); // paper shows everything
  const shownWidth = container.clientWidth;
  // 52 is the time axis.
  const columnWidth = ctx.columns?.width ?? Math.max(0, shownWidth - 52) / slotsOfDay.length;
  let crowded = false;
  const maxStack = (count: number) => {
    let most = options.eventMaxStack ?? Infinity;
    if (count >= 3 && narrowest > 0 && columnWidth > 0) {
      crowded = true;
      if (columnWidth / count < narrowest) most = Math.min(most, Math.floor(columnWidth / narrowest));
    }
    return most;
  };
  const more = createMore(ctx);

  const columns = slotsOfDay.map(({ day, resource }) => {
    const range = columnRange(day);
    const disabled = day < ctx.validRange.start || day >= ctx.validRange.end;
    const isToday = +day === +ctx.today;
    const dayNumberText = format(day, locale, { day: 'numeric' });
    const arg: DayCellArg = { date: ctx.toInstant(day), dayNumberText, isToday, isPast: day < ctx.today, isFuture: day > ctx.today, isOther: false, view, resource: resource && ctx.resourceApi(resource) };
    const classes = ['kairos-column', isToday && 'kairos-day-today', disabled && 'kairos-day-disabled'];
    const node = el('div', {
      class: classes.filter(Boolean).join(' '),
      role: 'gridcell',
      'data-kairos-cell': '',
      'data-kairos-key': `c:${day.toISOString().slice(0, 10)}:${resource?.id ?? ''}:t`,
      tabindex: -1,
      'data-date': day.toISOString().slice(0, 10),
      'data-resource-id': resource?.id,
      'aria-label': [format(day, locale, { dateStyle: 'full' }), resource?.title].filter(Boolean).join(', '),
    });
    // A column has no day number, so there is content only when the hook returns some.
    const content = options.dayCellContent?.(arg);
    if (content !== null && content !== undefined) {
      const box = el('div', { class: 'kairos-column-content' });
      setContent(box, content, () => '');
      node.append(box);
    }
    hook(options, ['dayCell', 'dayLane'], node, arg);
    const shade = (className: string, part: Range) => node.append(block(el('div', { class: className }), part, range));

    const hours = resource?.businessHours ?? options.businessHours;
    if (hours) for (const part of gaps(range, businessIntervals(hours, range))) shade('kairos-non-business', part);
    const addBackground = (item: Item, part: Range) =>
      node.append(block(events.element(item, true, true, 'background'), part, range));
    for (const item of backgrounds) {
      const part = item.occurrence.def.allDay ? item.span : item.occurrence;
      if (belongs(item.occurrence.def.resourceIds, resource?.id) && overlaps(part, range)) {
        addBackground({ ...item, resourceId: resource?.id }, part);
      }
    }
    for (const { def, covered } of inverse) {
      if (!belongs(def.resourceIds, resource?.id)) continue;
      for (const part of gaps(range, covered.filter((o) => belongs(o.def.resourceIds, resource?.id)))) {
        const shown = intersect(part, ctx.validRange);
        if (shown.start < shown.end) addBackground(itemFor({ def, ...shown }, 'inverse-background', resource?.id), shown);
      }
    }

    const own = resource ? (byResource.get(resource.id) ?? []).map((i) => ({ ...i, resourceId: resource.id })) : timedItems;
    const timed = own.filter((i) => overlaps(i.occurrence, range) && overlaps(i.occurrence, ctx.validRange));
    // Very short events are laid out as three quarters of a slot tall so their titles stay readable.
    const spans = timed.map(({ occurrence: o }) => ({ start: +o.start, end: Math.max(+o.end, +o.start + slot * 0.75) }));
    const boxes = layoutColumns(spans, options.slotEventOverlap ?? true, maxStack, options.eventOrderStrict);
    const shownEvents = new Map<number, HTMLElement>();
    timed.forEach((item, i) => {
      if (boxes[i].hidden) return;
      const element = timedElement(item, range);
      element.style.insetInlineStart = `${boxes[i].left * 100}%`;
      // A sliver of the column line stays visible on both sides.
      element.style.width = `calc(${boxes[i].width * 100}% - 3px)`;
      element.style.zIndex = String(boxes[i].level + 1);
      node.append(element);
      shownEvents.set(i, element);
    });
    for (const group of overflowGroups(spans.filter((_, i) => boxes[i].hidden))) {
      const within = () => timed.filter((_, i) => spans[i].start < group.end && spans[i].end > group.start);
      const start = new Date(Math.max(group.start, +range.start));
      const link = more.link({
        column: true,
        resource,
        date: start,
        num: group.num,
        text: `+${group.num}`,
        key: `more:${start.toISOString()}:${resource?.id ?? ''}`,
        all: () => within().map((item) => item.occurrence),
        hidden: () => timed.filter((_, i) => boxes[i].hidden && spans[i].start < group.end && spans[i].end > group.start).map((item) => item.occurrence),
        items: () =>
          within().map((item) => {
            const { start: from, end: to } = item.occurrence;
            const element = events.element({ ...item, span: daySpan(from, to) }, from >= range.start, to <= range.end, 'segment');
            // Where a drag out of the popover measures its move from.
            element.dataset.kairosDay = from.toISOString();
            element.dataset.kairosTimed = '';
            return element;
          }),
      });
      link.classList.add('kairos-more-chip');
      // The link ends where its events do, moved down off the title (about 1.7 slots) of any event shown there.
      const title = slot * 1.7;
      let bottom = Math.max(Math.min(group.end, +range.end), +start + title);
      [...spans.keys()].sort((a, b) => spans[a].start - spans[b].start).forEach((i) => {
        const span = spans[i];
        if (!boxes[i].hidden && span.start < bottom && bottom - span.start < title) bottom = span.start + title;
      });
      bottom = Math.min(bottom, +range.end);
      link.style.top = percent(bottom - +range.start);
      // On a narrow column the chip would cover the time line of the events around it.
      if (columnWidth > 0 && columnWidth < 80) {
        const chip = (24 / slotPx) * slot;
        timed.forEach((_, i) => {
          if (!boxes[i].hidden && spans[i].start + slot * 1.4 > bottom - chip && spans[i].start + slot * 0.7 < bottom) {
            shownEvents.get(i)?.classList.add('kairos-under-more');
          }
        });
      }
      node.append(link);
    }
    return node;
  });

  const body = el(
    'div',
    { class: 'kairos-timegrid-body', role: 'row' },
    slots,
    el('div', { class: 'kairos-columns', role: 'presentation' }, el('div', { class: 'kairos-axis' }), ...columns),
  );
  const grid = el('div', { class: 'kairos-timegrid', role: 'grid', 'aria-label': view.title }, head, body);
  grid.style.setProperty('--kairos-columns', String(slotsOfDay.length));
  if (resources) grid.classList.add('kairos-with-resources');
  if (options.slotHeaderAlign) grid.classList.add(`kairos-slot-${options.slotHeaderAlign}`);
  if (options.dayMinWidth && !ctx.columns) {
    grid.classList.add('kairos-min-width');
    const width = `calc(var(--kairos-axis-width) + ${slotsOfDay.length * options.dayMinWidth}px)`;
    for (const part of [head, body]) part.style.minWidth = width;
  }
  sizeColumns(grid, ctx, 'var(--kairos-axis-width)', slotsOfDay.length);
  container.append(grid);

  // ---- Scroll position

  const scrollTo = (time: number) => {
    grid.scrollTop = (Math.max(0, Math.min(length, time - min)) / length) * body.offsetHeight;
  };
  const key = `${view.type} ${active.start.toISOString()}`;
  if (memory.key === key) {
    grid.scrollTop = memory.top!;
    grid.scrollLeft = memory.left!;
  }
  // Without `scrollTimeReset` other dates of the same view keep the position.
  else if (options.scrollTimeReset === false && memory.key?.startsWith(`${view.type} `)) grid.scrollTop = memory.top!;
  else scrollTo(timeOfDay(options.scrollTime ?? '06:00'));

  // ---- Now indicator

  // One line per column showing today: one, or one per resource. Reused between ticks.
  const nows: HTMLElement[] = [];
  let mark: HTMLElement | null | undefined;
  const tick = () => {
    let now = ctx.now();
    if (options.nowIndicatorSnap === true) now = new Date(Math.floor(+now / 60_000) * 60_000);
    let used = 0;
    slotsOfDay.forEach(({ day }, i) => {
      const { start, end } = columnRange(day);
      if (now < start || now >= end) return;
      let node = nows[used++];
      if (!node) {
        node = nows[used - 1] = el('div', { class: 'kairos-now', 'aria-hidden': 'true' });
        fillNow(ctx, node, now);
      }
      node.style.top = percent(+now - +start);
      columns[i].append(node);
    });
    for (const node of nows.slice(used)) {
      unmount(node);
      node.remove();
    }
    nows.length = used;
    if (!used) return void mark?.remove();
    if (mark === undefined) mark = nowHeader(ctx, now);
    if (!mark) return;
    mark.style.top = percent(+now - +columnRange(days[0]).start - (+startOfDay(now) - +days[0]));
    body.querySelector('.kairos-columns > .kairos-axis')!.append(mark);
  };
  let timer: ReturnType<typeof setInterval> | undefined;
  if (options.nowIndicator ?? true) {
    tick();
    timer = setInterval(tick, NOW_TICK);
  }

  // A new width changes which columns are too narrow.
  const resize =
    crowded && typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => container.clientWidth && Math.abs(container.clientWidth - shownWidth) > 24 && ctx.rerender())
      : null;
  resize?.observe(container);

  // ---- Keyboard

  // Every column, rendered or not.
  const every = above
    ? days.flatMap((day) => all!.map((resource) => ({ day: +day, id: resource.id })))
    : (all ?? [undefined]).flatMap((resource) => days.map((day) => ({ day: +day, id: resource?.id })));
  const timedSpan = (day: number, time: number, resourceId?: string): Span => {
    const start = day + Math.max(min, Math.min(time, max - 1));
    return { start: new Date(start), end: new Date(Math.min(start + snap, day + max)), allDay: false, resourceId };
  };
  const daySpanOf = (day: number, resourceId?: string): Span => ({ start: new Date(day), end: new Date(day + DAY_MS), allDay: true, resourceId });
  const firstTime = () => Math.max(min, timeOfDay(options.scrollTime ?? '06:00'));
  const startDay = (date: Date) => Math.floor(+date / DAY_MS) * DAY_MS;
  const keys: KeyGrid = {
    at(cell) {
      const day = Date.parse(`${cell.dataset.date}T00:00:00Z`);
      const id = cell.dataset.resourceId;
      return cell.classList.contains('kairos-column') ? timedSpan(day, firstTime(), id) : daySpanOf(day, id);
    },
    step(from, dx, dy) {
      const day = startDay(from.start);
      const next = every[every.findIndex((c) => c.day === day && c.id === from.resourceId) + dx];
      if (!next) return null;
      if (from.allDay) return dy > 0 ? timedSpan(next.day, firstTime(), next.id) : dy ? null : daySpanOf(next.day, next.id);
      const time = +from.start - day + dy * snap;
      if (time < min) return allDay ? daySpanOf(next.day, next.id) : null;
      return time < max ? timedSpan(next.day, time, next.id) : null;
    },
    cell(span) {
      if (span.allDay) return allDay ? findCell(head, '.kairos-day', span) : null;
      const top = ((+span.start - startDay(span.start) - min) / length) * body.offsetHeight;
      const room = grid.clientHeight - head.offsetHeight;
      const size = (snap / length) * body.offsetHeight;
      if (top < grid.scrollTop) grid.scrollTop = top;
      else if (room > 0 && top + size > grid.scrollTop + room) grid.scrollTop = top + size - room;
      return findCell(body, '.kairos-column', span);
    },
    cursor(range, resourceId, edge) {
      const time = edge === 'end' ? new Date(Math.max(+range.start, +range.end - (range.allDay ? 1 : snap))) : range.start;
      const day = Math.max(+days[0], Math.min(startDay(time), +days[days.length - 1]));
      return range.allDay && allDay ? daySpanOf(day, resourceId) : timedSpan(day, +time - startDay(time), resourceId);
    },
    slots: (span) => !span.allDay,
  };

  return {
    grid: keys,
    hit(x, y) {
      const row = allDay?.hit(x, y);
      // The sticky head covers the top of the scrolled body.
      if (!inside(grid, x, y)) return null;
      if (y < head.getBoundingClientRect().bottom) return row ?? null;
      for (let i = 0; i < columns.length; i++) {
        if (!inside(columns[i], x, y)) continue;
        const rect = columns[i].getBoundingClientRect();
        const steps = Math.floor((((y - rect.top) / rect.height) * length) / snap);
        const { day, resource } = slotsOfDay[i];
        const start = new Date(+day + min + Math.min(steps * snap, length - 1));
        const end = new Date(Math.min(+start + snap, +columnRange(day).end));
        return { start, end, allDay: false, resourceId: resource?.id, el: columns[i] };
      }
      return null;
    },
    mark(span, occurrence, invalid) {
      if (span.allDay) return allDay?.mark(span, occurrence, invalid) ?? (() => {});
      const nodes: HTMLElement[] = [];
      const targets = targetsOf(span, occurrence);
      slotsOfDay.forEach(({ day, resource }, i) => {
        const column = columnRange(day);
        if (!overlaps(span, column) || (resource && targets && !targets.includes(resource.id))) return;
        const node = occurrence
          ? timedElement(itemFor(occurrence, undefined, resource?.id), column, true)
          : block(el('div', { class: 'kairos-highlight' }), span, column);
        if (invalid) node.classList.add('kairos-invalid');
        columns[i].append(node);
        nodes.push(node);
      });
      return () => nodes.forEach((n) => n.remove());
    },
    scrollers: () => [grid],
    scrollToTime: (time) => scrollTo(time.days * DAY_MS + time.ms),
    destroy() {
      clearInterval(timer);
      resize?.disconnect();
      more.close();
      // A hidden calendar has no scroll position worth keeping.
      if (body.offsetHeight) Object.assign(memory, { key, top: grid.scrollTop, left: grid.scrollLeft });
      allDay?.destroy();
      events.unmount();
    },
  };
}

