import type { DateFormat } from '../types';
import { addDuration, DAY_MS, parseDuration, startOfDay, type Duration } from '../date/date';
import { parseDate, toInstant, toISO } from '../date/zone';
import type { ResourceApi } from '../resources/store';
import type { DateInput, DurationInput, EventDisplay } from '../types';
import { effectiveEnd, normalizeDates, toClassNames, type EventDef } from './parse';
import type { Source } from './store';

export interface ApiHost {
  zone(): string;
  colors(def: EventDef): { backgroundColor?: string; borderColor?: string; textColor?: string };
  has(def: EventDef): boolean;
  change(def: EventDef, mutate: () => void): void;
  remove(def: EventDef): void;
  source(source: Source): SourceApi;
  resources(ids: string[]): ResourceApi[];
  durations(): { timed: Duration; allDay: Duration };
  /** The reported end: the stored one, or a default with `forceEventDuration`. */
  end(def: EventDef): Date | null;
  formatRange(start: Date, end: Date, format: DateFormat): string;
}

export interface SourceApi {
  readonly id: string;
  /** '' for arrays and functions. */
  readonly url: string;
  readonly format: 'json' | 'ics' | null;
  remove(): void;
  refetch(): void;
}

const PROPS = [
  'id',
  'groupId',
  'title',
  'display',
  'url',
  'classNames',
  'color',
  'backgroundColor',
  'borderColor',
  'textColor',
  'editable',
  'startEditable',
  'durationEditable',
  'resourceEditable',
  'overlap',
  'constraint',
  'contrastColor',
  'allow',
  'interactive',
] as const;

/** The definition behind an event object. */
export const defOf = new WeakMap<EventApi, EventDef>();

export class EventApi {
  #def: EventDef;
  #host: ApiHost;

  constructor(def: EventDef, host: ApiHost) {
    this.#def = def;
    this.#host = host;
    defOf.set(this, def);
  }

  get id(): string {
    return this.#def.id;
  }
  get groupId(): string {
    return this.#def.groupId;
  }
  get title(): string {
    return this.#def.title;
  }
  /** For one occurrence of a recurring event, its original start; otherwise ''. */
  get recurrenceId(): string {
    const { series, recurrenceId } = this.#def;
    return series ? toISO(new Date(recurrenceId!), series.recur!.zone, series.allDay) : '';
  }
  get allDay(): boolean {
    return this.#def.allDay;
  }
  get start(): Date {
    return toInstant(this.#def.start, this.#host.zone());
  }
  get end(): Date | null {
    const end = this.#host.end(this.#def);
    return end && toInstant(end, this.#host.zone());
  }
  get startStr(): string {
    return toISO(this.#def.start, this.#host.zone(), this.#def.allDay);
  }
  get endStr(): string {
    const end = this.#host.end(this.#def);
    return end ? toISO(end, this.#host.zone(), this.#def.allDay) : '';
  }
  get display(): EventDisplay {
    return this.#def.display ?? this.#def.source?.display ?? 'auto';
  }
  get url(): string {
    return this.#def.url;
  }
  get classNames(): string[] {
    return [...this.#def.classNames];
  }
  get backgroundColor(): string {
    return this.#host.colors(this.#def).backgroundColor ?? '';
  }
  get borderColor(): string {
    return this.#host.colors(this.#def).borderColor ?? '';
  }
  get textColor(): string {
    return this.#host.colors(this.#def).textColor ?? '';
  }
  get contrastColor(): string {
    return this.textColor;
  }
  get resourceIds(): string[] {
    return [...this.#def.resourceIds];
  }
  get extendedProps(): Readonly<Record<string, unknown>> {
    return Object.freeze({ ...this.#def.extendedProps });
  }
  get source(): SourceApi | null {
    return this.#def.source ? this.#host.source(this.#def.source as Source) : null;
  }

  #change(mutate: () => void): void {
    if (this.#host.has(this.#def)) this.#host.change(this.#def, mutate);
  }

  #date(input: DateInput): Date {
    const parsed = parseDate(input, this.#host.zone());
    if (!parsed) throw new Error(`Kairos: invalid date "${String(input)}"`);
    return parsed.date;
  }

  setProp(name: (typeof PROPS)[number], value: unknown): void {
    if (!PROPS.includes(name)) throw new Error(`Kairos: unknown event property "${name}"`);
    this.#change(() => {
      const def = this.#def as unknown as Record<string, unknown>;
      if (name === 'classNames') def[name] = toClassNames(value as string | string[]);
      else if (name === 'id' || name === 'groupId' || name === 'title' || name === 'url') def[name] = String(value ?? '');
      else def[name === 'contrastColor' ? 'textColor' : name] = value;
    });
  }

  setExtendedProp(name: string, value: unknown): void {
    this.#change(() => {
      this.#def.extendedProps = { ...this.#def.extendedProps, [name]: value };
    });
  }

  #setRange(start: Date, end: Date | null, allDay = this.#def.allDay): void {
    this.#change(() => Object.assign(this.#def, normalizeDates(start, end, allDay), { allDay }));
  }

  /** Moves the start. The end stays unless `maintainDuration` is set. */
  setStart(input: DateInput, options: { maintainDuration?: boolean } = {}): void {
    const start = this.#date(input);
    const def = this.#def;
    let end = def.end;
    if (options.maintainDuration && end) {
      end = addDuration(start, { years: 0, months: 0, days: 0, ms: end.getTime() - def.start.getTime() });
    }
    this.#setRange(start, end);
  }

  setEnd(input: DateInput | null): void {
    this.#setRange(this.#def.start, input == null ? null : this.#date(input));
  }

  setDates(start: DateInput, end: DateInput | null, options: { allDay?: boolean } = {}): void {
    this.#setRange(this.#date(start), end == null ? null : this.#date(end), options.allDay);
  }

  /** `maintainDuration` keeps the length: in whole days, rounded down, when it becomes all-day. */
  setAllDay(allDay: boolean, options: { maintainDuration?: boolean } = {}): void {
    const { start, end, allDay: was } = this.#def;
    if (allDay === was) return;
    let length = options.maintainDuration && end ? +end - +start : 0;
    if (allDay) length = Math.floor(length / DAY_MS) * DAY_MS;
    const from = allDay ? startOfDay(start) : start;
    this.#setRange(from, length ? new Date(+from + length) : null, allDay);
  }

  /** Moves the start by a duration; the end stays. */
  moveStart(delta: DurationInput): void {
    this.#setRange(addDuration(this.#def.start, parseDuration(delta)), this.#def.end);
  }

  /** Moves the end by a duration; the start stays. */
  moveEnd(delta: DurationInput): void {
    const { timed, allDay } = this.#host.durations();
    this.#setRange(this.#def.start, addDuration(effectiveEnd(this.#def, timed, allDay), parseDuration(delta)));
  }

  /** Moves the start and the end by a duration. */
  moveDates(delta: DurationInput): void {
    const by = parseDuration(delta);
    const { start, end } = this.#def;
    this.#setRange(addDuration(start, by), end && addDuration(end, by));
  }

  getResources(): ResourceApi[] {
    return this.#host.resources(this.#def.resourceIds);
  }

  /** Assigns the event to resources, given as objects or ids. */
  setResources(resources: (ResourceApi | string | number)[]): void {
    const ids = [...new Set(resources.map((r) => String(typeof r === 'object' ? r.id : r)))];
    this.#change(() => (this.#def.resourceIds = ids));
  }

  remove(): void {
    if (this.#host.has(this.#def)) this.#host.remove(this.#def);
  }

  /** The event's dates as `calendar.formatRange` writes them; an all-day event ends on its last day. */
  formatRange(format: DateFormat): string {
    const { start, allDay } = this.#def;
    let end = this.#host.end(this.#def) ?? start;
    if (allDay && end > start) end = new Date(+end - 1);
    return this.#host.formatRange(start, end, format);
  }

  /** For `JSON.stringify`, which passes a key: no settings. */
  toJSON(): Record<string, unknown> {
    return this.toPlainObject();
  }
  toPlainObject({ collapseExtendedProps = false }: { collapseExtendedProps?: boolean } = {}): Record<string, unknown> {
    let out: Record<string, unknown> = {
      title: this.title,
      start: this.startStr,
      allDay: this.allDay,
    };
    for (const key of ['id', 'groupId', 'url'] as const) if (this[key]) out[key] = this[key];
    if (this.endStr) out.end = this.endStr;
    for (const key of ['color', 'backgroundColor', 'borderColor', 'textColor', 'display'] as const) {
      if (this.#def[key]) out[key] = this.#def[key];
    }
    if (this.#def.classNames.length) out.classNames = this.classNames;
    if (this.#def.resourceIds.length) out.resourceIds = this.resourceIds;
    // Spread, not `Object.assign`, which would let a `__proto__` key of a feed set the prototype.
    if (collapseExtendedProps) out = { ...this.#def.extendedProps, ...out };
    else if (Object.keys(this.#def.extendedProps).length) out.extendedProps = { ...this.#def.extendedProps };
    for (const key of ['overlap', 'constraint', 'allow', 'interactive'] as const) if (this.#def[key] !== undefined) out[key] = this.#def[key];
    if (this.#def.series) out.recurrenceId = this.recurrenceId;
    const { recur, allDay } = this.#def;
    if (recur) {
      Object.assign(out, recur.input);
      if (recur.exdate.size) out.exdate = [...recur.exdate].map((t) => toISO(new Date(t), recur.zone, allDay));
    }
    return out;
  }
}
