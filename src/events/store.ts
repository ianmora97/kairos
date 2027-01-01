// Holds event definitions and sources, and expands definitions into occurrences per range.
import { marker, overlaps, type Duration, type Range } from '../date/date';
import { fromInstant, toInstant, toISO } from '../date/zone';
import type { EventFetcher, EventInput, EventSourceInput, EventSourceObject, FetchInfo } from '../types';
import { callLoader, clean, feed, isObject, responses, type ParamNames } from './feeds';
import { effectiveEnd, parseEvent, toClassNames, type EventDef, type ParseContext, type SourceDefaults } from './parse';
import { expandSeries } from './recurrence';

/** Marks a source that returned everything it has. */
const ALL: Range = { start: marker(-200000), end: marker(200000) };

export interface Source extends SourceDefaults {
  id: string;
  fetcher?: EventFetcher | ((info: FetchInfo) => Promise<EventInput[]>);
  whole?: boolean;
  url?: string;
  format?: string;
  /** Loaded from a URL, so what it returns is untrusted. */
  remote?: boolean;
  success?: EventSourceObject['success'];
  failure?: EventSourceObject['failure'];
  eventDataTransform?: EventSourceObject['eventDataTransform'];
  fetched: Range | null;
  request: number;
}

export interface Occurrence {
  def: EventDef;
  start: Date;
  end: Date;
}

export interface StoreHost {
  context(): ParseContext;
  loading(isLoading: boolean): void;
  changed(): void;
  /** The calendar wide options for sources; all optional. */
  params?(): ParamNames;
  lazy?(): boolean;
  success?: (items: unknown, response?: Response) => unknown;
  failure?: (error: unknown) => void;
  transform?: EventSourceObject['eventDataTransform'];
}

let sourceIds = 0;

export class EventStore {
  defs: EventDef[] = [];
  sources: Source[] = [];
  private pending = 0;
  /** Set when the events change, for `eventsSet`. */
  touched = false;

  constructor(private host: StoreHost) {}

  addSource(input: EventSourceInput): Source | null {
    const raw =
      typeof input === 'string' ? { url: input } : Array.isArray(input) || typeof input === 'function' ? { events: input } : input;
    const { events, ...props } = raw ?? {};
    const url = typeof raw?.url === 'string' && events === undefined;
    if (!url && !Array.isArray(events) && typeof events !== 'function') {
      console.warn('Kairos: unsupported event source (use an array, a function or a URL)');
      return null;
    }
    const source: Source = {
      ...props,
      id: props.id ?? `kairos-source-${++sourceIds}`,
      classNames: toClassNames(props.classNames ?? (props as { className?: string }).className),
      textColor: props.textColor ?? props.contrastColor,
      fetched: null,
      request: 0,
    };
    this.sources.push(source);
    if (url) Object.assign(source, feed(raw, () => this.host.params?.() ?? {}));
    else if (typeof events === 'function') source.fetcher = events;
    else this.insert(events!, source);
    return source;
  }

  add(input: EventInput, source?: Source): EventDef | null {
    let data = input;
    for (const transform of [this.host.transform, source?.eventDataTransform]) {
      const result = transform?.(data);
      if (result === false || result === null) return null;
      data = result ?? data;
    }
    const def = parseEvent(source?.remote ? clean(data) : data, this.host.context(), source);
    if (def) {
      this.defs.push(def);
      this.touched = true;
    }
    return def;
  }

  private insert(inputs: EventInput[], source: Source): void {
    for (const input of inputs) {
      if (source.remote && !isObject(input)) continue;
      try {
        this.add(input, source);
      } catch (error) {
        console.warn('Kairos: an event could not be read and was skipped', { id: input?.id }, error);
      }
    }
  }

  remove(def: EventDef): void {
    this.defs = this.defs.filter((d) => d !== def);
    this.touched = true;
  }

  removeSource(source: Source): void {
    source.request++;
    this.sources = this.sources.filter((s) => s !== source);
    this.defs = this.defs.filter((d) => d.source !== source);
    this.touched = true;
  }

  removeAllSources(): void {
    for (const source of [...this.sources]) this.removeSource(source);
  }

  invalidate(source?: Source): void {
    for (const s of source ? [source] : this.sources) s.fetched = null;
  }

  /** Calls function sources whose fetched range does not cover `range`. */
  fetch(range: Range): void {
    const lazy = this.host.lazy?.() ?? true;
    for (const source of this.sources) {
      const have = source.fetched;
      // Lazy: a covered range is not loaded again. Otherwise every new range is.
      const enough =
        have && (lazy ? have.start <= range.start && have.end >= range.end : +have.start === +range.start && +have.end === +range.end);
      if (!source.fetcher || enough) continue;
      this.run(source, range);
    }
  }

  private run(source: Source, range: Range): void {
    const { zone } = this.host.context();
    const request = ++source.request;
    source.fetched = source.whole && (this.host.lazy?.() ?? true) ? ALL : range;
    if (this.pending++ === 0) this.host.loading(true);

    /** True when the events were replaced. */
    const done = (result: unknown, failed?: { error: unknown }): boolean => {
      // A newer request or a removal makes this response stale.
      const stale = request !== source.request;
      let problem = stale ? undefined : failed;
      if (!stale && !failed) {
        try {
          const response = typeof result === 'object' && result !== null ? responses.get(result) : undefined;
          let items: unknown = source.success?.(result, response) ?? result;
          items = this.host.success?.(items, response) ?? items;
          if (!Array.isArray(items)) throw new Error('Kairos: an event source did not return a list of events');
          this.defs = this.defs.filter((d) => d.source !== source);
          this.touched = true;
          this.insert(items, source);
        } catch (error) {
          problem = { error };
        }
      }
      if (problem) {
        console.error(`Kairos: event source "${source.id}" failed`, problem.error);
        source.fetched = null;
      }
      if (--this.pending === 0) this.host.loading(false);
      if (problem) {
        source.failure?.(problem.error);
        this.host.failure?.(problem.error);
      }
      return !stale && !problem;
    };

    const info: FetchInfo = {
      start: toInstant(range.start, zone),
      end: toInstant(range.end, zone),
      startStr: toISO(range.start, zone, false),
      endStr: toISO(range.end, zone, false),
      timeZone: zone,
    };
    callLoader(source.fetcher!, info, done, (value, failed) => {
      if (done(value, failed)) this.host.changed();
    });
  }

  occurrences(range: Range, timed: Duration, allDay: Duration): Occurrence[] {
    const result: Occurrence[] = [];
    const { zone } = this.host.context();
    for (const def of this.defs) {
      const defs = def.recur ? expandSeries(def, range, zone, +effectiveEnd(def, timed, allDay) - +def.start) : [def];
      for (const each of defs) {
        const occurrence = { def: each, start: each.start, end: effectiveEnd(each, timed, allDay) };
        if (overlaps(occurrence, range)) result.push(occurrence);
      }
    }
    return result;
  }

  /** Keeps timed events at the same instant when the calendar's time zone changes. */
  rezone(from: string, to: string): void {
    const move = (date: Date) => fromInstant(toInstant(date, from), to);
    for (const def of this.defs.flatMap((d) => [d, ...(d.recur?.overrides.values() ?? [])])) {
      def.recur?.cache.clear();
      if (def.allDay) continue;
      def.start = move(def.start);
      def.end = def.end && move(def.end);
    }
    this.invalidate();
    this.touched = true;
  }
}
