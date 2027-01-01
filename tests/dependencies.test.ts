// @vitest-environment happy-dom
// happy-dom has no layout: one-day slots are 100 px wide after a 200 px resource area, rows 32 px under a 56 px header.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Kairos from '../src/index';
import { DependencyGraph, isViolated } from '../src/dependencies/graph';
import { routeLink } from '../src/layout/links';
import { marker } from '../src/date/date';
import type { DependencyType, Options } from '../src/types';

const link = (fromId: string, toId: string, type?: DependencyType) => ({ fromId, toId, type });

describe('dependency graph', () => {
  it('rejects self links, duplicates, unknown events and cycles', () => {
    const graph = new DependencyGraph();
    expect(graph.add(link('a', 'a')).reason).toBe('self');
    expect(graph.add(link('a', '')).reason).toBe('invalid');
    expect(graph.add(link('a', 'b', 'sideways' as DependencyType)).reason).toBe('invalid');
    expect(graph.add(link('a', 'b')).reason).toBeNull();
    expect(graph.add(link('a', 'b', 'start-to-start')).reason).toBe('duplicate');
    expect(graph.add(link('b', 'a')).reason).toBe('cycle');
    graph.add(link('b', 'c'));
    expect(graph.add(link('c', 'a', 'finish-to-finish')).reason).toBe('cycle');
    expect(graph.validate(link('a', 'z'), (id) => id !== 'z')).toBe('unknown-event');
    graph.remove(graph.list[0].id);
    expect(graph.validate(link('c', 'a'))).toBeNull();
    expect(graph.validate(link('b', 'a'))).toBeNull();
  });

  it('handles chains of 100,000 links without recursion', () => {
    for (const ascending of [true, false]) {
      const graph = new DependencyGraph();
      for (let n = 0; n < 100_000; n++) {
        const i = ascending ? n + 1 : 100_000 - n;
        graph.add({ id: i, fromId: `${i - 1}`, toId: `${i}` });
      }
      // This check walks the whole chain.
      expect(graph.validate(link('100000', '0'))).toBe('cycle');
    }
  });

  it('judges violations by the ends the type names', () => {
    const day = (from: number, to: number) => ({ start: marker(from), end: marker(to) });
    expect(isViolated('finish-to-start', day(1, 3), day(3, 4))).toBe(false);
    expect(isViolated('finish-to-start', day(1, 3), day(2, 4))).toBe(true);
    expect(isViolated('start-to-start', day(2, 3), day(1, 4))).toBe(true);
    expect(isViolated('finish-to-finish', day(1, 5), day(2, 4))).toBe(true);
    expect(isViolated('start-to-finish', day(1, 3), day(0, 2))).toBe(false);
  });
});

describe('arrow routing', () => {
  const types: DependencyType[] = ['finish-to-start', 'start-to-start', 'finish-to-finish', 'start-to-finish'];

  it('is orthogonal and enters the target from the right side', () => {
    for (const type of types) {
      for (const to of [{ x: 300, y: 80 }, { x: 20, y: 80 }, { x: 100, y: 16 }, { x: 40, y: 2 }]) {
        const from = { x: 100, y: 16 };
        const points = routeLink(from, to, type);
        expect(points[0]).toEqual(from);
        expect(points.at(-1)).toEqual(to);
        for (let i = 1; i < points.length; i++) expect(points[i].x === points[i - 1].x || points[i].y === points[i - 1].y).toBe(true);
        const before = points.at(-2)!;
        expect(before.y).toBe(to.y);
        expect(Math.sign(to.x - before.x)).toBe(type.endsWith('start') ? 1 : -1);
        expect(Math.sign(points[1].x - from.x)).toBe(type.startsWith('start') ? -1 : 1);
      }
    }
  });

  it('takes one vertical leg when there is room', () => {
    expect(routeLink({ x: 100, y: 16 }, { x: 200, y: 48 }, 'finish-to-start')).toHaveLength(4);
    expect(routeLink({ x: 100, y: 16 }, { x: 110, y: 48 }, 'finish-to-start')).toHaveLength(6);
  });
});

// ---- In the calendar

const AREA = 200;
const HEAD = 56;
const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top }) as DOMRect;

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const scroll = (this.closest('.kairos-timeline') as HTMLElement | null)?.scrollTop ?? 0;
    if (this.matches('.kairos-timeline')) return rect(0, 0, 900, 600);
    if (this.matches('.kairos-tl-head')) return rect(0, 0, 900, HEAD);
    if (this.matches('.kairos-tl-body')) return rect(0, HEAD - scroll, 900, 5000);
    if (this.matches('.kairos-bar-event')) {
      const node = this as HTMLElement;
      const row = node.closest<HTMLElement>('.kairos-tl-row')!;
      return rect(AREA + parseFloat(node.style.insetInlineStart), HEAD + parseFloat(row.style.top), parseFloat(node.style.width), 24);
    }
    return rect(0, 0, 0, 0);
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.matches('.kairos-timeline') ? 900 : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.matches('.kairos-timeline') ? 600 : 0;
  });
});
const made: Kairos[] = [];
afterEach(() => {
  for (const calendar of made.splice(0)) calendar.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const tasks = ['a', 'b', 'c'].map((id) => ({ id, title: id.toUpperCase() }));
// A: Monday, B: Wednesday, C: Friday.
const events = tasks.map(({ id }, i) => ({ id, title: `Task ${id}`, resourceId: id, start: `2026-03-${String(9 + i * 2).padStart(2, '0')}`, end: `2026-03-${10 + i * 2}` }));

function make(options: Options = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const calendar = new Kairos(host, {
    timeZone: 'UTC',
    initialDate: '2026-03-09',
    firstDay: 1,
    initialView: 'resourceTimelineWeek',
    slotDuration: { days: 1 },
    slotMinWidth: 100,
    resourceAreaWidth: AREA,
    editable: true,
    dragScroll: false,
    dependencyCreation: true,
    resources: tasks,
    events,
    ...options,
  });
  calendar.render();
  made.push(calendar);
  return { host, calendar };
}

const q = (root: Element, selector: string) => root.querySelector<HTMLElement>(selector)!;
const arrows = (host: Element) => [...host.querySelectorAll<SVGElement>('.kairos-dependency')];
const path = (host: Element) => q(host, '.kairos-dependency-line').getAttribute('d')!;
const bar = (host: Element, title: string) => [...host.querySelectorAll<HTMLElement>('.kairos-bar-event')].find((n) => n.textContent!.includes(title))!;
function fire(target: EventTarget, type: string, point: object = {}) {
  const init = { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, button: 0, buttons: 1, pointerType: 'mouse' };
  target.dispatchEvent(new PointerEvent(type, { ...init, ...point }));
}
const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

/** Drags from a handle of `from` to a point over `to`. */
function connect(host: Element, from: string, edge: 'start' | 'end', to: string, half: 'start' | 'end', release = true) {
  const target = bar(host, to);
  const box = target.getBoundingClientRect();
  const point = { clientX: half === 'start' ? box.left + 2 : box.right - 2, clientY: box.top + 5 };
  document.elementFromPoint = () => target;
  fire(q(bar(host, from), `.kairos-link-handle-${edge}`), 'pointerdown', { clientX: 0, clientY: 0 });
  fire(document, 'pointermove', point);
  if (release) fire(document, 'pointerup', point);
}

describe('dependencies on timelines', () => {
  it('draws labelled arrows and marks the violated ones', () => {
    const { host } = make({ dependencies: [link('a', 'b'), link('c', 'a', 'start-to-start')] });
    const [first, second] = arrows(host);
    expect(first.getAttribute('aria-label')).toBe('Task a blocks Task b (finish to start)');
    expect(first.classList.contains('kairos-dependency-violated')).toBe(false);
    expect(second.classList.contains('kairos-dependency-violated')).toBe(true);
    expect(path(host)).toBe('M100 15L110 15L110 47L200 47');
  });

  it('mirrors the arrows right to left', () => {
    const { host } = make({ direction: 'rtl', dependencies: [link('a', 'b')] });
    expect(path(host)).toBe('M600 15L590 15L590 47L500 47');
  });

  it('attaches to the collapsed ancestor, and hides links inside it', () => {
    const resources = [{ id: 'p', title: 'Parent', children: tasks.slice(1) }, tasks[0]];
    const { host } = make({ resources, resourceOrder: '', resourcesInitiallyExpanded: false, dependencies: [link('a', 'b'), link('b', 'c')] });
    expect(arrows(host)).toHaveLength(1);
    // The parent row is first; its middle is at 16.
    expect(path(host).endsWith('L200 16')).toBe(true);
  });

  it('keeps a link to a row outside the rendered window, and one ending outside the range', () => {
    const resources = Array.from({ length: 200 }, (_, i) => ({ id: `r${i}`, title: `R${i}` }));
    const { host } = make({
      resources,
      events: [
        { id: 'a', title: 'Task a', resourceId: 'r0', start: '2026-03-09', end: '2026-03-10' },
        { id: 'b', title: 'Task b', resourceId: 'r150', start: '2026-03-11', end: '2026-03-12' },
        { id: 'c', title: 'Task c', resourceId: 'r1', start: '2026-04-11', end: '2026-04-12' },
      ],
      dependencies: [link('a', 'b'), link('a', 'c')],
    });
    expect(arrows(host)).toHaveLength(2);
    expect(bar(host, 'Task b')).toBeUndefined();
    expect(path(host).endsWith(`L200 ${150 * 32 + 15}`)).toBe(true);
    // Scrolled past the short link, the long one still crosses the view.
    const grid = q(host, '.kairos-timeline');
    grid.scrollTop = 2000;
    grid.dispatchEvent(new Event('scroll'));
    expect(arrows(host)).toHaveLength(1);
  });

  it('creates every link type by dragging between bars', () => {
    const add = vi.fn();
    const { host, calendar } = make({ dependencyAdd: add });
    const cases = [['end', 'start', 'finish-to-start'], ['start', 'start', 'start-to-start'], ['end', 'end', 'finish-to-finish'], ['start', 'end', 'start-to-finish']] as const;
    for (const [edge, half, type] of cases) {
      connect(host, 'Task a', edge, 'Task b', half);
      expect(calendar.getDependencies()).toMatchObject([{ fromId: 'a', toId: 'b', type }]);
      add.mock.lastCall![0].revert();
      expect(calendar.getDependencies()).toEqual([]);
    }
  });

  it('links by touch as soon as the finger moves, without a long press', () => {
    const { host, calendar } = make();
    const target = bar(host, 'Task b');
    document.elementFromPoint = () => target;
    const touch = { pointerType: 'touch' };
    fire(q(bar(host, 'Task a'), '.kairos-link-handle-end'), 'pointerdown', { ...touch, clientX: 0, clientY: 0 });
    fire(document, 'pointermove', { ...touch, clientX: 402, clientY: 93 });
    fire(document, 'pointerup', { ...touch, clientX: 402, clientY: 93 });
    expect(calendar.getDependencies()).toHaveLength(1);
  });

  it('cancels with Escape and reports rejected links', () => {
    const reject = vi.fn();
    const { host, calendar } = make({ dependencyReject: reject, dependencies: [link('a', 'b'), link('b', 'c')] });
    connect(host, 'Task a', 'end', 'Task c', 'start', false);
    escape();
    expect(calendar.getDependencies()).toHaveLength(2);
    expect(q(host, '.kairos-link-preview')).toBeNull();
    connect(host, 'Task c', 'end', 'Task a', 'start');
    expect(reject.mock.lastCall![0].reason).toBe('cycle');
    expect(calendar.validateDependency(link('a', 'nope'))).toBe('unknown-event');
  });

  it('removes the focused arrow with Delete', () => {
    const { host, calendar } = make({ dependencies: [link('a', 'b')] });
    arrows(host)[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    expect(calendar.getDependencies()).toEqual([]);
    expect(arrows(host)).toHaveLength(0);
  });

  it('moves arrows with a dragged bar, and blocks violating moves when asked', () => {
    const drop = vi.fn();
    for (const dependencyConstraint of [false, true]) {
      const { host, calendar } = make({ dependencyConstraint, eventDrop: drop, dependencies: [link('a', 'b')] });
      drop.mockClear();
      const row = HEAD + 32 + 5;
      // B from Wednesday to Monday, before A has finished.
      fire(bar(host, 'Task b'), 'pointerdown', { clientX: AREA + 250, clientY: row });
      fire(document, 'pointermove', { clientX: AREA + 50, clientY: row });
      expect(path(host).endsWith('L1 47')).toBe(true);
      fire(document, 'pointerup', { clientX: AREA + 50, clientY: row });
      expect(drop).toHaveBeenCalledTimes(dependencyConstraint ? 0 : 1);
      expect(calendar.getEventById('b')!.startStr).toBe(dependencyConstraint ? '2026-03-11' : '2026-03-09');
    }
  });

  it('drops the links of a removed event and restores them on revert', () => {
    let undo = () => {};
    const { host, calendar } = make({ dependencies: [link('a', 'b')], eventRemove: ({ revert }) => (undo = revert) });
    calendar.getEventById('b')!.remove();
    expect(calendar.getDependencies()).toEqual([]);
    undo();
    expect(calendar.getDependencies()).toHaveLength(1);
    expect(arrows(host)).toHaveLength(1);
  });
});
