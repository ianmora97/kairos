import { describe, expect, it } from 'vitest';
import { addDays, marker } from '../src/date/date';
import { assignLanes, daySpan, limitLanes, sliceRow } from '../src/layout/segments';

const week = Array.from({ length: 7 }, (_, i) => addDays(marker(2026, 0, 4), i)); // Sun Jan 4 - Sat Jan 10
const seg = (from: number, to: number, row = week) =>
  sliceRow('x', { start: marker(2026, 0, from), end: marker(2026, 0, to) }, row);

describe('day grid layout', () => {
  it('does not count the day of a midnight end', () => {
    expect(daySpan(marker(2026, 0, 5, 22), marker(2026, 0, 6))).toEqual({
      start: marker(2026, 0, 5),
      end: marker(2026, 0, 6),
    });
    expect(daySpan(marker(2026, 0, 5, 22), marker(2026, 0, 6, 1)).end).toEqual(marker(2026, 0, 7));
  });

  it('splits spans at row edges', () => {
    expect(seg(1, 6)).toMatchObject({ first: 0, last: 1, isStart: false, isEnd: true });
    expect(seg(9, 20)).toMatchObject({ first: 5, last: 6, isStart: true, isEnd: false });
    expect(seg(11, 12)).toBeNull();
  });

  it('skips hidden days', () => {
    const workdays = week.slice(1, 6);
    expect(seg(5, 8, workdays)).toMatchObject({ first: 0, last: 2 });
    expect(seg(10, 11, workdays)).toBeNull();
  });

  it('fills the first free lane and hides lanes over the limit', () => {
    const segments = assignLanes([seg(4, 7)!, seg(5, 6)!, seg(7, 9)!, seg(5, 9)!]);
    expect(segments.map((s) => s.lane)).toEqual([0, 1, 0, 2]);
    const { visible, hidden } = limitLanes(segments, 7, 2);
    expect(visible).toHaveLength(3);
    expect(hidden.map((h) => h.length)).toEqual([0, 1, 1, 1, 1, 0, 0]);
  });
});
