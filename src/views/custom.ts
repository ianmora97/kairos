// A view drawn by the host. Days it marks with `data-kairos-date` take clicks, selections and drops.
import { addDays } from '../date/date';
import type { Occurrence } from '../events/store';
import { daySpan } from '../layout/segments';
import { el } from '../render/dom';
import type { CustomViewEvent, CustomViewRender } from '../types';
import { createEvents, displayOf } from './common';
import type { RenderContext } from './registry';
import { inside, type Surface } from './surface';

export function renderCustom(ctx: RenderContext, draw: CustomViewRender): Surface {
  const events = createEvents(ctx);
  const shown = [...ctx.occurrences].sort(ctx.compare).filter((o) => displayOf(ctx, o) !== 'none');
  const entry = (occurrence: Occurrence, day?: Date): CustomViewEvent => {
    const { def, start, end } = occurrence;
    return {
      event: ctx.api(def),
      start: ctx.toInstant(start),
      end: ctx.toInstant(end),
      element: () => {
        const isStart = !day || start >= day;
        const isEnd = !day || end <= addDays(day, 1);
        return events.element({ occurrence, span: daySpan(start, end), display: displayOf(ctx, occurrence) }, isStart, isEnd, 'segment');
      },
    };
  };

  const days = [];
  for (let day = ctx.range.active.start; day < ctx.range.active.end; day = addDays(day, 1)) {
    if (ctx.hidden.has(day.getUTCDay())) continue;
    const next = addDays(day, 1);
    days.push({
      date: ctx.toInstant(day),
      dateStr: day.toISOString().slice(0, 10),
      events: shown.filter((o) => o.start < next && o.end > day).map((o) => entry(o, day)),
    });
  }

  const root = el('div', { class: 'kairos-custom' });
  ctx.container.append(root);
  const cleanup = draw({ el: root, view: ctx.view, locale: ctx.locale, days, events: shown.map((o) => entry(o)) });

  const cells = () => [...root.querySelectorAll<HTMLElement>('[data-kairos-date]')];
  const dateOf = (cell: HTMLElement) => new Date(`${cell.dataset.kairosDate}T00:00:00Z`);

  return {
    hit(x, y) {
      for (const cell of cells()) {
        const start = dateOf(cell);
        if (!Number.isNaN(+start) && inside(cell, x, y)) return { start, end: addDays(start, 1), allDay: true, el: cell };
      }
      return null;
    },
    mark(span, _occurrence, invalid) {
      const { start, end } = daySpan(span.start, span.end);
      const marked = cells().filter((cell) => dateOf(cell) >= start && dateOf(cell) < end);
      const names = invalid ? ['kairos-drop-day', 'kairos-invalid'] : ['kairos-drop-day'];
      for (const cell of marked) cell.classList.add(...names);
      return () => marked.forEach((cell) => cell.classList.remove(...names));
    },
    scrollers: () => [ctx.container],
    destroy() {
      if (typeof cleanup === 'function') cleanup();
      events.unmount();
    },
  };
}
