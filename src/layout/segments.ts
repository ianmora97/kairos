// Pure day grid layout math: day spans, row segments, lanes and overflow.
import { addDays, ceilDay, DAY_MS, startOfDay, type Range } from '../date/date';

/** The whole days covered by a [start, end) interval; less than `threshold` ms into a further day does not count. */
export function daySpan(start: Date, end: Date, threshold = 0): Range {
  const first = startOfDay(start);
  let last = ceilDay(end);
  const into = +end - (+last - DAY_MS);
  if (into < threshold && +last - DAY_MS > +first) last = addDays(last, -1);
  return { start: first, end: last > first ? last : addDays(first, 1) };
}

export interface Segment<T> {
  item: T;
  first: number; // column indexes, inclusive
  last: number;
  isStart: boolean;
  isEnd: boolean;
  lane: number;
}

/** Cuts a day span to one row of visible days (which may skip hidden days). */
export function sliceRow<T>(item: T, span: Range, days: Date[]): Segment<T> | null {
  const first = days.findIndex((d) => d >= span.start && d < span.end);
  if (first < 0) return null;
  let last = first;
  while (last + 1 < days.length && days[last + 1] < span.end) last++;
  return {
    item,
    first,
    last,
    isStart: span.start >= days[0],
    isEnd: span.end <= addDays(days[days.length - 1], 1),
    lane: 0,
  };
}

/** Puts each segment, in priority order, in the first lane where its columns are free (`strict`: below all before it). */
export function assignLanes<T>(segments: Segment<T>[], strict = false): Segment<T>[] {
  const lanes: Segment<T>[][] = [];
  for (const seg of segments) {
    const free = (taken: Segment<T>[]) => taken.every((o) => seg.last < o.first || seg.first > o.last);
    const from = strict ? lanes.reduce((next, taken, i) => (free(taken) ? next : i + 1), 0) : 0;
    let lane = lanes.findIndex((taken, i) => i >= from && free(taken));
    if (lane < 0) lane = lanes.push([]) - 1;
    lanes[lane].push(seg);
    seg.lane = lane;
  }
  return segments;
}

/** Splits laned segments into visible ones and, per column, the hidden ones. */
export function limitLanes<T>(
  segments: Segment<T>[],
  columns: number,
  max: number | number[],
  /** Shows the parts of a long segment that fit. */
  slice = false,
): { visible: Segment<T>[]; hidden: Segment<T>[][] } {
  const visible: Segment<T>[] = [];
  const hidden: Segment<T>[][] = Array.from({ length: columns }, () => []);
  for (const seg of segments) {
    const fits = (col: number) => seg.lane < (typeof max === 'number' ? max : max[col]);
    let all = true;
    for (let col = seg.first; col <= seg.last; col++) all &&= fits(col);
    if (all) {
      visible.push(seg);
      continue;
    }
    let from = -1;
    for (let col = seg.first; col <= seg.last; col++) {
      if (!slice || !fits(col)) {
        hidden[col].push(seg);
        continue;
      }
      if (from < 0) from = col;
      if (col === seg.last || !fits(col + 1)) {
        visible.push({ ...seg, first: from, last: col, isStart: seg.isStart && from === seg.first, isEnd: seg.isEnd && col === seg.last });
        from = -1;
      }
    }
  }
  return { visible, hidden };
}

/** `events` caps the events of a column; `rows` caps its rows, counting the "+N more" link. */
export function limitRows<T>(segments: Segment<T>[], columns: number, events: number, rows: number, slice = false) {
  const limits = new Array<number>(columns).fill(Math.min(events, rows));
  for (;;) {
    const result = limitLanes(segments, columns, limits, slice);
    let changed = false;
    result.hidden.forEach((extra, col) => {
      if (!extra.length || !(limits[col] > Math.max(0, rows - 1))) return;
      limits[col] = Math.max(0, rows - 1);
      changed = true;
    });
    if (!changed) return { ...result, limits };
  }
}
