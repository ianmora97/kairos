// @vitest-environment happy-dom
// Phase 10. Layout is stubbed: calendars sit side by side, 1000px apart, each day 100px wide and each hour 50px tall.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Kairos from '../src/index';
import type { Options } from '../src/types';

const HEAD = 80;
const HOUR = 50;

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top } as DOMRect;
}

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const index = (selector: string) => [...this.parentElement!.querySelectorAll(`:scope > ${selector}`)].indexOf(this);
    const host = this.closest('[data-x]') as HTMLElement | null;
    const x = Number(host?.dataset.x ?? 0);
    if (this === host) return rect(x, 0, 700, HEAD + 24 * HOUR);
    if (this.matches('.kairos-column')) return rect(x + index('.kairos-column') * 100, HEAD, 100, 24 * HOUR);
    if (this.matches('.kairos-timegrid')) return rect(x, 0, 700, HEAD + 24 * HOUR);
    if (this.matches('.kairos-timegrid-head')) return rect(x, 0, 700, HEAD);
    if (this.matches('.kairos-day')) {
      if (this.closest('.kairos-allday')) return rect(x + index('.kairos-day') * 100, 40, 100, 40);
      return rect(x + index('.kairos-day') * 100, 0, 100, 100);
    }
    if (this.matches('[data-kairos-date]')) return rect(x + index('[data-kairos-date]') * 100, 0, 100, 100);
    return rect(0, 0, 0, 0);
  });
});
afterEach(() => {
  for (const calendar of made.splice(0)) calendar.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const made: Kairos[] = [];
function make(options: Options = {}, x = 0) {
  const host = document.createElement('div');
  host.dataset.x = String(x);
  document.body.append(host);
  const calendar = new Kairos(host, {
    timeZone: 'UTC',
    initialDate: '2026-03-09',
    now: '2026-03-10T12:00',
    initialView: 'timeGridWeek',
    editable: true,
    dragScroll: false,
    dragRevertDuration: 0,
    ...options,
  });
  calendar.render();
  made.push(calendar);
  return { host, calendar };
}

const q = (root: ParentNode, selector: string) => root.querySelector<HTMLElement>(selector)!;
const all = (root: ParentNode, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
const at = (day: number, hour: number, x = 0) => ({ clientX: x + day * 100 + 50, clientY: HEAD + hour * HOUR + 1 });
function fire(target: EventTarget, type: string, point: object = {}) {
  const init = { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, button: 0, buttons: 1, pointerType: 'mouse' };
  target.dispatchEvent(new PointerEvent(type, { ...init, ...point }));
}
function drag(target: EventTarget, from: object, to: object) {
  fire(target, 'pointerdown', from);
  fire(document, 'pointermove', to);
  fire(document, 'pointerup', to);
}
const meeting = { id: 'm', title: 'Meeting', start: '2026-03-09T10:00', end: '2026-03-09T11:00' };
const iso = (date: Date | null) => date?.toISOString().slice(0, 16);

describe('dragging between calendars', () => {
  function pair(target: Options = {}, source: Options = {}) {
    const calls: string[] = [];
    let revert = () => {};
    const a = make({
      events: [meeting],
      eventLeave: (info) => ((revert = info.revert), void calls.push(`leave:${info.event.title}`)),
      eventRemove: () => void calls.push('remove'),
      eventDrop: () => void calls.push('eventDrop'),
      ...source,
    });
    const b = make(
      {
        droppable: true,
        eventAdd: () => void calls.push('add'),
        drop: () => void calls.push('drop'),
        eventReceive: () => void calls.push('receive'),
        ...target,
      },
      1000,
    );
    return { a, b, calls, undo: () => revert() };
  }
  const move = (a: ReturnType<typeof make>) => drag(q(a.host, '.kairos-timed-event'), at(1, 10), at(3, 14, 1000));

  it('moves the event, reports both sides in order and reverts both', () => {
    const { a, b, calls, undo } = pair();
    move(a);
    expect(a.calendar.getEventById('m')).toBeNull();
    expect(iso(b.calendar.getEventById('m')!.start)).toBe('2026-03-11T14:00');
    expect(calls).toEqual(['leave:Meeting', 'remove', 'add', 'drop', 'receive']);
    undo();
    undo();
    expect(a.calendar.getEvents()).toHaveLength(1);
    expect(b.calendar.getEvents()).toHaveLength(0);
  });

  it('takes the group along, as related events', () => {
    const related: number[] = [];
    const { a, b } = pair(
      { eventReceive: (info) => void related.push(info.relatedEvents.length) },
      { events: [{ ...meeting, groupId: 'g' }, { title: 'Twin', groupId: 'g', start: '2026-03-12T08:00' }] },
    );
    move(a);
    expect(a.calendar.getEvents()).toHaveLength(0);
    expect(b.calendar.getEvents().map((e) => iso(e.start))).toEqual(['2026-03-11T14:00', '2026-03-14T12:00']);
    expect(related).toEqual([1]);
  });

  it.each([
    ['without droppable', { droppable: false }],
    ['when eventAllow refuses', { eventAllow: () => false }],
  ])('stays %s', (_, target) => {
    const { a, b, calls } = pair(target);
    move(a);
    expect(a.calendar.getEvents()).toHaveLength(1);
    expect(b.calendar.getEvents()).toHaveLength(0);
    expect(calls).toEqual([]);
    expect(document.querySelector('.kairos-drag-ghost')).toBeNull();
  });
});

describe('custom views and date ranges', () => {
  const board = (seen: string[], cleanup = vi.fn()): Options => ({
    initialView: 'board',
    views: {
      board: {
        duration: { days: 3 },
        render: ({ el, days }) => {
          for (const day of days) {
            const cell = document.createElement('div');
            cell.dataset.kairosDate = day.dateStr;
            cell.append(...day.events.map((e) => e.element()));
            seen.push(`${day.dateStr}:${day.events.length}`);
            el.append(cell);
          }
          return cleanup;
        },
      },
    },
  });

  it('draws a view of the host, with standard events that drag between its days', () => {
    const seen: string[] = [];
    const cleanup = vi.fn();
    const dates: string[] = [];
    const { host, calendar } = make({ ...board(seen, cleanup), events: [meeting], dateClick: (a) => void dates.push(a.dateStr) });
    expect(seen).toEqual(['2026-03-09:1', '2026-03-10:0', '2026-03-11:0']);
    drag(q(host, '.kairos-event'), { clientX: 50, clientY: 10 }, { clientX: 250, clientY: 10 });
    expect(iso(calendar.getEventById('m')!.start)).toBe('2026-03-11T10:00');
    fire(q(host, '[data-kairos-date="2026-03-10"]'), 'pointerdown', { clientX: 150, clientY: 90 });
    fire(document, 'pointerup', { clientX: 150, clientY: 90 });
    expect(dates).toEqual(['2026-03-10']);
    calendar.next();
    expect(calendar.view.title).toContain('12');
    expect(cleanup).toHaveBeenCalled();
  });

  it('shows a visible range and steps by dateIncrement, aligned', () => {
    const range = (c: Kairos) => [iso(c.view.activeStart)!.slice(0, 10), iso(c.view.activeEnd)!.slice(0, 10)];
    const around = make({
      visibleRange: (date) => ({ start: new Date(+date - 864e5), end: new Date(+date + 2 * 864e5) }),
    });
    expect(range(around.calendar)).toEqual(['2026-03-08', '2026-03-11']);
    expect(all(around.host, '.kairos-column')).toHaveLength(3);
    around.calendar.next();
    expect(range(around.calendar)).toEqual(['2026-03-11', '2026-03-14']);

    const rolling = make({ initialView: 'fortnight', dateIncrement: { weeks: 1 }, views: { fortnight: { type: 'dayGrid', duration: { weeks: 2 } } } });
    expect(range(rolling.calendar)).toEqual(['2026-03-08', '2026-03-22']);
    rolling.calendar.next();
    expect(range(rolling.calendar)).toEqual(['2026-03-15', '2026-03-29']);

    const aligned = make({ initialView: 'three', dateAlignment: 'month', views: { three: { type: 'dayGrid', duration: { days: 3 } } } });
    expect(range(aligned.calendar)).toEqual(['2026-03-01', '2026-03-04']);
  });

  it('numbers weeks by ISO, the locale or a function', () => {
    const first = (options: Options) =>
      q(make({ initialView: 'dayGridMonth', initialDate: '2027-01-15', weekNumbers: true, ...options }).host, '.kairos-week-number[role="rowheader"]').textContent;
    expect(first({})).toBe('W53');
    expect(first({ weekNumberCalculation: 'local', locale: 'en-US' })).toBe('W1');
    expect(first({ weekNumberCalculation: () => 7 })).toBe('W7');
  });
});

describe('event settings', () => {
  it('colors text with contrastColor from event, source or option', () => {
    const { calendar } = make({
      eventContrastColor: 'red',
      eventSources: [{ contrastColor: 'blue', events: [{ id: 's', start: '2026-03-09' }] }],
      events: [{ id: 'e', start: '2026-03-09', contrastColor: 'lime' }, { id: 'o', start: '2026-03-09' }],
    });
    expect(['s', 'e', 'o'].map((id) => calendar.getEventById(id)!.contrastColor)).toEqual(['blue', 'lime', 'red']);
  });

  it('honors per-source flags and per-event or per-source allow', () => {
    for (const source of [{ startEditable: false }, { allow: () => false }]) {
      const { host, calendar } = make({ eventSources: [{ ...source, events: [meeting] }] });
      drag(q(host, '.kairos-timed-event'), at(1, 10), at(2, 10));
      expect(iso(calendar.getEventById('m')!.start)).toBe('2026-03-09T10:00');
      calendar.destroy();
    }
    const allow = vi.fn(() => false);
    const { host, calendar } = make({ events: [{ ...meeting, allow }] });
    drag(q(host, '.kairos-timed-event'), at(1, 10), at(2, 10));
    expect(allow).toHaveBeenCalled();
    expect(iso(calendar.getEventById('m')!.start)).toBe('2026-03-09T10:00');
  });

  it('can make events not focusable', () => {
    const { host, calendar } = make({ events: [{ ...meeting, interactive: false }] });
    expect(q(host, '.kairos-timed-event').hasAttribute('tabindex')).toBe(false);
    calendar.setOption('eventInteractive', true);
    expect(q(host, '.kairos-timed-event').tabIndex).toBe(0);
  });

  it('forces an end and maintains the length between all-day and timed', () => {
    const { host, calendar } = make({ forceEventDuration: true, events: [{ id: 'x', start: '2026-03-09T10:00' }] });
    expect(calendar.getEventById('x')!.endStr).toBe('2026-03-09T11:00:00Z');
    calendar.destroy();
    const kept = make({ allDayMaintainDuration: true, events: [{ id: 'y', start: '2026-03-09', end: '2026-03-11' }] });
    drag(q(kept.host, '.kairos-allday .kairos-event'), { clientX: 150, clientY: 60 }, at(1, 10));
    expect(iso(kept.calendar.getEventById('y')!.end)).toBe('2026-03-11T10:00');
    expect(host).toBeTruthy();
  });

  it('reports the rest of a group as relatedEvents', () => {
    const seen: string[][] = [];
    const { calendar } = make({
      events: [{ ...meeting, groupId: 'g' }, { id: 'n', groupId: 'g', start: '2026-03-10T10:00' }],
      eventChange: (info) => void seen.push(info.relatedEvents.map((e) => e.id)),
    });
    calendar.getEventById('m')!.moveDates({ hours: 1 });
    expect(seen).toEqual([['n']]);
  });

  it('leaves out exrule dates', () => {
    const { host } = make({
      events: [{ title: 'Daily', start: '2026-03-09T09:00', rrule: { freq: 'daily', count: 5 }, exrule: { freq: 'daily', interval: 2, dtstart: '2026-03-10' } }],
    });
    expect(all(host, '.kairos-timed-event').map((n) => n.closest<HTMLElement>('.kairos-column')!.dataset.date)).toEqual(['2026-03-09', '2026-03-11', '2026-03-13']);
  });

  it('can keep the start from being resized', () => {
    const { host } = make({ events: [meeting], eventResizableFromStart: false });
    expect(all(host, '.kairos-resizer').map((n) => n.dataset.kairosResize)).toEqual(['end']);
  });
});

describe('external elements and selection', () => {
  function chips(count = 2) {
    const list = document.createElement('div');
    for (let i = 0; i < count; i++) {
      const chip = document.createElement('div');
      chip.className = i ? 'chip no' : 'chip';
      chip.textContent = `Chip ${i}`;
      list.append(chip);
    }
    document.body.append(list);
    return list;
  }

  it('drags items of a container, filtered by dropAccept, with a start time', () => {
    const { calendar } = make({ droppable: true, initialView: 'dayGridWeek', dropAccept: ':not(.no)' });
    const list = chips();
    const holder = document.createElement('section');
    document.body.append(holder);
    const draggable = Kairos.Draggable(list, {
      itemSelector: '.chip',
      appendTo: holder,
      minDistance: 20,
      eventData: (el) => ({ title: el.textContent!, startTime: '09:30', duration: '01:00' }),
    });
    const [yes, no] = all(list, '.chip');
    fire(yes, 'pointerdown', { clientX: 900, clientY: 900 });
    fire(document, 'pointermove', { clientX: 910, clientY: 900 });
    expect(holder.children).toHaveLength(0);
    fire(document, 'pointermove', { clientX: 150, clientY: 50 });
    expect(holder.children).toHaveLength(1);
    fire(document, 'pointerup', { clientX: 150, clientY: 50 });
    drag(no, { clientX: 900, clientY: 900 }, { clientX: 150, clientY: 50 });
    expect(calendar.getEvents().map((e) => [e.title, e.startStr, e.allDay])).toEqual([['Chip 0', '2026-03-09T09:30:00Z', false]]);
    draggable.destroy();
  });

  it('only reports the drop with create: false, and serves a third party library', () => {
    const drop = vi.fn();
    const { calendar } = make({ droppable: true, drop });
    const list = chips(1);
    const mirror = document.createElement('div');
    mirror.className = 'gu-mirror';
    document.body.append(mirror);
    Kairos.ThirdPartyDraggable(list, { itemSelector: '.chip', mirrorSelector: '.gu-mirror', eventData: { create: false } });
    fire(q(list, '.chip'), 'pointerdown', { clientX: 900, clientY: 900 });
    fire(document, 'pointermove', at(2, 10));
    expect(mirror.style.visibility).toBe('hidden');
    expect(document.querySelector('.kairos-drag-ghost')).toBeNull();
    fire(document, 'pointerup', at(2, 10));
    expect(mirror.style.visibility).toBe('');
    expect(drop).toHaveBeenCalledTimes(1);
    expect(calendar.getEvents()).toHaveLength(0);
  });

  it('keeps the selection on unselectCancel elements and needs selectMinDistance to select', () => {
    const select = vi.fn();
    const unselect = vi.fn();
    const { host } = make({ selectable: true, selectMinDistance: 30, unselectCancel: '.form', select, unselect });
    const column = all(host, '.kairos-column')[1];
    fire(column, 'pointerdown', at(1, 10));
    fire(document, 'pointerup', at(1, 10));
    expect(select).not.toHaveBeenCalled();
    drag(all(host, '.kairos-column')[1], at(1, 10), at(1, 12));
    expect(select).toHaveBeenCalledTimes(1);
    const form = document.createElement('div');
    form.className = 'form';
    document.body.append(form);
    fire(form, 'pointerdown');
    expect(unselect).not.toHaveBeenCalled();
    fire(document.body, 'pointerdown');
    expect(unselect).toHaveBeenCalledTimes(1);
  });
});
