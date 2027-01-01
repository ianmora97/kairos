// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import Kairos from '../src/index';
import { limitRows, type Segment } from '../src/layout/segments';
import { layoutColumns, overflowGroups } from '../src/layout/timegrid';
import type { Options } from '../src/types';

const made: Kairos[] = [];
function make(options: Options = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const calendar = new Kairos(host, { timeZone: 'UTC', initialDate: '2026-03-02', now: '2026-03-02T12:00', ...options });
  calendar.render();
  made.push(calendar);
  return { host, calendar };
}
const q = (root: Element, selector: string) => root.querySelector<HTMLElement>(selector)!;
const all = (root: Element, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
const titles = (root: Element, selector: string) => all(root, `${selector} .kairos-event-title`).map((n) => n.textContent);
const settle = () => new Promise((r) => setTimeout(r));
const same = (count: number, extra = {}) =>
  Array.from({ length: count }, (_, i) => ({ title: 'abcdefgh'[i], start: '2026-03-02T10:00', end: '2026-03-02T11:00', ...extra }));

afterEach(() => {
  for (const calendar of made.splice(0)) calendar.destroy();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('row and stack limits', () => {
  const seg = (lane: number, first = 0, last = first) => ({ item: 0, first, last, lane, isStart: true, isEnd: true }) as Segment<number>;

  it('counts the link as a row, also in columns a spanning event leaves', () => {
    expect(limitRows([seg(0), seg(1)], 1, Infinity, 2).limits).toEqual([2]);
    expect(limitRows([seg(0), seg(1), seg(2)], 1, Infinity, 2).hidden[0]).toHaveLength(2);
    // The second lane spans both columns; only the first overflows, yet both lose it.
    const result = limitRows([seg(0, 0, 0), seg(0, 1, 1), seg(1, 0, 1), seg(2, 0, 0)], 2, Infinity, 2);
    expect(result.limits).toEqual([1, 1]);
    expect(result.hidden.map((h) => h.length)).toEqual([2, 1]);
    expect(limitRows([seg(0), seg(1), seg(2)], 1, 2, Infinity).limits).toEqual([2]);
  });

  it('hides columns past the limit and groups what overlaps', () => {
    const items = [{ start: 0, end: 10 }, { start: 0, end: 5 }, { start: 2, end: 8 }, { start: 20, end: 30 }];
    const boxes = layoutColumns(items, false, () => 1);
    expect(boxes.map((b) => !!b.hidden)).toEqual([false, true, true, false]);
    expect(boxes[0].width).toBe(1);
    expect(overflowGroups([items[1], items[2], { start: 9, end: 12 }])).toEqual([
      { start: 0, end: 8, num: 2 },
      { start: 9, end: 12, num: 1 },
    ]);
  });

  it('fits day cells to their height and counts rows', () => {
    // happy-dom does not lay out: rows are 72px tall and events fall back to 20px.
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('kairos-week') ? 72 : 0;
    });
    const events = ['a', 'b', 'c', 'd', 'e'].map((title) => ({ title, start: '2026-03-02' }));
    const fitted = make({ dayMaxEvents: true, events }).host;
    expect(titles(fitted, '.kairos-week-events')).toEqual(['a', 'b']);
    expect(q(fitted, '.kairos-more').textContent).toBe('+3 more');
    expect(q(fitted, '.kairos-daygrid').classList.contains('kairos-daygrid-fit')).toBe(true);
    const rows = make({ dayMaxEventRows: 3, events }).host;
    expect(titles(rows, '.kairos-week-events')).toEqual(['a', 'b']);
    // Without a height to fit into, everything shows.
    const auto = make({ dayMaxEventRows: true, height: 'auto', initialView: 'dayGridWeek', events }).host;
    expect(titles(auto, '.kairos-week-events')).toHaveLength(5);
  });

  it('collapses a time grid stack into "+N" with a working popover', () => {
    const moreLinkClick = vi.fn();
    const eventClick = vi.fn();
    const { host } = make({ initialView: 'timeGridDay', eventMaxStack: 2, events: same(4), moreLinkClick, eventClick });
    expect(titles(host, '.kairos-column')).toEqual(['a', 'b']);
    const more = q(host, '.kairos-more-chip');
    expect([more.textContent, more.getAttribute('aria-label')]).toEqual(['+2', '+2 more']);
    more.click();
    expect(moreLinkClick.mock.calls[0][0].events).toHaveLength(4);
    expect(titles(host, '.kairos-popover')).toEqual(['a', 'b', 'c', 'd']);
    q(host, '.kairos-popover .kairos-event').click();
    expect(eventClick).toHaveBeenCalledTimes(1);
    expect(q(host, '.kairos-dialog')).not.toBeNull();
  });

  it('collapses three or more overlaps only where the column is narrow', () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(360);
    const narrow = make({ initialView: 'timeGridWeek', events: same(3) }).host;
    expect(titles(narrow, '.kairos-column')).toEqual(['a']);
    expect(q(narrow, '.kairos-more-chip').textContent).toBe('+2');
    expect(titles(make({ initialView: 'timeGridWeek', events: same(2) }).host, '.kairos-column')).toHaveLength(2);
    expect(titles(make({ initialView: 'timeGridWeek', eventStackMinWidth: 0, events: same(3) }).host, '.kairos-column')).toHaveLength(3);
    width.mockReturnValue(1100);
    expect(titles(make({ initialView: 'timeGridWeek', events: same(3) }).host, '.kairos-column')).toHaveLength(3);
  });

  it('stacks timeline bars up to eventMaxStack', () => {
    const { host } = make({ initialView: 'timelineDay', eventMaxStack: 1, events: same(3), scrollTime: '09:00' });
    expect(titles(host, '.kairos-tl-lane')).toEqual(['a']);
    q(host, '.kairos-tl-lane .kairos-more').click();
    expect(titles(host, '.kairos-popover')).toEqual(['a', 'b', 'c']);
  });
});

describe('nav links', () => {
  it('goes to the day or week, or calls the host', () => {
    const { host, calendar } = make({ navLinks: true, weekNumbers: true });
    q(host, '[data-kairos-key="nav:day:2026-03-04"]').click();
    expect([calendar.view.type, calendar.view.currentStart.toISOString().slice(0, 10)]).toEqual(['timeGridDay', '2026-03-04']);
    calendar.changeView('dayGridMonth');
    const week = q(host, '.kairos-week-number > .kairos-nav-link');
    expect(week.getAttribute('aria-label')).toBe('Go to Week 10');
    week.click();
    expect(calendar.view.type).toBe('timeGridWeek');

    const navLinkDayClick = vi.fn();
    const custom = make({ navLinks: true, initialView: 'listWeek', events: same(1), navLinkDayClick });
    q(custom.host, '.kairos-list-day-header .kairos-nav-link').click();
    expect(navLinkDayClick.mock.calls[0][0].toISOString()).toBe('2026-03-02T00:00:00.000Z');
    expect(custom.calendar.view.type).toBe('listWeek');
    expect(make().host.querySelector('.kairos-nav-link')).toBeNull();
  });
});

describe('feed hooks', () => {
  const respond = (body: unknown, status = 200) => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
    vi.stubGlobal('fetch', fetch);
    return fetch;
  };

  it('posts parameters, unwraps, transforms, sanitizes and reports the events', async () => {
    const fetch = respond({ items: [{ name: 'kept', start: '2026-03-02', url: 'javascript:alert(1)' }, { name: 'dropped', start: '2026-03-02' }, null] });
    const eventsSet = vi.fn();
    const { calendar } = make({
      startParam: 'from',
      eventsSet,
      eventSources: [
        {
          url: 'https://example.com/feed',
          method: 'post',
          headers: { 'X-Token': 't' },
          extraParams: () => ({ room: 7 }),
          timeZoneParam: 'tz',
          success: (data, response) => (response!.status === 200 ? data.items : []),
          eventDataTransform: (e: any) => e && e.name !== 'dropped' && { title: e.name, start: e.start, url: e.url },
        },
      ],
    });
    await settle();
    const [url, init] = fetch.mock.calls[0];
    expect([url, init!.method, init!.headers]).toEqual(['https://example.com/feed', 'POST', { 'X-Token': 't' }]);
    expect(String(init!.body)).toBe('from=2026-03-01T00%3A00%3A00Z&end=2026-04-12T00%3A00%3A00Z&tz=UTC&room=7');
    expect(calendar.getEvents().map((e) => [e.title, e.url])).toEqual([['kept', '']]);
    expect(eventsSet.mock.calls.at(-1)![0]).toHaveLength(1);
    calendar.getEvents()[0].remove();
    expect(eventsSet.mock.calls.at(-1)![0]).toHaveLength(0);
  });

  it('reports failures to the source and the calendar', async () => {
    respond('no', 500);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failure = vi.fn();
    const eventSourceFailure = vi.fn();
    make({ eventSourceFailure, eventSources: [{ url: 'https://example.com/down', failure }] });
    await settle();
    expect(failure.mock.calls[0][0].response.status).toBe(500);
    expect(eventSourceFailure).toHaveBeenCalledTimes(1);
  });

  it('loads every new range when lazyFetching is false, without looping', async () => {
    for (const [lazyFetching, calls] of [[true, 1], [false, 2]] as const) {
      const events = vi.fn(async () => []);
      const { calendar } = make({ lazyFetching, events });
      await settle();
      calendar.updateSize();
      calendar.changeView('dayGridWeek');
      await settle();
      expect(events).toHaveBeenCalledTimes(calls);
    }
  });

  it('configures resource feeds', async () => {
    const fetch = respond({ rooms: [{ id: 'a', title: 'Room A', color: 'url(x)' }] });
    const { calendar } = make({
      initialView: 'resourceTimelineDay',
      resources: { url: 'https://example.com/rooms', extraParams: { site: 'x' }, success: (data) => data.rooms },
    });
    await settle();
    await settle();
    expect(fetch.mock.calls[0][0]).toBe('https://example.com/rooms?site=x');
    expect(calendar.getResources().map((r) => r.toPlainObject())).toEqual([{ id: 'a', title: 'Room A' }]);
  });
});

it('prints every event of a limited stack', () => {
  const { host } = make({ initialView: 'timeGridDay', eventMaxStack: 1, events: same(3) });
  window.dispatchEvent(new Event('beforeprint'));
  expect(titles(host, '.kairos-column')).toHaveLength(3);
  window.dispatchEvent(new Event('afterprint'));
  expect(titles(host, '.kairos-column')).toHaveLength(1);
});
