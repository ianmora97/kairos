// @vitest-environment happy-dom
// happy-dom has no layout: the timeline scroller is 1000 x 600, the resource area 200 px, the header 56 px.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Kairos from '../src/index';
import { buildAxis, stackLanes } from '../src/layout/timeline';
import { indexAt, offsetsOf, uniformWindow, windowOf } from '../src/layout/virtual';
import { resourceRows, type Resource } from '../src/resources/tree';
import { marker, parseDuration } from '../src/date/date';
import type { Options } from '../src/types';

const HEAD = 56;
const AREA = 200;
const HOUR = 100; // 50 px half-hour slots
const ROW = 32; // one lane

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top } as DOMRect;
}
const scroller = (node: Element) => node.closest('.kairos-timeline') as HTMLElement;

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.matches('.kairos-timeline')) return rect(0, 0, 1000, 600);
    if (this.matches('.kairos-tl-head')) return rect(0, 0, 1000, HEAD);
    if (this.matches('.kairos-tl-body')) return rect(-scroller(this).scrollLeft, HEAD - scroller(this).scrollTop, 5000, 5000);
    const index = (selector: string) => [...this.parentElement!.querySelectorAll(`:scope > ${selector}`)].indexOf(this);
    if (this.matches('.kairos-column')) return rect(index('.kairos-column') * 100, 100, 100, 24 * 50);
    if (this.matches('.kairos-timegrid')) return rect(0, 0, 1000, 1300);
    if (this.matches('.kairos-timegrid-head')) return rect(0, 0, 1000, 100);
    if (this.matches('.kairos-day')) return rect(index('.kairos-day') * 100, 100, 100, 100);
    return rect(0, 0, 0, 0);
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.matches('.kairos-timeline') ? 1000 : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.matches('.kairos-timeline') ? 600 : 0;
  });
});
afterEach(() => {
  for (const calendar of made.splice(0)) calendar.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const made: Kairos[] = [];
const rooms = [
  { id: 'a', title: 'Room A' },
  { id: 'b', title: 'Room B' },
  { id: 'c', title: 'Room C', businessHours: { startTime: '12:00', endTime: '18:00' } },
];
const meeting = { id: 'm', title: 'Meeting', resourceId: 'a', start: '2026-03-09T01:00', end: '2026-03-09T02:00' };

function make(options: Options = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const calendar = new Kairos(host, {
    timeZone: 'UTC',
    initialDate: '2026-03-09',
    now: '2026-03-09T03:00',
    initialView: 'resourceTimelineDay',
    editable: true,
    selectable: true,
    dragScroll: false,
    scrollTime: '00:00',
    slotMinWidth: 50,
    resourceAreaWidth: 200,
    resources: rooms,
    ...options,
  });
  calendar.render();
  made.push(calendar);
  return { host, calendar };
}

const q = (root: Element, selector: string) => root.querySelector<HTMLElement>(selector)!;
const all = (root: Element, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
const titles = (host: Element) => all(host, '.kairos-tl-area .kairos-tl-cell:first-child').map((n) => n.textContent);
const at = (hour: number, row: number) => ({ clientX: AREA + hour * HOUR + 1, clientY: HEAD + row * ROW + 10 });

function fire(target: EventTarget, type: string, point: object = {}) {
  const init = { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, button: 0, buttons: 1, pointerType: 'mouse' };
  target.dispatchEvent(new PointerEvent(type, { ...init, ...point }));
}
function drag(target: EventTarget, from: object, to: object) {
  fire(target, 'pointerdown', from);
  fire(document, 'pointermove', to);
  fire(document, 'pointerup', to);
}

describe('layout math', () => {
  it('finds virtual windows', () => {
    const offsets = offsetsOf([10, 20, 30, 40]);
    expect(offsets).toEqual([0, 10, 30, 60, 100]);
    expect([indexAt(offsets, 0), indexAt(offsets, 10), indexAt(offsets, 59), indexAt(offsets, 500)]).toEqual([0, 1, 2, 3]);
    expect(windowOf(offsets, 30, 10, 0)).toEqual([2, 3]);
    expect(windowOf(offsetsOf([]), 0, 100, 10)).toEqual([0, 0]);
    expect(uniformWindow(100, 10, 200, 50, 20)).toEqual([18, 27]);
    expect(uniformWindow(5, 10, 0, 500, 100)).toEqual([0, 5]);
  });

  it('stacks overlapping bars in lanes', () => {
    const bars = [{ left: 0, right: 3 }, { left: 1, right: 2 }, { left: 2, right: 4 }, { left: 3, right: 5 }];
    expect(stackLanes(bars)).toEqual({ lanes: [0, 1, 1, 0], count: 2 });
  });

  it('builds a time axis without hidden days and hours', () => {
    const range = { start: marker(2026, 2, 7), end: marker(2026, 2, 10) }; // Saturday to Monday
    const axis = buildAxis(range, { slot: parseDuration('01:00'), min: 8 * 36e5, max: 10 * 36e5, hidden: new Set([0, 6]) });
    expect(axis.slots).toHaveLength(2);
    expect(axis.position(marker(2026, 2, 7, 12))).toBe(0);
    expect(axis.position(marker(2026, 2, 9, 9, 30))).toBe(1.5);
    expect(axis.position(marker(2026, 2, 9, 23))).toBe(2);
    expect(axis.time(1.5)).toEqual(marker(2026, 2, 9, 9, 30));
    const months = buildAxis(
      { start: marker(2026), end: marker(2027) },
      { slot: parseDuration({ months: 1 }), min: 0, max: 0, hidden: new Set() },
    );
    expect(months.slots).toHaveLength(12);
    expect(months.position(marker(2026, 1, 15))).toBe(1.5);
  });
});

describe('resource tree', () => {
  const r = (id: string, parentId = '', extendedProps = {}): Resource => ({ id, title: id.toUpperCase(), parentId, extendedProps });
  const list = [r('b', '', { floor: '2' }), r('a', '', { floor: '1' }), r('a2', 'a'), r('a1', 'a'), r('x', 'y'), r('y', 'x')];
  const names = (rows: ReturnType<typeof resourceRows>) => rows.map((row) => (row.resource ? row.resource.id : row.key));

  it('nests, orders, collapses and skips parent cycles', () => {
    expect(names(resourceRows(list, { order: 'title' }))).toEqual(['a', 'a1', 'a2', 'b']);
    expect(names(resourceRows(list, { expanded: (key) => key !== 'a' }))).toEqual(['a', 'b']);
    // The default order is id then title; '' keeps the input order.
    expect(names(resourceRows(list, { order: '' }))).toEqual(['b', 'a', 'a2', 'a1']);
  });
  it('groups top level resources by a field', () => {
    expect(names(resourceRows(list, { groupField: 'floor' }))).toEqual(['group:1', 'a', 'a1', 'a2', 'group:2', 'b']);
  });
  it('keeps ancestors of the resources that have events', () => {
    expect(names(resourceRows(list, { only: new Set(['a1']) }))).toEqual(['a', 'a1']);
  });
});

describe('resource timeline', () => {
  it('places events in their rows, stacked, with two header levels', () => {
    const { host } = make({
      events: [
        meeting,
        { title: 'Clash', resourceId: 'a', start: '2026-03-09T01:30', end: '2026-03-09T03:00' },
        { title: 'Shared', resourceIds: ['b', 'c'], start: '2026-03-09T04:00', end: '2026-03-09T05:00' },
        { title: 'Nobody', start: '2026-03-09T04:00' },
        { resourceId: 'b', start: '2026-03-09T00:00', end: '2026-03-09T01:00', display: 'background' },
      ],
    });
    expect(titles(host)).toEqual(['Room A', 'Room B', 'Room C']);
    expect(all(host, '.kairos-tl-row').map((n) => n.style.height)).toEqual(['58px', '32px', '32px']);
    expect(all(host, '.kairos-bar-event')).toHaveLength(4);
    const bar = q(host, '.kairos-bar-event');
    expect([bar.style.insetInlineStart, bar.style.width]).toEqual(['100px', '100px']);
    expect(all(host, '.kairos-bg-event')).toHaveLength(1);
    expect(all(host, '.kairos-tl-major .kairos-tl-slot-header')).toHaveLength(1);
    expect(all(host, '.kairos-tl-minor .kairos-tl-slot-header').length).toBeGreaterThan(8);
    expect(q(host, '.kairos-tl-now').style.insetInlineStart).toContain('300px');
  });

  it('groups, collapses and shows extra columns', () => {
    const { host, calendar } = make({
      resources: [
        { id: 'p', title: 'Parent', team: 'One', children: [{ id: 'k', title: 'Kid', seats: 4 }] },
        { id: 'q', title: 'Other', team: 'Two' },
      ],
      resourceGroupField: 'team',
      resourceAreaColumns: [{ field: 'title', headerContent: 'Room' }, { field: 'seats', headerContent: 'Seats' }],
      resourceLabelContent: ({ text, field }) => (field === 'title' ? `<${text}>` : undefined),
    });
    expect(titles(host)).toEqual(['One', '<Parent>', '<Kid>', 'Two', '<Other>']);
    expect(q(host, '.kairos-tl-corner').textContent).toBe('RoomSeats');
    q(host, '[aria-label="Parent"]').click();
    expect(titles(host)).toEqual(['One', '<Parent>', 'Two', '<Other>']);
    expect(q(host, '[aria-label="Parent"]').getAttribute('aria-expanded')).toBe('false');
    calendar.setOption('resourcesInitiallyExpanded', false);
    expect(titles(host)).toEqual(['One', 'Two']);
  });

  it('offers resource methods, loads functions and applies resource colors', async () => {
    const loading: boolean[] = [];
    const { host, calendar } = make({
      resources: () => Promise.resolve([{ id: 'a', title: 'Async', color: '#123456', children: [{ id: 'a1' }] }]),
      loading: (on) => loading.push(on),
      events: [meeting],
    });
    await vi.waitFor(() => expect(titles(host)).toEqual(['Async', '']));
    expect(loading).toEqual([true, false]);
    expect(q(host, '.kairos-bar-event').style.getPropertyValue('--kairos-event-bg')).toBe('#123456');
    expect(calendar.getResourceById('a1')!.getParent()!.title).toBe('Async');
    calendar.addResource({ id: 'z', title: 'Added' });
    expect(calendar.getResources()).toHaveLength(3);
    calendar.refetchResources();
    await vi.waitFor(() => expect(calendar.getResources()).toHaveLength(2));
  });

  it('moves an event to another resource and reverts', () => {
    const eventDrop = vi.fn();
    const { host, calendar } = make({ events: [meeting], eventDrop });
    drag(q(host, '.kairos-bar-event'), at(1.5, 0), at(2.5, 1));
    const arg = eventDrop.mock.calls[0][0];
    expect([arg.oldResource.id, arg.newResource.id]).toEqual(['a', 'b']);
    expect(arg.event.resourceIds).toEqual(['b']);
    expect(arg.event.startStr).toBe('2026-03-09T02:00:00Z');
    expect(q(host, '.kairos-bar-event').closest<HTMLElement>('.kairos-tl-lane')!.dataset.resourceId).toBe('b');
    arg.revert();
    expect(calendar.getEventById('m')!.resourceIds).toEqual(['a']);
    expect(calendar.getEventById('m')!.startStr).toBe('2026-03-09T01:00:00Z');
  });

  it('resizes, and refuses a move between resources when eventResourceEditable is off', () => {
    const eventDrop = vi.fn();
    const eventResize = vi.fn();
    const { host, calendar } = make({ events: [meeting], eventDrop, eventResize, eventResourceEditable: false });
    drag(q(host, '.kairos-bar-event'), at(1.5, 0), at(1.5, 1));
    expect(eventDrop).not.toHaveBeenCalled();
    drag(q(host, '.kairos-resizer-end'), at(1.9, 0), at(3.9, 2));
    expect(calendar.getEventById('m')!.endStr).toBe('2026-03-09T04:00:00Z');
    expect(calendar.getEventById('m')!.resourceIds).toEqual(['a']);
    expect(eventResize).toHaveBeenCalledOnce();
  });

  it('checks overlap and business hours per resource', () => {
    const eventDrop = vi.fn();
    const busy = { title: 'Busy', resourceId: 'b', start: '2026-03-09T01:00', end: '2026-03-09T02:00' };
    const { host, calendar } = make({ events: [meeting, busy], eventOverlap: false, eventConstraint: 'businessHours', businessHours: { startTime: '00:00', endTime: '10:00' }, eventDrop });
    drag(q(host, '[data-kairos-resource="a"]'), at(1.5, 0), at(1.5, 1)); // onto Busy
    drag(q(host, '[data-kairos-resource="a"]'), at(1.5, 0), at(3.5, 2)); // Room C opens at noon
    expect(eventDrop).not.toHaveBeenCalled();
    drag(q(host, '[data-kairos-resource="a"]'), at(1.5, 0), at(4.5, 1));
    expect(calendar.getEventById('m')!.resourceIds).toEqual(['b']);
  });

  it('selects, clicks and drops external elements with the resource', () => {
    const select = vi.fn();
    const dateClick = vi.fn();
    const eventReceive = vi.fn();
    const { host } = make({ select, dateClick, eventReceive, droppable: true });
    const lanes = all(host, '.kairos-tl-lane');
    drag(lanes[1], at(1, 1), at(2, 2)); // the selection stays on the first resource
    expect(select.mock.calls[0][0].resource.id).toBe('b');
    expect(select.mock.calls[0][0].endStr).toBe('2026-03-09T02:30:00Z');
    expect(all(host, '.kairos-highlight')).toHaveLength(1);
    fire(lanes[2], 'pointerdown', at(2, 2));
    fire(document, 'pointerup', at(2, 2));
    expect(dateClick.mock.calls[0][0].resource.id).toBe('c');

    const chip = document.body.appendChild(document.createElement('div'));
    Kairos.Draggable(chip, { eventData: { title: 'New' } });
    drag(chip, { clientX: 1200, clientY: 10 }, at(5, 2));
    expect(eventReceive.mock.calls[0][0].event.resourceIds).toEqual(['c']);
  });
});

describe('large data', () => {
  const resources = Array.from({ length: 500 }, (_, i) => ({ id: `r${i}`, title: `Room ${i}` }));
  const events = Array.from({ length: 5000 }, (_, i) => {
    const day = String(1 + (i % 28)).padStart(2, '0');
    return { id: `e${i}`, title: `E${i}`, resourceId: `r${i % 500}`, start: `2026-03-${day}T09:00`, end: `2026-03-${day}T17:00` };
  });

  it('renders only the rows and columns in view, also while dragging and scrolling', () => {
    const unmounted = vi.fn();
    const eventDrop = vi.fn();
    const { host } = make({ initialView: 'resourceTimelineMonth', resources, events, eventDrop, eventWillUnmount: unmounted });
    const grid = q(host, '.kairos-timeline');
    expect(all(host, '.kairos-tl-row').length).toBeGreaterThan(10);
    expect(all(host, '.kairos-tl-row').length).toBeLessThan(40);
    const before = all(host, '.kairos-bar-event').length;
    expect(before).toBeLessThan(600);
    const first = q(host, '.kairos-bar-event');
    const box = { clientX: AREA + 5, clientY: HEAD + 10 };
    fire(first, 'pointerdown', box);
    fire(document, 'pointermove', { clientX: AREA + 40, clientY: HEAD + 20 });
    grid.scrollTop = 6000;
    grid.dispatchEvent(new Event('scroll'));
    expect(titles(host)[0]).not.toBe('Room 0');
    expect(unmounted).toHaveBeenCalled();
    fire(document, 'pointermove', { clientX: AREA + 40, clientY: 300 });
    expect(all(host, '.kairos-event-mirror')).toHaveLength(1);
    fire(document, 'pointerup', { clientX: AREA + 40, clientY: 300 });
    expect(eventDrop.mock.calls[0][0].newResource.id).not.toBe('r0');
  });
});

describe('resource columns', () => {
  it('repeats the time grid per resource and moves between columns', () => {
    const eventDrop = vi.fn();
    const { host } = make({ initialView: 'resourceTimeGridDay', events: [meeting], eventDrop, allDaySlot: false });
    expect(all(host, '.kairos-column').map((c) => c.dataset.resourceId)).toEqual(['a', 'b', 'c']);
    expect(all(host, '.kairos-timed-event')).toHaveLength(1);
    drag(q(host, '.kairos-timed-event'), { clientX: 50, clientY: 160 }, { clientX: 150, clientY: 160 });
    expect(eventDrop.mock.calls[0][0].newResource.id).toBe('b');
    expect(q(host, '.kairos-timed-event').closest<HTMLElement>('.kairos-column')!.dataset.resourceId).toBe('b');
  });

  it('gives each resource its own day columns in the day grid', () => {
    const eventDrop = vi.fn();
    const trip = { title: 'Trip', resourceId: 'b', start: '2026-03-09', end: '2026-03-11' };
    const { host } = make({ initialView: 'resourceDayGridWeek', events: [trip], eventDrop });
    expect(all(host, '.kairos-day')).toHaveLength(21);
    const node = q(host, '.kairos-week-events .kairos-event');
    expect(node.style.gridColumn).toBe('9 / 11');
    drag(node, { clientX: 850, clientY: 150 }, { clientX: 1650, clientY: 150 });
    const arg = eventDrop.mock.calls[0][0];
    expect([arg.newResource.id, arg.event.startStr]).toEqual(['c', '2026-03-10']);
  });
});

describe('resource rules for events', () => {
  it('applies the editability, overlap, constraint and allow of the resource dropped on', () => {
    const allowed: string[] = [];
    const resources = [
      { id: 'a', title: 'A' },
      { id: 'b', title: 'B', eventOverlap: false },
      {
        id: 'c',
        title: 'C',
        eventConstraint: { startTime: '02:00', endTime: '07:00' },
        eventAllow: (info: { start: Date; resource?: { id: string } }) => {
          allowed.push(info.resource!.id);
          return info.start.getUTCHours() < 5;
        },
      },
      { id: 'd', title: 'D', eventEditable: false },
    ];
    const events = [
      meeting,
      { title: 'Busy', resourceId: 'b', start: '2026-03-09T01:00', end: '2026-03-09T02:00' },
      { title: 'Locked', resourceId: 'd', start: '2026-03-09T01:00', end: '2026-03-09T02:00' },
    ];
    const { host, calendar } = make({ resources, events });
    const node = (title: string) => all(host, '.kairos-event').find((n) => n.textContent!.includes(title))!;
    const where = () => [calendar.getEventById('m')!.resourceIds[0], calendar.getEventById('m')!.start.getUTCHours()];
    const move = (to: object) => {
      const [id, hour] = where() as [string, number];
      drag(node('Meeting'), at(hour + 0.2, ['a', 'b', 'c'].indexOf(id)), to);
    };
    // A resource that is not editable leaves its events without resize handles.
    expect(node('Locked').querySelector('[data-kairos-resize]')).toBeNull();
    expect(node('Meeting').querySelector('[data-kairos-resize]')).not.toBeNull();
    move(at(1.2, 1)); // overlaps "Busy" in a resource without overlap
    move(at(1.2, 2)); // outside the constraint
    move(at(5.2, 2)); // refused by eventAllow
    expect(where()).toEqual(['a', 1]);
    move(at(3.2, 2));
    expect(where()).toEqual(['c', 3]);
    expect(allowed).toContain('c');
  });
});
