// @vitest-environment happy-dom
// happy-dom has no layout, so element rectangles are stubbed: each day is 100px wide, each hour 50px tall.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Kairos from '../src/index';
import type { Options } from '../src/types';

const HEAD = 80; // day header 0-40, all-day row 40-80
const HOUR = 50;

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top } as DOMRect;
}

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const index = (selector: string) => [...this.parentElement!.querySelectorAll(`:scope > ${selector}`)].indexOf(this);
    if (this.matches('.kairos-column')) return rect(index('.kairos-column') * 100, HEAD, 100, 24 * HOUR);
    if (this.matches('.kairos-timegrid')) return rect(0, 0, 700, HEAD + 24 * HOUR);
    if (this.matches('.kairos-timegrid-head')) return rect(0, 0, 700, HEAD);
    if (this.matches('.kairos-day')) {
      if (this.closest('.kairos-allday')) return rect(index('.kairos-day') * 100, 40, 100, 40);
      const week = [...this.closest('.kairos-daygrid')!.querySelectorAll('.kairos-week')].indexOf(this.closest('.kairos-week')!);
      return rect(index('.kairos-day') * 100, week * 100, 100, 100);
    }
    return rect(0, 0, 0, 0);
  });
});
afterEach(() => {
  for (const calendar of made.splice(0)) calendar.destroy();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const made: Kairos[] = [];
function make(options: Options = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  // The week of Sunday 2026-03-08, which is the spring forward day in New York.
  const calendar = new Kairos(host, {
    timeZone: 'UTC',
    initialDate: '2026-03-09',
    now: '2026-03-10T12:00',
    initialView: 'timeGridWeek',
    editable: true,
    dragScroll: false,
    ...options,
  });
  calendar.render();
  made.push(calendar);
  return { host, calendar };
}

const q = (root: Element, selector: string) => root.querySelector<HTMLElement>(selector)!;
const all = (root: Element, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
/** Pointer position for day column `day` at `hour`. */
const at = (day: number, hour: number) => ({ clientX: day * 100 + 50, clientY: HEAD + hour * HOUR + 1 });
const allDayAt = (day: number) => ({ clientX: day * 100 + 50, clientY: 60 });

function fire(target: EventTarget, type: string, point: object = {}, pointerType = 'mouse') {
  const init = { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, button: 0, buttons: 1, pointerType };
  target.dispatchEvent(new PointerEvent(type, { ...init, ...point }));
}
function drag(target: EventTarget, from: object, to: object) {
  fire(target, 'pointerdown', from);
  fire(document, 'pointermove', to);
  fire(document, 'pointerup', to);
}
const event = (host: Element) => q(host, '.kairos-timed-event');
const meeting = { id: 'm', title: 'Meeting', start: '2026-03-09T10:00', end: '2026-03-09T11:00' };

describe('time grid view', () => {
  it('positions timed events by wall clock, also on a daylight saving day', () => {
    const { host } = make({
      timeZone: 'America/New_York',
      events: [{ title: 'Early', start: '2026-03-08T01:00', end: '2026-03-08T04:00' }],
    });
    expect(all(host, '.kairos-column')).toHaveLength(7);
    expect(all(host, '.kairos-slot')).toHaveLength(48);
    expect(parseFloat(event(host).style.top)).toBeCloseTo(100 / 24);
    expect(parseFloat(event(host).style.height)).toBeCloseTo(300 / 24);
    expect(q(host, '.kairos-title').textContent).toContain('2026');
  });

  it('splits events crossing midnight and respects slot limits', () => {
    const { host } = make({
      slotMinTime: '06:00',
      slotMaxTime: '20:00',
      slotDuration: '01:00',
      events: [
        { title: 'Night', start: '2026-03-09T19:00', end: '2026-03-10T08:00' },
        { title: 'Holiday', start: '2026-03-11' },
        { start: '2026-03-12T08:00', end: '2026-03-12T09:00', display: 'background' },
      ],
    });
    expect(all(host, '.kairos-slot')).toHaveLength(14);
    const parts = all(host, '.kairos-timed-event');
    expect(parts.map((p) => p.closest<HTMLElement>('.kairos-column')!.dataset.date)).toEqual(['2026-03-09', '2026-03-10']);
    expect(parts[0].classList.contains('kairos-event-continues')).toBe(true);
    expect(parts[1].classList.contains('kairos-event-continued')).toBe(true);
    expect(q(host, '.kairos-allday .kairos-week-events .kairos-event-title').textContent).toBe('Holiday');
    expect(q(host, '.kairos-column[data-date="2026-03-12"] .kairos-bg-event')).not.toBeNull();
  });

  it('shades non-business time', () => {
    const { host } = make({ businessHours: true });
    expect(all(host, '.kairos-column[data-date="2026-03-08"] .kairos-non-business')).toHaveLength(1);
    expect(all(host, '.kairos-column[data-date="2026-03-09"] .kairos-non-business')).toHaveLength(2);
    expect(all(host, '.kairos-allday .kairos-day.kairos-non-business')).toHaveLength(2);
  });

  it('moves the now indicator on a timer and stops on destroy', () => {
    vi.useFakeTimers();
    let now = '2026-03-10T12:00';
    const { host, calendar } = make({ now: () => now });
    const line = q(host, '.kairos-column[data-date="2026-03-10"] .kairos-now');
    expect(line.style.top).toBe('50%');
    now = '2026-03-11T06:00';
    vi.advanceTimersByTime(60_000);
    expect(line.style.top).toBe('25%');
    expect(line.parentElement!.dataset.date).toBe('2026-03-11');
    calendar.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('scrolls to scrollTime, keeps the position across renders and scrolls on request', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(2400);
    const { host, calendar } = make({ scrollTime: '08:00' });
    expect(q(host, '.kairos-timegrid').scrollTop).toBe(800);
    calendar.scrollToTime('12:00');
    calendar.addEvent(meeting);
    expect(q(host, '.kairos-timegrid').scrollTop).toBe(1200);
    calendar.next();
    expect(q(host, '.kairos-timegrid').scrollTop).toBe(800);
  });
});

describe('dragging', () => {
  it('moves an event, reports the delta and reverts', () => {
    const calls: string[] = [];
    const eventDrop = vi.fn(() => calls.push('drop'));
    const eventClick = vi.fn();
    const { host, calendar } = make({
      events: [meeting],
      eventDrop,
      eventClick,
      eventDragStart: () => calls.push('start'),
      eventDragStop: () => calls.push('stop'),
      eventChange: () => calls.push('change'),
    });
    drag(event(host), at(1, 10.5), at(2, 12.5));
    event(host).click(); // the click that follows a drag is swallowed
    expect(eventClick).not.toHaveBeenCalled();
    const moved = calendar.getEventById('m')!;
    expect([moved.startStr, moved.endStr]).toEqual(['2026-03-10T12:00:00Z', '2026-03-10T13:00:00Z']);
    expect(calls).toEqual(['start', 'stop', 'drop', 'change']);
    const arg = (eventDrop.mock.calls[0] as any)[0];
    expect(arg.delta).toEqual({ years: 0, months: 0, days: 1, ms: 2 * 3600_000 });
    expect(arg.oldEvent.startStr).toBe('2026-03-09T10:00:00Z');
    arg.revert();
    expect(calendar.getEventById('m')!.startStr).toBe('2026-03-09T10:00:00Z');
  });

  it('moves between timed slots and the all-day row', () => {
    const { host, calendar } = make({ events: [meeting] });
    drag(event(host), at(1, 10.5), allDayAt(3));
    let moved = calendar.getEventById('m')!;
    expect([moved.allDay, moved.startStr, moved.end]).toEqual([true, '2026-03-11', null]);
    drag(q(host, '.kairos-allday .kairos-event'), allDayAt(3), at(4, 9));
    moved = calendar.getEventById('m')!;
    expect([moved.allDay, moved.startStr, moved.end]).toEqual([false, '2026-03-12T09:00:00Z', null]);
  });

  it('resizes from the end and the start, never to nothing', () => {
    const eventResize = vi.fn();
    const { host, calendar } = make({ events: [meeting], eventResize });
    const dates = () => [calendar.getEventById('m')!.startStr.slice(11, 16), calendar.getEventById('m')!.endStr.slice(11, 16)];
    const handle = (edge: string) => q(host, `.kairos-timed-event .kairos-resizer-${edge}`);
    drag(handle('end'), at(1, 10.5), at(1, 12.5));
    expect(dates()).toEqual(['10:00', '13:00']);
    drag(handle('start'), at(1, 10), at(1, 9));
    expect(dates()).toEqual(['09:00', '13:00']);
    drag(handle('end'), at(1, 12.5), at(1, 2));
    expect(dates()).toEqual(['09:00', '09:30']);
    expect(eventResize.mock.calls[0][0].endDelta.ms).toBe(2 * 3600_000);
    eventResize.mock.calls[2][0].revert();
    expect(dates()).toEqual(['09:00', '13:00']);
  });

  it('honors editable flags at option, source and event level', () => {
    const { host, calendar } = make({
      editable: false,
      eventSources: [
        { events: [meeting], editable: true },
        [{ id: 'fixed', start: '2026-03-10T10:00' }],
        [{ id: 'free', start: '2026-03-11T10:00', startEditable: true }],
      ],
    });
    const nodes = all(host, '.kairos-timed-event');
    expect(nodes.map((n) => n.classList.contains('kairos-event-draggable'))).toEqual([true, false, true]);
    expect(nodes.map((n) => n.querySelectorAll('.kairos-resizer').length)).toEqual([2, 0, 0]);
    drag(nodes[1], at(2, 10), at(2, 14));
    expect(calendar.getEventById('fixed')!.startStr).toContain('10:00');
  });

  it('refuses blocked changes without calling change callbacks', () => {
    const eventDrop = vi.fn();
    const eventChange = vi.fn();
    const eventDragStop = vi.fn();
    const other = { title: 'Busy', start: '2026-03-10T10:00', end: '2026-03-10T11:00' };
    const blocked: Options[] = [
      { eventOverlap: false },
      { eventConstraint: 'businessHours' },
      { validRange: { end: '2026-03-10' } },
      { eventAllow: () => false },
    ];
    for (const options of blocked) {
      const { host, calendar } = make({ events: [meeting, other], eventDrop, eventChange, eventDragStop, ...options });
      const target = options.eventConstraint ? at(2, 20) : at(2, 10.5);
      fire(event(host), 'pointerdown', at(1, 10.5));
      fire(document, 'pointermove', target);
      expect(host.classList.contains('kairos-not-allowed')).toBe(true);
      fire(document, 'pointerup', target);
      expect(calendar.getEventById('m')!.startStr).toBe('2026-03-09T10:00:00Z');
      expect(host.classList.contains('kairos-not-allowed')).toBe(false);
    }
    expect(eventDrop).not.toHaveBeenCalled();
    expect(eventChange).not.toHaveBeenCalled();
    expect(eventDragStop).toHaveBeenCalledTimes(4);
  });

  it('cancels on Escape, pointercancel, re-render and destroy without getting stuck', () => {
    const eventDrop = vi.fn();
    const { host, calendar } = make({ events: [meeting], eventDrop });
    const begin = () => {
      fire(event(host), 'pointerdown', at(1, 10.5));
      fire(document, 'pointermove', at(2, 12));
      expect(all(host, '.kairos-event-mirror')).toHaveLength(1);
    };
    const clean = () => {
      fire(document, 'pointerup', at(2, 12));
      expect(all(host, '.kairos-event-mirror, .kairos-event-dragging')).toHaveLength(0);
      expect(host.classList.contains('kairos-dragging')).toBe(false);
    };
    begin();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    clean();
    begin();
    fire(document, 'pointercancel', at(2, 12));
    clean();
    begin();
    calendar.setOption('weekNumbers', true);
    clean();
    begin();
    calendar.destroy();
    clean();
    expect(eventDrop).not.toHaveBeenCalled();
  });

  it('needs a long press on touch and leaves scrolling alone otherwise', () => {
    vi.useFakeTimers();
    const { host, calendar } = make({ events: [meeting], longPressDelay: 300 });
    fire(event(host), 'pointerdown', at(1, 10.5), 'touch');
    fire(document, 'pointermove', at(1, 12), 'touch');
    vi.advanceTimersByTime(400);
    fire(document, 'pointerup', at(1, 12), 'touch');
    expect(calendar.getEventById('m')!.startStr).toContain('10:00');

    fire(event(host), 'pointerdown', at(1, 10.5), 'touch');
    vi.advanceTimersByTime(400);
    fire(document, 'pointermove', at(1, 12.5), 'touch');
    fire(document, 'pointerup', at(1, 12.5), 'touch');
    expect(calendar.getEventById('m')!.startStr).toContain('12:00');
  });

  it('moves and resizes whole days in the day grid, keeping the time', () => {
    const { host, calendar } = make({
      initialView: 'dayGridMonth',
      events: [meeting, { id: 't', title: 'Trip', start: '2026-03-17', end: '2026-03-19' }],
    });
    const day = (col: number, week: number) => ({ clientX: col * 100 + 50, clientY: week * 100 + 50 });
    drag(q(host, '.kairos-dot-event'), day(1, 1), day(3, 2));
    expect(calendar.getEventById('m')!.startStr).toBe('2026-03-18T10:00:00Z');
    const trip = () => all(host, '.kairos-block-event').find((n) => n.textContent!.includes('Trip'))!;
    drag(q(trip(), '.kairos-resizer-end'), day(3, 2), day(5, 2));
    expect(calendar.getEventById('t')!.endStr).toBe('2026-03-21');
    drag(q(trip(), '.kairos-resizer-start'), day(2, 2), day(1, 2));
    expect(calendar.getEventById('t')!.startStr).toBe('2026-03-16');
  });
});

describe('selecting and clicking', () => {
  it('selects a range with a mirror, then unselects', () => {
    const select = vi.fn();
    const unselect = vi.fn();
    const dateClick = vi.fn();
    const { host, calendar } = make({ selectable: true, selectMirror: true, select, unselect, dateClick });
    const column = () => all(host, '.kairos-column')[1];
    drag(column(), at(1, 11), at(1, 9));
    expect(select.mock.calls[0][0]).toMatchObject({
      startStr: '2026-03-09T09:00:00Z',
      endStr: '2026-03-09T11:30:00Z',
      allDay: false,
    });
    expect(all(host, '.kairos-event-mirror')).toHaveLength(1);
    calendar.updateSize();
    expect(all(host, '.kairos-event-mirror')).toHaveLength(1);
    fire(document.body, 'pointerdown');
    expect(unselect).toHaveBeenCalledTimes(1);
    expect(all(host, '.kairos-event-mirror')).toHaveLength(0);
    expect(dateClick).not.toHaveBeenCalled();
  });

  it('reports a click as dateClick and a one slot selection', () => {
    const select = vi.fn();
    const dateClick = vi.fn();
    const { host } = make({ selectable: true, select, dateClick });
    const column = all(host, '.kairos-column')[2];
    fire(column, 'pointerdown', at(2, 14));
    fire(document, 'pointerup', at(2, 14));
    expect(dateClick.mock.calls[0][0]).toMatchObject({ dateStr: '2026-03-10T14:00:00Z', allDay: false, dayEl: column });
    expect(select.mock.calls[0][0].endStr).toBe('2026-03-10T14:30:00Z');
  });

  it('refuses blocked selections', () => {
    const select = vi.fn();
    const { host } = make({ selectable: true, select, selectOverlap: false, events: [meeting] });
    drag(all(host, '.kairos-column')[1], at(1, 9), at(1, 12));
    expect(select).not.toHaveBeenCalled();
    expect(all(host, '.kairos-highlight')).toHaveLength(0);
  });

  it('supports select() and unselect(), dropping the selection on navigation', () => {
    const select = vi.fn();
    const unselect = vi.fn();
    const { host, calendar } = make({ initialView: 'dayGridMonth', select, unselect });
    calendar.select('2026-03-10', '2026-03-12');
    expect(select.mock.calls[0][0]).toMatchObject({ startStr: '2026-03-10', endStr: '2026-03-12', allDay: true });
    expect(all(host, '.kairos-highlight')).toHaveLength(1);
    calendar.unselect();
    expect(all(host, '.kairos-highlight')).toHaveLength(0);
    calendar.select('2026-03-10');
    calendar.next();
    expect(unselect).toHaveBeenCalledTimes(2);
  });
});

describe('external elements', () => {
  it('creates an event where a draggable is dropped', () => {
    const drop = vi.fn();
    const eventReceive = vi.fn();
    const { calendar } = make({ droppable: true, drop, eventReceive });
    const chip = document.createElement('div');
    document.body.append(chip);
    const draggable = Kairos.Draggable(chip, { eventData: { title: 'Task', duration: '02:00' } });
    drag(chip, { clientX: 900, clientY: 10 }, at(3, 15));
    const [added] = calendar.getEvents();
    expect([added.title, added.startStr, added.endStr]).toEqual(['Task', '2026-03-11T15:00:00Z', '2026-03-11T17:00:00Z']);
    expect(drop.mock.calls[0][0].draggedEl).toBe(chip);
    expect(document.querySelector('.kairos-drag-ghost')).toBeNull();
    eventReceive.mock.calls[0][0].revert();
    expect(calendar.getEvents()).toHaveLength(0);
    draggable.destroy();
  });
});

describe('linked and per-event rules', () => {
  const pair = [
    { ...meeting, groupId: 'g' },
    { id: 'n', groupId: 'g', title: 'Next', start: '2026-03-11T14:00', end: '2026-03-11T15:00' },
  ];
  const times = (calendar: Kairos, id: string) => {
    const found = calendar.getEventById(id)!;
    return `${found.startStr.slice(8, 16)} ${found.endStr.slice(8, 16)}`;
  };

  it('moves and resizes events of a group together, and reverts them together', () => {
    const eventDrop = vi.fn();
    const { host, calendar } = make({ events: pair, eventDrop });
    drag(event(host), at(1, 10), at(2, 12));
    expect([times(calendar, 'm'), times(calendar, 'n')]).toEqual(['10T12:00 10T13:00', '12T16:00 12T17:00']);
    eventDrop.mock.calls[0][0].revert();
    expect([times(calendar, 'm'), times(calendar, 'n')]).toEqual(['09T10:00 09T11:00', '11T14:00 11T15:00']);
    drag(q(event(host), '.kairos-resizer-end'), at(1, 10.5), at(1, 11.5));
    expect([times(calendar, 'm'), times(calendar, 'n')]).toEqual(['09T10:00 09T12:00', '11T14:00 11T16:00']);
  });

  it('blocks the move when any member is not allowed', () => {
    const { host, calendar } = make({ events: pair, eventAllow: (_range, moving) => moving.id !== 'n' });
    drag(event(host), at(1, 10), at(2, 12));
    expect(times(calendar, 'm')).toBe('09T10:00 09T11:00');
  });

  it('honors overlap and constraint of events and sources', () => {
    const blocker = { id: 'b', title: 'Blocker', start: '2026-03-10T12:00', end: '2026-03-10T13:00' };
    for (const events of [
      [meeting, { ...blocker, overlap: false }],
      [{ ...meeting, overlap: false }, blocker],
      [{ ...meeting, constraint: { startTime: '09:00', endTime: '11:00' } }],
    ]) {
      const { host, calendar } = make({ events });
      drag(event(host), at(1, 10), at(2, 12));
      expect(times(calendar, 'm')).toBe('09T10:00 09T11:00');
    }
    const { host, calendar } = make({ eventSources: [{ events: [meeting], constraint: 'businessHours' }], businessHours: true });
    drag(event(host), at(1, 10), at(1, 20));
    expect(times(calendar, 'm')).toBe('09T10:00 09T11:00');
    drag(event(host), at(1, 10), at(1, 14));
    expect(times(calendar, 'm')).toBe('09T14:00 09T15:00');
  });

  it('drags one occurrence of a recurring event', () => {
    const eventDrop = vi.fn();
    const { host } = make({ events: [{ ...meeting, rrule: 'FREQ=DAILY;COUNT=3' }], eventDrop });
    drag(event(host), at(1, 10), at(5, 12));
    const arg = eventDrop.mock.calls[0][0];
    expect([arg.event.startStr, arg.event.recurrenceId]).toEqual(['2026-03-13T12:00:00Z', '2026-03-09T10:00:00Z']);
    const columns = () => all(host, '.kairos-column').map((c) => c.querySelectorAll('.kairos-timed-event').length);
    expect(columns()).toEqual([0, 0, 1, 1, 0, 1, 0]);
    arg.revert();
    expect(columns()).toEqual([0, 1, 1, 1, 0, 0, 0]);
  });
});

describe('documented drag, resize and drop rules', () => {
  const lunch = { title: 'Lunch', start: '2026-03-10T12:00', end: '2026-03-10T13:00' };
  const id = (calendar: Kairos) => calendar.getEventById('m')!.startStr.slice(8, 16);

  it('gives eventDrop the element, and a delta that can be applied again', () => {
    const eventDrop = vi.fn();
    const { host, calendar } = make({ events: [meeting], eventDrop });
    drag(event(host), at(1, 10), at(2, 11.5));
    const arg = eventDrop.mock.calls[0][0];
    expect(arg.el).toBeInstanceOf(HTMLElement);
    calendar.getEventById('m')!.moveDates(arg.delta);
    expect(id(calendar)).toBe('11T13:00');
  });

  it('asks every constraint, not only the nearest', () => {
    const { host, calendar } = make({
      eventConstraint: { startTime: '09:00', endTime: '18:00' },
      events: [{ ...meeting, constraint: { startTime: '00:00', endTime: '24:00' } }],
    });
    drag(event(host), at(1, 10), at(1, 20));
    expect(id(calendar)).toBe('09T10:00');
  });

  it('keeps a move inside a constraint with concrete dates', () => {
    const { host, calendar } = make({ events: [meeting], eventConstraint: { start: '2026-03-09T00:00', end: '2026-03-11T00:00' } });
    drag(event(host), at(1, 10), at(4, 10));
    expect(id(calendar)).toBe('09T10:00');
    drag(event(host), at(1, 10), at(2, 10));
    expect(id(calendar)).toBe('10T10:00');
  });

  it('counts an all-day event and a background event as overlap', () => {
    for (const other of [{ title: 'Holiday', start: '2026-03-10' }, { ...lunch, display: 'background' as const }]) {
      const { host, calendar } = make({ events: [meeting, other], eventOverlap: false });
      drag(event(host), at(1, 10), at(2, 12));
      expect(id(calendar)).toBe('09T10:00');
      calendar.destroy();
      host.remove();
    }
  });

  it('asks selectOverlap and selectAllow', () => {
    const select = vi.fn();
    const { host } = make({ selectable: true, select, events: [lunch], selectOverlap: (other) => other.title !== 'Lunch' });
    drag(q(host, '.kairos-timegrid'), at(2, 11), at(2, 12.25));
    expect(select).not.toHaveBeenCalled();
  });

  it('reports an external element with drop and eventReceive, not eventAdd', () => {
    const calls: string[] = [];
    const log = (name: string) => () => calls.push(name);
    const { host, calendar } = make({ droppable: true, drop: log('drop'), eventReceive: log('receive'), eventAdd: log('add') });
    const chip = document.body.appendChild(document.createElement('div'));
    const outside = Kairos.Draggable(chip, { eventData: { title: 'Chip' } });
    vi.spyOn(document, 'elementFromPoint').mockImplementation(() => q(host, '.kairos-column'));
    drag(chip, { clientX: 900, clientY: 900 }, at(3, 9));
    expect(calls).toEqual(['drop', 'receive']);
    expect(calendar.getEvents()).toHaveLength(1);
    outside.destroy();
  });

  it('tells eventResize which side moved', () => {
    const eventResize = vi.fn();
    const { host } = make({ events: [meeting], eventResize });
    drag(q(host, '.kairos-resizer-end'), at(1, 11), at(1, 12));
    expect(eventResize.mock.calls[0][0]).toMatchObject({ startDelta: { days: 0, ms: 0 }, endDelta: { days: 0, ms: 3_600_000 } });
    expect(eventResize.mock.calls[0][0].el).toBeInstanceOf(HTMLElement);
  });
});
