// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import Kairos from '../src/index';
import { compactTime, hourLabel } from '../src/date/format';
import { layoutColumns } from '../src/layout/timegrid';
import type { Options } from '../src/types';

function make(options: Options = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const calendar = new Kairos(host, { timeZone: 'UTC', initialDate: '2026-12-31', now: '2026-12-31T11:00', ...options });
  calendar.render();
  return { host, calendar };
}
const text = (root: Element, selector: string) => [...root.querySelectorAll(selector)].map((n) => n.textContent);
const plain = (value: string) => value.replace(/\s+/g, ' ');

afterEach(() => document.body.replaceChildren());

describe('default look', () => {
  it('labels hours compactly in English and leaves other locales alone', () => {
    const at = (h: number, m = 0) => new Date(Date.UTC(2026, 0, 1, h, m));
    expect([hourLabel(at(9), 'en'), hourLabel(at(12), 'en-US'), hourLabel(at(13, 30), 'en')]).toEqual(['9am', '12pm', '1:30pm']);
    expect(hourLabel(at(13), 'es')).toBe('13');
    expect(compactTime(at(13), 'en', { hour: 'numeric', minute: '2-digit' })).toBe('1:00');
  });

  it('has Today, the chevrons, the title and three views in the default toolbar', () => {
    const { host } = make();
    expect(text(host, '.kairos-button')).toEqual(['Today', '\u2039', '\u203a', 'Week', 'Month', 'List']);
    expect(host.querySelectorAll('.kairos-button-icon')).toHaveLength(2);
  });

  it('names a week by its months, unless titleFormat says otherwise', () => {
    const { calendar } = make({ initialView: 'timeGridWeek' });
    expect(plain(calendar.view.title)).toBe('Dec 2026 – Jan 2027');
    calendar.gotoDate('2026-03-10');
    expect(calendar.view.title).toBe('Mar 2026');
    calendar.setOption('titleFormat', { month: 'long', day: 'numeric' });
    expect(plain(calendar.view.title)).toBe('March 8 – 14');
  });

  it('heads time grid days with the weekday and the day number, marking today', () => {
    const { host } = make({ initialView: 'timeGridWeek' });
    expect(text(host, '.kairos-day-header-number')).toEqual(['27', '28', '29', '30', '31', '1', '2']);
    expect(host.querySelector('.kairos-day-header-cell.kairos-day-today .kairos-weekday-narrow')!.textContent).toBe('T');
    expect(host.querySelector('.kairos-allday .kairos-axis')!.textContent).toBe('All-day');
  });

  it('shows short times on timed events but keeps the full time for screen readers', () => {
    const { host } = make({ initialView: 'timeGridWeek', events: [{ title: 'Sync', start: '2026-12-31T13:00', end: '2026-12-31T14:00' }] });
    const node = host.querySelector('.kairos-timed-event')!;
    expect(node.querySelector('.kairos-event-time')!.textContent).toBe('1:00 – 2:00');
    expect(plain(node.getAttribute('aria-label')!)).toContain('1:00 PM - 2:00 PM');
  });

  it('cascades overlapping events, each at least half a column wide where it can be', () => {
    const two = layoutColumns([{ start: 0, end: 2 }, { start: 1, end: 3 }], true);
    expect(two.map((b) => [b.left, +b.width.toFixed(2)])).toEqual([[0, 0.6], [0.5, 0.5]]);
    const three = layoutColumns([{ start: 0, end: 3 }, { start: 1, end: 3 }, { start: 2, end: 3 }], true);
    expect(three[0].width).toBe(0.5);
    expect(three[1].width).toBe(0.5);
  });
});
