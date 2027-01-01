import { addDays, addDuration, ceilDay, isoWeek, marker, parseDuration, startOfDay, weekNumber, type Range } from './date/date';
import { formatWith, weekText, type Formatting } from './date/format';
import { fromInstant, assertZone, parseDate, toInstant, toISO } from './date/zone';
import { DependencyGraph } from './dependencies/graph';
import { defOf, EventApi, type ApiHost, type SourceApi } from './events/api';
import { chain, orderBy } from './events/order';
import { toClassNames } from './events/parse';
import { effectiveEnd, normalizeDates, type EventDef } from './events/parse';
import { rebase } from './events/recurrence';
import { EventStore, type Source } from './events/store';
import { linkedDates } from './interaction/actions';
import { Interaction } from './interaction/controller';
import { Draggable, ThirdPartyDraggable } from './interaction/draggable';
import { addLocale, stringsFor, type Strings } from './i18n/locales';
import { ResourceApi, ResourceStore } from './resources/store';
import type { Resource } from './resources/tree';
import { eventDetails, openDialog } from './render/dialog';
import { el, setContent } from './render/dom';
import { keepFocus } from './render/focus';
import { paint, unmount } from './render/hooks';
import { CalendarController } from './controller';
import { buildToolbar, dressToolbar, mountToolbar, type ButtonSpec, type Toolbar } from './render/toolbar';
import type {
  ButtonState,
  EventDetails,
  Callbacks,
  Content,
  DateFormat,
  DateInput,
  Dependency,
  DependencyInput,
  DependencyRejectReason,
  DurationInput,
  EventChangeArg,
  EventInput,
  EventSourceInput,
  Options,
  ResourceInput,
  ViewApi,
  ViewOptions,
} from './types';
import { timeOfDay } from './interaction/constraints';
import { customFamily, shiftDate, unitOf, VIEWS, type RenderContext, type RangeSettings, type ViewConfig, type ViewRange } from './views/registry';
import type { Surface } from './views/surface';
import { PAGE_WIDTH } from './views/timeline';

const DEFAULT_TOOLBAR = { start: 'today prev,next title', end: 'timeGridWeek,dayGridMonth,listWeek' };
const FAR = { start: marker(-200000), end: marker(200000) };

const GROUP_PROPS = [
  'title', 'display', 'url', 'classNames', 'color', 'backgroundColor', 'borderColor', 'textColor',
  'editable', 'startEditable', 'durationEditable', 'resourceEditable', 'overlap', 'constraint', 'allow', 'interactive',
] as const;

type SelectInput = { start: DateInput; end?: DateInput | null; allDay?: boolean; resourceId?: string | number };

type StaticFormat = DateFormat & { timeZone?: string; locale?: string };

/** `isExclusive`: the end is the first moment after the range. `separator` goes between the two dates. */
type RangeFormat = { isExclusive?: boolean; separator?: string };

function formatSpan(format: DateFormat & RangeFormat, formatting: Formatting, start: Date, end: Date): string {
  const { isExclusive, separator, ...rest } = format as Record<string, any>;
  const own = typeof format === 'function' ? format : (rest as DateFormat);
  const last = isExclusive && end > start ? new Date(+end - 1) : end;
  if (separator === undefined || typeof own === 'function') return formatWith(own, formatting, start, last);
  const [from, to] = [start, last].map((date) => formatWith(own, formatting, date));
  return from === to ? from : `${from}${separator}${to}`;
}

function standalone(format: StaticFormat, dates: DateInput[]): string {
  const { timeZone = 'local', locale = 'en', ...rest } = format as { timeZone?: string; locale?: string };
  const strings = stringsFor(locale);
  const [start, end] = dates.map((input) => {
    const parsed = parseDate(input, timeZone);
    if (!parsed) throw new Error(`Kairos: invalid date "${String(input)}"`);
    return parsed.date;
  });
  const formatting: Formatting = {
    locale,
    timeZone,
    toInstant: (date) => toInstant(date, timeZone),
    weekOf: ([date]) => isoWeek(date),
    weekShort: strings.weekShort,
    weekLong: strings.weekLong,
  };
  const own = typeof format === 'function' ? format : (rest as DateFormat);
  return end ? formatSpan(own, formatting, start, end) : formatWith(own, formatting, start);
}

interface State {
  config: ViewConfig;
  options: Options;
  settings: RangeSettings;
  range: ViewRange;
}

export class Kairos {
  /** Makes an outside element draggable onto calendars that have `droppable`. */
  static Draggable = Draggable;
  /** Registers the strings of a language, as the files in `dist/locales` export them. */
  static addLocale = addLocale;
  static formatDate(date: DateInput, format: StaticFormat = {}): string {
    return standalone(format, [date]);
  }
  static formatRange(start: DateInput, end: DateInput, format: StaticFormat & RangeFormat = {}): string {
    return standalone(format, [start, end]);
  }
  /** Give one to the `controller` option to drive the calendar from your own UI. */
  static Controller = CalendarController;
  /** The same for elements that another drag and drop library moves. */
  static ThirdPartyDraggable = ThirdPartyDraggable;

  #el: HTMLElement;
  #options: Options;
  #type: string;
  #date: Date;
  #fixedRange: Range | null = null;
  #store: EventStore;
  #apiHost: ApiHost;
  #listeners = new Map<string, Set<(arg: any) => void>>();

  #mounted = false;
  #saved: { children: ChildNode[]; style: string | null; height: string; dir: string | null; theme: string | null; hadClass: boolean } | null = null;
  #viewEl: HTMLElement | null = null;
  #toolbars: Toolbar[] = [];
  #toolbarDirty = true;
  #toolbarNew: Toolbar[] = [];
  /** A redraw waiting for `rerenderDelay`. */
  #timer: ReturnType<typeof setTimeout> | undefined;
  #surface: Surface | null = null;
  #viewOptions: Options = {};
  #memory: RenderContext['memory'] = {};
  #resources: ResourceStore;
  /** Resource and group rows the user opened or closed. */
  #toggled = new Set<string>();
  #graph = new DependencyGraph();
  #loading = 0;
  #interaction: Interaction;
  #mountedView: ViewApi | null = null;
  #datesKey = '';
  #rendering = false;
  #dirty = false;
  #batching = 0;
  #printing = false;
  #dialog: { def: EventDef; close: (restoreFocus?: boolean) => void } | null = null;
  /** What `colorScheme`, `borderless` and `className` put on the element, to take off again. */
  #looks: string[] = [];
  #scheme: MediaQueryList | null = null;
  #footerScroll: (() => void) | null = null;

  constructor(element: HTMLElement, options: Options = {}) {
    if (!element) throw new Error('Kairos: a target element is required');
    this.#el = element;
    this.#options = { ...options };
    assertZone(this.#zone());
    this.#type = options.initialView ?? 'dayGridMonth';
    this.#resolveView(this.#type); // fail early on unknown views
    this.#date = (options.initialDate != null ? this.#parse(options.initialDate) : null) ?? this.#now();
    this.#store = new EventStore({
      context: () => ({ zone: this.#zone(), defaultAllDay: this.#options.defaultAllDay }),
      loading: (isLoading) => this.#setLoading(isLoading),
      // Without progressive rendering, what has arrived waits for the rest (`#setLoading`).
      changed: () => (this.#options.progressiveEventRendering === false && this.#loading ? undefined : this.#render()),
      params: () => this.#options,
      lazy: () => this.#options.lazyFetching ?? true,
      success: (items, response) => this.#options.eventSourceSuccess?.(items, response),
      failure: (error) => this.#emit('eventSourceFailure', error),
      transform: (input) => this.#options.eventDataTransform?.(input),
    });
    this.#resources = new ResourceStore({
      zone: () => this.#zone(),
      loading: (isLoading) => this.#setLoading(isLoading),
      changed: () => this.#render(),
      params: () => (this.#options.refetchResourcesOnNavigate ? this.#options : null),
      change: (resource, mutate) => this.#changeResource(resource, mutate),
      remove: (resource) => this.#removeResource(resource),
      events: (id) => this.#store.defs.filter((d) => d.resourceIds.includes(id)).map((d) => this.#api(d)),
    });
    this.#resources.set(options.resources ?? options.initialResources);
    this.#apiHost = {
      zone: () => this.#zone(),
      colors: (def) => this.#colors(def),
      has: (def) =>
        this.#store.defs.includes(def.series ?? def) && !def.series?.recur!.exdate.has(def.recurrenceId!),
      change: (def, mutate) => this.#changeEvent(def, mutate),
      remove: (def) => void this.#removeEvents([def]),
      source: (source) => this.#sourceApi(source),
      resources: (ids) => ids.flatMap((id) => this.getResourceById(id) ?? []),
      formatRange: (start, end, format) => formatWith(format, this.#formatting(this.#current()), start, end),
      durations: () => this.#durations(),
      end: (def) => {
        if (def.end || !(this.#mountedView ? this.#viewOptions : this.#options).forceEventDuration) return def.end;
        const { timed, allDay } = this.#durations();
        return effectiveEnd(def, timed, allDay);
      },
    };
    this.#interaction = new Interaction({
      root: element,
      options: () => this.#viewOptions,
      surface: () => this.#surface,
      view: () => this.#mountedView ?? this.view,
      zone: () => this.#zone(),
      validRange: () => this.#validRange(),
      durations: () => this.#durations(),
      api: (def) => this.#api(def),
      emit: (name, arg) => this.#emit(name, arg),
      occurrences: (range) => {
        const { timed, allDay } = this.#durations();
        return this.#store.occurrences(range, timed, allDay);
      },
      resource: (id) => {
        const data = this.#resources.list.find((r) => r.id === id);
        return data && { data, api: this.#resourceApi(data) };
      },
      change: (def, dates, done) => this.#changeEvent(def, () => Object.assign(def, dates), done),
      defs: () => this.#store.defs,
      range: () => this.#state().range.active,
      dependencies: () => this.#graph.list,
      link: (input) => (this.addDependency(input) ? null : this.validateDependency(input)),
      strings: () => this.#strings(this.#viewOptions),
      locale: () => this.#viewOptions.locale ?? 'en',
      add: (defs, revert, external) => {
        for (const def of defs) this.#existingTimes(def);
        this.#store.defs.push(...defs);
        this.#store.touched = true;
        this.#render();
        const [event, ...relatedEvents] = defs.map((def) => this.#api(def));
        const arg = { event, relatedEvents, revert: revert ?? (() => this.#revert(() => defs.forEach((d) => this.#store.remove(d)))) };
        // Only an event of another calendar counts as added; a dropped element is just received.
        if (!external) this.#emit('eventAdd', arg);
        return arg;
      },
      discard: (defs) => this.#revert(() => defs.forEach((d) => this.#store.remove(d))),
      leave: (defs, draggedEl, revert, cancelled) => {
        const [event, ...relatedEvents] = defs.map((def) => this.#api(def));
        this.#emit('eventLeave', { event, relatedEvents, draggedEl, revert, view: this.#mountedView ?? this.view });
        return cancelled() ? undefined : this.#removeEvents(defs);
      },
    });
    this.#loadSources();
    // Read once: later changes of `initialEvents` are ignored.
    if (!options.events && options.initialEvents) this.#store.addSource(options.initialEvents);
    this.#loadDependencies();
    options.controller?.attach(this);
  }

  // ---- Lifecycle

  render(): void {
    if (!this.#mounted) {
      const target = this.#el;
      this.#saved = {
        children: [...target.childNodes],
        style: target.getAttribute('style'),
        height: target.style.height,
        dir: target.getAttribute('dir'),
        theme: target.getAttribute('data-kairos-theme'),
        hadClass: target.classList.contains('kairos'),
      };
      this.#viewEl = el('div', { class: 'kairos-view' });
      target.replaceChildren(this.#viewEl);
      target.classList.add('kairos');
      this.#mounted = true;
      this.#toolbarDirty = true;
      this.#interaction.attach();
      window.addEventListener('beforeprint', this.#beforePrint);
      window.addEventListener('afterprint', this.#afterPrint);
    }
    this.#flush();
    // Attached again after a `destroy()`.
    this.#options.controller?.attach(this);
  }

  destroy(): void {
    if (!this.#mounted) return;
    window.removeEventListener('beforeprint', this.#beforePrint);
    window.removeEventListener('afterprint', this.#afterPrint);
    this.#printing = false;
    this.#el.classList.remove('kairos-printing');
    this.#dialog?.close(false);
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#interaction.detach();
    this.#unmountView();
    for (const toolbar of this.#toolbars) unmount(toolbar.el);
    this.#footerScroll?.();
    this.#scheme?.removeEventListener('change', this.#onScheme);
    this.#scheme = null;
    this.#el.classList.remove(...this.#looks);
    this.#looks = [];
    this.#memory = {};
    this.#mounted = false;
    this.#datesKey = '';
    const saved = this.#saved!;
    this.#el.replaceChildren(...saved.children);
    if (!saved.hadClass) this.#el.classList.remove('kairos');
    if (!this.#el.className) this.#el.removeAttribute('class');
    for (const [name, value] of [['style', saved.style], ['dir', saved.dir], ['data-kairos-theme', saved.theme]] as const) {
      if (value === null) this.#el.removeAttribute(name);
      else this.#el.setAttribute(name, value);
    }
    this.#viewEl = null;
    this.#toolbars = [];
    // Refetch after a later render(); responses still in flight become stale.
    for (const source of this.#store.sources) source.request++;
    this.#store.invalidate();
    this.#resources.invalidate();
    this.#options.controller?.attach(null);
  }

  updateSize(): void {
    // Content that arrived late (framework components) may be taller than the event first measured.
    const events = this.#viewEl?.querySelectorAll<HTMLElement>('.kairos-week-events > .kairos-event') ?? [];
    this.#memory.eventHeight = Math.max(0, ...[...events].map((node) => node.offsetHeight)) || undefined;
    this.#render();
  }

  // ---- View and navigation

  get view(): ViewApi {
    this.#constrainDate();
    return this.#viewApi(this.#state());
  }

  changeView(type: string, dateOrRange?: DateInput | { start: DateInput; end: DateInput }): void {
    this.#resolveView(type);
    this.#type = type;
    this.#fixedRange = null;
    if (dateOrRange != null) {
      if (typeof dateOrRange === 'object' && !(dateOrRange instanceof Date)) {
        const start = this.#parse(dateOrRange.start);
        const end = this.#parse(dateOrRange.end);
        if (start && end && end > start) {
          this.#fixedRange = { start: startOfDay(start), end: startOfDay(end) };
          this.#date = start;
        }
      } else {
        this.#date = this.#parse(dateOrRange) ?? this.#date;
      }
    }
    this.#render();
  }

  prev(): void {
    this.#page(-1);
  }

  next(): void {
    this.#page(1);
  }

  prevYear(): void {
    this.#goto(addDuration(this.#date, parseDuration({ years: 1 }), -1));
  }

  nextYear(): void {
    this.#goto(addDuration(this.#date, parseDuration({ years: 1 })));
  }

  today(): void {
    this.#goto(this.#now());
  }

  gotoDate(date: DateInput): void {
    const parsed = this.#parse(date);
    if (parsed) this.#goto(parsed);
  }

  incrementDate(duration: DurationInput): void {
    this.#goto(addDuration(this.#date, parseDuration(duration)));
  }

  getDate(): Date {
    return toInstant(this.#date, this.#zone());
  }

  // ---- Options

  getOption<K extends keyof Options>(name: K): Options[K] {
    return this.#options[name];
  }

  setOption<K extends keyof Options>(name: K, value: Options[K]): void {
    const zone = this.#zone();
    if (name === 'timeZone') {
      const next = (value as string | undefined) ?? 'local';
      assertZone(next);
      // Events keep their instants; the calendar keeps showing the same calendar date.
      this.#options.timeZone = next;
      this.#store.rezone(zone, next);
    } else {
      this.#options[name] = value;
      if (name === 'dependencies') this.#loadDependencies();
      if (name === 'resources') this.#resources.set(this.#options.resources);
      if (name === 'resourcesInitiallyExpanded') this.#toggled.clear();
      if (name === 'resourceAreaWidth') delete this.#memory.area;
      if (name === 'controller') this.#options.controller?.attach(this);
      if (name === 'events' || name === 'eventSources') {
        this.#store.removeAllSources();
        this.#loadSources();
      }
    }
    this.#toolbarDirty = true;
    this.#render();
  }

  /** Runs `fn` and renders once afterwards. */
  batch(fn: () => void): void {
    this.#batching++;
    try {
      fn();
    } finally {
      this.#batching--;
      this.#render();
    }
  }

  // ---- Events

  /** `source: true` is the first source. */
  addEvent(input: EventInput, source?: SourceApi | string | boolean): EventApi | null {
    const id = typeof source === 'object' ? source.id : source;
    const { sources } = this.#store;
    const def = this.#store.add(input, id === true ? sources[0] : sources.find((s) => s.id === id));
    if (!def) return null;
    const event = this.#api(def);
    this.#render();
    this.#emit('eventAdd', { event, relatedEvents: [], revert: () => this.#revert(() => this.#store.remove(def)) });
    return event;
  }

  getEvents(): EventApi[] {
    return this.#store.defs.map((def) => this.#api(def));
  }

  getEventById(id: string | number): EventApi | null {
    const def = this.#store.defs.find((d) => d.id === String(id));
    return def ? this.#api(def) : null;
  }

  removeAllEvents(): void {
    this.#store.defs = [];
    this.#store.touched = true;
    this.#render();
  }

  addEventSource(input: EventSourceInput): SourceApi | null {
    const source = this.#store.addSource(input);
    if (!source) return null;
    this.#render();
    return this.#sourceApi(source);
  }

  getEventSources(): SourceApi[] {
    return this.#store.sources.map((s) => this.#sourceApi(s));
  }

  getEventSourceById(id: string): SourceApi | null {
    const source = this.#store.sources.find((s) => s.id === id);
    return source ? this.#sourceApi(source) : null;
  }

  removeAllEventSources(): void {
    this.#store.removeAllSources();
    this.#render();
  }

  refetchEvents(): void {
    this.#store.invalidate();
    this.#render();
  }

  // ---- Event dialog

  /** Shows an event, given as an object or an id, even when `eventDialog` is false. */
  openEventDialog(event: EventApi | string | number): void {
    const def = typeof event === 'object' ? defOf.get(event) : this.#store.defs.find((d) => d.id === String(event));
    if (this.#mountedView && def && this.#apiHost.has(def)) this.#showDialog(def, null);
  }

  /** The localized texts an event dialog shows, with an unsafe `url` left out, for a dialog of your own. */
  getEventDetails(event: EventApi | string | number): EventDetails | null {
    const def = typeof event === 'object' ? defOf.get(event) : this.#store.defs.find((d) => d.id === String(event));
    return def ? this.#details(def, this.#mountedView ? this.#viewOptions : this.#options) : null;
  }

  /** Closes Kairos's own dialog; a host's modal is the host's to close. */
  closeEventDialog(): void {
    this.#dialog?.close();
  }

  // ---- Resources

  /** The view scrolls to the new resource unless `scrollTo` is false. */
  addResource(input: ResourceInput, scrollTo = true): ResourceApi | null {
    const resource = this.#resources.add(input);
    if (!resource) return null;
    this.#render();
    if (scrollTo) this.#surface?.scrollToResource?.(resource.id);
    const api = this.#resourceApi(resource);
    this.#emit('resourceAdd', { resource: api, revert: () => this.#revert(() => this.#resources.remove(resource)) });
    return api;
  }

  getTopLevelResources(): ResourceApi[] {
    const ids = new Set(this.#resources.list.map((r) => r.id));
    return this.#resources.list.filter((r) => !ids.has(r.parentId)).map((r) => this.#resourceApi(r));
  }

  getResources(): ResourceApi[] {
    return this.#resources.list.map((r) => this.#resourceApi(r));
  }

  getResourceById(id: string | number): ResourceApi | null {
    const resource = this.#resources.list.find((r) => r.id === String(id));
    return resource ? this.#resourceApi(resource) : null;
  }

  refetchResources(): void {
    this.#resources.invalidate();
    this.#render();
  }

  // ---- Dependencies

  /** Returns null, after `dependencyReject`, when the link is not allowed. */
  addDependency(input: DependencyInput): Dependency | null {
    const { dependency, reason } = this.#graph.add(input, (id) => this.#store.defs.some((d) => d.id === id));
    if (reason) {
      this.#emit('dependencyReject', { dependency, reason });
      return null;
    }
    this.#render();
    this.#emit('dependencyAdd', { dependency: { ...dependency }, revert: () => this.#revert(() => this.#graph.remove(dependency.id)) });
    return { ...dependency };
  }

  getDependencies(): Dependency[] {
    return this.#graph.list.map((d) => ({ ...d }));
  }

  removeDependency(id: string | number): boolean {
    const dependency = this.#graph.remove(String(id));
    if (!dependency) return false;
    this.#render();
    this.#emit('dependencyRemove', { dependency: { ...dependency }, revert: () => this.#revert(() => this.#graph.add(dependency)) });
    return true;
  }

  /** Why `addDependency` would reject the input, or null. */
  validateDependency(input: DependencyInput): DependencyRejectReason | null {
    return this.#graph.validate(input, (id) => this.#store.defs.some((d) => d.id === id));
  }

  // ---- Selection

  /** Dates without a time select whole days. The end is exclusive. */
  select(start: DateInput | SelectInput, end?: DateInput | null, resourceId?: string | number): void {
    let allDayWanted: boolean | undefined;
    if (typeof start === 'object' && !(start instanceof Date)) ({ start, end, resourceId, allDay: allDayWanted } = start);
    const zone = this.#zone();
    const from = parseDate(start, zone);
    const to = end == null ? null : parseDate(end, zone);
    if (!from || (end != null && !to)) {
      console.warn('Kairos: invalid selection');
      return;
    }
    const allDay = allDayWanted ?? (from.dateOnly && (to?.dateOnly ?? true));
    const fallback = addDuration(from.date, this.#durations()[allDay ? 'allDay' : 'timed']);
    const until = to && to.date > from.date ? to.date : fallback;
    this.#interaction.unselect();
    const resource = resourceId == null ? undefined : String(resourceId);
    this.#interaction.select({ start: from.date, end: until, allDay, resourceId: resource });
  }

  unselect(): void {
    this.#interaction.unselect();
  }

  scrollToTime(time: DurationInput): void {
    this.#surface?.scrollToTime?.(parseDuration(time));
  }

  // ---- Formatting

  formatDate(date: DateInput, format: DateFormat = {}): string {
    const parsed = this.#parse(date);
    return parsed ? formatWith(format, this.#formatting(this.#current()), parsed) : '';
  }

  /** `end` is written as given: pass the last day of an all-day range, or `isExclusive`. */
  formatRange(start: DateInput, end: DateInput, format: DateFormat & RangeFormat = {}): string {
    const from = this.#parse(start);
    const to = this.#parse(end);
    return from && to ? formatSpan(format, this.#formatting(this.#current()), from, to) : '';
  }

  /** Text, hint and state of every toolbar button there could be, for toolbars of your own. */
  getButtonState(): Record<string, ButtonState> {
    this.#constrainDate();
    const state = this.#state();
    const disabled = this.#disabled(state);
    const strings = this.#strings(this.#options);
    const names = new Set(['today', 'prev', 'next', 'prevYear', 'nextYear', ...Object.keys(VIEWS), ...Object.keys({ ...this.#options.views, ...this.#options.customButtons, ...this.#options.buttons })]);
    return Object.fromEntries(
      [...names].flatMap((name) => {
        const spec = this.#buttonSpec(name, strings);
        return spec ? [[name, { text: spec.words, hint: spec.label, isDisabled: !!disabled[name], isSelected: name === this.#type }]] : [];
      }),
    );
  }

  /** ISO 8601 with the calendar zone's offset; only the date when `omitTime`. */
  formatIso(date: DateInput, omitTime = false): string {
    const parsed = this.#parse(date);
    return parsed ? toISO(parsed, this.#zone(), omitTime) : '';
  }

  // ---- Listeners

  on<K extends keyof Callbacks>(name: K, handler: Callbacks[K]): void {
    let set = this.#listeners.get(name);
    if (!set) this.#listeners.set(name, (set = new Set()));
    set.add(handler as (arg: any) => void);
  }

  off<K extends keyof Callbacks>(name: K, handler: Callbacks[K]): void {
    this.#listeners.get(name)?.delete(handler as (arg: any) => void);
  }

  // ---- Internals

  #beforePrint = (): void => {
    this.#printing = true;
    this.#flush();
  };

  #afterPrint = (): void => {
    this.#printing = false;
    this.#flush();
  };

  #strings(options: Options): Strings {
    const named = {
      allDay: options.allDayText,
      noEvents: options.noEventsText,
      close: options.closeHint,
      prev: options.prevHint,
      next: options.nextHint,
      goTo: options.navLinkHint?.replace('$0', '{name}'),
      more: options.moreLinkText?.replace('$0', '{n}'),
      weekShort: options.weekTextShort,
      weekLong: options.weekTextLong,
    };
    const given = Object.fromEntries(Object.entries(named).filter(([, value]) => value !== undefined));
    return stringsFor(options.locale ?? 'en', { ...options.strings, ...given });
  }

  /** The options the view on screen was drawn with. */
  #current(): Options {
    return this.#mountedView ? this.#viewOptions : this.#options;
  }

  #formatting(options: Options, strings = this.#strings(options)): Formatting {
    const locale = options.locale ?? 'en';
    return {
      locale,
      timeZone: this.#zone(),
      toInstant: (date) => toInstant(date, this.#zone()),
      weekOf: (days) => this.#weekOf(days, options, strings),
      weekShort: strings.weekShort,
      weekLong: strings.weekLong,
    };
  }

  #weekOf(days: Date[], options: Options, strings: Strings): number {
    const calculation = options.weekNumberCalculation;
    if (typeof calculation === 'function') return calculation(toInstant(days[0], this.#zone()));
    if (calculation !== 'local') return isoWeek(days.find((d) => d.getUTCDay() === 4) ?? days[0]);
    const firstDay = options.firstDay ?? strings.firstDay;
    const info = new Intl.Locale(options.locale ?? 'en') as any;
    const minimal = (info.getWeekInfo?.() ?? info.weekInfo)?.minimalDays ?? (firstDay === 1 ? 4 : 1);
    return weekNumber(days[0], firstDay, minimal);
  }

  /** A time skipped by daylight saving is shown where it really happens. */
  #existingTimes(def: EventDef): void {
    if (def.allDay) return;
    const zone = this.#zone();
    const real = (date: Date) => fromInstant(toInstant(date, zone), zone);
    const start = real(def.start);
    const end = def.end && real(def.end);
    if (+start === +def.start && +(end ?? 0) === +(def.end ?? 0)) return;
    Object.assign(def, normalizeDates(start, end, false));
  }

  #emit(name: string, arg: unknown): unknown {
    // A view may replace a callback.
    const own = (this.#options.views?.[this.#type] as Record<string, any> | undefined)?.[name];
    const option = own ?? (this.#options as Record<string, any>)[name];
    // `moreLinkClick` may also name a view.
    const returned = typeof option === 'function' ? option(arg) : undefined;
    for (const handler of this.#listeners.get(name) ?? []) handler(arg);
    return returned;
  }

  #zone(): string {
    return this.#options.timeZone ?? 'local';
  }

  #parse(input: DateInput): Date | null {
    const parsed = parseDate(input, this.#zone());
    if (!parsed) console.warn(`Kairos: invalid date "${String(input)}"`);
    return parsed?.date ?? null;
  }

  #now(): Date {
    const { now } = this.#options;
    const value = typeof now === 'function' ? now() : now;
    return (value != null ? this.#parse(value) : null) ?? fromInstant(Date.now(), this.#zone());
  }

  #validRange(): Range {
    const { validRange } = this.#resolveView(this.#type).options;
    const { start, end } = (typeof validRange === 'function' ? validRange(toInstant(startOfDay(this.#now()), this.#zone())) : validRange) ?? {};
    return {
      start: (start != null && this.#parse(start)) || FAR.start,
      end: (end != null && this.#parse(end)) || FAR.end,
    };
  }

  #resolveView(type: string): { config: ViewConfig; options: Options } {
    const views = this.#options.views ?? {};
    const chain: ViewOptions[] = [];
    let name: string | undefined = type;
    let base: ViewConfig | undefined;
    const seen = new Set<string>();
    while (name && !seen.has(name)) {
      seen.add(name);
      const custom: ViewOptions | undefined = views[name];
      if (custom) chain.unshift(custom);
      base = VIEWS[name];
      if (base) break;
      // A view of the host's own needs no base view.
      if (custom?.render && !custom.type) base = { ...VIEWS.list, family: customFamily(custom.render) };
      if (base) break;
      name = custom?.type;
    }
    if (!base) throw new Error(`Kairos: unknown view "${type}"`);
    const options: Record<string, any> = { ...this.#options };
    let { duration, dayCount } = base;
    let { family, unit } = base;
    for (const override of chain) {
      const { type: _type, duration: d, dayCount: count, buttonText: _text, render, ...rest } = override;
      if (render) family = customFamily(render);
      Object.assign(options, rest);
      if (d !== undefined) {
        duration = parseDuration(d);
        dayCount = count;
        unit = unitOf(duration);
        if (unit === 'week' && !(typeof d === 'object' && d.weeks)) unit = 'day';
      } else if (count !== undefined) dayCount = count;
    }
    return { config: { family, duration, dayCount, unit }, options };
  }

  #state(type = this.#type, date = this.#date): State {
    let { config, options } = this.#resolveView(type);
    const hidden = new Set(options.hiddenDays ?? []);
    if (options.weekends === false) hidden.add(0).add(6);
    if ([0, 1, 2, 3, 4, 5, 6].every((d) => hidden.has(d))) throw new Error('Kairos: every weekday is hidden');
    let align = options.dateAlignment;
    // Steps shorter than the view move it by that unit, so it must start there too.
    if (!align && options.dateIncrement != null) {
      const units = ['day', 'week', 'month', 'year'] as const;
      const step = unitOf(parseDuration(options.dateIncrement));
      if (units.indexOf(step) < units.indexOf(unitOf(config.duration))) align = step;
    }
    const settings = {
      // Asking for ISO week numbers also asks for ISO weeks.
      firstDay: options.firstDay ?? (options.weekNumberCalculation === 'ISO' ? 1 : this.#strings(options).firstDay),
      hidden,
      fixedWeekCount: options.fixedWeekCount ?? true,
      align,
    };
    let fixed = this.#fixedRange;
    const visible = fixed ? null : this.#visibleRange(options, date);
    if (visible) {
      fixed = visible;
      const days = (+visible.end - +visible.start) / 864e5;
      config = { ...config, duration: { years: 0, months: 0, days, ms: 0 }, dayCount: undefined };
    }
    const range = fixed ? { current: fixed, active: fixed } : config.family.range(date, config, settings);
    return { config, options, settings, range };
  }

  #visibleRange({ visibleRange }: Options, date: Date): Range | null {
    const value = typeof visibleRange === 'function' ? visibleRange(toInstant(date, this.#zone())) : visibleRange;
    if (!value) return null;
    const start = this.#parse(value.start);
    const end = this.#parse(value.end);
    return start && end && end > start ? { start: startOfDay(start), end: ceilDay(end) } : null;
  }

  /** Skips pages made only of hidden days (a day view on a hidden weekend). */
  #settle(direction: 1 | -1): void {
    for (let i = 0; i < 7; i++) {
      const { range } = this.#state();
      if (range.active.start < range.active.end) return;
      this.#date = addDays(this.#date, direction);
    }
  }

  #page(sign: 1 | -1): void {
    this.#constrainDate();
    if (!this.#canPage(this.#state(), sign)) return;
    const { config, options, settings, range } = this.#state();
    const { dateIncrement, visibleRange } = options;
    if (dateIncrement != null) this.#date = addDuration(this.#date, parseDuration(dateIncrement), sign);
    // A visible range moves by its own length.
    else if (visibleRange) this.#date = new Date(+this.#date + sign * (+range.current.end - +range.current.start));
    else this.#date = shiftDate(range, config, settings.hidden, sign);
    this.#fixedRange = null;
    this.#settle(sign);
    this.#render();
  }

  #canPage({ range }: State, sign: 1 | -1): boolean {
    const valid = this.#validRange();
    return sign < 0 ? range.current.start > valid.start : range.current.end < valid.end;
  }

  #goto(date: Date): void {
    this.#date = date;
    this.#fixedRange = null;
    this.#render();
  }

  /** Keeps the current date inside validRange and on a page that has visible days. */
  #constrainDate(): void {
    const valid = this.#validRange();
    if (this.#date < valid.start) this.#date = valid.start;
    if (this.#date >= valid.end) this.#date = new Date(valid.end.getTime() - 1);
    this.#settle(1);
  }

  #title({ config, options, range }: State): string {
    return config.family.title(range, config, this.#formatting(options), options.titleFormat);
  }

  #viewApi(state: State): ViewApi {
    const zone = this.#zone();
    const { current, active } = state.range;
    return {
      type: this.#type,
      title: this.#title(state),
      currentStart: toInstant(current.start, zone),
      currentEnd: toInstant(current.end, zone),
      activeStart: toInstant(active.start, zone),
      activeEnd: toInstant(active.end, zone),
    };
  }

  #durations() {
    const { options } = this.#resolveView(this.#type);
    return {
      timed: parseDuration(options.defaultTimedEventDuration ?? '01:00'),
      allDay: parseDuration(options.defaultAllDayEventDuration ?? { days: 1 }),
    };
  }

  #resourceApi(resource: Resource): ResourceApi {
    return new ResourceApi(resource, this.#resources);
  }

  #changeResource(resource: Resource, mutate: () => void): void {
    if (!this.#resources.list.includes(resource)) return;
    const before = { ...resource };
    mutate();
    this.#resources.touched = true;
    this.#render();
    this.#emit('resourceChange', {
      resource: this.#resourceApi(resource),
      oldResource: this.#resourceApi(before),
      revert: () =>
        this.#revert(() => {
          Object.assign(resource, before);
          this.#resources.touched = true;
        }),
    });
  }

  #removeResource(resource: Resource): void {
    if (!this.#resources.list.includes(resource)) return;
    const api = this.#resourceApi(resource);
    const undo = this.#resources.remove(resource);
    this.#render();
    this.#emit('resourceRemove', { resource: api, revert: () => this.#revert(undo) });
  }

  #setLoading(isLoading: boolean): void {
    this.#loading += isLoading ? 1 : -1;
    if (this.#loading === (isLoading ? 1 : 0)) this.#emit('loading', isLoading);
    // What arrived while others were loading is drawn now (a failed last one would not ask).
    if (!this.#loading && !this.#rendering && this.#options.progressiveEventRendering === false) this.#render();
  }

  /** The event's own colors win, then those of the resource, the source and the options. */
  #colors(def: EventDef, resourceId = def.resourceIds[0]) {
    // With the view's overrides once something has rendered.
    const o = this.#mountedView ? this.#viewOptions : this.#options;
    const resource = resourceId === undefined ? undefined : this.#resourceIndex().get(resourceId);
    const pick = (key: 'backgroundColor' | 'borderColor', ofResource?: string, option?: string) =>
      def[key] ?? def.color ?? ofResource ?? resource?.eventColor ?? resource?.[key] ?? resource?.color ??
      def.source?.[key] ?? def.source?.color ?? option ?? o.eventColor;
    return {
      backgroundColor: pick('backgroundColor', resource?.eventBackgroundColor, o.eventBackgroundColor),
      borderColor: pick('borderColor', resource?.eventBorderColor, o.eventBorderColor),
      textColor:
        def.textColor ?? resource?.eventTextColor ?? resource?.eventContrastColor ?? resource?.textColor ??
        resource?.contrastColor ?? def.source?.textColor ?? o.eventTextColor ?? o.eventContrastColor,
    };
  }

  #index: { list: Resource[]; size: number; map: Map<string, Resource> } | null = null;

  /** Resources by id, rebuilt only when the list changes. */
  #resourceIndex(): Map<string, Resource> {
    const { list } = this.#resources;
    if (this.#index?.list !== list || this.#index.size !== list.length) {
      this.#index = { list, size: list.length, map: new Map(list.map((r) => [r.id, r])) };
    }
    return this.#index.map;
  }

  /** An event was clicked: `eventClick` has run and may have prevented this. */
  #clickDialog(def: EventDef, el: HTMLElement, jsEvent: Event): void {
    const { ctrlKey, metaKey, shiftKey } = jsEvent as MouseEvent;
    // Modified clicks on a link stay with the browser (new tab or window).
    if (el.tagName === 'A' && (ctrlKey || metaKey || shiftKey)) return;
    if (jsEvent.defaultPrevented || this.#viewOptions.eventDialog === false || !this.#mountedView || !this.#apiHost.has(def)) return;
    jsEvent.preventDefault();
    this.#showDialog(def, el, jsEvent);
  }

  #showDialog(def: EventDef, el: HTMLElement | null, jsEvent?: Event): void {
    this.#dialog?.close(false);
    const options = this.#viewOptions;
    const view = this.#mountedView!;
    const event = this.#api(def);
    const key = el?.dataset.kairosKey;
    // A redraw replaces event elements, so focus looks for the one that stands for the same event.
    const focus = () => {
      const node = el?.isConnected
        ? el
        : (key && [...this.#el.querySelectorAll<HTMLElement>('[data-kairos-key]')].find((n) => n.dataset.kairosKey === key)) ||
          this.#el.querySelector<HTMLElement>('[data-kairos-cell][tabindex="0"]');
      node?.focus({ preventScroll: true });
    };
    if (typeof options.eventDialog === 'function') {
      options.eventDialog({ event, el, view, jsEvent, close: focus });
      return;
    }
    const dialog = { def, close: (_?: boolean) => {} };
    this.#dialog = dialog;
    const arg = () => ({ event, view, close: () => dialog.close() });
    // shortcut: details are drawn once; redraw them here if they must follow changes made while open.
    dialog.close = openDialog(this.#el, {
      details: this.#details(def, options),
      content: (close) => {
        dialog.close = close;
        return options.eventDialogContent?.(arg());
      },
      closed: (body, restoreFocus) => {
        if (this.#dialog === dialog) this.#dialog = null;
        options.eventDialogWillUnmount?.({ ...arg(), el: body });
        if (restoreFocus) focus();
      },
    });
  }

  #details(def: EventDef, options: Options): EventDetails {
    const resources = def.resourceIds.map((id) => this.#resourceIndex().get(id)?.title ?? '').filter(Boolean);
    return eventDetails(def, options.locale ?? 'en', this.#strings(options), resources, this.#colors(def).backgroundColor);
  }

  /** Closes the dialog of an event that is gone. A reloaded source may bring it back under its id. */
  #checkDialog(): void {
    const dialog = this.#dialog;
    if (!dialog || this.#apiHost.has(dialog.def)) return;
    const again = dialog.def.id && this.#store.defs.find((d) => d.id === dialog.def.id);
    if (again) dialog.def = again;
    else dialog.close();
  }

  #api(def: EventDef): EventApi {
    return new EventApi(def, this.#apiHost);
  }

  #sourceApi(source: Source): SourceApi {
    return {
      id: source.id,
      url: source.url ?? '',
      format: (source.format as 'json' | 'ics') ?? null,
      remove: () => {
        this.#store.removeSource(source);
        this.#render();
      },
      refetch: () => {
        this.#store.invalidate(source);
        this.#render();
      },
    };
  }

  #loadSources(): void {
    const { events, eventSources } = this.#options;
    if (events) this.#store.addSource(events);
    for (const source of eventSources ?? []) this.#store.addSource(source);
  }

  /** Events may still be loading, so links given as an option are not checked against them. */
  #loadDependencies(): void {
    this.#graph.clear();
    for (const input of this.#options.dependencies ?? []) {
      const { dependency, reason } = this.#graph.add(input);
      if (!reason) continue;
      console.warn(`Kairos: dependency rejected (${reason})`, input);
      this.#emit('dependencyReject', { dependency, reason });
    }
  }

  #revert(undo: () => void): void {
    undo();
    this.#render();
  }

  #changeEvent(def: EventDef, mutate: () => void, done?: (arg: EventChangeArg) => void): void {
    const before = { ...def };
    const { series, recurrenceId } = def;
    const overridden = series?.recur!.overrides.has(recurrenceId!);
    mutate();
    this.#store.touched = true;
    if (def.start !== before.start || def.end !== before.end) this.#existingTimes(def);
    const undo: [EventDef, EventDef][] = [[def, before]];
    // A changed occurrence becomes an override; the rest of the series is untouched.
    if (series) series.recur!.overrides.set(recurrenceId!, def);
    else if (def.recur) def.recur = rebase(before, def, this.#zone());
    else if (def.start !== before.start || def.end !== before.end) {
      for (const [other, dates] of linkedDates(before, def, this.#store.defs, this.#durations())) {
        undo.push([other, { ...other }]);
        Object.assign(other, dates);
      }
    }
    // A changed property (not a date or identity) reaches the rest of the group, as with `setProp`.
    const props = GROUP_PROPS.filter((key) => def[key] !== before[key]);
    if (props.length && def.groupId && !series && !def.recur) {
      for (const other of this.#store.defs) {
        if (other === def || other.groupId !== def.groupId || other.recur) continue;
        if (!undo.some(([target]) => target === other)) undo.push([other, { ...other }]);
        for (const key of props) (other as any)[key] = def[key];
      }
    }
    this.#render();
    const arg = {
      event: this.#api(def),
      relatedEvents: undo.slice(1).map(([other]) => this.#api(other)),
      oldEvent: this.#api(before),
      revert: () =>
        this.#revert(() => {
          for (const [target, saved] of undo) Object.assign(target, saved);
          this.#store.touched = true;
          if (series && !overridden) series.recur!.overrides.delete(recurrenceId!);
        }),
    };
    done?.(arg);
    this.#emit('eventChange', arg);
  }

  /** Removes events together, with one `eventRemove`. Returns what puts them back. */
  #removeEvents(defs: EventDef[]): () => void {
    const [event, ...relatedEvents] = defs.map((def) => this.#api(def));
    const undo = defs.map((def) => {
      const { series, recurrenceId: key } = def;
      // Removing one occurrence excludes its date from the series.
      const override = series?.recur!.overrides.get(key!);
      if (series) {
        series.recur!.exdate.add(key!);
        series.recur!.overrides.delete(key!);
        this.#store.touched = true;
      } else this.#store.remove(def);
      return () => {
        this.#store.touched = true;
        if (series) {
          series.recur!.exdate.delete(key!);
          if (override) series.recur!.overrides.set(key!, override);
        } else if (!this.#store.defs.includes(def)) this.#store.defs.push(def);
      };
    });
    // Links go with the last event of an id. Reloading a source keeps them.
    const gone = new Set(defs.filter((d) => !d.series && !this.#store.defs.some((o) => o.id === d.id)).map((d) => d.id));
    const unlinked = this.#graph.list.filter((d) => gone.has(d.fromId) || gone.has(d.toId));
    for (const { id } of unlinked) this.#graph.remove(id);
    this.#render();
    for (const dependency of unlinked) {
      this.#emit('dependencyRemove', { dependency: { ...dependency }, revert: () => this.#revert(() => this.#graph.add(dependency)) });
    }
    const revert = () =>
      this.#revert(() => {
        for (const restore of undo) restore();
        for (const dependency of unlinked) this.#graph.add(dependency);
      });
    this.#emit('eventRemove', { event, relatedEvents, revert });
    return revert;
  }

  #buttonSpec(name: string, strings: Strings): ButtonSpec | null {
    const own = this.#options.buttons?.[name];
    const text = own?.text ?? this.#options.buttonText?.[name];
    const given = this.#options.customButtons?.[name];
    const display = (own?.display ?? this.#options.buttonDisplay ?? 'auto').replace(/^(icon-text|text-icon)$/, 'iconAndText');
    const info = { name, text: text ?? name, isPrimary: !!own?.isPrimary, isSelected: name === this.#type, isDisabled: false, isIconOnly: display === 'icon', buttonGroup: null };
    let content: (() => Content) | undefined = given?.icon ?? this.#options.buttonIcons?.[name];
    if (own?.iconContent !== undefined) {
      const icon = own.iconContent;
      content = () => (typeof icon === 'function' ? icon(info) : icon);
    } else if (own?.iconClass) content = () => el('span', { class: own.iconClass });
    const shared = this.#options.buttonIconContent;
    // One hook for all icons; like in `auto` display of other calendars, it needs `buttonDisplay`.
    if (!content && shared && display !== 'auto' && display !== 'text') content = () => shared(info);
    const after = (own?.display ?? this.#options.buttonDisplay) === 'text-icon';
    const extra = (spec: ButtonSpec): ButtonSpec => ({
      ...spec,
      name,
      after,
      label: own?.hint?.replace('$0', spec.words) ?? spec.label,
      isPrimary: !!own?.isPrimary,
      own,
    });
    /** With an icon of the host's, `buttonDisplay` says what else the button shows. */
    const dressed = (spec: ButtonSpec): ButtonSpec => {
      if (!content || display === 'text') return extra(spec);
      return extra({ ...spec, content, icon: false, text: display === 'iconAndText' ? spec.text : '' });
    };
    // These characters are mirrored by the browser in right to left text.
    const nav: Record<string, [string, string]> = {
      prev: ['\u2039', strings.prev],
      next: ['\u203a', strings.next],
      prevYear: ['\u00ab', strings.prevYear],
      nextYear: ['\u00bb', strings.nextYear],
    };
    const builtIn = name in nav || name === 'today' || name in VIEWS || name in (this.#options.views ?? {});
    if (given || (own && !builtIn)) {
      const words = text ?? given?.text ?? name;
      const click = own?.click ?? given?.click;
      return dressed({ text: words, words, label: given?.hint ?? words, click: (e, node) => click?.(e, node) });
    }
    const act = (fallback: () => void) => (e: MouseEvent, node: HTMLElement) => (own?.click ? own.click(e, node) : fallback());
    if (name in nav) {
      const [glyph, label] = nav[name];
      const words = text ?? label.replace('$0', this.#unit());
      const chevron = text === undefined && (name === 'prev' || name === 'next');
      // `$0` is filled in with the unit of the view, which changes with it.
      const spec: ButtonSpec = { text: text ?? glyph, words, label: label.replace('$0', this.#unit()), click: act(() => this[name as 'prev']()) };
      if (content) return dressed({ ...spec, text: text ?? (display === 'iconAndText' ? spec.label : glyph) });
      if (chevron && display === 'text') return extra({ ...spec, text: spec.label });
      if (chevron && display === 'iconAndText') return extra({ ...spec, text: spec.label, icon: true, labelled: true });
      return extra({ ...spec, icon: chevron });
    }
    if (name === 'today') {
      const words = text ?? strings.today;
      const label = this.#options.todayHint?.replace('$0', this.#unit()) ?? words;
      return dressed({ text: words, words, label, click: act(() => this.today()) });
    }
    let config: ViewConfig;
    try {
      config = this.#resolveView(name).config;
    } catch {
      console.warn(`Kairos: unknown toolbar item "${name}"`);
      return null;
    }
    const { years, months, days } = config.duration;
    const unit = years ? 'year' : months ? 'month' : days === 7 ? 'week' : 'day';
    const plain = !config.family.custom && !config.dayCount && (years || months || days === 1 || days === 7);
    const unitText = this.#options.buttonText?.[unit] ?? strings[unit];
    const label =
      this.#options.views?.[name]?.buttonText ??
      text ??
      // The default toolbar has a single list, so it needs no period in its name.
      (name === 'listWeek' && !this.#options.headerToolbar
        ? strings.listView
        : plain
          ? config.family.list
            ? strings.list.replace('{unit}', unitText)
            : unitText
          : name);
    return dressed({
      text: label,
      words: label,
      label: this.#options.viewHint?.replace('$0', label) ?? label,
      click: act(() => this.changeView(name)),
    });
  }

  #unit(): string {
    const { config, options } = this.#resolveView(this.#type);
    const unit = unitOf(config.duration);
    return options.buttonText?.[unit] ?? this.#strings(options)[unit].toLocaleLowerCase(options.locale ?? 'en');
  }

  #buildToolbars(strings: Strings): void {
    for (const toolbar of this.#toolbars) {
      unmount(toolbar.el);
      toolbar.el.remove();
    }
    const { headerToolbar = DEFAULT_TOOLBAR, footerToolbar = false } = this.#options;
    const button = (name: string) => this.#buttonSpec(name, strings);
    const { headingLevel, toolbarElementContent } = this.#options;
    const toolbarElements = Object.fromEntries(
      Object.entries(this.#options.toolbarElements ?? {}).map(([name, make]) => [
        name,
        typeof make === 'function'
          ? make
          : () => {
              const node = el('div', { class: 'kairos-toolbar-element' });
              setContent(node, toolbarElementContent?.({ name }), () => '');
              return node;
            },
      ]),
    );
    this.#toolbars = [];
    if (headerToolbar) {
      const header = buildToolbar(headerToolbar, 'header', button, headingLevel, toolbarElements);
      this.#viewEl!.before(header.el);
      this.#toolbars.push(header);
    }
    if (footerToolbar) {
      const footer = buildToolbar(footerToolbar, 'footer', button, headingLevel, toolbarElements);
      this.#viewEl!.after(footer.el);
      this.#toolbars.push(footer);
    }
    this.#toolbarDirty = false;
    this.#toolbarNew = [...this.#toolbars];
  }

  #disabled(state: State): Record<string, boolean> {
    const now = this.#now();
    const { current } = state.range;
    const valid = this.#validRange();
    return {
      prev: !this.#canPage(state, -1),
      next: !this.#canPage(state, 1),
      today: (now >= current.start && now < current.end) || now < valid.start || now >= valid.end,
    };
  }

  #updateToolbars(state: State, title: string): void {
    const disabled = this.#disabled(state);
    for (const toolbar of this.#toolbars) {
      for (const node of toolbar.titles) if (node.textContent !== title) node.textContent = title;
      for (const [name, nodes] of toolbar.buttons) {
        const hint = name === 'prev' ? this.#options.prevHint : name === 'next' ? this.#options.nextHint : undefined;
        for (const node of nodes) {
          if (hint?.includes('$0')) node.setAttribute('aria-label', hint.replace('$0', this.#unit()));
          if (name in disabled) node.disabled = disabled[name];
          if (name in (this.#options.views ?? {}) || name in VIEWS) {
            node.setAttribute('aria-pressed', String(name === this.#type));
          }
        }
      }
      // Button classes may follow the state, so they are set again.
      dressToolbar(toolbar, this.#options);
    }
    // Did-mount hooks run once the buttons have their state.
    for (const toolbar of this.#toolbarNew.splice(0)) {
      mountToolbar(toolbar, this.#options);
      const position = toolbar.el.classList.contains('kairos-toolbar-header') ? 'header' : 'footer';
      this.#options.toolbarDidMount?.({ el: toolbar.el, position });
    }
  }

  #unmountView(): void {
    if (this.#mountedView) this.#emit('viewWillUnmount', { view: this.#mountedView, el: this.#viewEl });
    this.#surface?.destroy();
    if (this.#viewEl) unmount(this.#viewEl, false);
    this.#surface = null;
    this.#mountedView = null;
  }

  /** Redraws now, or after `rerenderDelay` once something is on screen. */
  #render(): void {
    const delay = this.#options.rerenderDelay;
    if (delay == null || !this.#mounted || !this.#mountedView || this.#rendering) return this.#flush();
    if (this.#batching) return;
    this.#timer ??= setTimeout(() => this.#flush(), delay);
  }

  #flush(): void {
    if (!this.#mounted || this.#batching) return;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    // Changes made by hooks while rendering are picked up by another pass.
    if (this.#rendering) {
      this.#dirty = true;
      return;
    }
    this.#rendering = true;
    let state: State;
    let view: ViewApi;
    let viewChanged: boolean;
    try {
      let passes = 0;
      do {
        this.#dirty = false;
        this.#constrainDate();
        state = this.#state();
        view = this.#viewApi(state);
        viewChanged = this.#mountedView?.type !== this.#type;
        // Every rendered node is replaced; focus follows what it stood for.
        keepFocus(this.#el, () => this.#draw(state, view, viewChanged));
      } while (this.#dirty && ++passes < 10);
    } finally {
      this.#rendering = false;
    }

    const { active } = state.range;
    const key = `${this.#type} ${active.start.toISOString()} ${active.end.toISOString()} ${this.#zone()}`;
    if (viewChanged) this.#emit('viewDidMount', { view, el: this.#viewEl });
    if (key !== this.#datesKey) {
      if (this.#datesKey) {
        this.#interaction.unselect();
        this.#dialog?.close();
      }
      this.#datesKey = key;
      const zone = this.#zone();
      this.#emit('datesSet', {
        start: view.activeStart,
        end: view.activeEnd,
        startStr: toISO(active.start, zone, false),
        endStr: toISO(active.end, zone, false),
        timeZone: zone,
        view,
      });
    }
    this.#checkDialog();
    if (this.#store.touched) {
      this.#store.touched = false;
      this.#emit('eventsSet', this.getEvents());
    }
    if (this.#resources.touched) {
      this.#resources.touched = false;
      this.#emit('resourcesSet', this.getResources());
    }
    this.#options.controller?.notify();
  }

  #onScheme = (): void => {
    this.#render();
  };

  /** `colorScheme`, `borderless` and `className`, on the calendar element. */
  #dress(options: Options): void {
    const target = this.#el;
    const { colorScheme } = options;
    let theme = colorScheme === 'auto' ? undefined : colorScheme;
    if (colorScheme === 'auto' && typeof matchMedia === 'function') {
      if (!this.#scheme) {
        this.#scheme = matchMedia('(prefers-color-scheme: dark)');
        this.#scheme.addEventListener('change', this.#onScheme);
      }
      theme = this.#scheme.matches ? 'dark' : 'light';
    }
    if (theme) target.setAttribute('data-kairos-theme', theme);
    else if (this.#saved!.theme === null) target.removeAttribute('data-kairos-theme');
    target.classList.remove(...this.#looks);
    this.#looks = [...toClassNames(options.className), ...toClassNames(options.scopeClass), ...(options.borderless ? ['kairos-borderless'] : [])].filter(
      (name) => !target.classList.contains(name),
    );
    target.classList.add(...this.#looks);
  }

  /** A second scrollbar that stays at the bottom of the window while the view is taller than it. */
  #stickyScrollbar(container: HTMLElement, wanted: boolean): void {
    this.#footerScroll?.();
    const wide = wanted ? [container, ...container.querySelectorAll<HTMLElement>(':scope > [role="grid"]')].find((n) => n.scrollWidth > n.clientWidth + 1) : null;
    if (!wide) return;
    const inner = el('div');
    inner.style.width = `${wide.scrollWidth}px`;
    const bar = el('div', { class: 'kairos-footer-scroll', 'aria-hidden': 'true', tabindex: -1 }, inner);
    container.after(bar);
    const follow = () => (bar.scrollLeft = wide.scrollLeft);
    const lead = () => (wide.scrollLeft = bar.scrollLeft);
    follow();
    wide.addEventListener('scroll', follow);
    bar.addEventListener('scroll', lead);
    this.#footerScroll = () => {
      wide.removeEventListener('scroll', follow);
      bar.remove();
      this.#footerScroll = null;
    };
  }

  #draw(state: State, view: ViewApi, viewChanged: boolean): void {
    const { config, options, settings, range } = state;
    const target = this.#el;
    const container = this.#viewEl!;
    const locale = options.locale ?? 'en';
    const strings = this.#strings(options);
    // Right to left languages say so themselves.
    const set = options.direction ?? strings.direction;
    if (set) target.dir = set;
    else if (this.#saved!.dir === null) target.removeAttribute('dir');
    // A direction inherited from the page counts too.
    const direction = set ?? (getComputedStyle(target).direction === 'rtl' ? 'rtl' : 'ltr');
    this.#dress(options);
    if (this.#printing) Object.assign(options, { dayMaxEvents: false, dayMaxEventRows: false, eventMaxStack: undefined, height: 'auto', contentHeight: 'auto' });
    target.classList.toggle('kairos-printing', this.#printing);

    // A gesture points into the DOM that is about to be replaced.
    this.#interaction.cancel();
    this.#store.fetch(range.active);
    // In every view: resources set colors and rules of their events.
    this.#resources.fetch(range.active);

    if (viewChanged) this.#unmountView();
    else this.#surface?.destroy();
    this.#surface = null;
    unmount(container, false);
    this.#mountedView = view;
    this.#viewOptions = options;
    const scrollTop = viewChanged || this.#printing ? 0 : container.scrollTop;
    const scrollLeft = viewChanged || this.#printing ? 0 : container.scrollLeft;

    const size = (value?: number | string) => (typeof value === 'number' ? `${value}px` : (value ?? ''));
    target.style.height =
      options.height === undefined ? this.#saved!.height : options.height === 'auto' ? '' : size(options.height);
    container.style.height = options.contentHeight === 'auto' ? '' : size(options.contentHeight);
    const fluid = options.height === undefined && options.contentHeight === undefined;
    const ownScroll = !!config.family.scrolls;
    const ratio = options.aspectRatio ?? ((config.family.monthRatio && config.duration.months === 1) || ownScroll ? 1.35 : undefined);
    // The default ratio is a variable, so that CSS can make phones taller.
    container.style.aspectRatio = fluid && ratio ? (options.aspectRatio ? String(ratio) : `var(--kairos-ratio, ${ratio})`) : '';
    const bounded = [options.height, options.contentHeight].some((h) => h !== undefined && h !== 'auto');
    const sizing = ownScroll ? (bounded || (fluid && ratio) ? ' kairos-view-fill' : '') : bounded ? ' kairos-view-scroll' : '';
    const resourced = config.family.resources ? ' kairos-view-resources' : '';
    container.className = `kairos-view kairos-view-${this.#type}${sizing}${resourced}`;

    // Views and gestures see the effective direction.
    options.direction = direction;
    container.style.zoom = '';

    if (this.#toolbarDirty) this.#buildToolbars(strings);
    this.#updateToolbars(state, view.title);

    const durations = this.#durations();
    const occurrences = this.#store.occurrences(range.active, durations.timed, durations.allDay);
    const order = options.eventOrder;
    const compare = chain(
      [order ?? 'start,-duration,allDay,title']
        .flat()
        .map((by) => (typeof by === 'function' ? (a: { def: EventDef }, b: { def: EventDef }) => by(this.#api(a.def), this.#api(b.def)) : orderBy(by))),
    );
    const display = (def: EventDef) => def.display ?? def.source?.display ?? options.eventDisplay;

    container.replaceChildren();
    const auto = options.height === 'auto' || options.contentHeight === 'auto';
    const stick = options.tableHeaderSticky ?? 'auto';
    const stickyHead = !this.#printing && (stick === 'auto' ? auto : stick);
    container.classList.toggle('kairos-static-head', stick === false);
    if (options.dayMinWidth && !ownScroll) container.classList.add('kairos-view-wide');
    const formatting = this.#formatting(options, strings);
    const layout = options.eventPrintLayout ?? 'auto';
    // Firefox breaks absolutely positioned events across pages.
    const stack = this.#printing && config.family.timeGrid && (layout === 'stack' || (layout === 'auto' && /firefox/i.test(navigator.userAgent)));
    this.#surface = (stack ? VIEWS.list.family : config.family).render({
      root: target,
      container,
      options,
      config,
      range,
      view,
      locale,
      strings,
      fmt: (format, date, end) => formatWith(format, formatting, date, end),
      weekText: (days) => {
        const format = options.weekNumberFormat;
        if (typeof format === 'function') return formatWith(format, formatting, days[0]);
        return weekText(formatting.weekOf(days), format?.week ?? 'narrow', formatting);
      },
      nextDay: timeOfDay(options.nextDayThreshold ?? 0),
      stickyHead,
      hidden: settings.hidden,
      today: startOfDay(this.#now()),
      validRange: this.#validRange(),
      occurrences,
      inverse: this.#store.defs.filter(
        (def) => display(def) === 'inverse-background' && effectiveEnd(def, durations.timed, durations.allDay) > def.start,
      ),
      compare,
      api: (def) => this.#api(def),
      emit: (name, arg) => this.#emit(name, arg),
      openDialog: (def, el, jsEvent) => this.#clickDialog(def, el, jsEvent),
      toInstant: (date) => toInstant(date, this.#zone()),
      now: () => this.#now(),
      print: this.#printing,
      drawn: () => {
        this.#interaction.rove();
        paint(container, options, view);
      },
      // A print render must not overwrite the scroll position of the screen.
      memory: this.#printing ? {} : this.#memory,
      resources: this.#resources.list,
      resourceApi: (resource) => this.#resourceApi(resource),
      resourceById: (id) => (id === undefined ? undefined : this.#resourceIndex().get(id)),
      colors: (def, resourceId) => this.#colors(def, resourceId),
      weekOf: formatting.weekOf,
      rerender: () => this.#render(),
      navigate: (type, date, jsEvent) => {
        const instant = toInstant(date, this.#zone());
        if (type !== 'day' && type !== 'week') return this.changeView(type, instant);
        const target = type === 'day' ? options.navLinkDayClick : options.navLinkWeekClick;
        if (typeof target === 'function') return target(instant, jsEvent);
        const grid = config.family.resources ? 'resourceTimeGrid' : 'timeGrid';
        this.changeView(target ?? grid + (type === 'day' ? 'Day' : 'Week'), instant);
      },
      dependencies: this.#graph.list,
      removeDependency: (id) => void this.removeDependency(id),
      defs: this.#store.defs,
      durations,
      expanded: (key) => (this.#options.resourcesInitiallyExpanded ?? true) !== this.#toggled.has(key),
      toggle: (key) => {
        if (!this.#toggled.delete(key)) this.#toggled.add(key);
        this.#render();
      },
    });
    // Highlights come and go with the pointer.
    const surface = this.#surface;
    const mark = surface.mark;
    surface.mark = (...args) => {
      const remove = mark.apply(surface, args);
      paint(container, options, view);
      return remove;
    };
    paint(container, options, view);
    container.scrollTop = scrollTop;
    container.scrollLeft = scrollLeft;
    this.#interaction.refresh();
    this.#stickyScrollbar(container, !this.#printing && auto && (options.footerScrollbarSticky ?? 'auto') !== false);
    if (this.#printing) {
      // What is still wider than the page is scaled down to it.
      const wide = Math.max(container.scrollWidth, ...[...container.children].map((c) => c.scrollWidth));
      if (wide > PAGE_WIDTH) container.style.zoom = String(PAGE_WIDTH / wide);
    }
  }
}
