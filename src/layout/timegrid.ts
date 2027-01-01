// Pure time grid layout math: side by side columns for overlapping events, and range gaps.
import type { Range } from '../date/date';

export interface Box {
  left: number; // fractions of the day column
  width: number;
  level: number; // stacking order, later columns on top
  hidden?: boolean; // beyond the most columns shown
}

/** Lays out [start, end) intervals (any unit). Boxes are returned in input order. */
export function layoutColumns(
  items: { start: number; end: number }[],
  slotEventOverlap: boolean,
  /** The most columns to show of a group of overlapping items that needs `count`. */
  max?: (count: number) => number,
  /** Columns follow input order: each item right of all earlier ones that it overlaps. */
  strict = false,
): Box[] {
  const boxes: Box[] = new Array(items.length);
  const order = items.map((_, i) => i).sort((a, b) => items[a].start - items[b].start || a - b);
  let columns: number[][] = []; // item indexes of the current cluster
  let clusterEnd = -Infinity;
  let cluster: number[] = [];

  const flush = () => {
    if (strict) {
      columns = [];
      const level = new Map<number, number>();
      for (const i of cluster.sort((a, b) => a - b)) {
        let at = 0;
        for (const [j, l] of level) if (items[j].start < items[i].end && items[j].end > items[i].start) at = Math.max(at, l + 1);
        level.set(i, at);
        (columns[at] ??= []).push(i);
      }
    }
    cluster = [];
    const count = Math.max(1, Math.min(columns.length, max?.(columns.length) ?? Infinity));
    for (const column of columns.slice(count)) for (const i of column) boxes[i] = { left: 0, width: 0, level: count, hidden: true };
    columns.slice(0, count).forEach((column, level) => {
      for (const i of column) {
        const { start, end } = items[i];
        let span = 1;
        // Widen into the columns to the right that are free for the whole event.
        while (level + span < count && columns[level + span].every((j) => items[j].start >= end || items[j].end <= start)) span++;
        const left = level / count;
        let width = span / count;
        // Let a box run partly under its right neighbour, which leaves more room for the title.
        // At least half the column, so that a crowded hour cascades instead of splitting into slivers.
        if (slotEventOverlap && level + span < count) width = Math.min(1 - left, Math.max(0.5, width + 0.2 / count));
        boxes[i] = { left, width, level };
      }
    });
    columns = [];
  };

  for (const i of order) {
    const { start, end } = items[i];
    if (start >= clusterEnd) flush();
    const free = columns.find((column) => items[column[column.length - 1]].end <= start);
    if (free) free.push(i);
    else columns.push([i]);
    cluster.push(i);
    clusterEnd = Math.max(clusterEnd, end);
  }
  flush();
  return boxes;
}

/** Merges the overlapping hidden items into the spans that get a "+N" link. */
export function overflowGroups(hidden: { start: number; end: number }[]): { start: number; end: number; num: number }[] {
  const groups: { start: number; end: number; num: number }[] = [];
  for (const { start, end } of [...hidden].sort((a, b) => a.start - b.start)) {
    const last = groups[groups.length - 1];
    if (last && start < last.end) {
      last.end = Math.max(last.end, end);
      last.num++;
    } else groups.push({ start, end, num: 1 });
  }
  return groups;
}

/** The parts of `range` not covered by any of `covered`. */
export function gaps(range: Range, covered: Range[]): Range[] {
  const result: Range[] = [];
  let from = range.start;
  for (const c of [...covered].sort((a, b) => +a.start - +b.start)) {
    if (c.end <= from || c.start >= range.end) continue;
    if (c.start > from) result.push({ start: from, end: c.start });
    from = c.end;
  }
  if (from < range.end) result.push({ start: from, end: range.end });
  return result;
}
