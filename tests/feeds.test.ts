import { afterEach, describe, expect, it, vi } from 'vitest';
import { marker, parseDuration } from '../src/date/date';
import { parseICS } from '../src/events/ics';
import { EventStore } from '../src/events/store';
import type { EventSourceInput } from '../src/types';

const ICS = [
  'BEGIN:VCALENDAR',
  'BEGIN:VEVENT',
  'UID:weekly',
  'SUMMARY:Sync\\, planning\\; and a very long ti',
  ' tle',
  'DESCRIPTION:line1\\nline2',
  'DTSTART;TZID=Europe/Madrid:20260302T100000',
  'DTEND;TZID="Europe/Madrid":20260302T110000',
  'RRULE:FREQ=WEEKLY;COUNT=4',
  'EXDATE;TZID=Europe/Madrid:20260309T100000',
  'BEGIN:VALARM',
  'SUMMARY:not the title',
  'END:VALARM',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:weekly',
  'RECURRENCE-ID;TZID=Europe/Madrid:20260316T100000',
  'SUMMARY:Moved',
  'DTSTART:20260317T140000Z',
  'DURATION:PT30M',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:weekly',
  'RECURRENCE-ID:20260323T090000Z',
  'STATUS:CANCELLED',
  'DTSTART:20260323T090000Z',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'SUMMARY:Holiday',
  'DTSTART;VALUE=DATE:20260305',
  'DTEND;VALUE=DATE:20260307',
  'URL:javascript:alert(1)',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

const march = { start: marker(2026, 2, 1), end: marker(2026, 3, 1) };

function load(input: EventSourceInput) {
  const host = { context: () => ({ zone: 'UTC' }), loading: vi.fn(), changed: vi.fn() };
  const store = new EventStore(host);
  store.addSource(input);
  store.fetch(march);
  const list = () =>
    store
      .occurrences(march, parseDuration('01:00'), parseDuration({ days: 1 }))
      .sort((a, b) => +a.start - +b.start)
      .map((o) => `${o.start.toISOString().slice(5, 16)} ${o.end.toISOString().slice(5, 16)} ${o.def.title}`);
  return { host, store, list };
}
const settle = () => new Promise((r) => setTimeout(r));
const respond = (body: string, status = 200) => vi.fn(async (_url: string) => new Response(body, { status }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('iCalendar', () => {
  it('reads folding, escapes, zones, recurrence and changed occurrences', async () => {
    const fetch = respond(ICS);
    vi.stubGlobal('fetch', fetch);
    const { list, store, host } = load('https://example.com/team.ics');
    await settle();
    // Madrid is UTC+1 until March 29.
    expect(list()).toEqual([
      '03-02T09:00 03-02T10:00 Sync, planning; and a very long title',
      '03-05T00:00 03-07T00:00 Holiday',
      '03-17T14:00 03-17T14:30 Moved',
    ]);
    expect(store.defs[0].extendedProps.description).toBe('line1\nline2');
    expect(store.defs[1].url).toBe('');
    // The whole file was loaded: no query, and no refetch for another range.
    expect(fetch.mock.calls).toEqual([['https://example.com/team.ics']]);
    store.fetch({ start: marker(2027), end: marker(2028) });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(host.loading.mock.calls).toEqual([[true], [false]]);
  });

  it('rejects other documents', () => {
    expect(() => parseICS('<html>')).toThrow(/iCalendar/);
  });
});

describe('JSON feed', () => {
  it('sends the range and sanitizes what comes back', async () => {
    const fetch = respond(
      JSON.stringify([
        { title: 'ok', start: '2026-03-02T10:00', url: ' javascript:alert(1)', color: 'url(https://evil.test/x)' },
        null,
        { title: 'bad', start: '2026-03-03', duration: 'nonsense' },
        { title: 'zone', start: '2026-03-04T10:00', timeZone: 'Mars/Base' },
      ]),
    );
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { list, store } = load({ url: 'https://example.com/feed?a=1', startParam: 'from' });
    await settle();
    expect(fetch.mock.calls[0][0]).toBe('https://example.com/feed?a=1&from=2026-03-01T00%3A00%3A00Z&end=2026-04-01T00%3A00%3A00Z&timeZone=UTC');
    expect(list()).toEqual(['03-02T10:00 03-02T11:00 ok', '03-04T10:00 03-04T11:00 zone']);
    expect([store.defs[0].url, store.defs[0].color]).toEqual(['', undefined]);
  });

  it('isolates failures and ignores stale responses', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', respond('no', 500));
    const { list, store, host } = load('https://example.com/down');
    store.addSource([{ title: 'local', start: '2026-03-02' }]);
    await settle();
    expect(list()).toEqual(['03-02T00:00 03-03T00:00 local']);
    expect(error).toHaveBeenCalledTimes(1);
    expect(host.loading.mock.calls).toEqual([[true], [false]]);

    const pending: ((r: Response) => void)[] = [];
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => pending.push(resolve)));
    const slow = load('https://example.com/slow');
    slow.store.invalidate();
    slow.store.fetch(march);
    const body = (title: string) => new Response(JSON.stringify([{ title, start: '2026-03-02' }]));
    pending[1](body('new'));
    pending[0](body('old'));
    await settle();
    expect(slow.store.defs.map((d) => d.title)).toEqual(['new']);
  });
});
