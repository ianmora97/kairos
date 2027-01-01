// What a rendered view offers to interactions. Resource and timeline views implement the same contract.
import { addDays, startOfDay, type Duration, type Range } from '../date/date';
import type { Occurrence } from '../events/store';

export interface Span extends Range {
  allDay: boolean;
  /** Set by resource views. */
  resourceId?: string;
}

export interface Hit extends Span {
  el: HTMLElement; // the day cell or column under the pointer
}

/** What the keyboard needs from a view with cells. Steps are in reading order. */
export interface KeyGrid {
  /** The slot a focused cell starts at. */
  at(cell: HTMLElement): Span | null;
  /** The slot `dx` columns and `dy` rows away, or null past an edge. */
  step(from: Span, dx: number, dy: number): Span | null;
  /** The first (-1) or last (1) day of the row, where stepping runs on into other rows. */
  edge?(from: Span, dx: number): Span | null;
  /** Scrolls to the slot, rendering it if needed, and returns its cell. */
  cell(span: Span): HTMLElement | null;
  /** Where an event is picked up: at its start, or at the edge being resized. */
  cursor(range: Range & { allDay: boolean }, resourceId: string | undefined, edge?: 'start' | 'end'): Span;
  /** True when the slot is only part of its cell. */
  slots?(span: Span): boolean;
}

export interface Surface {
  grid?: KeyGrid;
  /** The day or snapped time slot at a viewport point. */
  hit(x: number, y: number): Hit | null;
  /** Draws a highlight, or a mirror of `occurrence`. Returns a function that removes it. */
  mark(span: Span, occurrence?: Occurrence, invalid?: boolean): () => void;
  scrollers(): HTMLElement[];
  scrollToTime?(time: Duration): void;
  scrollToResource?(id: string): void;
  destroy(): void;
}

/** Keyboard movement over whole days, shared by day grids and multi-month views. */
export function dayKeys(root: HTMLElement, days: Date[], columns: number, ids?: string[], offset = 0, datesAbove = false): KeyGrid {
  const span = (start: Date, resourceId?: string): Span => ({ start, end: addDays(start, 1), allDay: true, resourceId });
  const indexOf = (date: Date) => days.findIndex((d) => +d === +startOfDay(date));
  return {
    at: (cell) => span(new Date(`${cell.dataset.date}T00:00:00Z`), cell.dataset.resourceId),
    step(from, dx, dy) {
      const i = indexOf(from.start);
      let next = i + dx + dy * columns;
      let resourceId = from.resourceId;
      // Resources sit side by side, so a row continues into the next one.
      if (ids && dx && datesAbove) {
        const column = (i % columns) * ids.length + ids.indexOf(resourceId!) + dx;
        if (column < 0 || column >= columns * ids.length) return null;
        next = i - (i % columns) + Math.floor(column / ids.length);
        resourceId = ids[column % ids.length];
      } else if (ids && dx) {
        const column = (i % columns) + dx;
        const group = ids.indexOf(resourceId!) + Math.floor(column / columns);
        next = i - (i % columns) + ((column + columns) % columns);
        resourceId = ids[group];
        if (resourceId === undefined) return null;
      }
      return i < 0 || !days[next] ? null : span(days[next], resourceId);
    },
    edge(from, dx) {
      const i = indexOf(from.start);
      if (i < 0) return null;
      // `offset` is how far into its week the first day is.
      const column = (i + offset) % columns;
      const day = days[Math.max(0, Math.min(days.length - 1, i - column + (dx < 0 ? 0 : columns - 1)))];
      return span(day, ids ? ids[dx < 0 ? 0 : ids.length - 1] : from.resourceId);
    },
    cell: (target) => findCell(root, '.kairos-day', target),
    cursor(range, resourceId, edge) {
      const last = startOfDay(new Date(+range.end - 1));
      const wanted = edge === 'end' ? last : startOfDay(range.start);
      const day = indexOf(wanted) >= 0 ? wanted : wanted < days[0] ? days[0] : days[days.length - 1];
      return span(day, resourceId);
    },
  };
}

export function findCell(root: HTMLElement, selector: string, span: Span): HTMLElement | null {
  const date = span.start.toISOString().slice(0, 10);
  const cells = [...root.querySelectorAll<HTMLElement>(`${selector}[data-kairos-cell][data-date="${date}"]`)];
  return cells.find((c) => span.resourceId === undefined || c.dataset.resourceId === span.resourceId) ?? null;
}

/** The resources a mark belongs to; undefined means all of them. */
export function targetsOf(span: Span, occurrence?: Occurrence): string[] | undefined {
  if (span.resourceId !== undefined) return [span.resourceId];
  return occurrence?.def.resourceIds.length ? occurrence.def.resourceIds : undefined;
}

export function inside(node: Element, x: number, y: number): boolean {
  const r = node.getBoundingClientRect();
  return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
}
