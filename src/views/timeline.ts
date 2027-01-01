// Timeline and resource timeline: time runs sideways, one virtualized row of stacked bars per resource.
import { addDays, DAY_MS, parseDuration, startOfDay, startOfWeek, type Range } from '../date/date';
import { format, hourLabel } from '../date/format';
import type { Occurrence } from '../events/store';
import { businessIntervals, timeOfDay } from '../interaction/constraints';
import { daySpan } from '../layout/segments';
import { buildAxis, isTimeSlot, stackLanes } from '../layout/timeline';
import { gaps, overflowGroups } from '../layout/timegrid';
import { indexAt, offsetsOf, uniformWindow, windowOf, type Window } from '../layout/virtual';
import { el, setContent } from '../render/dom';
import { keepFocus } from '../render/focus';
import { hook, unmount } from '../render/hooks';
import type { ResourceRow } from '../resources/tree';
import type { DateFormat, DurationInput, EventDisplay } from '../types';
import { createEvents, createMore, displayOf, fillNow, nowHeader, inverseGroups, navLink, type Item } from './common';
import { createLinks } from './links';
import type { RenderContext } from './registry';
import { decorate, resourceCells, resourceColumns, rowsOf } from './resource-area';
import { inside, targetsOf, type KeyGrid, type Span, type Surface } from './surface';

const LANE = 26;
const ROW_PADDING = 6;
const ROW_OVERSCAN = 200;
const COLUMN_OVERSCAN = 300;
/** Rows taller than this only render the lanes in view. */
const TALL = 1200;
/** Room for `resourceLaneTopContent` or `resourceLaneBottomContent`. */
const EXTRA = 20;
const MIN_AREA = 60;
const NOW_TICK = 60_000;
/** The printable width of a portrait page, in CSS pixels. */
export const PAGE_WIDTH = 720;

interface Bar {
  item: Item;
  left: number; // slot units
  right: number;
  lane: number;
}

interface Row {
  info: ResourceRow | null; // null: the only row of a timeline without resources
  id?: string;
  bars: Bar[];
  backgrounds: Bar[];
  more: { start: number; end: number; num: number }[]; // "+N" links, in slot units
  height: number;
  /** Room above and below the bars for lane content. */
  top: number;
  bottom: number;
}

interface Drawn {
  node: HTMLElement;
  lane: HTMLElement | null;
  key: string;
  events: HTMLElement[];
}

interface Mark {
  span: Span;
  occurrence?: Occurrence;
  invalid?: boolean;
  nodes: HTMLElement[];
}

export function renderTimeline(ctx: RenderContext): Surface {
  const { container, options, config, hidden, locale, view, memory, strings } = ctx;
  const { active } = ctx.range;
  const resourced = !!config.family.resources;
  const rtl = options.direction === 'rtl';

  // ---- Time axis

  const { years, months, days, ms } = config.duration;
  const span = years * 365 + months * 30 + days + ms / DAY_MS;
  const fallback: DurationInput = span <= 1 ? '00:30' : span <= 7 ? '01:00' : span <= 92 ? { days: 1 } : { months: 1 };
  const slot = parseDuration(options.slotDuration ?? fallback);
  const timed = isTimeSlot(slot);
  const slotMs = slot.days * DAY_MS + slot.ms;
  const min = timeOfDay(options.slotMinTime ?? '00:00');
  const max = timeOfDay(options.slotMaxTime ?? '24:00');
  const axis = buildAxis(active, { slot, min, max, hidden });
  const count = axis.slots.length;
  const daySlots = !timed && slot.days === 1 && !slot.months && !slot.years;
  const snap = !timed ? DAY_MS : options.snapDuration === undefined ? slotMs : timeOfDay(options.snapDuration);
  if (!(snap > 0)) throw new Error('Kairos: invalid slot settings');
  const unit = timed ? 'time' : slot.months || slot.years ? 'month' : 'day';

  /** Consecutive slots sharing a key become one header cell. */
  function cellsBy(key: (s: Range) => number | string) {
    const cells: { from: number; to: number; date: Date }[] = [];
    let last: number | string = NaN;
    axis.slots.forEach((s, i) => {
      const k = key(s);
      if (k === last) cells[cells.length - 1].to = i + 1;
      else cells.push({ from: i, to: i + 1, date: s.start });
      last = k;
    });
    return cells;
  }
  const every = timed ? timeOfDay(options.slotLabelInterval ?? Math.max(slotMs, 3_600_000)) : 0;
  const major = cellsBy((s) =>
    unit === 'time'
      ? +startOfDay(s.start)
      : s.start.getUTCFullYear() * 12 + (unit === 'day' ? s.start.getUTCMonth() : 0),
  );
  const minor = cellsBy((s) => (every ? +startOfDay(s.start) + Math.floor((+s.start - +startOfDay(s.start) - min) / every) : +s.start));
  const majorStarts = new Set(major.map((c) => c.from));
  const majorFormat: Intl.DateTimeFormatOptions =
    unit === 'time'
      ? { weekday: 'short', month: 'short', day: 'numeric' }
      : unit === 'day'
        ? { month: 'long', year: 'numeric' }
        : { year: 'numeric' };
  const minorFormat = (date: Date): Intl.DateTimeFormatOptions =>
    unit === 'time'
      ? date.getUTCMinutes()
        ? { hour: 'numeric', minute: '2-digit' }
        : { hour: 'numeric' }
      : unit === 'month'
        ? { month: 'short' }
        : daySlots
          ? { day: 'numeric' }
          : { month: 'short', day: 'numeric' };

  /** One header row: its cells, their words, and which hooks they get. */
  interface Head {
    cells: typeof major;
    text: (date: Date) => string;
    /** Day cells get `dayHeaderContent` and nav links; `labels` also the slot label hooks. */
    isDay: boolean;
    labels: boolean;
    date: (date: Date) => Date;
  }
  const weekly = unit === 'day' && !daySlots;
  const weekStart = ctx.range.current.start.getUTCDay();
  const same = (date: Date) => date;
  const weekDays = (date: Date) => Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(date, weekStart), i));
  /** Equal words join cells, but not the "S" of a Saturday with that of the Sunday after it. */
  const perDay = (f: DateFormat) =>
    typeof f !== 'function' && !f.week && (!!f.day || !!f.weekday || !!f.hour || !!f.minute || !!f.dateStyle || !!f.timeStyle);
  const custom = (f: DateFormat): Head => ({
    cells: cellsBy((s) => (perDay(f) ? `${+startOfDay(s.start)} ` : '') + ctx.fmt(f, s.start)),
    text: (date) => ctx.fmt(f, date),
    isDay: false,
    labels: false,
    date: same,
  });
  const format2 = options.slotHeaderFormat;
  let heads: Head[];
  if (Array.isArray(format2) && format2.length) {
    heads = format2.map(custom);
    heads[heads.length - 1].labels = true;
  } else {
    heads = [
      { cells: major, text: (date) => format(date, locale, majorFormat), isDay: unit === 'time', labels: false, date: same },
      {
        cells: minor,
        date: (date) => (weekly ? startOfWeek(date, weekStart) : date),
        text: (date) =>
          format2 && !Array.isArray(format2) ? ctx.fmt(format2, date) : unit === 'time' ? hourLabel(date, locale) : format(date, locale, minorFormat(date)),
        isDay: daySlots,
        labels: true,
      },
    ];
    if (options.weekNumbers && unit !== 'month') {
      const weeks = cellsBy((s) => +startOfWeek(s.start, weekStart));
      heads.splice(unit === 'day' ? 1 : 0, 0, { cells: weeks, text: (date) => ctx.weekText(weekDays(date)), isDay: false, labels: false, date: same });
    }
  }

  // ---- Bars per row

  const events = createEvents(ctx);
  const valid = ctx.validRange;
  // Slots that each carry their own time label need more room.
  const minWidth = options.slotMinWidth ?? (unit === 'month' ? 80 : timed ? (every > slotMs ? 32 : 52) : daySlots ? 32 : 64);

  /** Null when no part of the range is on the axis. */
  function bar(occurrence: Occurrence, range: Range, display: EventDisplay, resourceId?: string): Bar | null {
    const start = range.start > valid.start ? range.start : valid.start;
    const end = range.end < valid.end ? range.end : valid.end;
    if (start >= end || end <= active.start || start >= active.end) return null;
    const left = axis.position(start);
    let right = axis.position(end);
    // With whole days, a short run into the next one does not count.
    if (!timed && ctx.nextDay && !occurrence.def.allDay) right = Math.min(right, axis.position(daySpan(start, end, ctx.nextDay).end));
    if (right <= left) return null;
    return { item: { occurrence, span: daySpan(occurrence.start, occurrence.end), display, resourceId }, left, right, lane: 0 };
  }

  const foreground = new Map<string | undefined, [Occurrence, EventDisplay][]>();
  const background = new Map<string | undefined, [Occurrence, EventDisplay][]>();
  const everywhere: [Occurrence, EventDisplay][] = []; // backgrounds without a resource
  const push = (map: typeof foreground, key: string | undefined, value: [Occurrence, EventDisplay]) => {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
  };
  for (const occurrence of [...ctx.occurrences].sort(ctx.compare)) {
    const display = displayOf(ctx, occurrence);
    if (display === 'none' || display === 'inverse-background') continue;
    const map = display === 'background' ? background : foreground;
    if (!resourced) push(map, undefined, [occurrence, display]);
    else if (occurrence.def.resourceIds.length) for (const id of occurrence.def.resourceIds) push(map, id, [occurrence, display]);
    else if (display === 'background') everywhere.push([occurrence, display]);
  }
  const inverse = inverseGroups(ctx);

  const minBar = options.eventMinWidth ?? 12; // room kept for short bars when laying them out
  // Bars past this many lanes collapse into "+N" links, which take one lane more.
  const stack = Math.max(1, options.eventMaxStack ?? Infinity);
  const infos: (ResourceRow | null)[] = resourced ? rowsOf(ctx, true) : [null];
  // The space is set aside before the hooks run, so that they run only for rows that are drawn.
  const top = resourced && options.resourceLaneTopContent ? EXTRA : 0;
  const bottom = resourced && options.resourceLaneBottomContent ? EXTRA : 0;
  const rows: Row[] = infos.map((info) => {
    const id = info?.resource?.id;
    const row: Row = { info, id, bars: [], backgrounds: [], more: [], height: LANE + ROW_PADDING, top: 0, bottom: 0 };
    if (info && !info.resource) return row;
    const known = memory.extras?.get(id ?? '');
    row.top = top && (known?.[0] ?? top);
    row.bottom = bottom && (known?.[1] ?? bottom);
    row.height += row.top + row.bottom;
    for (const [o, display] of foreground.get(id) ?? []) {
      const b = bar(o, o, display, id);
      if (b) row.bars.push(b);
    }
    for (const [o, display] of [...(background.get(id) ?? []), ...everywhere]) {
      const b = bar(o, o, display, id);
      if (b) row.backgrounds.push(b);
    }
    for (const { def, covered } of inverse) {
      if (id !== undefined && def.resourceIds.length && !def.resourceIds.includes(id)) continue;
      const own = id === undefined ? covered : covered.filter((o) => !o.def.resourceIds.length || o.def.resourceIds.includes(id));
      for (const gap of gaps(active, own)) {
        const b = bar({ def, ...gap }, gap, 'inverse-background', id);
        if (b) row.backgrounds.push(b);
      }
    }
    // Very short bars still take room, so that neighbors do not cover them.
    const boxes = row.bars.map((b) => ({ left: b.left, right: Math.max(b.right, b.left + minBar / minWidth) }));
    const { lanes, count: used } = stackLanes(boxes, options.eventOrderStrict);
    // Hidden bars share the lane of their link, which is where dependency arrows end.
    row.bars.forEach((b, i) => (b.lane = Math.min(lanes[i], stack)));
    row.more = overflowGroups(boxes.filter((_, i) => lanes[i] >= stack).map((b) => ({ start: b.left, end: b.right })));
    row.height = Math.max(1, Math.min(used, stack + 1)) * LANE + ROW_PADDING + row.top + row.bottom;
    return row;
  });
  // A finger needs a taller row where there is something to expand.
  if (globalThis.matchMedia?.('(pointer: coarse)').matches) {
    for (const row of rows) {
      if (row.info && (!row.info.resource || row.info.hasChildren)) row.height = Math.max(row.height, 44);
    }
  }
  const most = options.printMaxRows ?? 1000;
  if (ctx.print && rows.length > most) {
    console.warn(`Kairos: printing ${most} of ${rows.length} rows`);
    rows.length = most;
  }
  const offsets = offsetsOf(rows.map((r) => r.height));
  let total = offsets[offsets.length - 1];

  // ---- Skeleton

  const lines = el('div', { class: 'kairos-tl-lines', role: 'presentation', 'aria-hidden': 'true' });
  const body = el('div', { class: 'kairos-tl-body', role: 'rowgroup' }, lines);
  const headRows = heads.map((_, i) => el('div', { class: i < heads.length - 1 || heads.length === 1 ? 'kairos-tl-major' : 'kairos-tl-minor', role: 'row' }));
  const timeHead = el('div', { class: 'kairos-tl-axis', role: 'presentation' }, ...headRows);
  const columns = resourced ? resourceColumns(ctx) : [];
  const corner = resourced
    ? el(
        'div',
        { class: 'kairos-tl-corner', role: 'row' },
        ...columns.map((c) => {
          const cell = el('div', { class: 'kairos-tl-cell', role: 'columnheader' });
          if (c.flex) cell.style.flex = c.flex;
          const content = c.headerContent ?? options.resourceColumnHeaderContent?.({ field: c.field, index: c.index, view });
          setContent(cell, content, () => strings.resources);
          decorate(ctx, 'resourceColumnHeader', cell, { field: c.field, index: c.index });
          hook(c, ['header'], cell, { field: c.field, index: c.index, view });
          return cell;
        }),
      )
    : null;
  const head = el('div', { class: 'kairos-tl-head', role: 'rowgroup' }, corner, timeHead);
  const grid = el(
    'div',
    {
      class: `kairos-timeline${resourced ? ' kairos-resource-timeline' : ''}`,
      role: 'grid',
      'aria-label': view.title,
      'aria-rowcount': rows.length + heads.length,
    },
    head,
    body,
  );
  if (options.slotHeaderAlign) grid.classList.add(`kairos-slot-${options.slotHeaderAlign}`);
  if (options.slotHeaderSticky === false) grid.classList.add('kairos-slot-static');
  body.style.height = `${total}px`;
  container.append(grid);

  // ---- Sizes, measured once the grid is in the page

  const areaInput = memory.area ?? options.resourceAreaWidth ?? '30%';
  const available = ctx.print ? PAGE_WIDTH : grid.clientWidth;
  const area = !resourced
    ? 0
    : typeof areaInput === 'number'
      ? areaInput
      : areaInput.endsWith('%')
        ? // The default share is too thin for names on a narrow calendar.
          Math.max((parseFloat(areaInput) / 100) * available, options.resourceAreaWidth ? 0 : Math.min(180, available * 0.35)) || 200
        : parseFloat(areaInput);
  // On paper slots may get narrower, to fit more of the range on the page.
  const width = Math.max(ctx.print ? Math.min(minWidth, 16) : minWidth, (available - area) / Math.max(1, count));
  const timeWidth = width * count;
  // Short bars are drawn at the minimum width, and dependency arrows end where they are drawn.
  const drawnMin = options.eventMinWidth ?? 0;
  for (const row of rows) for (const b of row.bars) b.right = Math.max(b.right, b.left + drawnMin / width);
  grid.style.setProperty('--kairos-area-width', `${area}px`);
  grid.style.setProperty('--kairos-time-width', `${timeWidth}px`);

  // Rows share what is left of the height.
  const spare = options.expandRows && !ctx.print ? grid.clientHeight - head.offsetHeight - total : 0;
  if (spare > 0 && rows.length) {
    for (const row of rows) row.height += spare / rows.length;
    reflow();
  }
  /** After row heights changed; `offsets` is shared with the links, so it is filled in place. */
  function reflow() {
    offsetsOf(rows.map((r) => r.height)).forEach((value, i) => (offsets[i] = value));
    total = offsets[offsets.length - 1];
    body.style.height = `${total}px`;
  }

  // ---- The handle that resizes the resource area

  if (corner && !ctx.print) {
    const handle = el('div', {
      class: 'kairos-tl-resizer',
      role: 'separator',
      tabindex: 0,
      'aria-orientation': 'vertical',
      'aria-label': strings.resizeResources,
      'aria-valuenow': Math.round(area),
      'data-kairos-key': 'area-resizer',
    });
    // Without a measured width there is no upper limit to apply.
    const most = () => (grid.clientWidth || available) - MIN_AREA || Infinity;
    const clamp = (value: number) => Math.round(Math.max(MIN_AREA, Math.min(value, most() > 0 ? most() : Infinity)));
    separator(handle, (delta) => clamp(area + delta), (next) => grid.style.setProperty('--kairos-area-width', `${next}px`), (next) => {
      memory.area = next;
      ctx.rerender();
    });
    corner.append(handle);
  }

  // Each column but the last has a handle that moves the edge it shares with the next one.
  if (corner && !ctx.print) {
    const cells = [...corner.querySelectorAll<HTMLElement>(':scope > .kairos-tl-cell')];
    cells.slice(0, -1).forEach((cell, i) => {
      // Without layout (a hidden calendar) the columns count as equal.
      let measured: number[] | undefined;
      const widths = () => [...(measured ??= cells.map((c) => c.offsetWidth || area / cells.length || 100))];
      const handle = el('div', {
        class: 'kairos-tl-col-resizer',
        role: 'separator',
        tabindex: 0,
        'aria-orientation': 'vertical',
        'aria-label': `${strings.resizeResources}: ${cell.textContent || columns[i].field}`,
        'data-kairos-key': `col-resizer:${i}`,
      });
      const shares = (delta: number) => {
        const next = widths();
        const moved = Math.max(Math.min(0, 30 - next[i]), Math.min(delta, Math.max(0, next[i + 1] - 30)));
        next[i] += moved;
        next[i + 1] -= moved;
        return next.map(Math.round);
      };
      separator(handle, shares, (next) => cells.forEach((c, k) => (c.style.flex = `${next[k]} 1 ${next[k]}px`)), (next) => {
        memory.columns = next;
        ctx.rerender();
      });
      cell.append(handle);
    });
  }

  /** Arrow keys and pointer drags of a separator; `value` turns pixels moved toward the end into a size. */
  function separator<T>(handle: HTMLElement, value: (delta: number) => T, preview: (next: T) => void, commit: (next: T) => void) {
    const sign = rtl ? -1 : 1;
    handle.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' ? 16 : e.key === 'ArrowLeft' ? -16 : 0;
      if (!step) return;
      e.preventDefault();
      e.stopPropagation();
      commit(value(step * sign));
    });
    handle.addEventListener('pointerdown', (down) => {
      if (down.button !== 0) return;
      down.preventDefault();
      down.stopPropagation();
      handle.setPointerCapture?.(down.pointerId);
      let next: T | undefined;
      const move = (e: PointerEvent) => preview((next = value((e.clientX - down.clientX) * sign)));
      const end = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', end);
        handle.removeEventListener('pointercancel', end);
        if (next !== undefined) commit(next);
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
    });
  }

  // ---- Dependency arrows

  const links =
    ctx.dependencies.length && count
      ? createLinks(ctx, { rows, offsets, axis, width, timeWidth, laneCenter: ROW_PADDING / 2 + (LANE - 2) / 2, lane: LANE })
      : null;
  if (links) body.append(links.el);
  let linksShown = '';
  let rowsShown: Window = [0, 0];
  function drawLinks() {
    if (!links) return;
    const box = {
      left: columnsShown[0] * width,
      right: columnsShown[1] * width,
      top: offsets[rowsShown[0]],
      bottom: offsets[rowsShown[1]],
    };
    links.draw(box, [...marks]);
  }

  // ---- Virtual rendering

  const more = createMore(ctx);
  const drawn = new Map<number, Drawn>();
  const marks = new Set<Mark>();
  let columnsShown: Window = [0, 0];

  const place = (node: HTMLElement, left: number, right: number) => {
    node.style.insetInlineStart = `${left * width}px`;
    node.style.width = `${(right - left) * width}px`;
    if (options.eventMinWidth !== undefined && node.classList.contains('kairos-event')) node.style.minWidth = `${options.eventMinWidth}px`;
    return node;
  };
  const shade = (className: string, part: Range) => {
    const left = axis.position(part.start);
    const right = axis.position(part.end);
    return right > left ? place(el('div', { class: className }), left, right) : null;
  };

  function headerCells(row: HTMLElement, { cells, text: textOf, date: dateOf, isDay, labels }: Head, level: number) {
    unmount(row, false);
    row.replaceChildren();
    for (const cell of cells) {
      if (cell.to <= columnsShown[0] || cell.from >= columnsShown[1]) continue;
      const date = dateOf(cell.date);
      const text = textOf(date);
      const label = el('span', { class: 'kairos-tl-label' });
      const arg = { date: ctx.toInstant(date), text, view };
      const custom = (isDay ? options.dayHeaderContent?.(arg) : null) ?? options.slotHeaderContent?.({ ...arg, level }) ?? (labels ? options.slotLabelContent?.(arg) : null);
      setContent(label, custom, () => text);
      if (isDay) navLink(ctx, label, 'day', startOfDay(date));
      const node = place(el('div', { class: 'kairos-tl-slot-header', role: 'columnheader' }, label), cell.from, cell.to);
      if (labels) hook(options, ['slotLabel'], label, arg);
      hook(options, ['slotHeader'], node, { ...arg, level }, label);
      if (daySlots && labels) {
        node.setAttribute('aria-label', format(date, locale, { dateStyle: 'full' }));
        if (+date === +ctx.today) node.classList.add('kairos-day-today');
      }
      row.append(node);
    }
  }

  function drawColumns() {
    // Level 0 is the row of the times, at the bottom.
    heads.forEach((h, i) => headerCells(headRows[i], h, heads.length - 1 - i));
    unmount(lines, false);
    const nodes: HTMLElement[] = [];
    for (let i = columnsShown[0]; i < columnsShown[1]; i++) {
      const s = axis.slots[i];
      const line = place(el('div', { class: 'kairos-tl-line' }), i, i + 1);
      if (majorStarts.has(i)) line.classList.add('kairos-tl-line-major');
      if (daySlots) {
        if (+s.start === +ctx.today) line.classList.add('kairos-day-today');
        if (s.start < valid.start || s.start >= valid.end) line.classList.add('kairos-day-disabled');
      }
      hook(options, ['slotLane'], line, { date: ctx.toInstant(s.start), view });
      nodes.push(line);
    }
    lines.replaceChildren(...nodes);
  }

  function visibleRange(): Range {
    return { start: axis.slots[columnsShown[0]].start, end: axis.slots[columnsShown[1] - 1].end };
  }

  function drawMark(mark: Mark, row: Row, into: Drawn) {
    if (!into.lane) return;
    const targets = targetsOf(mark.span, mark.occurrence);
    if (row.id !== undefined && targets && !targets.includes(row.id)) return;
    const { occurrence } = mark;
    let node: HTMLElement;
    if (occurrence) {
      const b = bar(occurrence, mark.span, displayOf(ctx, occurrence), row.id);
      if (!b) return;
      node = place(events.element(b.item, true, true, 'bar', true), b.left, b.right);
      if (row.top) node.style.top = `${row.top + ROW_PADDING / 2}px`;
    } else {
      const highlight = shade('kairos-highlight', mark.span);
      if (!highlight) return;
      node = highlight;
    }
    if (mark.invalid) node.classList.add('kairos-invalid');
    into.lane.append(node);
    mark.nodes.push(node);
  }

  function release(index: number) {
    const old = drawn.get(index)!;
    for (const node of old.events) events.release(node);
    unmount(old.node);
    for (const mark of marks) mark.nodes = mark.nodes.filter((n) => !old.node.contains(n));
    old.node.remove();
    drawn.delete(index);
  }

  function moreLink(row: Row, group: Row['more'][number]): HTMLElement {
    const within = () => row.bars.filter((b) => b.left < group.end && b.right > group.start);
    const link = more.link({
      resource: row.info?.resource,
      date: axis.time(group.start),
      num: group.num,
      text: `+${group.num}`,
      key: `more:${row.id ?? ''}:${group.start}`,
      all: () => within().map((b) => b.item.occurrence),
      hidden: () => within().filter((b) => b.lane === stack).map((b) => b.item.occurrence),
      clip: false,
      items: () =>
        within().map(({ item }) => {
          const { start, end } = item.occurrence;
          const element = events.element(item, start >= active.start, end <= active.end, 'segment');
          // Where a drag out of the popover measures its move from.
          element.dataset.kairosDay = (timed ? start : startOfDay(start)).toISOString();
          if (timed) element.dataset.kairosTimed = '';
          return element;
        }),
    });
    place(link, group.start, group.end).style.top = `${row.top + stack * LANE + ROW_PADDING / 2}px`;
    return link;
  }

  function drawRow(index: number, key: string, lanes: Window | null) {
    const row = rows[index];
    const { info } = row;
    const node = el('div', { class: 'kairos-tl-row', role: 'row', 'aria-rowindex': index + 3 });
    node.style.top = `${offsets[index]}px`;
    node.style.height = `${row.height}px`;
    const made: HTMLElement[] = [];
    let lane: HTMLElement | null = null;
    if (info) node.append(resourceCells(ctx, info, columns, rows[index - 1]?.info, rows[index + 1]?.info));
    if (info && !info.resource) {
      node.classList.add('kairos-tl-group');
      const content = options.resourceGroupLaneContent?.({ fieldValue: info.group, view });
      if (content !== null && content !== undefined) {
        const box = el('div', { class: 'kairos-tl-lane', role: 'gridcell' });
        setContent(box, content, () => '');
        node.append(box);
        decorate(ctx, 'resourceGroupLane', box, { fieldValue: info.group });
      }
    } else {
      lane = el('div', {
        class: 'kairos-tl-lane',
        role: 'gridcell',
        'data-resource-id': row.id,
        'data-kairos-cell': '',
        'data-kairos-key': `c:${row.id ?? ''}`,
        tabindex: -1,
        'aria-label': info?.resource?.title ?? view.title,
      });
      const range = visibleRange();
      const hours = info?.resource?.businessHours ?? options.businessHours;
      if (hours && (timed || daySlots)) {
        const open = businessIntervals(hours, range);
        // With day slots only whole days without any business time are shaded.
        for (const part of gaps(range, timed ? open : open.map((i) => daySpan(i.start, i.end)))) {
          const shaded = shade('kairos-non-business', part);
          if (shaded) lane.append(shaded);
        }
      }
      const add = (b: Bar, kind: 'bar' | 'background', y?: number) => {
        if (b.right <= columnsShown[0] || b.left >= columnsShown[1]) return;
        const { start, end } = b.item.occurrence;
        const element = place(events.element(b.item, start >= active.start, end <= active.end, kind), b.left, b.right);
        if (y !== undefined) element.style.top = `${y}px`;
        made.push(element);
        lane!.append(element);
      };
      for (const b of row.backgrounds) add(b, 'background');
      for (const b of row.bars) {
        if (b.lane < stack && (!lanes || (b.lane >= lanes[0] && b.lane < lanes[1]))) add(b, 'bar', row.top + b.lane * LANE + ROW_PADDING / 2);
      }
      for (const group of row.more) {
        if (group.end > columnsShown[0] && group.start < columnsShown[1]) lane.append(moreLink(row, group));
      }
      if (info?.resource && (top || bottom)) {
        const arg = { resource: ctx.resourceApi(info.resource), view };
        for (const [place, hook] of [['top', options.resourceLaneTopContent], ['bottom', options.resourceLaneBottomContent]] as const) {
          if (!hook) continue;
          const box = el('div', { class: `kairos-tl-extra kairos-tl-extra-${place}` });
          setContent(box, hook(arg), () => '');
          lane.append(box);
          decorate(ctx, place === 'top' ? 'resourceLaneTop' : 'resourceLaneBottom', box, { resource: arg.resource });
        }
      }
      node.append(lane);
      if (info?.resource) decorate(ctx, 'resourceLane', lane, { resource: ctx.resourceApi(info.resource) });
    }
    const entry: Drawn = { node, lane, key, events: made };
    // Rows stay in document order, so that Tab follows what is on screen.
    let after: Element = lines;
    let best = -1;
    for (const [i, other] of drawn) if (i < index && i > best) [best, after] = [i, other.node];
    after.after(node);
    drawn.set(index, entry);
    for (const mark of marks) drawMark(mark, row, entry);
  }

  function update() {
    keepFocus(grid, draw);
  }

  function draw() {
    // Paper gets every row and column.
    const viewport = ctx.print ? Infinity : grid.clientHeight || window.innerHeight;
    const scrollX = ctx.print ? 0 : Math.abs(grid.scrollLeft);
    const timeView = ctx.print ? Infinity : grid.clientWidth ? Math.max(0, grid.clientWidth - area) : window.innerWidth;
    const need = uniformWindow(count, width, scrollX, timeView, 0);
    let redraw = false;
    // Columns are drawn with a margin and kept until the view leaves it.
    if (count && (need[0] < columnsShown[0] || need[1] > columnsShown[1] || !columnsShown[1])) {
      columnsShown = uniformWindow(count, width, scrollX, timeView, COLUMN_OVERSCAN);
      redraw = true;
      drawColumns();
    }
    if (!count) return;
    const [first, last] = windowOf(offsets, grid.scrollTop, viewport, ROW_OVERSCAN);
    for (const index of [...drawn.keys()]) if (redraw || index < first || index >= last) release(index);
    for (let i = first; i < last; i++) {
      let lanes: Window | null = null;
      if (rows[i].height > TALL && !ctx.print) {
        lanes = uniformWindow(rows[i].height / LANE, LANE, grid.scrollTop - offsets[i], viewport, TALL / 2);
        // Snapped, so that a small scroll does not rebuild the row.
        lanes = [Math.floor(lanes[0] / 10) * 10, Math.ceil(lanes[1] / 10) * 10];
      }
      const key = lanes ? lanes.join() : '';
      if (drawn.get(i)?.key === key) continue;
      if (drawn.has(i)) release(i);
      drawRow(i, key, lanes);
    }
    // A merged group cell is labelled on its first row and on the first row in sight.
    const leading = indexAt(offsets, grid.scrollTop + LANE / 2);
    for (const [i, { node }] of drawn) node.classList.toggle('kairos-tl-leading', i === leading);
    const shown = `${first},${last},${columnsShown}`;
    if (shown !== linksShown) {
      linksShown = shown;
      rowsShown = [first, last];
      drawLinks();
    }
    ctx.drawn();
    if ((top || bottom) && measureExtras()) {
      reflow();
      for (const index of [...drawn.keys()]) release(index);
      linksShown = '';
      draw();
    }
  }

  /** Lane content sets its own height; true when a drawn row has to change. */
  function measureExtras(): boolean {
    let changed = false;
    for (const [index, { node }] of drawn) {
      const row = rows[index];
      const size = (place: 'top' | 'bottom') =>
        Math.max(row[place], node.querySelector<HTMLElement>(`.kairos-tl-extra-${place}`)?.offsetHeight ?? 0);
      // Rows only grow, so that this settles.
      const [high, low] = [size('top'), size('bottom')];
      if (high === row.top && low === row.bottom) continue;
      row.height += high - row.top + low - row.bottom;
      row.top = high;
      row.bottom = low;
      (memory.extras ??= new Map()).set(row.id ?? '', [high, low]);
      changed = true;
    }
    return changed;
  }

  // ---- Scroll position

  const scrollTo = (time: number) => {
    const first = axis.slots[0];
    if (!first) return;
    const at = axis.position(new Date(+startOfDay(first.start) + time)) * width;
    grid.scrollLeft = rtl ? -at : at;
    update();
  };
  const key = `${view.type} ${active.start.toISOString()}`;
  update();
  if (memory.key === key) {
    grid.scrollTop = memory.top!;
    grid.scrollLeft = memory.left!;
    update();
  } else if (options.scrollTimeReset === false && memory.key?.startsWith(`${view.type} `)) {
    grid.scrollTop = memory.top!;
    grid.scrollLeft = memory.left!;
    update();
  } else if (timed) scrollTo(timeOfDay(options.scrollTime ?? '06:00'));
  else if (options.scrollTime !== undefined) scrollTo(timeOfDay(options.scrollTime));
  grid.addEventListener('scroll', update, { passive: true });
  // A new width changes every size; the margin keeps a scrollbar from causing a loop.
  const resized = () => (grid.clientWidth && Math.abs(grid.clientWidth - available) > 24 ? ctx.rerender() : update());
  const resize = typeof ResizeObserver === 'function' && !ctx.print ? new ResizeObserver(resized) : null;
  resize?.observe(grid);

  // ---- Now indicator

  const indicator = el('div', { class: 'kairos-tl-now', 'aria-hidden': 'true' });
  const wholeSlot = slot.days + slot.months + slot.years > 0 || slot.ms === 3_600_000 || slot.ms === 60_000;
  const snapNow = options.nowIndicatorSnap === true || (options.nowIndicatorSnap === 'auto' && wholeSlot);
  let filled = false;
  let mark: HTMLElement | null = null;
  const tick = () => {
    const now = ctx.now();
    let at = axis.position(now);
    const s = axis.slots[Math.min(count - 1, Math.floor(at))];
    if (!s || now < s.start || now >= s.end) return void (indicator.remove(), mark?.remove());
    if (snapNow) at = Math.floor(at);
    indicator.style.insetInlineStart = `calc(var(--kairos-area-width) + ${at * width}px)`;
    body.append(indicator);
    const place_ = () => {
      if (!mark) return;
      mark.style.insetInlineStart = `${at * width}px`;
      timeHead.append(mark);
    };
    if (filled) return place_();
    filled = true;
    fillNow(ctx, indicator, now);
    mark = nowHeader(ctx, now);
    place_();
  };
  let timer: ReturnType<typeof setInterval> | undefined;
  if (options.nowIndicator ?? true) {
    tick();
    timer = setInterval(tick, NOW_TICK);
  }

  // ---- Keyboard

  const open = rows.flatMap((row, index) => (row.info && !row.info.resource ? [] : [index]));
  const slotSpan = (time: Date, allDay: boolean, resourceId?: string): Span => {
    const start = allDay ? startOfDay(time) : time;
    return { start, end: allDay ? addDays(start, 1) : new Date(+start + snap), allDay, resourceId };
  };
  const keys: KeyGrid = {
    at(lane) {
      const first = axis.slots[Math.max(0, Math.min(count - 1, Math.floor(Math.abs(grid.scrollLeft) / width)))];
      return first ? slotSpan(first.start, !timed, lane.dataset.resourceId) : null;
    },
    step(from, dx, dy) {
      const row = rows[open[open.findIndex((i) => rows[i].id === from.resourceId) + dy]];
      if (!row) return null;
      let { start } = from;
      if (dx && !from.allDay) {
        const units = axis.position(start) + (dx * snap) / slotMs;
        if (units < 0 || units >= count) return null;
        start = new Date(Math.round(+axis.time(units) / 60_000) * 60_000);
      } else if (dx) {
        do start = addDays(start, dx);
        while (hidden.has(start.getUTCDay()));
        if (start < startOfDay(active.start) || start >= active.end) return null;
      }
      return slotSpan(start, from.allDay, row.id);
    },
    cell(target) {
      const index = rows.findIndex((row) => row.id === target.resourceId && (!row.info || !!row.info.resource));
      if (index < 0) return null;
      const room = grid.clientHeight - head.offsetHeight;
      const bottom = offsets[index + 1] - room;
      if (offsets[index] < grid.scrollTop) grid.scrollTop = offsets[index];
      else if (room > 0 && bottom > grid.scrollTop) grid.scrollTop = bottom;
      const at = axis.position(target.start) * width;
      const left = Math.abs(grid.scrollLeft);
      const shown = grid.clientWidth - area;
      if (shown > 0 && (at < left || at + width > left + shown)) grid.scrollLeft = rtl ? -at : at;
      update();
      return drawn.get(index)?.lane ?? null;
    },
    cursor(range, resourceId, edge) {
      const allDay = !timed || range.allDay;
      const time = edge === 'end' ? new Date(Math.max(+range.start, +range.end - (allDay ? 1 : snap))) : range.start;
      const last = new Date(+active.end - (allDay ? 1 : snap));
      return slotSpan(time < active.start ? active.start : time > last ? last : time, allDay, resourceId);
    },
    slots: () => true,
  };

  return {
    grid: keys,
    hit(x, y) {
      // The scroll event is asynchronous; auto scroll asks right after moving.
      update();
      if (!count || !inside(grid, x, y) || y < head.getBoundingClientRect().bottom) return null;
      const box = body.getBoundingClientRect();
      const at = y - box.top;
      const frame = grid.getBoundingClientRect();
      if (rtl ? x > frame.right - area : x < frame.left + area) return null;
      const units = ((rtl ? box.right - x : x - box.left) - area) / width;
      if (at < 0 || at >= total || units < 0 || units >= count) return null;
      const index = indexAt(offsets, at);
      const row = rows[index];
      if (row.info && !row.info.resource) return null;
      const time = axis.time(units);
      let start: Date;
      let end: Date;
      if (timed) {
        const slotStart = axis.slots[Math.floor(units)].start;
        const base = +startOfDay(slotStart) + min;
        start = new Date(base + Math.floor((+time - base) / snap) * snap);
        end = new Date(+start + snap);
      } else {
        start = startOfDay(time);
        end = addDays(start, 1);
      }
      return { start, end, allDay: !timed, resourceId: row.id, el: drawn.get(index)?.lane ?? body };
    },
    mark(markSpan, occurrence, invalid) {
      const mark: Mark = { span: markSpan, occurrence, invalid, nodes: [] };
      marks.add(mark);
      for (const [index, into] of drawn) drawMark(mark, rows[index], into);
      if (occurrence) drawLinks();
      return () => {
        marks.delete(mark);
        for (const node of mark.nodes) node.remove();
        if (occurrence) drawLinks();
      };
    },
    scrollers: () => [grid],
    scrollToTime: (time) => scrollTo(time.days * DAY_MS + time.ms),
    scrollToResource(id) {
      const index = rows.findIndex((row) => row.info?.resource?.id === id);
      if (index < 0) return;
      grid.scrollTop = offsets[index];
      update();
    },
    destroy() {
      clearInterval(timer);
      resize?.disconnect();
      more.close();
      grid.removeEventListener('scroll', update);
      // A hidden calendar has no scroll position worth keeping.
      if (grid.clientHeight) Object.assign(memory, { key, top: grid.scrollTop, left: grid.scrollLeft });
      events.unmount();
    },
  };
}
