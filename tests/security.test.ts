// A feed is untrusted: it must not hang the page, break it, or put secrets and event data in the console.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { marker, parseDuration } from '../src/date/date';
import { EventApi, type ApiHost } from '../src/events/api';
import { request } from '../src/events/feeds';
import { parseICS } from '../src/events/ics';
import { parseEvent } from '../src/events/parse';
import { expand, MAX_INSTANCES, parseRule } from '../src/events/rrule';
import { googleCalendar } from '../src/extras/google-calendar';

const ctx = { zone: 'UTC' };
const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => {});
const took = (run: () => unknown) => {
  const from = performance.now();
  run();
  return performance.now() - from;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('hostile input cannot hang the page', () => {
  it('reads a calendar file with very many lines of one property in linear time', () => {
    const text = `BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20260302T100000Z\n${'X-A:1\n'.repeat(60_000)}END:VEVENT\nEND:VCALENDAR`;
    expect(took(() => parseICS(text))).toBeLessThan(2000);
  }, 60_000);

  it('looks for DTSTART in a rrule string of very many blank lines in linear time', () => {
    const rrule = `FREQ=DAILY${'\n'.repeat(60_000)}x`;
    quiet();
    expect(took(() => parseEvent({ start: '2026-03-02', rrule }, ctx))).toBeLessThan(2000);
  }, 60_000);

  it('caps what one range holds of any rule', () => {
    const warn = quiet();
    const result = expand(parseRule('FREQ=DAILY', 'UTC'), marker(1, 0, 1), true, +marker(1, 0, 1), +marker(2030));
    expect(result).toHaveLength(MAX_INSTANCES);
    expect(warn).toHaveBeenCalled();
  });

  it('drops repeated BY values, which multiply the work of every day looked at', () => {
    const rule = parseRule(`FREQ=YEARLY;BYMONTHDAY=${'1,'.repeat(999)}1;BYDAY=${'MO,'.repeat(999)}MO;BYMONTH=1,1;BYSETPOS=1,1`, 'UTC');
    expect([rule.bymonthday, rule.byday, rule.bymonth, rule.bysetpos]).toEqual([[1], [{ nth: 0, day: 1 }], [1], [1]]);
  });
});

describe('dates out of range', () => {
  it('skips a start no calendar can hold', () => {
    quiet();
    expect(parseEvent({ start: 1e300 }, ctx)).toBeNull();
    expect(parseEvent({ start: 8.64e15 }, { zone: 'Europe/Madrid' })).toBeNull();
  });

  it('ignores an end that a huge duration puts out of range', () => {
    quiet();
    const def = parseEvent({ start: '2026-03-02T10:00:00Z', duration: parseDuration({ weeks: 1e300 }) }, ctx)!;
    expect(def.end).toBeNull();
  });
});

describe('what a feed cannot do to objects', () => {
  it('cannot set the prototype of a flattened event object', () => {
    const def = parseEvent(JSON.parse('{"start":"2026-03-02","__proto__":{"polluted":true}}'), ctx)!;
    const host = { zone: () => 'UTC', end: () => null } as unknown as ApiHost;
    const plain = new EventApi(def, host).toPlainObject({ collapseExtendedProps: true });
    expect(Object.getPrototypeOf(plain)).toBe(Object.prototype);
    expect(plain.polluted).toBeUndefined();
  });
});

describe('what reaches errors and logs', () => {
  it('leaves the query and the credentials of a feed address out of its error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 401 })));
    await expect(request('https://me:pw@example.com/events?token=SECRET#x', {}, {})).rejects.toThrow(
      /^Kairos: 401 from https:\/\/example\.com\/events$/,
    );
  });

  it('sends the Google API key as a header, so that no address holds it', async () => {
    const fetched = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}'));
    vi.stubGlobal('fetch', fetched);
    const source = googleCalendar({ calendarId: 'c', apiKey: 'SECRET' });
    await (source.events as Function)({ start: marker(2026), end: marker(2027), timeZone: 'UTC' });
    const [url, init] = fetched.mock.calls[0];
    expect(url).not.toContain('SECRET');
    expect(init?.headers).toEqual({ 'X-Goog-Api-Key': 'SECRET' });
  });

  it('names a bad event by its id only', () => {
    const warn = quiet();
    parseEvent({ id: 'a1', title: 'Private', start: 'no' }, ctx);
    parseEvent({ id: 'a2', title: 'Private', start: '2026-03-02', end: 'no' }, ctx);
    parseEvent({ id: 'a3', title: 'Private', start: '2026-03-02', rrule: 'FREQ=DAILY', overrides: [{ title: 'Private' } as never] }, ctx);
    expect(warn).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('Private');
  });
});
