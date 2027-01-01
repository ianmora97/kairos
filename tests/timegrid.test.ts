import { describe, expect, it } from 'vitest';
import { marker } from '../src/date/date';
import { businessIntervals, isAllowed, type Rules } from '../src/interaction/constraints';
import { gaps, layoutColumns } from '../src/layout/timegrid';

// March 2026; the 2nd is a Monday. Hours may be 24.
const at = (day: number, h = 0) => new Date(+marker(2026, 2, day) + h * 3_600_000);
const range = (day: number, from: number, to: number) => ({ start: at(day, from), end: at(day, to) });

describe('time grid layout', () => {
  const box = (left: number, width: number, level: number) => ({ left, width, level });

  it('gives overlapping events columns and keeps separate clusters full width', () => {
    const items = [{ start: 60, end: 180 }, { start: 90, end: 120 }, { start: 180, end: 240 }];
    expect(layoutColumns(items, false)).toEqual([box(0, 0.5, 0), box(0.5, 0.5, 1), box(0, 1, 0)]);
  });

  it('widens into free columns and can let boxes overlap', () => {
    const items = [
      { start: 0, end: 100 },
      { start: 0, end: 30 },
      { start: 0, end: 30 },
      { start: 40, end: 60 },
    ];
    const boxes = layoutColumns(items, false);
    expect(boxes[3]).toEqual(box(1 / 3, 2 / 3, 1));
    const overlapped = layoutColumns(items, true);
    expect(overlapped[0].width).toBeGreaterThan(1 / 3);
    for (const b of overlapped) expect(b.left + b.width).toBeLessThanOrEqual(1.000001);
  });

  it('returns boxes in input order', () => {
    const boxes = layoutColumns([{ start: 50, end: 90 }, { start: 0, end: 60 }], false);
    expect(boxes.map((b) => b.left)).toEqual([0.5, 0]);
  });

  it('finds the gaps in a range', () => {
    expect(gaps(range(2, 0, 24), [range(2, 9, 12), range(2, 10, 11), range(2, 13, 14)])).toEqual([
      range(2, 0, 9),
      range(2, 12, 13),
      range(2, 14, 24),
    ]);
  });
});

describe('constraints', () => {
  const rules = (extra: Partial<Rules<string>> = {}): Rules<string> => ({
    validRange: { start: at(1), end: at(20) },
    others: [{ ...range(2, 10, 12), groupId: 'open', data: 'busy' }],
    ...extra,
  });
  const timed = (day: number, from: number, to: number) => ({ ...range(day, from, to), allDay: false });

  it('expands business hours, merging adjacent rules and skipping weekends', () => {
    expect(businessIntervals(true, { start: at(1), end: at(3) })).toEqual([range(2, 9, 17)]);
    const split = [{ startTime: '09:00', endTime: '12:00' }, { startTime: '12:00', endTime: '15:00' }];
    expect(businessIntervals(split, range(2, 0, 24))).toEqual([range(2, 9, 15)]);
  });

  it('limits to the valid range', () => {
    expect(isAllowed(timed(19, 23, 24), rules())).toBe(true);
    expect(isAllowed(timed(20, 0, 1), rules())).toBe(false);
  });

  it('applies overlap rules, with touching ends allowed', () => {
    expect(isAllowed(timed(2, 11, 13), rules())).toBe(true);
    expect(isAllowed(timed(2, 11, 13), rules({ overlap: false }))).toBe(false);
    expect(isAllowed(timed(2, 12, 13), rules({ overlap: false }))).toBe(true);
    expect(isAllowed(timed(2, 11, 13), rules({ overlap: (other) => other === 'busy' }))).toBe(true);
  });

  it('keeps candidates inside business hours, a group or explicit hours', () => {
    const business = rules({ constraint: 'businessHours' });
    expect(isAllowed(timed(2, 9, 17), business)).toBe(true);
    expect(isAllowed(timed(2, 8, 10), business)).toBe(false);
    expect(isAllowed({ start: at(2), end: at(4), allDay: true }, business)).toBe(true);
    expect(isAllowed({ start: at(6), end: at(8), allDay: true }, business)).toBe(false); // Saturday
    expect(isAllowed(timed(2, 10, 11), rules({ constraint: 'open' }))).toBe(true);
    expect(isAllowed(timed(2, 11, 13), rules({ constraint: 'open' }))).toBe(false);
    expect(isAllowed(timed(2, 20, 21), rules({ constraint: { startTime: '18:00', endTime: '22:00' } }))).toBe(true);
  });
});
