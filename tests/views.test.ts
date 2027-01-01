// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import Kairos from '../src/index';
import type { Options } from '../src/types';

const made: Kairos[] = [];
function make(options: Options = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const calendar = new Kairos(host, { timeZone: 'UTC', initialDate: '2026-03-15', now: '2026-03-10T12:00', ...options });
  calendar.render();
  made.push(calendar);
  return { host, calendar };
}
const q = (root: Element, selector: string) => root.querySelector<HTMLElement>(selector)!;
const all = (root: Element, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
const listed = (host: Element) =>
  all(host, '.kairos-list-day').map(
    (day) =>
      `${day.dataset.date!.slice(5)} ${all(day, '.kairos-list-event')
        .map((e) => `${q(e, '.kairos-event-title').textContent}[${q(e, '.kairos-event-time').textContent}]`)
        .join(' ')}`,
  );

afterEach(() => {
  for (const calendar of made.splice(0)) calendar.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('list views', () => {
  it('groups by day, repeats multi-day events and reports clicks', () => {
    const eventClick = vi.fn();
    const { host, calendar } = make({
      initialView: 'listWeek',
      eventClick,
      eventTimeFormat: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
      events: [
        { title: 'Night', start: '2026-03-16T22:00', end: '2026-03-18T02:00' },
        { title: 'Call', start: '2026-03-16T09:00', end: '2026-03-16T10:00' },
        { title: 'Hidden', start: '2026-03-17', display: 'background' },
        { title: 'Outside', start: '2026-03-30' },
      ],
    });
    expect(listed(host)).toEqual(['03-16 Call[09:00 - 10:00] Night[22:00 -]', '03-17 Night[all-day]', '03-18 Night[- 02:00]']);
    q(host, '.kairos-list-event').click();
    expect(eventClick.mock.calls[0][0].event.title).toBe('Call');
    expect(q(host, '.kairos-event-draggable')).toBeNull();
    calendar.next();
    expect(listed(host)).toEqual([]);
    expect(q(host, '.kairos-list-empty').textContent).toBe('No events to display');
    calendar.changeView('listMonth');
    expect(listed(host)).toHaveLength(4);
    expect(calendar.view.title).toBe('March 2026');
    calendar.changeView('listYear');
    expect(calendar.view.title).toBe('2026');
    calendar.changeView('listDay', '2026-03-17');
    expect(listed(host)).toEqual(['03-17 Night[all-day]']);
  });

  it('applies hooks and custom list views', () => {
    const { host } = make({
      initialView: 'agenda',
      views: { agenda: { type: 'list', duration: { days: 3 }, buttonText: 'Agenda' } },
      headerToolbar: { end: 'agenda,listWeek' },
      noEventsContent: () => 'Free',
    });
    expect(q(host, '.kairos-list-empty').textContent).toBe('Free');
    expect(all(host, '.kairos-button').map((b) => b.textContent)).toEqual(['Agenda', 'Week list']);
  });
});

describe('multi-month view', () => {
  it('shows one month grid per month without repeating events', () => {
    const { host, calendar } = make({
      initialView: 'multiMonthYear',
      dayMaxEvents: 1,
      events: [
        { title: 'Edge', start: '2026-03-31', end: '2026-04-02' },
        { title: 'One', start: '2026-05-05' },
        { title: 'Two', start: '2026-05-05' },
      ],
    });
    expect(all(host, '.kairos-month')).toHaveLength(12);
    expect(calendar.view.title).toBe('2026');
    expect(all(host, '.kairos-event-title').filter((e) => e.textContent === 'Edge')).toHaveLength(2);
    expect(q(host, '.kairos-more').textContent).toBe('+1 more');
    calendar.next();
    expect(calendar.view.title).toBe('2027');
  });

  it('supports any number of months and custom day grid and time grid views', () => {
    const { host, calendar } = make({
      initialView: 'quarter',
      views: {
        quarter: { type: 'multiMonth', duration: { months: 3 } },
        fourDays: { type: 'timeGrid', dayCount: 4 },
        fortnight: { type: 'dayGrid', duration: { weeks: 2 } },
      },
    });
    expect(all(host, '.kairos-month-title').map((e) => e.textContent)).toEqual(['March', 'April', 'May']);
    calendar.changeView('fourDays');
    expect(all(host, '.kairos-column')).toHaveLength(4);
    calendar.changeView('fortnight');
    expect(all(host, '.kairos-week')).toHaveLength(2);
  });
});

describe('recurring events in the calendar', () => {
  const weekly = { id: 's', title: 'Sync', start: '2026-03-02T10:00', end: '2026-03-02T11:00', rrule: 'FREQ=WEEKLY' };
  const starts = (calendar: Kairos) => {
    const out: string[] = [];
    calendar.setOption('eventDidMount', ({ event }) => out.push(event.startStr.slice(5, 16)));
    calendar.setOption('eventDidMount', undefined);
    return out;
  };

  it('changes one occurrence through an override that revert() undoes', () => {
    const clicked = vi.fn();
    const changed = vi.fn();
    const { host, calendar } = make({ initialView: 'listMonth', eventClick: clicked, eventChange: changed, events: [weekly] });
    const click = (index: number) => {
      all(host, '.kairos-list-event')[index].click();
      return clicked.mock.lastCall![0].event;
    };
    const second = click(1);
    expect([second.startStr, second.recurrenceId]).toEqual(['2026-03-09T10:00:00Z', '2026-03-09T10:00:00Z']);

    second.setDates('2026-03-10T15:00', '2026-03-10T16:00');
    expect(starts(calendar)).toEqual(['03-02T10:00', '03-10T15:00', '03-16T10:00', '03-23T10:00', '03-30T10:00']);
    // Still the same occurrence of the series.
    expect(click(1).recurrenceId).toBe('2026-03-09T10:00:00Z');
    changed.mock.calls[0][0].revert();
    expect(starts(calendar)[1]).toBe('03-09T10:00');

    click(0).remove();
    expect(starts(calendar)).toHaveLength(4);
    expect(calendar.getEventById('s')!.toPlainObject()).toMatchObject({ rrule: 'FREQ=WEEKLY', exdate: ['2026-03-02T10:00:00Z'] });
  });

  it('changes the whole series through its definition, keeping overrides and exdates', () => {
    const changed = vi.fn();
    const { calendar } = make({
      initialView: 'listMonth',
      eventChange: changed,
      events: [{ ...weekly, exdate: '2026-03-09', overrides: [{ recurrenceId: '2026-03-16', start: '2026-03-17T08:00' }] }],
    });
    const series = calendar.getEventById('s')!;
    series.setDates('2026-03-02T12:00', '2026-03-02T13:00');
    expect(starts(calendar)).toEqual(['03-02T12:00', '03-17T08:00', '03-23T12:00', '03-30T12:00']);
    series.setProp('title', 'Renamed');
    expect(all(document.body, '.kairos-event-title').map((e) => e.textContent)).toEqual(Array(4).fill('Renamed'));
    changed.mock.calls[1][0].revert();
    changed.mock.calls[0][0].revert();
    expect(starts(calendar)).toEqual(['03-02T10:00', '03-17T08:00', '03-23T10:00', '03-30T10:00']);
  });
});
