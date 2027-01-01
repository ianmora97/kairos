// @vitest-environment happy-dom
// Expected calendar behaviour: navigation, parsing, dragging, sources and methods.
import { afterEach, describe, expect, it, vi } from 'vitest';
import Kairos from '../src/index';
import type { Options } from '../src/types';

const made: Kairos[] = [];
function make(options: Options = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const calendar = new Kairos(host, { timeZone: 'UTC', initialDate: '2026-03-18', now: '2026-03-10T12:00', ...options });
  calendar.render();
  made.push(calendar);
  return { host, calendar };
}
const all = (root: Element, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
const titles = (root: Element) => all(root, '.kairos-event-title').map((n) => n.textContent);
const range = (c: Kairos) => [c.view.currentStart.toISOString().slice(0, 10), c.view.currentEnd.toISOString().slice(0, 10)];

afterEach(() => {
  for (const calendar of made.splice(0)) calendar.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('view ranges and navigation', () => {
  it('aligns a duration in weeks to the week, but not one given in days', () => {
    const views = { w: { type: 'timeGrid', duration: { weeks: 1 } }, d: { type: 'timeGrid', duration: { days: 7 } } };
    expect(range(make({ initialView: 'w', views }).calendar)).toEqual(['2026-03-15', '2026-03-22']);
    const days = make({ initialView: 'd', views }).calendar;
    expect(range(days)).toEqual(['2026-03-18', '2026-03-25']);
    days.next();
    expect(range(days)).toEqual(['2026-03-25', '2026-04-01']);
    // The preset week views are weeks.
    expect(range(make({ initialView: 'timeGridWeek' }).calendar)).toEqual(['2026-03-15', '2026-03-22']);
  });

  it('applies dayCount past hidden days', () => {
    const { calendar } = make({ initialView: 'x', weekends: false, views: { x: { type: 'timeGrid', dayCount: 4 } } });
    expect(range(calendar)).toEqual(['2026-03-18', '2026-03-24']);
  });

  it('gives a validRange function the start of today', () => {
    const validRange = vi.fn((today: Date) => ({ start: today }));
    make({ validRange });
    expect(validRange.mock.calls[0][0].toISOString()).toBe('2026-03-10T00:00:00.000Z');
  });

  it('moves by incrementDate and reports getDate', () => {
    const { calendar } = make();
    calendar.incrementDate({ months: 1 });
    expect(calendar.getDate().toISOString()).toBe('2026-04-18T00:00:00.000Z');
    calendar.prevYear();
    expect(calendar.view.title).toBe('April 2025');
  });

  it('takes a visibleRange object in changeView', () => {
    const { calendar } = make();
    calendar.changeView('timeGrid', { start: '2026-06-01', end: '2026-06-05' });
    expect(range(calendar)).toEqual(['2026-06-01', '2026-06-05']);
  });
});

describe('event parsing', () => {
  const parsed = (input: object, options: Options = {}) => make({ events: [{ id: 'a', ...input }], ...options }).calendar.getEventById('a');

  it('infers allDay', () => {
    expect(parsed({ start: '2026-03-18' })!.allDay).toBe(true);
    expect(parsed({ start: '2026-03-18', end: '2026-03-19T10:00' })!.allDay).toBe(false);
    expect(parsed({ start: '2026-03-18T10:00', allDay: true })!.startStr).toBe('2026-03-18');
    expect(parsed({ start: '2026-03-18' }, { defaultAllDay: false })!.allDay).toBe(false);
  });

  it('ignores a missing or invalid end', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const end of [undefined, 'nonsense', '2026-03-17', '2026-03-18']) expect(parsed({ start: '2026-03-18', end })!.end).toBeNull();
    expect(parsed({ start: '2026-03-18T09:00' }, { forceEventDuration: true })!.endStr).toBe('2026-03-18T10:00:00Z');
  });

  it('reads className like classNames, on events and sources', () => {
    const { host } = make({ eventSources: [{ className: 'src', events: [{ start: '2026-03-18', className: 'mine' }] }] });
    expect(host.querySelector('.kairos-event.mine.src')).not.toBeNull();
  });

  it('reads DTSTART from an rrule string, all-day without a time', () => {
    const timed = make({ events: [{ title: 'r', rrule: 'DTSTART:20260302T103000Z\nRRULE:FREQ=WEEKLY;COUNT=3' }] }).host;
    expect(titles(timed)).toHaveLength(3);
    const { calendar, host } = make({ events: [{ id: 'd', title: 'r', rrule: 'DTSTART:20260302\nRRULE:FREQ=WEEKLY;COUNT=2' }] });
    expect(titles(host)).toHaveLength(2);
    expect(calendar.getEventById('d')!.allDay).toBe(true);
  });

  it('applies nextDayThreshold in lists', () => {
    const events = [{ title: 'Late', start: '2026-03-18T22:00', end: '2026-03-19T02:00' }];
    expect(titles(make({ initialView: 'listWeek', events, nextDayThreshold: '09:00' }).host)).toHaveLength(1);
    expect(titles(make({ initialView: 'listWeek', events }).host)).toHaveLength(2);
  });

  it('keeps timed background events off day grids', () => {
    const events = [{ start: '2026-03-18T10:00', end: '2026-03-18T12:00', display: 'background' as const }];
    expect(make({ events }).host.querySelector('.kairos-bg-event')).toBeNull();
    expect(make({ events, initialView: 'timeGridWeek' }).host.querySelector('.kairos-bg-event')).not.toBeNull();
  });
});

describe('event times on screen', () => {
  const events = [{ title: 'T', start: '2026-03-18T10:00', end: '2026-03-18T11:00' }];
  const time = (view: string) => make({ initialView: view, events }).host.querySelector('.kairos-event-time')!.textContent!;

  it('shows the end in time grids and day view of the day grid only', () => {
    expect(time('dayGridMonth')).not.toMatch(/11/);
    expect(time('dayGridWeek')).not.toMatch(/11/);
    expect(time('dayGridDay')).toMatch(/11/);
    expect(time('timeGridWeek')).toMatch(/11/);
  });
});

describe('event sources', () => {
  it('passes the documented arguments to a function source, which may use callbacks', () => {
    const seen: any[] = [];
    const { host, calendar } = make({
      events: (info: any, success: (events: any[]) => void) => {
        seen.push(info);
        success([{ title: 'cb', start: '2026-03-18' }]);
      },
    });
    expect(titles(host)).toEqual(['cb']);
    expect(seen[0]).toMatchObject({ startStr: '2026-03-01T00:00:00Z', timeZone: 'UTC' });
    calendar.destroy();
  });

  it('takes a failure callback', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const eventSourceFailure = vi.fn();
    const loading = vi.fn();
    make({ eventSourceFailure, loading, events: (_: unknown, _ok: unknown, fail: (e: Error) => void) => fail(new Error('no')) });
    expect(eventSourceFailure.mock.calls[0][0].message).toBe('no');
    expect(loading.mock.calls).toEqual([[true], [false]]);
  });

  it('fetches lazily and again on refetch', () => {
    const events = vi.fn(() => []);
    const { calendar } = make({ events });
    calendar.changeView('dayGridWeek');
    expect(events).toHaveBeenCalledTimes(1);
    calendar.refetchEvents();
    expect(events).toHaveBeenCalledTimes(2);
  });

  it('adds an event to a source, `true` meaning the first, and drops it on refetch', () => {
    const { calendar, host } = make({ eventSources: [{ events: () => [] }] });
    calendar.addEvent({ title: 'added', start: '2026-03-18' }, true);
    expect(calendar.getEvents()[0].source).not.toBeNull();
    calendar.refetchEvents();
    expect(titles(host)).toEqual([]);
  });

  it('tells a source object its url and format', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('[]'));
    const { calendar } = make({ eventSources: [{ id: 'j', url: '/feed' }, { id: 'a', events: [] }] });
    expect(calendar.getEventSourceById('j')).toMatchObject({ url: '/feed', format: 'json' });
    expect(calendar.getEventSourceById('a')).toMatchObject({ url: '', format: null });
  });
});

describe('more links', () => {
  const events = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((title) => ({ title, start: '2026-03-18' }));

  it('limits the all-day row of a time grid to five rows with `true`', () => {
    const { host } = make({ initialView: 'timeGridWeek', events, dayMaxEvents: true });
    expect(titles(host)).toHaveLength(4);
    expect(host.querySelector('.kairos-more')!.textContent).toBe('+3 more');
  });

  it('hands moreLinkClick the segments and follows the view it returns', () => {
    const moreLinkClick = vi.fn(() => 'day');
    const { host, calendar } = make({ events, dayMaxEvents: 2, moreLinkClick });
    host.querySelector<HTMLElement>('.kairos-more')!.click();
    const info = (moreLinkClick.mock.calls as any)[0][0];
    expect(info.allSegs).toHaveLength(7);
    expect(info.hiddenSegs).toHaveLength(5);
    expect(info.allSegs[0].event.title).toBe('a');
    expect(calendar.view.type).toBe('timeGridDay');
    expect(calendar.getDate().getUTCDate()).toBe(18);
  });

  it('takes a view name as moreLinkClick', () => {
    const { host, calendar } = make({ events, dayMaxEvents: 2, moreLinkClick: 'listWeek' });
    host.querySelector<HTMLElement>('.kairos-more')!.click();
    expect(calendar.view.type).toBe('listWeek');
  });
});

describe('event and calendar methods', () => {
  const one = { id: 'a', groupId: 'g', title: 'A', start: '2026-03-18T10:00', end: '2026-03-18T11:00' };
  const two = { id: 'b', groupId: 'g', title: 'B', start: '2026-03-19T10:00', end: '2026-03-19T11:00' };

  it('moves and changes the whole group with setters', () => {
    const { calendar } = make({ events: [one, two] });
    const a = () => calendar.getEventById('a')!;
    const b = () => calendar.getEventById('b')!;
    a().setStart('2026-03-18T09:00');
    expect(b().startStr).toBe('2026-03-19T09:00:00Z');
    a().setProp('title', 'Both');
    expect(b().title).toBe('Both');
    a().setAllDay(true);
    expect(b().allDay).toBe(true);
  });

  it('keeps the object it was called on up to date', () => {
    const { calendar } = make({ events: [one] });
    const event = calendar.getEventById('a')!;
    event.setEnd('2026-03-18T12:00');
    expect(event.endStr).toBe('2026-03-18T12:00:00Z');
  });

  it('maintains the duration across all-day when asked', () => {
    const { calendar } = make({ events: [{ id: 'a', start: '2026-03-18T00:00', end: '2026-03-20T00:00' }] });
    calendar.getEventById('a')!.setAllDay(true, { maintainDuration: true });
    expect(calendar.getEventById('a')!.endStr).toBe('2026-03-20');
  });

  it('serialises with collapsed extended props', () => {
    const { calendar } = make({ events: [{ ...one, room: 1 }] });
    expect(calendar.getEventById('a')!.toPlainObject({ collapseExtendedProps: true })).toMatchObject({ room: 1 });
  });

  it('fires eventAdd, eventChange, eventRemove and eventsSet in order', () => {
    const calls: string[] = [];
    const log = (name: string) => () => calls.push(name);
    const { calendar } = make({ eventAdd: log('add'), eventChange: log('change'), eventRemove: log('remove'), eventsSet: log('set') });
    calls.length = 0;
    const event = calendar.addEvent(one)!;
    event.setProp('title', 'x');
    event.remove();
    expect(calls.filter((c) => c !== 'set')).toEqual(['add', 'change', 'remove']);
    expect(calls.filter((c) => c === 'set')).toHaveLength(3);
  });

  it('selects from an object and unselects before a new selection and on navigation', () => {
    const calls: string[] = [];
    const select = vi.fn(() => calls.push('select'));
    const unselect = vi.fn((_: any) => calls.push('unselect'));
    const { calendar } = make({ selectable: true, select, unselect });
    calendar.select({ start: '2026-03-18', end: '2026-03-20' });
    expect((select.mock.calls as any)[0][0]).toMatchObject({ startStr: '2026-03-18', endStr: '2026-03-20', allDay: true });
    calendar.select('2026-03-21');
    calendar.next();
    expect(calls).toEqual(['select', 'unselect', 'select', 'unselect']);
    expect(unselect.mock.calls[0][0].jsEvent).toBeNull();
  });

  it('reports datesSet with offset strings and the time zone', () => {
    const datesSet = vi.fn();
    make({ datesSet, timeZone: 'America/New_York', initialView: 'dayGridDay' });
    expect(datesSet.mock.calls[0][0]).toMatchObject({ startStr: '2026-03-18T00:00:00-04:00', timeZone: 'America/New_York' });
  });
});

describe('resources', () => {
  const resources = [
    { id: 'b', title: 'Bee' },
    { id: 'a', title: 'Ay', children: [{ id: 'a1', title: 'Child' }] },
  ];
  const rows = (host: Element) => all(host, '.kairos-tl-resource .kairos-resource-title, .kairos-resource-title').map((n) => n.textContent);

  it('orders by id, collapses, and filters to resources with events in range', () => {
    const { host } = make({ initialView: 'resourceTimelineDay', resources });
    expect(rows(host)).toEqual(['Ay', 'Child', 'Bee']);
    expect(rows(make({ initialView: 'resourceTimelineDay', resources, resourcesInitiallyExpanded: false }).host)).toEqual(['Ay', 'Bee']);
    const filtered = make({ initialView: 'resourceTimelineDay', resources, filterResourcesWithEvents: true, events: [{ resourceId: 'a1', start: '2026-03-18T10:00' }] });
    expect(rows(filtered.host)).toEqual(['Ay', 'Child']);
  });
});
