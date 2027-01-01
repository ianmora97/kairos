import { addDays } from '../date/date';
import { gaps } from '../layout/timegrid';
import { daySpan } from '../layout/segments';
import { el } from '../render/dom';
import { collectItems, createEvents, dayHeader, dayRow, intersect, inverseGroups, navLink, resourceHeader, fillWeekNumber } from './common';
import { rowsOf } from './resource-area';
import type { RenderContext } from './registry';
import { sizeColumns } from './columns';
import { dayKeys, inside, type Surface } from './surface';

export function renderDayGrid(ctx: RenderContext): Surface {
  const { container, options, strings, hidden, view } = ctx;
  const { current, active } = ctx.range;

  const days: Date[] = [];
  for (let d = active.start; d < active.end; d = addDays(d, 1)) if (!hidden.has(d.getUTCDay())) days.push(d);
  const columns = Math.max(1, Math.min(days.length, 7 - hidden.size));
  const rows: Date[][] = [];
  for (let i = 0; i < days.length; i += columns) rows.push(days.slice(i, i + columns));

  const byMonth = ctx.config.duration.months > 0 || ctx.config.duration.years > 0;
  const showOther = options.showNonCurrentDates ?? true;
  // Days on which events are drawn.
  const drawable = byMonth && !showOther ? intersect(ctx.validRange, current) : ctx.validRange;
  const { items, backgrounds } = collectItems(ctx, drawable);

  // Inverse background: shade every day not covered by any event of the group.
  const all = ctx.config.family.resources ? rowsOf(ctx, false).flatMap((r) => (r.resource ? [r.resource] : [])) : undefined;
  // With dates above, the virtualized columns are dates and resources together, not resources.
  const window = ctx.columns;
  const above = !!all && !!options.datesAboveResources;
  const resources = window && !above ? all!.slice(window.first, window.last) : all;
  for (const { def, covered } of inverseGroups(ctx)) {
    // Each resource has its own uncovered days.
    for (const resourceId of resources ? resources.map((r) => r.id) : [undefined]) {
      if (resourceId !== undefined && def.resourceIds.length && !def.resourceIds.includes(resourceId)) continue;
      const own = covered.filter((o) => resourceId === undefined || !o.def.resourceIds.length || o.def.resourceIds.includes(resourceId));
      for (const gap of gaps(active, own.map((o) => daySpan(o.start, o.end)))) {
        const span = intersect(gap, drawable);
        const occurrence = { def, ...span };
        if (span.start < span.end) backgrounds.push({ occurrence, span, display: 'inverse-background', resourceId });
      }
    }
  }

  const events = createEvents(ctx);
  const weekNumbers = !!options.weekNumbers;
  const corner = weekNumbers
    ? el('div', { class: 'kairos-week-number', role: 'columnheader', 'aria-label': strings.weekLong })
    : null;

  // "As many as fit" needs a height that does not come from the events: a ratio or a set height.
  const fit =
    (options.dayMaxEvents === true || options.dayMaxEventRows === true) &&
    (!!container.style.aspectRatio || container.classList.contains('kairos-view-scroll'));

  const headers = () => {
    const lead = () => (weekNumbers ? el('div', { class: 'kairos-week-number' }) : null);
    const week = rows[0] ?? [];
    const shown = options.dayHeaders ?? true;
    if (above) {
      let cells = week.flatMap((day) => resources!.map((resource) => ({ resource, date: day })));
      if (window) cells = cells.slice(window.first, window.last);
      const dates = week.filter((day) => cells.some((c) => c.date === day));
      const spans = dates.map((day) => cells.filter((c) => c.date === day).length);
      return [shown && dayHeader(ctx, dates, corner, false, spans), resourceHeader(ctx, cells.map(({ resource }) => ({ resource })), 1, lead())];
    }
    return [
      resources && resourceHeader(ctx, resources.map((resource) => ({ resource })), columns, lead()),
      shown && dayHeader(ctx, (resources ?? [null]).flatMap(() => week), corner, false),
    ];
  };

  const weeks = rows.map((row) => {
    const week = ctx.weekOf(row);
    const lead = weekNumbers ? el('div', { class: 'kairos-week-number', role: 'rowheader', 'aria-label': `${strings.weekLong} ${week}` }) : null;
    if (lead) {
      const mounted = fillWeekNumber(ctx, lead, row, 'inlineWeekNumber');
      navLink(ctx, lead, 'week', row[0]);
      mounted();
    }
    return dayRow(ctx, events, { days: row, items, backgrounds, lead, numbers: true, resources, window: above ? window : undefined, fit });
  });

  const grid = el(
    'div',
    {
      class: `kairos-daygrid${fit ? ' kairos-daygrid-fit' : ''}${weekNumbers ? ' kairos-with-week-numbers' : ''}${resources ? ' kairos-with-resources' : ''}`,
      role: 'grid',
      'aria-label': view.title,
    },
    // One block, so that both header rows can stick together.
    ...(ctx.stickyHead ? [el('div', { class: 'kairos-daygrid-head', role: 'rowgroup' }, ...headers())] : headers()),
    ...weeks.map((w) => w.el),
  );
  if (options.dayMinWidth && !resources) grid.classList.add('kairos-min-width');
  const shown = above && window ? window.last - window.first : columns * (resources?.length ?? 1);
  grid.style.setProperty('--kairos-columns', String(shown));
  // Virtualized columns already have their width.
  if (options.dayMinWidth && !ctx.columns) grid.style.minWidth = `${columns * (resources?.length ?? 1) * options.dayMinWidth}px`;
  sizeColumns(grid, ctx, weekNumbers ? '2.5rem' : '', shown);
  container.append(grid);
  let resize: ResizeObserver | undefined;
  if (fit) {
    for (const week of weeks) week.fit();
    if (typeof ResizeObserver === 'function') {
      resize = new ResizeObserver(() => weeks.some((w) => w.stale()) && ctx.rerender());
      resize.observe(grid);
    }
  }

  return {
    grid: dayKeys(container, days, columns, all?.map((r) => r.id), 0, above),
    hit(x, y) {
      if (container.classList.contains('kairos-view-scroll') && !inside(container, x, y)) return null;
      for (const week of weeks) {
        const hit = week.hit(x, y);
        if (hit) return hit;
      }
      return null;
    },
    mark(span, occurrence, invalid) {
      // Blank cells of other months show nothing.
      if (byMonth && !showOther) {
        const cut = intersect(span, current);
        if (cut.start >= cut.end) return () => {};
        span = { ...span, ...cut };
      }
      const removes = weeks.map((w) => w.mark(span, occurrence, invalid));
      return () => removes.forEach((remove) => remove());
    },
    scrollers: () => [container],
    destroy() {
      resize?.disconnect();
      for (const week of weeks) week.destroy();
      events.unmount();
    },
  };
}
