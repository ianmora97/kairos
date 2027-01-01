// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import Kairos from '../src/index';
import type { Options } from '../src/types';

function make(options: Options = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const calendar = new Kairos(host, { timeZone: 'UTC', initialDate: '2026-03-15', now: '2026-03-10T12:00', ...options });
  calendar.render();
  return { host, calendar };
}
const q = (root: Element, selector: string) => root.querySelector<HTMLElement>(selector)!;
const all = (root: Element, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
const titles = (root: Element) => all(root, '.kairos-week-events .kairos-event-title').map((e) => e.textContent);

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('month view', () => {
  it('renders six weeks with events and navigates', () => {
    const datesSet = vi.fn();
    const { host, calendar } = make({
      datesSet,
      events: [
        { title: 'Trip', start: '2026-03-06', end: '2026-03-10' },
        { title: 'April', start: '2026-04-20' },
      ],
    });
    expect(q(host, '.kairos-title').textContent).toBe('March 2026');
    expect(all(host, '.kairos-week')).toHaveLength(6);
    expect(q(host, '.kairos-day').dataset.date).toBe('2026-03-01');
    expect(q(host, '.kairos-day-today').dataset.date).toBe('2026-03-10');
    // Split at the week edge.
    expect(titles(host)).toEqual(['Trip', 'Trip']);
    expect(all(host, '.kairos-event-continues')).toHaveLength(1);

    q(host, '.kairos-button-next').click();
    expect(q(host, '.kairos-title').textContent).toBe('April 2026');
    expect(titles(host)).toEqual(['April']);
    calendar.prev();
    expect(q(host, '.kairos-title').textContent).toBe('March 2026');
    calendar.gotoDate('2027-01-01');
    q(host, '.kairos-button-today').click();
    expect(calendar.getDate().toISOString()).toBe('2026-03-10T12:00:00.000Z');
    expect(datesSet).toHaveBeenCalledTimes(5);
  });

  it('shows markup as text and does not link script URLs', () => {
    const { host } = make({
      events: [{ title: '<img src=x onerror=alert(1)>', start: '2026-03-02', url: 'java\nscript:alert(1)' }],
    });
    expect(host.querySelector('img')).toBeNull();
    expect(host.querySelector('a')).toBeNull();
    expect(titles(host)).toEqual(['<img src=x onerror=alert(1)>']);
  });

  it('collapses extra events into a popover', () => {
    const moreLinkClick = vi.fn();
    const eventClick = vi.fn();
    const { host } = make({
      dayMaxEvents: 2,
      moreLinkClick,
      eventClick,
      events: ['a', 'b', 'c', 'd'].map((title) => ({ title, start: '2026-03-02' })),
    });
    const more = q(host, '.kairos-more');
    expect(more.textContent).toBe('+2 more');
    more.click();
    expect(moreLinkClick.mock.calls[0][0].events).toHaveLength(4);
    expect(all(host, '.kairos-popover .kairos-event')).toHaveLength(4);
    q(host, '.kairos-popover .kairos-event').click();
    expect(eventClick.mock.calls[0][0].event.title).toBe('a');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(host.querySelector('.kairos-popover')).toBeNull();
  });

  it('draws background and inverse background events', () => {
    const { host } = make({
      events: [
        { start: '2026-03-03', display: 'background' },
        { start: '2026-03-01', end: '2026-04-12', display: 'inverse-background' },
        { start: '2027-01-01', display: 'inverse-background', groupId: 'away' },
      ],
    });
    // 1 plain background, nothing from the full cover, 6 fully shaded weeks for the group out of range.
    expect(all(host, '.kairos-bg-event')).toHaveLength(7);
    expect(all(host, '.kairos-week-events .kairos-event')).toHaveLength(0);
  });

  it('updates through the event API and reverts', () => {
    const eventChange = vi.fn();
    const { host, calendar } = make({ eventChange });
    const event = calendar.addEvent({ id: 'a', title: 'First', start: '2026-03-02' })!;
    event.setProp('title', 'Second');
    expect(titles(host)).toEqual(['Second']);
    expect(eventChange.mock.calls[0][0].oldEvent.title).toBe('First');
    eventChange.mock.calls[0][0].revert();
    expect(titles(host)).toEqual(['First']);
    calendar.getEventById('a')!.remove();
    expect(titles(host)).toEqual([]);
  });

  it('renders once per batch and after async sources', async () => {
    const loading = vi.fn();
    const eventDidMount = vi.fn();
    const { host, calendar } = make({
      loading,
      eventDidMount,
      events: async () => [{ title: 'later', start: '2026-03-02' }],
    });
    await new Promise((r) => setTimeout(r));
    expect(titles(host)).toEqual(['later']);
    expect(loading.mock.calls).toEqual([[true], [false]]);
    eventDidMount.mockClear();
    calendar.batch(() => {
      calendar.addEvent({ title: 'x', start: '2026-03-03' });
      calendar.addEvent({ title: 'y', start: '2026-03-04' });
    });
    expect(eventDidMount).toHaveBeenCalledTimes(3);
  });

  it('limits navigation to validRange', () => {
    const { host, calendar } = make({ validRange: { start: '2026-03-01', end: '2026-05-01' } });
    expect(q(host, '.kairos-button-prev')).toHaveProperty('disabled', true);
    calendar.prev();
    expect(calendar.view.title).toBe('March 2026');
    calendar.gotoDate('2030-01-01');
    expect(calendar.view.title).toBe('April 2026');
  });

  it('supports locale, week numbers and hidden weekends', () => {
    const { host, calendar } = make({ locale: 'es', weekNumbers: true, weekends: false });
    expect(q(host, '.kairos-title').textContent).toContain('marzo');
    expect(q(host, '.kairos-button-today').textContent).toBe('Hoy');
    expect(all(q(host, '.kairos-week'), '.kairos-day')).toHaveLength(5);
    expect(q(host, '.kairos-week .kairos-week-number').textContent).toBe('S9'); // the first row starts Monday Feb 23
    calendar.setOption('locale', 'en');
    expect(q(host, '.kairos-button-today').textContent).toBe('Today');
  });

  it('switches between day grid views and custom views', () => {
    const viewDidMount = vi.fn();
    const { host, calendar } = make({
      viewDidMount,
      hiddenDays: [0],
      headerToolbar: { start: 'title', end: 'dayGridDay,dayGridWeek,dayGridYear,three prev,next' },
      views: { three: { type: 'dayGrid', dayCount: 3, buttonText: '3 days' } },
    });
    calendar.changeView('dayGridDay', '2026-03-14');
    calendar.next(); // Sunday is hidden
    expect(q(host, '.kairos-day').dataset.date).toBe('2026-03-16');
    calendar.prev();
    expect(q(host, '.kairos-day').dataset.date).toBe('2026-03-14');
    calendar.changeView('dayGridWeek');
    expect(all(host, '.kairos-day')).toHaveLength(6);
    calendar.changeView('dayGridYear');
    expect(calendar.view.title).toBe('2026');
    expect(all(host, '[data-date^="2026"]')).toHaveLength(365 - 52);
    q(host, '.kairos-button-three').click();
    expect(all(host, '.kairos-day')).toHaveLength(3);
    expect(q(host, '.kairos-button-three').getAttribute('aria-pressed')).toBe('true');
    expect(viewDidMount).toHaveBeenCalledTimes(5);
  });

  it('restores the element on destroy', () => {
    const host = document.createElement('div');
    host.innerHTML = '<p>before</p>';
    host.setAttribute('style', 'color: red;');
    const before = host.outerHTML;
    const calendar = new Kairos(host, { height: 500, direction: 'rtl' });
    calendar.render();
    calendar.destroy();
    expect(host.outerHTML).toBe(before);
  });
});
