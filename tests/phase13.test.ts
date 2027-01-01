// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import Kairos from '../src/index';
import { dateFnsFormat, luxonFormat, momentFormat } from '../src/extras/formats';
import type { Options } from '../src/types';

let calendar: Kairos | null = null;
function make(options: Record<string, unknown>) {
  const host = document.createElement('div');
  document.body.append(host);
  calendar = new Kairos(host, { initialDate: '2026-03-09', timeZone: 'UTC', now: '2026-03-09T10:00:00Z', ...options } as Options);
  calendar.render();
  return { host, calendar };
}
const one = (host: ParentNode, selector: string) => host.querySelector<HTMLElement>(selector);

afterEach(() => {
  calendar?.destroy();
  calendar = null;
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const events = [
  { id: '1', title: 'Timed', start: '2026-03-09T09:00:00', end: '2026-03-09T11:00:00', resourceId: 'a' },
  { title: 'All day', start: '2026-03-09', resourceId: 'a' },
  { title: 'Shade', start: '2026-03-09', display: 'background', resourceId: 'a' },
];
const resources = [{ id: 'a', title: 'A', children: [{ id: 'b', title: 'B' }] }];

/** `<part>Class`, `<part>DidMount` and `<part>WillUnmount` for each part, with what ran. */
function probe(parts: string[]) {
  const mounted = new Set<string>();
  const left = new Set<string>();
  const options: Record<string, unknown> = {};
  for (const part of parts) {
    options[`${part}Class`] = `t-${part}`;
    options[`${part}DidMount`] = () => mounted.add(part);
    options[`${part}WillUnmount`] = () => left.add(part);
  }
  return { mounted, left, options };
}

const common = { events, resources, editable: true, businessHours: true, weekNumbers: true, nowIndicator: true };

const cases: [string, Record<string, unknown>, string[], string[]][] = [
  // view, extra options, parts with lifecycle hooks, parts with classes only
  ['dayGridMonth', {}, ['event', 'blockEvent', 'rowEvent', 'listItemEvent', 'backgroundEvent', 'dayCell', 'dayCellTop', 'dayHeader', 'weekNumber', 'inlineWeekNumber'], ['view', 'table', 'dayHeaderRow', 'dayRow', 'tableBody', 'nonBusinessHours']],
  ['timeGridWeek', {}, ['columnEvent', 'dayLane', 'slotLabel', 'slotHeader', 'slotLane', 'nowIndicator', 'nowIndicatorLine', 'allDay', 'allDayHeader', 'weekNumberHeader'], ['tableHeader', 'allDayDivider', 'slotHeaderDivider', 'dayHeaderDivider']],
  ['listWeek', {}, ['listDayHeader', 'dayHeader', 'listItemEvent'], ['listDays', 'listDay', 'listDayBody']],
  ['listDay', { events: [] }, ['noEvents'], []],
  ['multiMonthYear', {}, ['singleMonth', 'singleMonthHeader'], []],
  ['resourceTimelineWeek', {}, ['slotHeader', 'slotLane', 'nowIndicator', 'resourceCell', 'resourceLane', 'resourceExpander', 'resourceColumnHeader', 'rowEvent'], ['resourceRow', 'resourceHeaderRow', 'resourceIndent', 'slotHeaderRow', 'resourceColumnDivider']],
];

describe('element hooks', () => {
  it.each(cases)('%s', (initialView, extra, parts, plain) => {
    const { mounted, left, options } = probe(parts);
    for (const part of plain) options[`${part}Class`] = () => `t-${part}`;
    const { host, calendar } = make({ ...common, initialView, ...options, ...extra });
    for (const part of [...parts, ...plain]) expect(one(host.parentElement!, `.t-${part}`), part).not.toBeNull();
    expect([...mounted].sort()).toEqual([...parts].sort());
    calendar.destroy();
    expect([...left].sort()).toEqual([...parts].sort());
  });

  it('dresses inner elements, event pieces and the popover', () => {
    const left: string[] = [];
    const { host } = make({
      initialView: 'dayGridMonth',
      events: [...events, { title: 'More', start: '2026-03-09' }],
      editable: true,
      dayMaxEvents: 1,
      eventInnerClass: 'inner',
      eventTitleClass: () => 'title',
      eventBeforeClass: 'before',
      rowEventAfterContent: () => 'after',
      moreLinkInnerClass: 'more-inner',
      popoverClass: 'pop',
      popoverCloseClass: 'shut',
      popoverCloseContent: () => 'Done',
      moreLinkWillUnmount: () => left.push('more'),
      eventWillUnmount: ({ event }: { event: { title: string } }) => left.push(event.title),
    });
    expect(one(host, '.kairos-event > .kairos-inner.inner > .title')).not.toBeNull();
    expect(one(host, '.before')).not.toBeNull();
    expect(one(host, '.kairos-block-event .kairos-event-end-piece')?.textContent).toBe('after');
    expect(one(host, '.kairos-more > .more-inner')).not.toBeNull();
    one(host, '.kairos-more')!.click();
    expect(one(host, '.kairos-popover.pop .shut')?.textContent).toBe('Done');
    left.length = 0;
    one(host, '.kairos-popover-close')!.click();
    expect(left.length).toBeGreaterThan(0);
    expect(left).not.toContain('more');
  });

  it('keeps the default markup without hooks', () => {
    const { host } = make({ initialView: 'timeGridWeek', events, weekNumbers: true });
    expect(one(host, '.kairos-inner, .kairos-now-header, .kairos-now-dot')).toBeNull();
  });

  it('has the alternative content names and now indicator parts', () => {
    const { host } = make({
      initialView: 'timeGridWeek',
      slotHeaderContent: () => 'slot',
      allDayHeaderContent: () => 'whole',
      nowIndicatorLineContent: () => 'line',
      nowIndicatorHeaderContent: () => 'head',
      nowIndicatorDotClass: 'dot',
    });
    expect(one(host, '.kairos-slot-label')?.textContent).toBe('slot');
    expect(one(host, '.kairos-allday .kairos-axis')?.textContent).toBe('whole');
    expect(one(host, '.kairos-now')?.textContent).toBe('line');
    expect(one(host, '.kairos-now > .dot')).not.toBeNull();
    expect(host.querySelectorAll('.kairos-now-header')).toHaveLength(1);
  });

  it('asks `listDayHeaderContent` for each side', () => {
    const { host } = make({ initialView: 'listWeek', events, listDayAltFormat: { weekday: 'short' }, listDayHeaderContent: ({ level }: { level: number }) => `side ${level}` });
    expect(one(host, '.kairos-list-day-header')?.textContent).toBe('side 0side 1');
  });

  it('applies resource column hooks', () => {
    const { host } = make({
      initialView: 'resourceTimelineDay',
      resources,
      resourceAreaColumns: [{ field: 'title', headerClass: 'col-head', cellClass: 'col-cell', cellContent: ({ resource }: { resource: { id: string } }) => `#${resource.id}` }],
    });
    expect(one(host, '.col-head')).not.toBeNull();
    expect(one(host, '.col-cell .kairos-resource-title')?.textContent).toBe('#a');
  });
});

describe('toolbar', () => {
  it('takes button settings, classes by state and lifecycle hooks', () => {
    const click = vi.fn();
    const seen: string[] = [];
    const { host, calendar } = make({
      headerToolbar: { start: 'today,extra dayGridMonth,timeGridWeek', center: 'title', end: 'box' },
      buttons: {
        extra: { text: 'Extra', hint: 'More', click, isPrimary: true, didMount: () => seen.push('in'), willUnmount: () => seen.push('out') },
        today: { text: 'Now' },
      },
      buttonClass: ({ isSelected }: { isSelected: boolean }) => (isSelected ? 'on' : 'off'),
      toolbarElements: { box: true },
      toolbarElementContent: ({ name }: { name: string }) => `element ${name}`,
      headerToolbarClass: 'head',
      toolbarTitleClass: 'name',
      buttonGroupClass: 'group',
      toolbarSectionClass: ({ name }: { name: string }) => `section-${name}`,
    });
    const extra = one(host, '.kairos-button-extra')!;
    extra.click();
    expect(click).toHaveBeenCalled();
    expect([extra.textContent, extra.getAttribute('aria-label')]).toEqual(['Extra', 'More']);
    expect(one(host, '.kairos-button-today')?.textContent).toBe('Now');
    expect(one(host, '.head .section-center .name')).not.toBeNull();
    expect(one(host, '.group')).not.toBeNull();
    expect(one(host, '.kairos-toolbar-element')?.textContent).toBe('element box');
    const month = one(host, '.kairos-button-dayGridMonth')!;
    expect(month.classList.contains('on')).toBe(true);
    calendar.changeView('timeGridWeek');
    expect([month.classList.contains('on'), month.classList.contains('off')]).toEqual([false, true]);
    calendar.destroy();
    expect(seen).toEqual(['in', 'out']);
  });
});

describe('controller and options', () => {
  it('drives the calendar and reports button state', () => {
    const controller = new Kairos.Controller();
    const changed = vi.fn();
    expect(controller.view).toBeUndefined();
    controller.subscribe(changed);
    make({ controller });
    changed.mockClear();
    controller.next();
    expect(changed).toHaveBeenCalled();
    expect(controller.view?.title).toBe('April 2026');
    const buttons = controller.getButtonState();
    expect(buttons.dayGridMonth).toMatchObject({ text: 'Month', isSelected: true });
    expect(buttons.today.isDisabled).toBe(false);
    controller.prev();
    expect(controller.getButtonState().today.isDisabled).toBe(true);
    calendar!.destroy();
    expect(controller.view).toBeUndefined();
  });

  it('waits `rerenderDelay` and draws several changes at once', () => {
    vi.useFakeTimers();
    const drawn = vi.fn();
    const { calendar } = make({ rerenderDelay: 50, dayCellDidMount: drawn });
    const first = drawn.mock.calls.length;
    calendar.next();
    calendar.next();
    expect(drawn.mock.calls.length).toBe(first);
    vi.advanceTimersByTime(50);
    expect(drawn.mock.calls.length).toBeLessThan(first * 3);
    expect(calendar.view.title).toBe('May 2026');
  });

  it('draws asynchronous sources together without progressive rendering', async () => {
    const release: (() => void)[] = [];
    const source = (title: string, fail = false) => () =>
      new Promise<object[]>((resolve, reject) => release.push(() => (fail ? reject(new Error('no')) : resolve([{ title, start: '2026-03-09' }]))));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { host } = make({ progressiveEventRendering: false, eventSources: [source('One'), source('Two', true)] });
    const settle = () => new Promise((done) => setTimeout(done));
    release[0]();
    await settle();
    expect(host.textContent).not.toContain('One');
    release[1]();
    await settle();
    expect(host.textContent).toContain('One');
  });

  it('reads `initialEvents` and `initialResources` once', () => {
    const { calendar } = make({ initialEvents: events, initialResources: resources });
    expect(calendar.getEvents()).toHaveLength(3);
    expect(calendar.getResources()).toHaveLength(2);
    calendar.setOption('initialEvents', []);
    expect(calendar.getEvents()).toHaveLength(3);
  });

  it('formats exclusive ranges', () => {
    const format = { month: 'short', day: 'numeric', timeZone: 'UTC' } as const;
    expect(Kairos.formatRange('2026-03-09', '2026-03-10', { ...format, isExclusive: true })).toBe('Mar 9');
    expect(Kairos.formatRange('2026-03-09', '2026-03-12', { ...format, isExclusive: true, separator: ' to ' })).toBe('Mar 9 to Mar 11');
  });
});

describe('format strings', () => {
  const at = (value: string) => new Date(`${value}T15:05:00Z`);
  const run = (format: ReturnType<typeof momentFormat>, start: string, end?: string, locale = 'en') =>
    format({ date: at(start), end: end ? at(end) : undefined, locale, timeZone: 'UTC' }).replace(/\u202f/g, ' ');

  it('repeats only the braces that differ across a range', () => {
    const format = momentFormat('{MMMM {D}}, YYYY', ' - ');
    expect(run(format, '2026-01-05')).toBe('January 5, 2026');
    expect(run(format, '2026-01-05', '2026-01-07')).toBe('January 5 - 7, 2026');
    expect(run(format, '2026-01-05', '2026-02-03')).toBe('January 5 - February 3, 2026');
    expect(run(format, '2026-01-05', '2027-01-07')).toBe('January 5, 2026 - January 7, 2027');
    expect(run(luxonFormat('{LLLL {d}}, yyyy', ' - '), '2026-01-05', '2026-01-07')).toBe('January 5 - 7, 2026');
  });

  it('has the presets of each library', () => {
    expect(run(momentFormat('LT'), '2026-03-09')).toBe('3:05 PM');
    expect(run(momentFormat('LL'), '2026-03-09')).toBe('March 9, 2026');
    expect(run(dateFnsFormat('PPP'), '2026-03-09')).toBe('March 9, 2026');
    expect(run(dateFnsFormat('p'), '2026-03-09')).toBe('3:05 PM');
    expect(run(dateFnsFormat('PPpp'), '2026-03-09')).toContain('Mar 9, 2026');
    expect(run(luxonFormat('DDD'), '2026-03-09')).toBe('March 9, 2026');
    expect(run(luxonFormat('TT'), '2026-03-09')).toBe('15:05:00');
  });

  it('numbers weeks by the locale and writes its ordinals', () => {
    // 3 January 2027 is a Sunday: ISO week 53, week 2 in the United States.
    expect(run(momentFormat('w W'), '2027-01-03', undefined, 'en-US')).toBe('2 53');
    expect(run(momentFormat('w W'), '2027-01-03', undefined, 'de')).toBe('53 53');
    expect(run(momentFormat('Do'), '2026-03-01', undefined, 'fr')).toBe('1er');
    expect(run(momentFormat('Do'), '2026-03-09', undefined, 'de')).toBe('9.');
    expect(run(momentFormat('Do'), '2026-03-22', undefined, 'en')).toBe('22nd');
  });
});
