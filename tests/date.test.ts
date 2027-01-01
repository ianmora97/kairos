import { describe, expect, it } from 'vitest';
import { addMonths, isoWeek, marker, parseDuration, startOfWeek } from '../src/date/date';
import { format } from '../src/date/format';
import { fromInstant, parseDate, toInstant, toISO } from '../src/date/zone';

const iso = (d: Date) => d.toISOString().slice(0, 19);
const instant = (wall: string, zone: string) => iso(toInstant(new Date(`${wall}Z`), zone));

describe('arithmetic', () => {
  it('clamps month arithmetic to the end of the month', () => {
    expect(iso(addMonths(marker(2026, 0, 31), 1))).toBe('2026-02-28T00:00:00');
    expect(iso(addMonths(marker(2028, 0, 31), 1))).toBe('2028-02-29T00:00:00');
  });
  it('finds week starts and ISO week numbers across years', () => {
    expect(iso(startOfWeek(marker(2027, 0, 1), 1))).toBe('2026-12-28T00:00:00');
    expect(isoWeek(marker(2027, 0, 1))).toBe(53);
    expect(isoWeek(marker(2027, 0, 4))).toBe(1);
  });
  it('parses durations', () => {
    expect(parseDuration('01:30')).toMatchObject({ ms: 5400000 });
    expect(parseDuration({ weeks: 2, hours: 1 })).toMatchObject({ days: 14, ms: 3600000 });
    expect(() => parseDuration('soon')).toThrow();
  });
  it('formats markers without shifting them', () => {
    expect(format(marker(2026, 2, 8, 2), 'en', { day: 'numeric', hour: 'numeric' })).toContain('8');
  });
});

describe('time zones', () => {
  it.each([
    // zone, gap wall time, expected instant, overlap wall time, expected earlier instant
    ['America/New_York', '2026-03-08T02:30:00', '2026-03-08T07:30:00', '2026-11-01T01:30:00', '2026-11-01T05:30:00'],
    ['Europe/Madrid', '2026-03-29T02:30:00', '2026-03-29T01:30:00', '2026-10-25T02:30:00', '2026-10-25T00:30:00'],
    ['Australia/Sydney', '2026-10-04T02:30:00', '2026-10-03T16:30:00', '2026-04-05T02:30:00', '2026-04-04T15:30:00'],
  ])('%s: gaps move forward and overlaps take the earlier instant', (zone, gap, gapUtc, overlap, overlapUtc) => {
    expect(instant(gap, zone)).toBe(gapUtc);
    expect(instant(overlap, zone)).toBe(overlapUtc);
    // The skipped wall time reads back one hour later.
    expect(iso(parseDate(gap, zone)!.date)).toBe(gap.replace('T02', 'T03'));
  });

  it('converts instants into wall clock time and back', () => {
    const date = new Date('2026-07-01T12:00:00Z');
    expect(iso(fromInstant(date, 'Asia/Kolkata'))).toBe('2026-07-01T17:30:00');
    expect(iso(toInstant(fromInstant(date, 'America/Sao_Paulo'), 'America/Sao_Paulo'))).toBe(iso(date));
    expect(iso(fromInstant(date, 'UTC'))).toBe('2026-07-01T12:00:00');
  });

  it('round trips local time', () => {
    const wall = marker(2026, 6, 1, 9, 30);
    expect(iso(fromInstant(toInstant(wall, 'local'), 'local'))).toBe(iso(wall));
  });

  it('parses offsets, date-only strings and rejects invalid input', () => {
    expect(iso(parseDate('2026-07-01T12:00:00+02:00', 'UTC')!.date)).toBe('2026-07-01T10:00:00');
    expect(parseDate('2026-07-01', 'America/New_York')).toMatchObject({ dateOnly: true });
    for (const bad of ['2026-02-30', '2026-13-01', 'tomorrow', '2026-01-01T25:00']) {
      expect(parseDate(bad, 'UTC'), bad).toBeNull();
    }
  });

  it('writes ISO strings with the zone offset', () => {
    expect(toISO(marker(2026, 0, 5, 9), 'America/New_York', false)).toBe('2026-01-05T09:00:00-05:00');
    expect(toISO(marker(2026, 6, 5, 9), 'Europe/Madrid', false)).toBe('2026-07-05T09:00:00+02:00');
    expect(toISO(marker(2026, 6, 5, 9), 'UTC', false)).toBe('2026-07-05T09:00:00Z');
    expect(toISO(marker(2026, 6, 5), 'UTC', true)).toBe('2026-07-05');
  });
});
