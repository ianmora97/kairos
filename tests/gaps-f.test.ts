// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import Kairos from '../src/index';
import { marker } from '../src/date/date';
import { parseICS } from '../src/events/ics';
import { expand, MAX_INSTANCES, parseRule } from '../src/events/rrule';
import { windowsZone } from '../src/events/windows-zones';
import { dateFnsFormat, luxonFormat, momentFormat } from '../src/extras/formats';
import { googleCalendar } from '../src/extras/google-calendar';
import type { Options } from '../src/types';

let calendar: Kairos | null = null;
function make(options: Options) {
  const host = document.createElement('div');
  document.body.append(host);
  calendar = new Kairos(host, { initialDate: '2026-03-09', timeZone: 'UTC', ...options });
  calendar.render();
  return { host, calendar };
}
const all = (host: ParentNode, selector: string) => [...host.querySelectorAll<HTMLElement>(selector)];

afterEach(() => {
  calendar?.destroy();
  calendar = null;
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('format strings', () => {
  const arg = { date: new Date('2026-03-02T15:05:07.009Z'), locale: 'en', timeZone: 'Asia/Kolkata' };

  it('reads Moment, Luxon and date-fns patterns in the calendar zone', () => {
    const expected = 'Mon 2nd March 2026 8:35:07 pm +05:30';
    expect(momentFormat('ddd Do MMMM YYYY h:mm:ss a Z')(arg)).toBe(expected);
    expect(dateFnsFormat('EEE do MMMM yyyy h:mm:ss aaa xxx')(arg)).toBe(expected);
    expect(luxonFormat('ccc d LLL yy HH:mm ZZ')(arg)).toBe('Mon 2 Mar 26 20:35 +05:30');
  });

  it('keeps literal text and writes ranges', () => {
    expect(momentFormat('[Day] D')(arg)).toBe('Day 2');
    expect(luxonFormat("'Day' d")(arg)).toBe('Day 2');
    expect(dateFnsFormat("'o''clock' H")(arg)).toBe("o'clock 20");
    expect(momentFormat('D MMM', ' to ')({ ...arg, end: new Date('2026-03-05T00:00Z') })).toBe('2 Mar to 5 Mar');
  });

  it('works as a calendar option', () => {
    const { host } = make({
      initialView: 'listWeek',
      eventTimeFormat: momentFormat('HH.mm'),
      events: [{ title: 'A', start: '2026-03-09T10:00' }],
    });
    expect(host.querySelector('.kairos-event-time')!.textContent).toBe('10.00 - 11.00');
  });
});

describe('Google Calendar source', () => {
  const info = { start: new Date('2026-03-01T00:00Z'), end: new Date('2026-04-01T00:00Z'), startStr: '', endStr: '', timeZone: 'UTC' };

  it('asks for the range, follows pages and copies only known fields', async () => {
    const pages = [
      {
        items: [
          { id: '1', summary: 'Timed', start: { dateTime: '2026-03-09T10:00:00Z' }, end: { dateTime: '2026-03-09T11:00:00Z' }, htmlLink: 'javascript:alert(1)', color: 'url(x)' },
          { id: '2', status: 'cancelled', start: { date: '2026-03-10' } },
        ],
        nextPageToken: 'n',
      },
      { items: [{ id: '3', summary: 'Day', start: { date: '2026-03-11' }, end: { date: '2026-03-12' }, htmlLink: 'https://calendar.google.com/x' }] },
    ];
    const fetched = vi.fn(async (_: string, _init?: RequestInit) => new Response(JSON.stringify(pages.shift())));
    vi.stubGlobal('fetch', fetched);
    const source = googleCalendar({ calendarId: 'a@b.com', apiKey: 'KEY', color: 'teal' });
    const events = await (source.events as Function)(info);
    const url = new URL(fetched.mock.calls[0][0]);
    expect(url.pathname).toBe('/calendar/v3/calendars/a%40b.com/events');
    expect(url.searchParams.has('key')).toBe(false);
    expect(fetched.mock.calls[0][1]?.headers).toEqual({ 'X-Goog-Api-Key': 'KEY' });
    expect(url.searchParams.get('singleEvents')).toBe('true');
    expect(url.searchParams.get('timeMin')).toBe('2026-03-01T00:00:00.000Z');
    expect(new URL(fetched.mock.calls[1][0]).searchParams.get('pageToken')).toBe('n');
    expect(events.map((e: any) => [e.title, e.start, e.url])).toEqual([
      ['Timed', '2026-03-09T10:00:00Z', undefined],
      ['Day', '2026-03-11', 'https://calendar.google.com/x'],
    ]);
    expect(events[0].color).toBeUndefined();
    expect(source.color).toBe('teal');
  });

  it('reports a failure without the key', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 403 })));
    const source = googleCalendar({ calendarId: 'c', apiKey: 'SECRET' });
    await expect((source.events as Function)(info)).rejects.toThrow(/^Kairos: Google Calendar answered 403$/);
  });
});

describe('sub-daily recurrence', () => {
  const start = marker(2026, 2, 2, 9, 30);
  const run = (rule: string, from = +start, to = +marker(2030)) =>
    expand(parseRule(rule, 'UTC'), start, true, from, to).map((t) => new Date(t).toISOString().slice(5, 19));

  it('steps by hours, minutes and seconds', () => {
    expect(run('FREQ=HOURLY;INTERVAL=3;COUNT=3')).toEqual(['03-02T09:30:00', '03-02T12:30:00', '03-02T15:30:00']);
    expect(run('FREQ=MINUTELY;INTERVAL=90;COUNT=2')).toEqual(['03-02T09:30:00', '03-02T11:00:00']);
    expect(run('FREQ=SECONDLY;COUNT=2')).toEqual(['03-02T09:30:00', '03-02T09:30:01']);
  });

  it('applies BYHOUR, BYMINUTE and BYDAY', () => {
    expect(run('FREQ=HOURLY;BYMINUTE=0,45;COUNT=3')).toEqual(['03-02T09:30:00', '03-02T09:45:00', '03-02T10:00:00']);
    expect(run('FREQ=MINUTELY;INTERVAL=30;BYHOUR=9;COUNT=3')).toEqual(['03-02T09:30:00', '03-03T09:00:00', '03-03T09:30:00']);
    expect(run('FREQ=HOURLY;BYDAY=WE;COUNT=2')).toEqual(['03-02T09:30:00', '03-04T00:30:00']);
  });

  it('counts from the start when the window is later', () => {
    expect(run('FREQ=HOURLY;COUNT=20', +marker(2026, 2, 3))).toHaveLength(5);
  });

  it('caps what one range can produce, and stops rules that never match', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(run('FREQ=SECONDLY')).toHaveLength(MAX_INSTANCES);
    expect(warn).toHaveBeenCalled();
    expect(run('FREQ=SECONDLY;BYMONTH=2;BYMONTHDAY=30')).toEqual(['03-02T09:30:00']);
  });

  it('shows the instances of the visible day, far from the start', () => {
    const { calendar, host } = make({
      initialView: 'listDay',
      initialDate: '2028-06-01',
      events: [{ title: 'Ping', start: '2026-01-01T00:00', duration: '00:01', rrule: 'FREQ=MINUTELY;INTERVAL=30' }],
    });
    expect(all(host, '.kairos-event')).toHaveLength(48);
    expect(calendar.getEvents()).toHaveLength(1);
  });

  it('is refused for all-day events and by-parts of daily rules', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { host } = make({ initialView: 'listWeek', events: [{ title: 'x', start: '2026-03-09', rrule: 'FREQ=HOURLY' }] });
    expect(all(host, '.kairos-event')).toHaveLength(1);
    expect(warn).toHaveBeenCalled();
  });
});

describe('.ics', () => {
  it('maps Windows zone names', () => {
    expect(windowsZone('Romance Standard Time')).toBe('Europe/Paris');
    expect(windowsZone('UTC-11')).toBe('Pacific/Pago_Pago');
    expect(windowsZone('Mountain Standard Time (Mexico)')).toBe('America/Mazatlan');
    const [event] = parseICS('BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART;TZID="Eastern Standard Time":20260309T090000\nEND:VEVENT\nEND:VCALENDAR');
    expect(event.timeZone).toBe('America/New_York');
  });

  it('reads EXRULE', () => {
    const text = 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:1\nDTSTART:20260309T090000Z\nRRULE:FREQ=DAILY;COUNT=4\nEXRULE:FREQ=DAILY;INTERVAL=2\nEND:VEVENT\nEND:VCALENDAR';
    const { host } = make({ initialView: 'listWeek', events: parseICS(text) });
    expect(all(host, '.kairos-event')).toHaveLength(2);
  });
});

describe('resources', () => {
  const resources = [
    { id: 'a', title: 'A', eventColor: 'red' },
    { id: 'b', title: 'B' },
  ];

  it('applies feed and function settings outside resource views', () => {
    const { host } = make({ initialView: 'listWeek', resources: () => resources, events: [{ title: 'x', start: '2026-03-09', resourceId: 'a' }] });
    expect(host.querySelector<HTMLElement>('.kairos-event')!.style.getPropertyValue('--kairos-event-bg')).toBe('red');
  });

  it('marks events movable when only their resource can change', () => {
    const { host } = make({
      initialView: 'resourceTimelineDay',
      resources,
      eventResourceEditable: true,
      events: [{ title: 'x', start: '2026-03-09T09:00', resourceId: 'a' }],
    });
    expect(host.querySelector('.kairos-event')!.getAttribute('aria-keyshortcuts')).toBe('m');
  });

  it('runs class and did-mount hooks of resource parts', () => {
    const seen: string[] = [];
    const mounted = (name: string) => ({ el }: { el: HTMLElement }) => void (el.isConnected || el.parentNode ? seen.push(name) : seen.push(name));
    const { host } = make({
      initialView: 'resourceTimelineDay',
      resources: [{ id: 'a', title: 'A', site: 'N', children: [{ id: 'a1', title: 'A1' }] }],
      resourceGroupField: 'site',
      resourceLaneTopContent: () => 'top',
      resourceColumnHeaderDidMount: mounted('column'),
      resourceGroupHeaderDidMount: mounted('group'),
      resourceGroupLaneContent: () => 'g',
      resourceGroupLaneDidMount: mounted('groupLane'),
      resourceExpanderDidMount: mounted('expander'),
      resourceLaneDidMount: mounted('lane'),
      resourceLaneTopDidMount: mounted('laneTop'),
      resourceLaneClassNames: ({ resource }) => `lane-${resource.id}`,
    });
    expect([...new Set(seen)].sort()).toEqual(['column', 'expander', 'group', 'groupLane', 'lane', 'laneTop']);
    expect(host.querySelector('.lane-a')).not.toBeNull();
  });

  it('resizes resource area columns with the keyboard', () => {
    const { host } = make({
      initialView: 'resourceTimelineDay',
      resources,
      resourceAreaWidth: 300,
      resourceAreaColumns: [{ field: 'title' }, { field: 'id' }],
    });
    host.querySelector('.kairos-tl-col-resizer')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    const cells = all(host, '.kairos-tl-corner > .kairos-tl-cell');
    expect(cells.map((c) => c.style.flex)).toEqual(['166 1 166px', '134 1 134px']);
    expect(host.querySelector<HTMLElement>('.kairos-tl-row .kairos-tl-cell')!.style.flex).toBe('166 1 166px');
  });

  it('limits a constraint to the resources it names', () => {
    const moved = (eventConstraint: Options['eventConstraint']) => {
      const { calendar, host } = make({
        initialView: 'resourceTimeGridDay',
        resources,
        editable: true,
        eventConstraint,
        events: [{ id: 'x', title: 'x', start: '2026-03-09T09:00', resourceId: 'a' }],
      });
      const event = host.querySelector<HTMLElement>('.kairos-event')!;
      const press = (key: string) => (host.querySelector('.kairos-event') ?? event).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      press('m');
      press('ArrowDown');
      press('Enter');
      const hour = calendar.getEventById('x')!.start!.getUTCMinutes();
      calendar.destroy();
      return hour;
    };
    expect(moved({ resourceId: 'a' })).toBe(30);
    expect(moved({ resourceIds: ['b'] })).toBe(0);
    expect(moved([{ resourceId: 'a', startTime: '09:00', endTime: '12:00' }, { resourceId: 'b' }])).toBe(30);
  });

  it('virtualizes single columns when dates are above resources', () => {
    for (const initialView of ['resourceTimeGridWeek', 'resourceDayGridWeek']) {
      const { host, calendar } = make({
        initialView,
        datesAboveResources: true,
        resources: Array.from({ length: 30 }, (_, i) => ({ id: `r${String(i).padStart(2, '0')}`, title: `R${i}` })),
        events: [{ title: 'x', start: '2026-03-08', resourceId: 'r00' }],
      });
      const columns = all(host, '.kairos-resource-header [data-resource-id]');
      expect(columns.length).toBeGreaterThan(0);
      expect(columns.length).toBeLessThan(210);
      expect(all(host, '.kairos-week .kairos-day')).toHaveLength(columns.length);
      expect(all(host, '.kairos-event').length).toBe(1);
      calendar.destroy();
    }
  });

  it('draws timeline events at least eventMinWidth wide', () => {
    const { host } = make({ initialView: 'timelineMonth', eventMinWidth: 30, events: [{ title: 'x', start: '2026-03-02T09:00' }] });
    expect(parseFloat(host.querySelector<HTMLElement>('.kairos-event')!.style.width)).toBeGreaterThanOrEqual(30);
  });
});

describe('small additions', () => {
  it('has hooks for the all-day label, the now line and mounted links, and plain JSON', () => {
    const mounted: string[] = [];
    const { host, calendar } = make({
      initialView: 'timeGridDay',
      now: '2026-03-09T10:00',
      todayHint: 'This $0',
      allDayContent: () => 'Whole',
      nowIndicatorContent: () => 'Now',
      events: [{ id: 'j', title: 'x', start: '2026-03-09' }],
    });
    expect(host.querySelector('.kairos-allday .kairos-axis')!.textContent).toBe('Whole');
    expect(host.querySelector('.kairos-now')!.textContent).toBe('Now');
    expect(host.querySelector('.kairos-button-today')!.getAttribute('aria-label')).toBe('This day');
    expect(JSON.parse(JSON.stringify(calendar.getEventById('j'))).title).toBe('x');
    calendar.batch(() => {
      calendar.setOption('noEventsDidMount', () => void mounted.push('empty'));
      calendar.setOption('initialDate', '2030-01-01');
    });
    calendar.changeView('listDay', '2030-01-01');
    expect(mounted).toContain('empty');
  });
});
