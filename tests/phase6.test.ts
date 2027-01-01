// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import Kairos from '../src/index';
import type { Options } from '../src/types';

const made: Kairos[] = [];
function make(options: Options = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  // Sunday 2026-03-08 is the spring forward day in New York.
  const calendar = new Kairos(host, { timeZone: 'UTC', initialDate: '2026-03-09', now: '2026-03-10T12:00', ...options });
  calendar.render();
  made.push(calendar);
  return { host, calendar };
}
afterEach(() => {
  for (const calendar of made.splice(0)) calendar.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const q = (root: Element, selector: string) => root.querySelector<HTMLElement>(selector)!;
const all = (root: Element, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
const focused = () => document.activeElement as HTMLElement;
const press = (key: string, init: KeyboardEventInit = {}) =>
  focused().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
const release = (key: string) => focused().dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
const live = (root: Element) => q(root, '.kairos-live').textContent;
const cell = (root: Element, date: string) => q(root, `.kairos-day[data-date="${date}"]`);
const event = { title: 'Review', id: 'r', start: '2026-03-10T10:00', end: '2026-03-10T11:00' };

describe('keyboard', () => {
  it('has one tabbable cell and moves it with the arrows', () => {
    const dateClick = vi.fn();
    const { host } = make({ dateClick });
    expect(all(host, '[data-kairos-cell][tabindex="0"]')).toEqual([cell(host, '2026-03-10')]);
    cell(host, '2026-03-10').focus();
    press('ArrowRight');
    press('ArrowDown');
    expect(focused().dataset.date).toBe('2026-03-18');
    expect(all(host, '[data-kairos-cell][tabindex="0"]')).toEqual([focused()]);
    press('Enter');
    expect(dateClick.mock.calls[0][0].dateStr).toBe('2026-03-18');
  });

  it('jumps to the ends of the week and of the month column', () => {
    const { host } = make();
    cell(host, '2026-03-10').focus();
    press('Home');
    expect(focused().dataset.date).toBe('2026-03-08');
    press('End');
    expect(focused().dataset.date).toBe('2026-03-14');
    press('PageUp');
    expect(focused().dataset.date).toBe('2026-03-07');
    press('PageDown');
    expect(focused().dataset.date).toBe('2026-04-11');
  });

  it('finds week ends in a year that starts mid week', () => {
    const { host } = make({ initialView: 'multiMonthYear' });
    cell(host, '2026-03-10').focus();
    press('Home');
    expect(focused().dataset.date).toBe('2026-03-08');
    press('End');
    expect(focused().dataset.date).toBe('2026-03-14');
  });

  it('gives time grid columns the day cell hooks', () => {
    const { host } = make({
      initialView: 'timeGridWeek',
      dayCellClassNames: ({ isToday }) => (isToday ? 'is-now' : ''),
      dayCellContent: ({ dayNumberText, isToday }) => (isToday ? `day ${dayNumberText}` : null),
    });
    expect(all(host, '.kairos-column.is-now').map((c) => c.dataset.date)).toEqual(['2026-03-10']);
    expect(all(host, '.kairos-column-content').map((c) => c.textContent)).toEqual(['day 10']);
  });

  it('calls dayHeaderContent for timeline headers that stand for a day', () => {
    const hook = ({ text }: { text: string }) => `* ${text}`;
    const { host, calendar } = make({ initialView: 'timelineMonth', dayHeaderContent: hook });
    expect(q(host, '.kairos-tl-minor .kairos-tl-label').textContent).toMatch(/^\* /);
    expect(q(host, '.kairos-tl-major .kairos-tl-label').textContent).not.toMatch(/^\*/);
    calendar.changeView('timelineDay');
    expect(q(host, '.kairos-tl-major .kairos-tl-label').textContent).toMatch(/^\* /);
    expect(q(host, '.kairos-tl-minor .kairos-tl-label').textContent).not.toMatch(/^\*/);
  });

  it('flips the arrows right to left', () => {
    const { host } = make({ direction: 'rtl' });
    cell(host, '2026-03-10').focus();
    press('ArrowLeft');
    expect(focused().dataset.date).toBe('2026-03-11');
  });

  it('selects with Shift and arrows when Shift is released', () => {
    const select = vi.fn();
    const { host } = make({ select, selectable: true });
    cell(host, '2026-03-10').focus();
    press('ArrowRight', { shiftKey: true });
    press('ArrowRight', { shiftKey: true });
    expect(select).not.toHaveBeenCalled();
    release('Shift');
    expect(select).toHaveBeenCalledTimes(1);
    expect(select.mock.calls[0][0].endStr).toBe('2026-03-13');
  });

  it('moves an event, keeps it focused, and cancels with Escape', () => {
    const eventDrop = vi.fn();
    const eventClick = vi.fn();
    const { host, calendar } = make({ initialView: 'timeGridWeek', editable: true, events: [event], eventDrop, eventClick });
    q(host, '.kairos-event').focus();
    press('Enter');
    expect(eventClick).toHaveBeenCalledTimes(1);
    press('m');
    press('ArrowRight');
    press('Escape');
    expect(eventDrop).not.toHaveBeenCalled();
    press('m');
    press('ArrowRight');
    press('ArrowDown');
    expect(live(host)).toContain('10:30');
    press('Enter');
    expect(calendar.getEventById('r')!.startStr).toBe('2026-03-11T10:30:00Z');
    expect(eventDrop).toHaveBeenCalledTimes(1);
    expect(focused().textContent).toContain('Review');
    expect(live(host)).toContain('Saved');
    eventDrop.mock.calls[0][0].revert();
    expect(calendar.getEventById('r')!.startStr).toBe('2026-03-10T10:00:00Z');
    expect(focused().textContent).toContain('Review');
  });

  it('resizes either edge', () => {
    const eventResize = vi.fn();
    const { host, calendar } = make({ initialView: 'timeGridWeek', editable: true, events: [event], eventResize });
    q(host, '.kairos-event').focus();
    press('r');
    press('ArrowDown');
    press('Enter');
    press('R', { shiftKey: true });
    press('ArrowUp');
    press('Enter');
    expect(calendar.getEventById('r')!.toPlainObject()).toMatchObject({ start: '2026-03-10T09:30:00Z', end: '2026-03-10T11:30:00Z' });
    expect(eventResize).toHaveBeenCalledTimes(2);
  });

  it('respects constraints', () => {
    const eventDrop = vi.fn();
    const { host } = make({ editable: true, validRange: { end: '2026-03-11' }, events: [event], eventDrop });
    q(host, '.kairos-event').focus();
    press('m');
    press('ArrowRight');
    expect(live(host)).toContain('Not allowed');
    press('Enter');
    expect(eventDrop).not.toHaveBeenCalled();
  });

  it('moves between resources on a timeline', () => {
    const eventDrop = vi.fn();
    const { host } = make({
      initialView: 'resourceTimelineDay',
      initialDate: '2026-03-10',
      editable: true,
      resources: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }],
      events: [{ ...event, resourceId: 'a' }],
      eventDrop,
    });
    q(host, '.kairos-event').focus();
    press('m');
    press('ArrowDown');
    press('ArrowRight');
    press('Enter');
    expect(eventDrop.mock.calls[0][0].newResource.id).toBe('b');
    expect(eventDrop.mock.calls[0][0].event.startStr).toBe('2026-03-10T10:30:00Z'); // one half hour slot
    expect(focused().dataset.kairosResource).toBe('b');
  });

  it('links two events and reports a cycle', () => {
    const { host, calendar } = make({
      initialView: 'timelineMonth',
      dependencyCreation: true,
      events: [event, { title: 'Ship', id: 's', start: '2026-03-11T10:00' }],
    });
    const bar = (title: string) => all(host, '.kairos-bar-event').find((n) => n.textContent!.includes(title))!;
    bar('Review').focus();
    press('l');
    bar('Ship').focus();
    press('2');
    press('Enter');
    expect(calendar.getDependencies()).toMatchObject([{ fromId: 'r', toId: 's', type: 'start-to-start' }]);
    bar('Ship').focus();
    press('l');
    bar('Review').focus();
    press('Enter');
    expect(calendar.getDependencies()).toHaveLength(1);
    expect(live(host)).toContain('cycle');
  });

  it('puts events inside grid cells for assistive technology', () => {
    const { host } = make({ events: [event] });
    expect(cell(host, '2026-03-10').getAttribute('aria-owns')).toBe(q(host, '.kairos-event').id);
  });
});

describe('time zones, languages and direction', () => {
  it('keeps instants when the zone changes, and renders a daylight saving day', () => {
    const { host, calendar } = make({
      initialView: 'timeGridDay',
      initialDate: '2026-03-08',
      events: [{ id: 'x', title: 'Early', start: '2026-03-08T06:30:00Z', end: '2026-03-08T07:30:00Z' }],
    });
    calendar.setOption('timeZone', 'America/New_York');
    expect(calendar.getEventById('x')!.start!.toISOString()).toBe('2026-03-08T06:30:00.000Z');
    expect(calendar.getEventById('x')!.startStr).toBe('2026-03-08T01:30:00-05:00');
    expect(calendar.getEventById('x')!.endStr).toBe('2026-03-08T03:30:00-04:00');
    expect(q(host, '.kairos-timed-event').style.top).toBe(`${(1.5 / 24) * 100}%`);
    calendar.changeView('timelineDay');
    expect(all(host, '.kairos-bar-event')).toHaveLength(1);
    calendar.setOption('timeZone', 'Asia/Tokyo');
    expect(calendar.getEventById('x')!.startStr).toBe('2026-03-08T15:30:00+09:00');
  });

  it('moves a time dropped into the skipped hour forward', () => {
    const { calendar, host } = make({
      timeZone: 'America/New_York',
      initialView: 'timeGridDay',
      initialDate: '2026-03-08',
      editable: true,
      events: [{ id: 'x', title: 'Early', start: '2026-03-08T01:30', end: '2026-03-08T01:45' }],
    });
    q(host, '.kairos-event').focus();
    press('m');
    press('ArrowDown');
    press('ArrowDown');
    press('Enter');
    expect(calendar.getEventById('x')!.startStr).toBe('2026-03-08T03:30:00-04:00');
    expect(q(host, '.kairos-timed-event').style.top).toBe(`${(3.5 / 24) * 100}%`);
  });

  it('translates, and lets any string be replaced', () => {
    const { host, calendar } = make({ locale: 'es', dayMaxEvents: 1, events: [event, event] });
    expect(q(host, '.kairos-button-today').textContent).toBe('Hoy');
    expect(q(host, '.kairos-more').textContent).toBe('+1 más');
    calendar.setOption('strings', { today: 'Ahora', linkTypes: { 'finish-to-start': 'FS' } });
    expect(q(host, '.kairos-button-today').textContent).toBe('Ahora');
  });
});

describe('per view overrides', () => {
  it('apply to colors and callbacks', () => {
    const own = vi.fn();
    const shared = vi.fn();
    const { host } = make({ eventClick: shared, views: { dayGridMonth: { eventColor: 'red', eventClick: own } }, events: [event] });
    const node = q(host, '.kairos-event');
    node.click();
    expect(own).toHaveBeenCalledTimes(1);
    expect(shared).not.toHaveBeenCalled();
    expect(node.style.getPropertyValue('--kairos-event-bg')).toBe('red');
  });
});

describe('print and large data', () => {
  const resources = Array.from({ length: 500 }, (_, i) => ({ id: `r${i}`, title: `R${i}` }));
  const events = resources.map((r) => ({ title: `E${r.id}`, resourceId: r.id, start: '2026-03-09T09:00' }));

  it('renders everything while printing and restores afterwards', () => {
    const { host } = make({ initialView: 'resourceTimelineDay', resources, events, height: 400 });
    expect(all(host, '.kairos-tl-row').length).toBeLessThan(100);
    window.dispatchEvent(new Event('beforeprint'));
    expect(all(host, '.kairos-tl-row')).toHaveLength(500);
    expect(all(host, '.kairos-bar-event')).toHaveLength(500);
    expect(host.classList.contains('kairos-printing')).toBe(true);
    window.dispatchEvent(new Event('afterprint'));
    expect(all(host, '.kairos-tl-row').length).toBeLessThan(100);
    expect(host.classList.contains('kairos-printing')).toBe(false);
    expect(host.style.height).toBe('400px');
  });

  it('shows collapsed events while printing', () => {
    const { host } = make({ dayMaxEvents: 1, events: [event, event, event] });
    window.dispatchEvent(new Event('beforeprint'));
    expect(all(host, '.kairos-week-events .kairos-event')).toHaveLength(3);
    window.dispatchEvent(new Event('afterprint'));
    expect(all(host, '.kairos-week-events .kairos-event')).toHaveLength(1);
  });

  it('sizes the columns of a resource month by one week', () => {
    const { host } = make({ initialView: 'resourceDayGridMonth', resources, events });
    const container = q(host, '.kairos-view');
    container.scrollLeft = 56 * 7 * 250;
    container.dispatchEvent(new Event('scroll'));
    expect(q(host, '.kairos-virtual').style.getPropertyValue('--kairos-pad')).toBe(`${56 * 7 * 249}px`);
    expect(q(host, '.kairos-day').dataset.resourceId).toBe('r249');
  });

  it.each(['resourceTimeGridDay', 'resourceDayGridDay'])('virtualizes the columns of %s', (view) => {
    const { host } = make({ initialView: view, resources, events, editable: true });
    const columns = () => all(host, view.includes('Time') ? '.kairos-column' : '.kairos-day');
    expect(columns().length).toBeLessThan(40);
    expect(columns()[0].dataset.resourceId).toBe('r0');
    const container = q(host, '.kairos-view');
    container.scrollLeft = 20_000;
    container.dispatchEvent(new Event('scroll'));
    expect(columns().length).toBeLessThan(40);
    expect(columns().some((c) => c.dataset.resourceId === 'r0')).toBe(false);
    // The keyboard reaches a column that is not rendered.
    columns()[0].focus();
    const first = Number(focused().dataset.resourceId!.slice(1));
    for (let i = 0; i < 30; i++) press('ArrowRight');
    expect(focused().dataset.resourceId).toBe(`r${first + 30}`);
  });
});
