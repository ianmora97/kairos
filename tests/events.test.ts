import { afterEach, describe, expect, it, vi } from 'vitest';
import { marker, parseDuration } from '../src/date/date';
import { orderBy } from '../src/events/order';
import { parseEvent } from '../src/events/parse';
import { EventStore } from '../src/events/store';
import type { EventInput } from '../src/types';

const ctx = { zone: 'UTC' };
const hour = parseDuration('01:00');
const day = parseDuration({ days: 1 });
const january = { start: marker(2026, 0, 1), end: marker(2026, 1, 1) };

function store() {
  const host = { context: () => ctx, loading: vi.fn(), changed: vi.fn() };
  return { host, events: new EventStore(host) };
}

afterEach(() => vi.restoreAllMocks());

describe('parseEvent', () => {
  it('infers all-day from date-only strings and keeps unknown fields', () => {
    const def = parseEvent({ id: 7, start: '2026-01-05', room: 'A', extendedProps: { b: 1 } }, ctx)!;
    expect(def).toMatchObject({ id: '7', allDay: true, end: null, extendedProps: { room: 'A', b: 1 } });
    expect(parseEvent({ start: '2026-01-05T10:00' }, ctx)!.allDay).toBe(false);
  });
  it('rounds all-day dates to whole days', () => {
    const def = parseEvent({ start: '2026-01-05T10:00', end: '2026-01-06T10:00', allDay: true }, ctx)!;
    expect([def.start, def.end]).toEqual([marker(2026, 0, 5), marker(2026, 0, 7)]);
  });
  it('ignores a bad end with a warning and skips a bad start', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parseEvent({ start: '2026-01-05T10:00', end: '2026-01-05T09:00' }, ctx)!.end).toBeNull();
    expect(parseEvent({ title: 'no start' }, ctx)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe('EventStore', () => {
  it('returns occurrences that overlap the range, with default durations', () => {
    const { events } = store();
    events.addSource([
      { title: 'before', start: '2025-12-31' },
      { title: 'spanning', start: '2025-12-31', end: '2026-01-02' },
      { title: 'timed', start: '2026-01-31T23:30' },
      { title: 'after', start: '2026-02-01' },
    ]);
    const found = events.occurrences(january, hour, day);
    expect(found.map((o) => o.def.title)).toEqual(['spanning', 'timed']);
    expect(found[1].end).toEqual(marker(2026, 1, 1, 0, 30));
  });

  it('calls function sources once per uncovered range', () => {
    const { events, host } = store();
    const fetcher = vi.fn(() => [{ title: 'a', start: '2026-01-02' }]);
    events.addSource(fetcher);
    events.fetch(january);
    events.fetch(january);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(events.defs).toHaveLength(1);
    expect(host.loading.mock.calls).toEqual([[true], [false]]);
  });

  it('ignores stale async responses', async () => {
    const { events, host } = store();
    const resolvers: ((v: EventInput[]) => void)[] = [];
    events.addSource(() => new Promise<EventInput[]>((resolve) => resolvers.push(resolve)));
    events.fetch(january);
    events.invalidate();
    events.fetch(january);
    resolvers[1]([{ title: 'new', start: '2026-01-02' }]);
    resolvers[0]([{ title: 'old', start: '2026-01-02' }]);
    await new Promise((r) => setTimeout(r));
    expect(events.defs.map((d) => d.title)).toEqual(['new']);
    expect(host.loading.mock.calls).toEqual([[true], [false]]);
  });

  it('keeps other sources when one fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { events } = store();
    events.addSource(() => Promise.reject(new Error('nope')));
    events.addSource(() => {
      throw new Error('sync');
    });
    events.addSource([{ title: 'ok', start: '2026-01-02' }]);
    events.fetch(january);
    await new Promise((r) => setTimeout(r));
    expect(events.defs.map((d) => d.title)).toEqual(['ok']);
    expect(error).toHaveBeenCalledTimes(2);
  });

  it('orders by the configured fields', () => {
    const { events } = store();
    events.addSource([
      { title: 'b', start: '2026-01-02' },
      { title: 'long', start: '2026-01-02', end: '2026-01-05' },
      { title: 'a', start: '2026-01-02' },
    ]);
    const sorted = events.occurrences(january, hour, day).sort(orderBy('start,-duration,allDay,title'));
    expect(sorted.map((o) => o.def.title)).toEqual(['long', 'a', 'b']);
  });

  it('keeps instants when the time zone changes', () => {
    const { events } = store();
    events.addSource([{ start: '2026-01-02T12:00' }]);
    events.rezone('UTC', 'Europe/Madrid');
    expect(events.defs[0].start).toEqual(marker(2026, 0, 2, 13));
  });
});
