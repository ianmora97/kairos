// Agenda: events grouped under each day they touch.
import { addDays, startOfWeek } from '../date/date';
import type { Occurrence } from '../events/store';
import { daySpan } from '../layout/segments';
import { el, setContent } from '../render/dom';
import { addClasses, classes, hook, innerOf } from '../render/hooks';
import { createEvents, displayOf, headerHooks, intersect, navLink, wholeDays } from './common';
import type { RenderContext } from './registry';
import type { Surface } from './surface';

const UNLISTED = ['none', 'background', 'inverse-background'];

export function renderList(ctx: RenderContext): Surface {
  const { container, options, strings, view, hidden } = ctx;
  const events = createEvents(ctx);
  const window = intersect(ctx.range.active, ctx.validRange);

  const days = new Map<number, Occurrence[]>();
  for (const occurrence of [...ctx.occurrences].sort(ctx.compare)) {
    if (UNLISTED.includes(displayOf(ctx, occurrence))) continue;
    const span = intersect(wholeDays(ctx, occurrence), window);
    for (let day = span.start; day < span.end; day = addDays(day, 1)) {
      if (hidden.has(day.getUTCDay())) continue;
      const list = days.get(+day);
      if (list) list.push(occurrence);
      else days.set(+day, [occurrence]);
    }
  }

  const time = (date: Date) => ctx.fmt(options.eventTimeFormat ?? { hour: 'numeric', minute: '2-digit' }, date);
  let lastWeek = '';
  const item = (occurrence: Occurrence, day: Date) => {
    const { def, start, end } = occurrence;
    const next = addDays(day, 1);
    const isStart = start >= day;
    const isEnd = end <= next;
    let text = '';
    if (options.displayEventTime ?? true) {
      if (def.allDay || (start <= day && end >= next)) text = strings.allDay;
      else {
        const until = !isEnd || (options.displayEventEnd ?? true) ? ` - ${isEnd ? time(end) : ''}` : '';
        text = `${isStart ? time(start) : ''}${until}`.trim();
      }
    }
    const display = displayOf(ctx, occurrence);
    const span = daySpan(start, end);
    return events.element({ occurrence, span, display }, isStart, isEnd, 'list', false, text);
  };

  const sections = [...days.keys()]
    .sort((a, b) => a - b)
    .map((key) => {
      const day = new Date(key);
      const main = options.listDayFormat ?? { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' };
      const text = main ? ctx.fmt(main, day) : '';
      const header = el('div', { class: 'kairos-list-day-header', role: 'heading', 'aria-level': Math.min(6, (options.headingLevel ?? 2) + 1) });
      const mounted = headerHooks(ctx, header, day, text, ['dayHeader', 'listDayHeader']);
      const arg = { date: ctx.toInstant(day), text, view };
      setContent(header, options.listDayHeaderContent?.({ ...arg, level: 0 }) ?? options.dayHeaderContent?.(arg), () => text);
      navLink(ctx, header, 'day', day);
      const alt = options.listDayAltFormat ? ctx.fmt(options.listDayAltFormat, day) : '';
      // The number goes on the first listed day of each week.
      const week = options.weekNumbers ? ctx.weekText(Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(day, options.firstDay ?? strings.firstDay), i))) : '';
      const side = [alt, week !== lastWeek ? week : ''].filter(Boolean).join(' \u00b7 ');
      lastWeek = week;
      // `listDayHeaderInnerClass` is for each side of the header.
      const sides = classes(options, ['listDayHeader'], 'Inner', arg);
      if (sides.length) addClasses(innerOf(header), sides);
      if (side) {
        const node = el('span', { class: 'kairos-list-day-alt' });
        setContent(node, alt ? options.listDayHeaderContent?.({ ...arg, text: side, level: 1 }) : undefined, () => side);
        addClasses(node, sides);
        header.append(node);
      }
      mounted();
      const today = key === +ctx.today ? ' kairos-day-today' : '';
      return el(
        'div',
        { class: `kairos-list-day${today}`, 'data-date': day.toISOString().slice(0, 10) },
        header,
        el('ul', { class: 'kairos-list-events' }, ...days.get(key)!.map((o) => el('li', {}, item(o, day)))),
      );
    });

  if (!sections.length) {
    const empty = el('div', { class: 'kairos-list-empty' });
    setContent(empty, options.noEventsContent?.({ view }), () => strings.noEvents);
    sections.push(empty);
    hook(options, ['noEvents'], empty, { view });
  }
  if (ctx.stickyHead) container.classList.add('kairos-sticky-list');
  container.append(el('div', { class: 'kairos-list', role: 'region', 'aria-label': view.title }, ...sections));

  // Lists have no drop targets, so nothing can be dragged or selected here.
  return {
    hit: () => null,
    mark: () => () => {},
    scrollers: () => [container],
    destroy: () => events.unmount(),
  };
}
