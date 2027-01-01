// @vitest-environment happy-dom
// Phase 11: languages, themes, formats and view options. The locale and theme files are read from dist/.
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Kairos from '../src/index';
import { stringsFor } from '../src/i18n/locales';
import { assignLanes, daySpan, limitRows, type Segment } from '../src/layout/segments';
import { layoutColumns } from '../src/layout/timegrid';
import { stackLanes } from '../src/layout/timeline';
import type { Options } from '../src/types';

const made: Kairos[] = [];
function make(options: Options = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const calendar = new Kairos(host, { timeZone: 'UTC', initialDate: '2026-03-09', now: '2026-03-10T12:20', ...options });
  made.push(calendar);
  calendar.render();
  return { host, calendar, all: (s: string) => [...host.querySelectorAll<HTMLElement>(s)], text: (s: string) => host.querySelector(s)?.textContent };
}
afterEach(() => {
  for (const calendar of made.splice(0)) calendar.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const utc = (s: string) => new Date(`${s}Z`);

describe('locale files', () => {
  const codes = readdirSync('dist/locales').filter((f) => f.endsWith('.mjs') && !f.startsWith('en-')).map((f) => f.slice(0, -4));
  const english = stringsFor('en');
  const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();

  it('has every string of English, with the same placeholders', async () => {
    expect(codes.length).toBeGreaterThanOrEqual(39);
    for (const code of codes) {
      const { default: locale } = await import(/* @vite-ignore */ `../dist/locales/${code}.mjs`);
      expect(locale.code, code).toBe(code);
      for (const [key, value] of Object.entries(english)) {
        expect(locale[key], `${code}.${key}`).toBeDefined();
        if (typeof value === 'string') expect(slots(locale[key]), `${code}.${key}`).toBe(slots(value));
        if (typeof value === 'object') expect(Object.keys(locale[key]), `${code}.${key}`).toEqual(Object.keys(value));
      }
    }
  });

  it('works through addLocale and through the script file, and turns right to left', async () => {
    Kairos.addLocale((await import('../dist/locales/fr.mjs' as string)).default);
    expect(make({ locale: 'fr-BE' }).text('.kairos-button-today')).toBe('Aujourd’hui');
    new Function(readFileSync('dist/locales/he.js', 'utf8'))();
    const { host, calendar } = make({ locale: 'he' });
    expect(host.dir).toBe('rtl');
    calendar.setOption('locale', 'en');
    expect(host.hasAttribute('dir')).toBe(false);
  });
});

describe('themes', () => {
  it('writes a light and a dark palette for each, and the adapters', () => {
    const files = readdirSync('dist/themes');
    expect(files).toEqual(expect.arrayContaining(['harbor.css', 'orchard.css', 'iris.css', 'rosewood.css', 'contrast.css', 'bootstrap.css', 'mui.css', 'shadcn.css']));
    const css = readFileSync('dist/themes/harbor.css', 'utf8');
    expect(css.match(/--kairos-primary/g)).toHaveLength(2);
  });

  it('colorScheme, borderless and className come and go', () => {
    const { host, calendar } = make({ colorScheme: 'dark', borderless: true, className: 'a b' });
    expect(host.getAttribute('data-kairos-theme')).toBe('dark');
    expect([...host.classList]).toEqual(expect.arrayContaining(['kairos-borderless', 'a', 'b']));
    calendar.setOption('className', 'c');
    expect(host.classList.contains('a')).toBe(false);
    calendar.destroy();
    expect(host.getAttribute('class')).toBeNull();
    expect(host.hasAttribute('data-kairos-theme')).toBe(false);
  });
});

describe('formats', () => {
  it('has the extra format options', () => {
    const time = { hour: 'numeric', minute: '2-digit' } as const;
    const at = { timeZone: 'UTC' };
    expect(Kairos.formatDate('2026-03-09T17:00', { ...time, ...at, omitZeroMinute: true, meridiem: 'short' })).toBe('5pm');
    expect(Kairos.formatDate('2026-03-09T17:30', { ...time, ...at, omitZeroMinute: true, meridiem: 'narrow' })).toBe('5:30p');
    expect(Kairos.formatDate('2026-03-09T17:00', { ...time, ...at, meridiem: false })).toBe('5:00');
    expect(Kairos.formatDate('2026-03-09', { month: 'long', day: 'numeric', year: 'numeric', omitCommas: true, ...at })).toBe('March 9 2026');
    expect(Kairos.formatDate('2026-03-09', { week: 'short', ...at })).toBe('W 11');
  });

  it('calendar and event methods use the calendar zone and locale', () => {
    const { calendar } = make({ timeZone: 'Asia/Tokyo', events: [{ id: '1', title: 'T', start: '2026-03-09', end: '2026-03-11' }] });
    expect(calendar.formatIso('2026-03-09T00:00:00Z')).toBe('2026-03-09T09:00:00+09:00');
    const day = { month: 'short', day: 'numeric' } as const;
    // The end of an all-day event is its last day.
    expect(calendar.getEventById('1')!.formatRange(day)).toMatch(/^Mar 9\s–\s10$/);
    expect(calendar.formatDate('2026-03-09', () => 'mine')).toBe('mine');
  });

  it('formats headers, day numbers and the title', () => {
    const { text } = make({
      dayHeaderFormat: { weekday: 'long' },
      dayCellFormat: () => 'n',
      titleFormat: ({ date, end }) => `${date.getUTCDate()}-${end?.getUTCDate()}`,
    });
    expect(text('.kairos-day-header-cell')).toBe('Sunday');
    expect(text('.kairos-day-number')).toBe('n');
    expect(text('.kairos-title')).toBe('1-31');
    expect(make({ dayHeaders: false }).text('.kairos-day-header-cell')).toBeUndefined();
  });

  it('gives timelines one header row per slot format, and week numbers', () => {
    const rows = make({ initialView: 'timelineMonth', slotHeaderFormat: [{ month: 'long' }, { week: 'narrow' }, { day: 'numeric' }] });
    expect(rows.all('.kairos-tl-axis > [role="row"]')).toHaveLength(3);
    expect(rows.text('.kairos-tl-axis > [role="row"] .kairos-tl-label')).toBe('March');
    // Saturday and Sunday are both "S" but stay two cells.
    const narrow = make({ initialView: 'timelineMonth', slotHeaderFormat: [{ weekday: 'narrow' }] });
    expect(narrow.all('.kairos-tl-slot-header')).toHaveLength(31);
    expect(make({ initialView: 'timelineWeek', weekNumbers: true }).text('.kairos-tl-axis')).toContain('W11');
    const list = make({ initialView: 'listWeek', weekNumbers: true, events: [{ title: 'a', start: '2026-03-09' }], listDayAltFormat: { weekday: 'short' } });
    expect(list.text('.kairos-list-day-alt')).toBe('Mon · W11');
  });
});

describe('texts and toolbar', () => {
  it('replaces texts, hints and the heading level', () => {
    const { host, text } = make({
      headingLevel: 4,
      prevHint: 'Back one $0',
      viewHint: '$0 view',
      noEventsText: 'Nothing',
      initialView: 'listWeek',
    });
    expect(host.querySelector('h4.kairos-title')).toBeTruthy();
    expect(host.querySelector('.kairos-button-prev')!.getAttribute('aria-label')).toBe('Back one week');
    expect(host.querySelector('.kairos-button-listWeek')!.getAttribute('aria-label')).toBe('List view');
    expect(text('.kairos-list-empty')).toBe('Nothing');
  });

  it('draws icons, words and elements of the host', () => {
    const mine = document.createElement('input');
    const { host, calendar } = make({
      headerToolbar: { start: 'today,prev search' },
      toolbarElements: { search: () => mine },
      buttonIcons: { today: () => 'T' },
    });
    const today = () => host.querySelector('.kairos-button-today')!;
    expect(today().textContent).toBe('T');
    expect(today().getAttribute('aria-label')).toBe('Today');
    expect(mine.isConnected).toBe(true);
    calendar.setOption('buttonDisplay', 'iconAndText');
    expect(today().textContent).toBe('TToday');
    expect(host.querySelector('.kairos-button-prev')!.textContent).toBe('Previous');
  });

  it('runs the new hooks', () => {
    const seen: string[] = [];
    const { host } = make({
      initialView: 'timeGridDay',
      toolbarDidMount: ({ position }) => seen.push(position),
      slotLaneContent: ({ date }) => (date.getUTCHours() === 9 ? 'lane' : undefined),
      slotLabelClassNames: () => 'label',
      dayHeaderClassNames: () => 'head',
      dayCellDidMount: () => seen.push('cell'),
    });
    expect(seen).toEqual(['header', 'cell']);
    expect(host.querySelector('.kairos-slot-lane')!.textContent).toBe('lane');
    expect(host.querySelector('.kairos-slot-label.label')).toBeTruthy();
    expect(host.querySelector('.kairos-day-header-cell.head')).toBeTruthy();
  });

  it('gives the popover its classes and hooks', () => {
    const seen: string[] = [];
    const { host } = make({
      dayMaxEvents: 1,
      popoverClassName: 'mine',
      popoverDidMount: () => seen.push('in'),
      popoverWillUnmount: () => seen.push('out'),
      events: [{ title: 'a', start: '2026-03-09' }, { title: 'b', start: '2026-03-09' }],
    });
    host.querySelector<HTMLElement>('.kairos-more')!.click();
    expect(host.querySelector('.kairos-popover.mine')).toBeTruthy();
    host.querySelector<HTMLElement>('.kairos-popover-close')!.click();
    expect(seen).toEqual(['in', 'out']);
  });
});

describe('ordering and spans', () => {
  it('leaves out a short run into the next day', () => {
    const nine = 9 * 3600_000;
    expect(daySpan(utc('2026-03-09T20:00'), utc('2026-03-10T02:00'), nine).end).toEqual(utc('2026-03-10T00:00'));
    expect(daySpan(utc('2026-03-09T20:00'), utc('2026-03-10T10:00'), nine).end).toEqual(utc('2026-03-11T00:00'));
    expect(daySpan(utc('2026-03-09T01:00'), utc('2026-03-09T02:00'), nine).end).toEqual(utc('2026-03-10T00:00'));
    const events = [{ title: 'Night', start: '2026-03-09T20:00', end: '2026-03-10T02:00' }];
    expect(make({ initialView: 'listWeek', events }).all('.kairos-list-day')).toHaveLength(2);
    expect(make({ initialView: 'listWeek', events, nextDayThreshold: '09:00' }).all('.kairos-list-day')).toHaveLength(1);
  });

  it('keeps eventOrder when strict', () => {
    const bars = [{ left: 2, right: 3 }, { left: 0, right: 4 }, { left: 0, right: 1 }];
    expect(stackLanes(bars).lanes).toEqual([1, 0, 1]);
    expect(stackLanes(bars, true).lanes).toEqual([0, 1, 2]);
    const segs = () => [[0, 0], [0, 1], [1, 1]].map(([first, last]): Segment<null> => ({ item: null, first, last, isStart: true, isEnd: true, lane: 0 }));
    expect(assignLanes(segs()).map((s) => s.lane)).toEqual([0, 1, 0]);
    expect(assignLanes(segs(), true).map((s) => s.lane)).toEqual([0, 1, 2]);
    const times = [{ start: 1, end: 3 }, { start: 0, end: 2 }];
    expect(layoutColumns(times, false).map((b) => b.level)).toEqual([1, 0]);
    expect(layoutColumns(times, false, undefined, true).map((b) => b.level)).toEqual([0, 1]);
  });

  it('sorts by several rules', () => {
    const events = [{ title: 'b', start: '2026-03-09' }, { title: 'a', start: '2026-03-09', rank: 1 }];
    const { all } = make({ events, eventOrder: [(a, b) => Number(b.extendedProps.rank ?? 0) - Number(a.extendedProps.rank ?? 0), 'title'] });
    expect(all('.kairos-event-title').map((n) => n.textContent)).toEqual(['a', 'b']);
  });

  it('cuts a long event around a full day only when asked', () => {
    const seg = (first: number, last: number, lane: number): Segment<null> => ({ item: null, first, last, isStart: true, isEnd: true, lane });
    const segments = [seg(1, 1, 0), seg(0, 2, 1), seg(1, 1, 2)];
    expect(limitRows(segments, 3, Infinity, 2).visible).toHaveLength(1);
    const cut = limitRows(segments, 3, Infinity, 2, true);
    expect(cut.visible.slice(1).map((s) => [s.first, s.last, s.isStart, s.isEnd])).toEqual([[0, 0, true, false], [2, 2, false, true]]);
    expect(cut.hidden.map((h) => h.length)).toEqual([0, 2, 0]);
  });
});

describe('view options', () => {
  it('sizes events, slots, months and day columns', () => {
    const events = [{ title: 'a', start: '2026-03-09T09:00', end: '2026-03-09T09:10' }];
    const grid = make({ initialView: 'timeGridDay', events, eventMinHeight: 15, slotMinHeight: 40, dayMinWidth: 900 });
    expect(grid.host.querySelector<HTMLElement>('.kairos-timed-event')!.style.minHeight).toBe('15px');
    expect(grid.host.querySelector<HTMLElement>('.kairos-timegrid-body')!.style.minWidth).toContain('900px');
    const months = make({ initialView: 'multiMonthYear', multiMonthMaxColumns: 1, singleMonthTitleFormat: { month: 'short' } });
    expect(months.host.querySelector<HTMLElement>('.kairos-multimonth')!.style.getPropertyValue('--kairos-month-columns')).toBe('1');
    expect(months.text('.kairos-month-title')).toBe('Jan');
  });

  it('asks a validRange function and snaps the now line', () => {
    const { calendar, host } = make({
      initialView: 'timelineDay',
      validRange: (now) => ({ start: now.toISOString().slice(0, 10) }),
      initialDate: '2026-03-01',
      nowIndicatorSnap: true,
      slotDuration: '01:00',
    });
    expect(calendar.getDate()).toEqual(utc('2026-03-10T00:00'));
    const left = host.querySelector<HTMLElement>('.kairos-tl-now')!.style.insetInlineStart;
    const width = parseFloat(host.querySelector<HTMLElement>('.kairos-tl-line')!.style.width);
    expect(parseFloat(left.split('+')[1])).toBeCloseTo(12 * width);
  });

  it('prints rows up to printMaxRows and the time grid as a list', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const resources = [1, 2, 3].map((id) => ({ id: String(id), title: `R${id}` }));
    const rows = make({ initialView: 'resourceTimelineDay', resources, printMaxRows: 2 });
    const stack = make({ initialView: 'timeGridWeek', eventPrintLayout: 'stack' });
    window.dispatchEvent(new Event('beforeprint'));
    expect(rows.all('.kairos-tl-row')).toHaveLength(2);
    expect(stack.all('.kairos-list')).toHaveLength(1);
    window.dispatchEvent(new Event('afterprint'));
    expect(rows.all('.kairos-tl-row')).toHaveLength(3);
    expect(stack.all('.kairos-timegrid')).toHaveLength(1);
  });

  it('keeps the scroll position with scrollTimeReset off', () => {
    const { calendar, host } = make({ initialView: 'timeGridWeek', scrollTimeReset: false });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(960);
    host.querySelector('.kairos-timegrid')!.scrollTop = 123;
    calendar.next();
    expect(host.querySelector('.kairos-timegrid')!.scrollTop).toBe(123);
  });
});
