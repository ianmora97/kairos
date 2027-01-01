// A grid of mini months, each one an ordinary day grid limited to its own days.
import { addDays, addMonths, overlaps, startOfMonth, startOfWeek } from '../date/date';
import { el } from '../render/dom';
import { hook } from '../render/hooks';
import { renderDayGrid } from './daygrid';
import type { RenderContext } from './registry';
import { dayKeys, inside, type Surface } from './surface';

export function renderMultiMonth(ctx: RenderContext): Surface {
  const { container, options, strings } = ctx;
  const { current } = ctx.range;
  const firstDay = options.firstDay ?? strings.firstDay;
  const years = current.start.getUTCFullYear() !== addDays(current.end, -1).getUTCFullYear();
  const wrap = el('div', { class: 'kairos-multimonth' });
  if (options.multiMonthMaxColumns) wrap.style.setProperty('--kairos-month-columns', String(options.multiMonthMaxColumns));
  if (options.singleMonthMinWidth !== undefined) wrap.style.setProperty('--kairos-month-min', `${options.singleMonthMinWidth}px`);
  container.append(wrap);

  const months: Surface[] = [];
  for (let start = startOfMonth(current.start); start < current.end; start = addMonths(start, 1)) {
    const end = addMonths(start, 1);
    const active = { start: startOfWeek(start, firstDay), end: addDays(startOfWeek(addDays(end, -1), firstDay), 7) };
    const title = ctx.fmt(options.singleMonthTitleFormat ?? (years ? { month: 'long', year: 'numeric' } : { month: 'long' }), start);
    const heading = el(`h${Math.min(6, (options.headingLevel ?? 2) + 1)}` as 'h3', { class: 'kairos-month-title' }, title);
    const box = el('div', { class: 'kairos-month' }, heading);
    wrap.append(box);
    const arg = { date: ctx.toInstant(start), view: ctx.view, isFirst: +start === +startOfMonth(current.start), isLast: end >= current.end };
    hook(options, ['singleMonthHeader'], heading, arg);
    months.push(
      renderDayGrid({
        ...ctx,
        stickyHead: false,
        container: box,
        config: { family: ctx.config.family, duration: { years: 0, months: 1, days: 0, ms: 0 } },
        range: { current: { start, end }, active },
        // Neighboring days are blank, so that no event is drawn twice.
        options: { ...options, showNonCurrentDates: false },
        occurrences: ctx.occurrences.filter((o) => overlaps(o, { start, end })),
      }),
    );
    box.lastElementChild!.setAttribute('aria-label', title);
    hook(options, ['singleMonth'], box, arg);
  }

  const days: Date[] = [];
  for (let d = current.start; d < current.end; d = addDays(d, 1)) if (!ctx.hidden.has(d.getUTCDay())) days.push(d);

  let offset = 0;
  for (let d = startOfWeek(current.start, firstDay); d < current.start; d = addDays(d, 1)) if (!ctx.hidden.has(d.getUTCDay())) offset++;

  return {
    grid: dayKeys(container, days, 7 - ctx.hidden.size, undefined, offset),
    hit(x, y) {
      if (container.classList.contains('kairos-view-scroll') && !inside(container, x, y)) return null;
      for (const month of months) {
        const hit = month.hit(x, y);
        if (hit) return hit;
      }
      return null;
    },
    mark(span, occurrence, invalid) {
      const removes = months.map((m) => m.mark(span, occurrence, invalid));
      return () => removes.forEach((remove) => remove());
    },
    scrollers: () => [container],
    destroy: () => months.forEach((m) => m.destroy()),
  };
}
