import { afterEach, describe, expect, it, vi } from 'vitest';
import { marker, parseDuration } from '../src/date/date';
import { parseEvent } from '../src/events/parse';
import { expand, parseRule } from '../src/events/rrule';
import { EventStore } from '../src/events/store';
import type { EventInput } from '../src/types';

const FOREVER = +marker(2100);
/** Dates (YYYY-MM-DD) of a rule starting at 09:00, as in the RFC 5545 section 3.8.5.3 examples. */
function run(rule: string, start: string, take = 100, from = 0) {
  const [y, m, d] = start.split('-').map(Number);
  const first = marker(y, m - 1, d, 9);
  return expand(parseRule(rule, 'UTC'), first, true, from || +first, FOREVER)
    .slice(0, take)
    .map((t) => new Date(t).toISOString().slice(0, 10));
}
const days = (text: string) => text.split(' ');

describe('RRULE (RFC 5545 examples)', () => {
  it('daily with count, interval and until', () => {
    expect(run('FREQ=DAILY;COUNT=10', '1997-09-02')).toHaveLength(10);
    expect(run('FREQ=DAILY;INTERVAL=10;COUNT=5', '1997-09-02')).toEqual(
      days('1997-09-02 1997-09-12 1997-09-22 1997-10-02 1997-10-12'),
    );
    const until = run('FREQ=DAILY;UNTIL=19971224T000000Z', '1997-09-02', 500);
    expect([until.length, until.at(-1)]).toEqual([113, '1997-12-23']);
    // Every day in January, both ways.
    const yearly = run('FREQ=YEARLY;UNTIL=20000131T140000Z;BYMONTH=1;BYDAY=SU,MO,TU,WE,TH,FR,SA', '1998-01-01', 500);
    expect(yearly).toEqual(run('FREQ=DAILY;UNTIL=20000131T140000Z;BYMONTH=1', '1998-01-01', 500));
    expect(yearly).toHaveLength(93);
  });

  it('weekly with BYDAY and WKST', () => {
    expect(run('FREQ=WEEKLY;INTERVAL=2;COUNT=8;WKST=SU;BYDAY=TU,TH', '1997-09-02')).toEqual(
      days('1997-09-02 1997-09-04 1997-09-16 1997-09-18 1997-09-30 1997-10-02 1997-10-14 1997-10-16'),
    );
    expect(run('FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=MO', '1997-08-05')).toEqual(
      days('1997-08-05 1997-08-10 1997-08-19 1997-08-24'),
    );
    expect(run('FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=SU', '1997-08-05')).toEqual(
      days('1997-08-05 1997-08-17 1997-08-19 1997-08-31'),
    );
  });

  it('monthly with ordinals and month days', () => {
    expect(run('FREQ=MONTHLY;COUNT=4;BYDAY=1FR', '1997-09-05')).toEqual(days('1997-09-05 1997-10-03 1997-11-07 1997-12-05'));
    expect(run('FREQ=MONTHLY;INTERVAL=2;COUNT=4;BYDAY=1SU,-1SU', '1997-09-07')).toEqual(
      days('1997-09-07 1997-09-28 1997-11-02 1997-11-30'),
    );
    expect(run('FREQ=MONTHLY;COUNT=4;BYDAY=-2MO', '1997-09-22')).toEqual(days('1997-09-22 1997-10-20 1997-11-17 1997-12-22'));
    expect(run('FREQ=MONTHLY;BYMONTHDAY=-3', '1997-09-28', 4)).toEqual(days('1997-09-28 1997-10-29 1997-11-28 1997-12-29'));
    expect(run('FREQ=MONTHLY;COUNT=4;BYMONTHDAY=1,-1', '1997-09-30')).toEqual(
      days('1997-09-30 1997-10-01 1997-10-31 1997-11-01'),
    );
    // Months without the day are skipped.
    expect(run('FREQ=MONTHLY;COUNT=3', '2027-01-31')).toEqual(days('2027-01-31 2027-03-31 2027-05-31'));
  });

  it('BYSETPOS', () => {
    expect(run('FREQ=MONTHLY;COUNT=3;BYDAY=TU,WE,TH;BYSETPOS=3', '1997-09-04')).toEqual(
      days('1997-09-04 1997-10-07 1997-11-06'),
    );
    expect(run('FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-2', '1997-09-29', 3)).toEqual(
      days('1997-09-29 1997-10-30 1997-11-27'),
    );
  });

  it('yearly', () => {
    expect(run('FREQ=YEARLY;COUNT=4;BYMONTH=6,7', '1997-06-10')).toEqual(days('1997-06-10 1997-07-10 1998-06-10 1998-07-10'));
    // The 20th Monday of the year.
    expect(run('FREQ=YEARLY;BYDAY=20MO', '1997-05-19', 3)).toEqual(days('1997-05-19 1998-05-18 1999-05-17'));
    expect(run('FREQ=YEARLY;BYMONTH=3;BYDAY=TH', '1997-03-13', 4)).toEqual(days('1997-03-13 1997-03-20 1997-03-27 1998-03-05'));
    // US presidential election day.
    expect(run('FREQ=YEARLY;INTERVAL=4;BYMONTH=11;BYDAY=TU;BYMONTHDAY=2,3,4,5,6,7,8', '1996-11-05', 3)).toEqual(
      days('1996-11-05 2000-11-07 2004-11-02'),
    );
    expect(run('FREQ=YEARLY;COUNT=2', '2024-02-29')).toEqual(days('2024-02-29 2028-02-29'));
  });

  it('keeps DTSTART as an instance even when the rule does not match it', () => {
    expect(run('FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13', '1997-09-02', 4)).toEqual(
      days('1997-09-02 1998-02-13 1998-03-13 1998-11-13'),
    );
  });

  it('gives the same result when jumping to a far window, and counts COUNT from the start', () => {
    for (const rule of ['FREQ=DAILY;INTERVAL=3', 'FREQ=WEEKLY;INTERVAL=5;BYDAY=MO,FR', 'FREQ=MONTHLY;INTERVAL=7', 'FREQ=YEARLY;INTERVAL=3']) {
      const all = run(rule, '2001-03-15', 100000);
      expect(run(rule, '2001-03-15', 5, +marker(2040, 5, 1))).toEqual(all.filter((d) => d >= '2040-06-01').slice(0, 5));
    }
    expect(run('FREQ=DAILY;COUNT=10', '2027-01-01', 100, +marker(2027, 0, 8))).toEqual(days('2027-01-08 2027-01-09 2027-01-10'));
    expect(run('FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30', '2027-01-01')).toEqual(['2027-01-01']); // never matches, terminates
  });

  it('accepts the object form and rejects what it does not support', () => {
    const rule = parseRule({ freq: 'monthly', byweekday: ['mo', '-1fr'], bymonthday: [1, -1], until: '2027-02-01' }, 'UTC');
    expect(rule.byday).toEqual([{ nth: 0, day: 1 }, { nth: -1, day: 5 }]);
    expect(rule.until).toBe(+marker(2027, 1, 2) - 1);
    for (const bad of ['FREQ=FORTNIGHTLY', 'FREQ=YEARLY;BYWEEKNO=2', 'FREQ=DAILY;INTERVAL=0', 'FREQ=DAILY;BYHOUR=9', 'FREQ=DAILY;BYDAY=XX', 'nonsense']) {
      expect(() => parseRule(bad, 'UTC')).toThrow(/recurrence/);
    }
  });
});

afterEach(() => vi.restoreAllMocks());

function expandIn(zone: string, input: EventInput, from: Date, to: Date) {
  const store = new EventStore({ context: () => ({ zone }), loading: () => {}, changed: () => {} });
  store.addSource([input]);
  return store
    .occurrences({ start: from, end: to }, parseDuration('01:00'), parseDuration({ days: 1 }))
    .sort((a, b) => +a.start - +b.start)
    .map((o) => `${o.start.toISOString().slice(0, 16)}/${o.end.toISOString().slice(11, 16)} ${o.def.title}`.trim());
}

describe('recurring events', () => {
  const march = [marker(2026, 2, 1), marker(2026, 3, 1)] as const;

  it('keeps the wall clock across daylight saving changes', () => {
    // New York springs forward on 2026-03-08.
    const found = expandIn(
      'America/New_York',
      { start: '2026-03-07T09:00', end: '2026-03-07T10:00', rrule: 'FREQ=DAILY;COUNT=3' },
      ...march,
    );
    expect(found).toEqual(['2026-03-07T09:00/10:00', '2026-03-08T09:00/10:00', '2026-03-09T09:00/10:00']);
    // A time that does not exist moves forward for that day only.
    expect(expandIn('America/New_York', { start: '2026-03-07T02:30', rrule: 'FREQ=DAILY;COUNT=3' }, ...march)).toEqual([
      '2026-03-07T02:30/03:30',
      '2026-03-08T03:30/04:30',
      '2026-03-09T02:30/03:30',
    ]);
  });

  it('repeats on the wall clock of the event zone', () => {
    const input = { start: '2026-03-05T09:00', timeZone: 'America/New_York', rrule: 'FREQ=WEEKLY;COUNT=2' };
    expect(expandIn('UTC', input, ...march)).toEqual(['2026-03-05T14:00/15:00', '2026-03-12T13:00/14:00']);
  });

  it('applies exdates and overrides, also moved from outside the range', () => {
    const input: EventInput = {
      title: 'A',
      start: '2026-02-02T09:00',
      end: '2026-02-02T10:00',
      rrule: { freq: 'weekly' },
      exdate: ['2026-03-09'],
      overrides: [
        { recurrenceId: '2026-03-16T09:00', start: '2026-03-17T11:00', title: 'moved' },
        { recurrenceId: '2026-02-02T09:00', start: '2026-03-31T08:00', title: 'late' },
      ],
    };
    expect(expandIn('UTC', input, ...march)).toEqual([
      '2026-03-02T09:00/10:00 A',
      '2026-03-17T11:00/12:00 moved',
      '2026-03-23T09:00/10:00 A',
      '2026-03-30T09:00/10:00 A',
      '2026-03-31T08:00/09:00 late',
    ]);
  });

  it('supports the simple daysOfWeek form', () => {
    const input = { daysOfWeek: [1, 5], startTime: '10:00', endTime: '11:30', startRecur: '2026-03-03', endRecur: '2026-03-13' };
    expect(expandIn('UTC', input, ...march)).toEqual(['2026-03-06T10:00/11:30', '2026-03-09T10:00/11:30']);
    expect(expandIn('UTC', { daysOfWeek: [0] }, ...march)).toHaveLength(5);
    expect(parseEvent({ daysOfWeek: [0] }, { zone: 'UTC' })!.allDay).toBe(true);
  });

  it('shows a single event when the rule is unsupported', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(expandIn('UTC', { start: '2026-03-02T09:00', rrule: 'FREQ=DAILY;BYYEARDAY=1' }, ...march)).toEqual(['2026-03-02T09:00/10:00']);
  });
});
