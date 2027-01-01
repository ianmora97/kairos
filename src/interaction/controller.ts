// Turns pointer gestures on any Surface into drag, resize, select, date click and external drop.
import { addDuration, marker, parseDuration, startOfDay, type Duration, type Range } from '../date/date';
import { fromInstant, parseDate, toInstant, toISO } from '../date/zone';
import type { EventApi } from '../events/api';
import { effectiveEnd, nextUid, parseEvent, type EventDef } from '../events/parse';
import type { Occurrence } from '../events/store';
import type { Resource } from '../resources/tree';
import type { ResourceApi } from '../resources/store';
import type { Strings } from '../i18n/locales';
import type { BusinessHoursInput, Constraint, DateInput, Dependency, DependencyInput, DependencyRejectReason, DependencyType, EventInput, Options, ViewApi } from '../types';
import { isViolated } from '../dependencies/graph';
import { linkTargets } from '../dependencies/targets';
import { scopeOf, targetOf } from '../render/dom';
import { eventMeta } from '../views/common';
import type { Hit, Span, Surface } from '../views/surface';
import {
  editability,
  linkedDates,
  moveDates,
  resizeDates,
  selectionSpan,
  spanOf,
  swapResource,
  toDuration,
  type Dates,
} from './actions';
import { isAllowed, timeOfDay, type Rules } from './constraints';
import { ghostOf, track, type GestureOptions } from './gesture';
import { Keyboard } from './keyboard';

export interface InteractionHost {
  root: HTMLElement;
  options(): Options; // with per-view overrides
  surface(): Surface | null;
  view(): ViewApi;
  zone(): string;
  validRange(): Range;
  durations(): { timed: Duration; allDay: Duration };
  api(def: EventDef): EventApi;
  emit(name: string, arg: unknown): void;
  occurrences(range: Range): Occurrence[];
  resource(id: string): { data: Resource; api: ResourceApi } | undefined;
  defs(): EventDef[];
  /** Applies a change, renders, reports it to `done`, then fires eventChange. */
  change(def: EventDef, dates: Dates & { resourceIds?: string[] }, done: (arg: { event: EventApi; oldEvent: EventApi; revert: () => void }) => void): void;
  add(defs: EventDef[], revert?: () => void, external?: boolean): { event: EventApi; relatedEvents: EventApi[]; revert: () => void };
  discard(defs: EventDef[]): void;
  /** Reports and removes events dropped on another calendar. Returns what puts them back. */
  leave(defs: EventDef[], draggedEl: HTMLElement, revert: () => void, cancelled: () => boolean): (() => void) | undefined;
  /** The visible range, as wall-clock markers. */
  range(): Range;
  dependencies(): Dependency[];
  /** Adds a link, or reports why it was rejected. */
  link(input: DependencyInput): DependencyRejectReason | null;
  strings(): Strings;
  locale(): string;
}

/** `create: false` only reports the drop. */
export type ExternalData = EventInput & { create?: boolean };

/** Events dragged out of their calendar: the grabbed one first, then its group. */
interface Leaving {
  defs: EventDef[];
  grabbed: Span;
  zone: string;
}

/** A move or resize in progress, driven by the pointer or the keyboard. */
export interface Edit {
  begin(jsEvent: Event): void;
  /** Previews the change. `dates` is null when it is not allowed there. */
  update(to: Span | null | undefined): { dates: Dates | null; resourceId?: string };
  /** Applies the last allowed preview. False when nothing changed. */
  commit(jsEvent: Event): boolean;
  cancel(jsEvent?: Event): void;
}

/** Rendered calendars, for drags that start outside them. */
export const instances = new Set<Interaction>();

export class Interaction {
  #selection: Span | null = null;
  #unmark: (() => void) | null = null;
  #host: InteractionHost;
  #cancel: (() => void) | null = null;
  #keyboard: Keyboard;

  constructor(host: InteractionHost) {
    this.#host = host;
    this.#keyboard = new Keyboard(host, this);
  }

  attach(): void {
    instances.add(this);
    this.#host.root.addEventListener('pointerdown', this.#down);
    // iOS only lets a later listener cancel scrolling if a non-passive one already exists.
    this.#host.root.addEventListener('touchmove', noop, { passive: false });
    document.addEventListener('pointerdown', this.#outside, true);
    this.#keyboard.attach();
  }

  /** Keeps one cell reachable with Tab after cells were drawn. */
  rove(): void {
    this.#keyboard.rove();
  }

  /** Abandons a gesture that started on this calendar. */
  cancel(): void {
    this.#cancel?.();
    this.#keyboard.cancel();
  }

  scrollers(): HTMLElement[] {
    return this.#host.surface()?.scrollers() ?? [];
  }

  detach(): void {
    this.cancel();
    this.#keyboard.detach();
    instances.delete(this);
    this.#host.root.removeEventListener('pointerdown', this.#down);
    this.#host.root.removeEventListener('touchmove', noop);
    document.removeEventListener('pointerdown', this.#outside, true);
    this.#selection = this.#unmark = null;
  }

  /** Redraws the selection after a render. */
  refresh(): void {
    this.#unmark = null;
    if (this.#selection) this.#draw(this.#selection);
    this.#keyboard.rove();
  }

  /** Highlights a range being selected, if the rules allow it. */
  preview(span: Span): boolean {
    const ok = this.#allowed(span, null, 'select');
    this.#unmark?.();
    this.#unmark = (ok && this.#host.surface()?.mark(span, this.#mirrorOfSelection(span))) || null;
    return ok;
  }

  /** A date click made without a pointer; like a mouse click it also selects. */
  click(span: Span, dayEl: HTMLElement, jsEvent: KeyboardEvent): void {
    const valid = this.#host.validRange();
    if (span.start < valid.start || span.end > valid.end) return;
    this.#dateClick(span, dayEl, jsEvent);
    if (!this.#host.options().selectable) return;
    this.unselect(jsEvent);
    if (this.#allowed(span, null, 'select')) this.select(span, jsEvent);
  }

  #dateClick(from: Span, dayEl: HTMLElement, jsEvent: PointerEvent | KeyboardEvent): void {
    const host = this.#host;
    host.emit('dateClick', {
      date: toInstant(from.start, host.zone()),
      dateStr: toISO(from.start, host.zone(), from.allDay),
      allDay: from.allDay,
      dayEl,
      jsEvent,
      view: host.view(),
      ...this.#resource(from.resourceId),
    });
  }

  select(span: Span, jsEvent?: Event): void {
    this.#selection = span;
    this.#draw(span);
    this.#host.emit('select', { ...this.#range(span), jsEvent, view: this.#host.view() });
  }

  unselect(jsEvent?: Event): void {
    this.#unmark?.();
    this.#unmark = null;
    if (!this.#selection) return;
    this.#selection = null;
    this.#host.emit('unselect', { jsEvent: jsEvent ?? null, view: this.#host.view() });
  }

  #draw(span: Span): void {
    this.#unmark?.();
    this.#unmark = this.#host.surface()?.mark(span, this.#mirrorOfSelection(span)) ?? null;
  }

  #outside = (e: Event): void => {
    const { unselectAuto = true, unselectCancel } = this.#host.options();
    const target = targetOf(e);
    if (unselectAuto && !this.#host.root.contains(target) && !(unselectCancel && target.closest?.(unselectCancel))) this.unselect(e);
  };

  #range(span: Span) {
    const zone = this.#host.zone();
    return {
      start: toInstant(span.start, zone),
      end: toInstant(span.end, zone),
      startStr: toISO(span.start, zone, span.allDay),
      endStr: toISO(span.end, zone, span.allDay),
      allDay: span.allDay,
      ...this.#resource(span.resourceId),
    };
  }

  #resource(id: string | undefined): { resource?: ResourceApi } {
    const found = id === undefined ? undefined : this.#host.resource(id);
    return found ? { resource: found.api } : {};
  }

  #gesture(kind: 'event' | 'select' = 'event'): GestureOptions {
    const options = this.#host.options();
    return {
      delay: options[`${kind}LongPressDelay`] ?? options.longPressDelay ?? 500,
      autoScroll: options.dragScroll ?? true,
      scrollers: () => this.scrollers(),
    };
  }

  #snap(): number {
    const { snapDuration, slotDuration } = this.#host.options();
    return timeOfDay(snapDuration ?? slotDuration ?? '00:30');
  }

  #mirrorOfSelection(span: Span): Occurrence | undefined {
    if (span.allDay || !this.#host.options().selectMirror) return undefined;
    const def = parseEvent({ start: 0 }, { zone: 'UTC' })!;
    return { def: Object.assign(def, { start: span.start, end: span.end, allDay: false }), start: span.start, end: span.end };
  }

  /**
   * `group` lists everything that moves with `moving`, and `ids` the resources it would be on.
   * Overlap and business hours are judged resource by resource.
   */
  #allowed(
    span: Span,
    moving: EventDef | null,
    kind: 'event' | 'select',
    group: (EventDef | null)[] = [moving],
    ids: string[] = moving?.resourceIds ?? (span.resourceId === undefined ? [] : [span.resourceId]),
  ): boolean {
    const options = this.#host.options();
    const select = kind === 'select';
    const overlap = select ? options.selectOverlap : options.eventOverlap;
    const own = (def: EventDef) => def.overlap ?? def.source?.overlap;
    // Resources have rules for events, not for selections.
    const rulesOf = (id: string | undefined) => (select || id === undefined ? undefined : this.#host.resource(id));
    const movingApi = moving && this.#host.api(moving);
    const found = this.#host
      .occurrences(span)
      .filter((o) => !group.includes(o.def) && !['none', 'inverse-background'].includes(this.#host.api(o.def).display))
      .map((o) => ({ start: o.start, end: o.end, groupId: o.def.groupId, data: o.def }));
    const ok = (ids.length ? ids : [undefined]).every((id) => {
      const hours: BusinessHoursInput | undefined =
        (id === undefined ? undefined : this.#host.resource(id)?.data.businessHours) ?? options.businessHours;
      const rule = rulesOf(id)?.data;
      // Events on other resources cannot collide; events without resources apply everywhere.
      const others = id === undefined ? found : found.filter((o) => !o.data.resourceIds.length || o.data.resourceIds.includes(id));
      const candidate = { ...span, resourceId: id };
      const allowed = isAllowed(candidate, {
        validRange: this.#host.validRange(),
        // `overlap: false` on either event forbids the pair, whatever the option says.
        overlap: (other: EventDef) =>
          !(moving && ((moving.overlap ?? rule?.eventOverlap ?? moving.source?.overlap) === false || own(other) === false)) &&
          (rule?.eventOverlap === true ||
            (typeof overlap === 'function'
              ? (overlap as (a: EventApi, b: EventApi | null) => boolean)(this.#host.api(other), movingApi)
              : overlap !== false)),
        others,
      });
      // The calendar's, source's, resource's and event's constraints all have to hold.
      const constraints = select
        ? [options.selectConstraint]
        : [options.eventConstraint, moving!.source?.constraint, rule?.eventConstraint, moving!.constraint];
      return (
        allowed &&
        constraints.every(
          (constraint) =>
            constraint === undefined ||
            isAllowed(candidate, { validRange: this.#host.validRange(), businessHours: hours, constraint: this.#dated(constraint), others }),
        )
      );
    });
    if (!ok) return false;
    if (select) return options.selectAllow?.(this.#range(span)) ?? true;
    const passes = ids.every((id) => {
      const found = rulesOf(id);
      return found?.data.eventAllow?.({ ...this.#range(span), resource: found.api }, movingApi!) ?? true;
    });
    const theirs = [moving?.allow, moving?.source?.allow].every((allow) => allow?.(this.#range(span), movingApi!) ?? true);
    return passes && theirs && (options.eventAllow?.(this.#range(span), movingApi!) ?? true);
  }

  /** A constraint of concrete dates, read in the calendar's zone. */
  #dated(constraint: Constraint): Rules<EventDef>['constraint'] {
    if (typeof constraint !== 'object' || Array.isArray(constraint) || !('start' in constraint || 'end' in constraint)) return constraint as Rules<EventDef>['constraint'];
    const { start, end } = constraint as { start?: DateInput; end?: DateInput };
    const read = (value: DateInput | undefined, fallback: number) => (value == null ? null : parseDate(value, this.#host.zone())?.date) ?? marker(fallback);
    return { from: read(start, -200000), to: read(end, 200000) };
  }

  /** What may be done with an event, as drawn in `node`. */
  can(def: EventDef, node: HTMLElement) {
    const id = node.dataset.kairosResource ?? def.resourceIds[0];
    return editability(def, this.#host.options(), id === undefined ? undefined : this.#host.resource(id)?.data);
  }

  #down = (e: PointerEvent): void => {
    if (e.button !== 0 || e.isPrimary === false) return;
    const target = e.target as Element;
    const node = target.closest<HTMLElement>('.kairos-event');
    const occurrence = node && eventMeta.get(node);
    const handle = target.closest<HTMLElement>('[data-kairos-link]');
    if (occurrence && handle) this.#link(e, handle, occurrence);
    else if (occurrence) {
      const edge = target.closest<HTMLElement>('[data-kairos-resize]')?.dataset.kairosResize as 'start' | 'end' | undefined;
      this.#dragEvent(e, node, occurrence, edge);
    } else if (!target.closest('button, a, .kairos-event, .kairos-popover, .kairos-dialog, .kairos-toolbar, .kairos-dependency')) this.#pickDate(e);
  };

  /** Drags from a bar's handle to another bar. The handle and the half it is dropped on give the link type. */
  #link(down: PointerEvent, handle: HTMLElement, { def }: Occurrence): void {
    const host = this.#host;
    const side = handle.dataset.kairosLink === 'start' ? 'start' : 'finish';
    const NS = 'http://www.w3.org/2000/svg';
    const preview = document.createElementNS(NS, 'svg');
    preview.setAttribute('class', 'kairos-link-preview');
    preview.setAttribute('aria-hidden', 'true');
    const line = preview.appendChild(document.createElementNS(NS, 'line'));
    let input: DependencyInput | null = null;
    let over: Element | null = null;
    // The handle's row may be scrolled out of the DOM; its last position is kept.
    let origin = { x: down.clientX, y: down.clientY };

    const clear = () => {
      preview.remove();
      over?.classList.remove('kairos-link-target');
      over = null;
      host.root.classList.remove('kairos-linking');
    };
    // The handle does not scroll on touch, so no long press is needed.
    this.#cancel = track(down, { ...this.#gesture(), delay: 0 }, {
      start: (e) => {
        this.unselect(e);
        const box = handle.getBoundingClientRect();
        origin = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        host.root.classList.add('kairos-linking');
        host.root.append(preview);
      },
      move: (x, y) => {
        if (handle.isConnected) {
          const box = handle.getBoundingClientRect();
          origin = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        }
        for (const [name, value] of Object.entries({ x1: origin.x, y1: origin.y, x2: x, y2: y })) line.setAttribute(name, String(value));
        over?.classList.remove('kairos-link-target');
        input = null;
        const node = scopeOf(host.root).elementFromPoint(x, y)?.closest('.kairos-bar-event') ?? null;
        const to = node && host.root.contains(node) ? eventMeta.get(node) : undefined;
        over = to ? node : null;
        if (!to) return;
        over!.classList.add('kairos-link-target');
        const box = over!.getBoundingClientRect();
        const first = x < box.left + box.width / 2 !== (host.options().direction === 'rtl');
        input = { fromId: def.id, toId: to.def.id, type: `${side}-to-${first ? 'start' : 'finish'}` as DependencyType };
      },
      end: (_, started) => {
        clear();
        if (started && input) host.link(input);
      },
      cancel: clear,
    });
  }

  /** Whether moving `changes` would violate a link that holds now. Links that are already broken do not block. */
  #breaksLink(changes: { target: EventDef; span: Span }[]): boolean {
    const host = this.#host;
    const links = host.dependencies();
    if (!host.options().dependencyConstraint || !links.length) return false;
    const target = linkTargets(host.occurrences(host.range()), host.defs(), host.durations());
    // Only the occurrence a link is attached to counts.
    const moved = new Map<string, Span>();
    for (const { target: def, span } of changes) {
      const attached = target(def.id)?.def;
      if (attached?.uid === def.uid && attached.recurrenceId === def.recurrenceId) moved.set(def.id, span);
    }
    return links.some(({ fromId, toId, type }) => {
      if (!moved.has(fromId) && !moved.has(toId)) return false;
      const from = target(fromId);
      const to = target(toId);
      if (!from || !to) return false;
      return isViolated(type, moved.get(fromId) ?? from, moved.get(toId) ?? to) && !isViolated(type, from, to);
    });
  }

  #dragEvent(down: PointerEvent, node: HTMLElement, occurrence: Occurrence, edge?: 'start' | 'end'): void {
    const { def } = occurrence;
    const host = this.#host;
    const can = this.can(def, node);
    const resourced = node.dataset.kairosResource;
    if (edge ? !can.duration : !can.start && !(can.resource && resourced !== undefined)) return;
    // A popover item is grabbed over whatever lies beneath the popover.
    let from = host.surface()?.hit(down.clientX, down.clientY);
    if (!from) return;
    // A popover item was grabbed on the popover's day, not on whatever lies beneath it.
    const day = node.dataset.kairosDay;
    if (day) from = { ...from, start: new Date(day), allDay: !('kairosTimed' in node.dataset), resourceId: resourced };
    const edit = this.edit(node, occurrence, edge, from);
    // Only a moved start can go to another calendar.
    const away = !edge && can.start && instances.size > 1 ? this.#away(node, def, from, down) : null;
    const gesture = this.#gesture();
    gesture.distance = host.options().eventDragMinDistance;
    if (away) gesture.scrollers = () => [...instances].flatMap((c) => c.scrollers());
    let refused = false;
    let moved = { x: 0, y: 0 };
    this.#cancel = track(down, gesture, {
      start: (e) => edit.begin(e),
      move: (x, y) => {
        moved = { x: x - down.clientX, y: y - down.clientY };
        away?.clear();
        const hit = host.surface()?.hit(x, y);
        refused = !edit.update(hit).dates;
        if (!hit) away?.move(x, y);
      },
      end: (e, started) => {
        if (!started) return;
        const transfer = away?.take();
        if (transfer) {
          edit.cancel(e);
          transfer(e);
        } else if (!edit.commit(e) && refused && !edge) this.#snapBack(node, moved);
      },
      cancel: () => {
        away?.clear();
        edit.cancel();
      },
    });
  }

  /** What a drag does outside its calendar: a copy follows the pointer until another one takes it. */
  #away(node: HTMLElement, def: EventDef, grabbed: Span, down: PointerEvent) {
    const host = this.#host;
    const group = def.groupId && !def.series ? host.defs().filter((d) => d !== def && d.groupId === def.groupId && !d.recur) : [];
    const leaving: Leaving = { defs: [def, ...group], grabbed, zone: host.zone() };
    const box = node.getBoundingClientRect();
    let ghost: HTMLElement | null = null;
    let unmark: (() => void) | null = null;
    let drop: ReturnType<Interaction['incoming']> = null;

    const clear = () => {
      unmark?.();
      ghost?.remove();
      ghost = unmark = drop = null;
    };
    return {
      clear,
      move: (x: number, y: number) => {
        for (const calendar of instances) {
          if (calendar !== this) drop = calendar.incoming(x, y, leaving, (fn) => (unmark = fn));
          if (unmark) return;
        }
        const own = host.root.getBoundingClientRect();
        if (x >= own.left && x < own.right && y >= own.top && y < own.bottom) return;
        ghost = ghostOf(node, host.root, box);
        ghost.style.left = `${x - (down.clientX - box.left)}px`;
        ghost.style.top = `${y - (down.clientY - box.top)}px`;
      },
      take: () => {
        const apply = drop;
        clear();
        return apply && ((jsEvent: Event) => apply(node, jsEvent, (revert, cancelled) => host.leave(leaving.defs, node, revert, cancelled)));
      },
    };
  }

  /** Previews events of another calendar at a point. Returns how to move them here, if they may be. */
  incoming(x: number, y: number, leaving: Leaving, clear: (fn: () => void) => void) {
    const host = this.#host;
    const surface = host.surface();
    const to = host.options().droppable ? surface?.hit(x, y) : null;
    if (!to) return null;
    // Timed events keep their instant in this calendar's zone.
    const shift = (date: Date, allDay: boolean) => (allDay ? date : fromInstant(toInstant(date, leaving.zone), host.zone()));
    const copies = leaving.defs.map((def) => ({ ...def, start: shift(def.start, def.allDay), end: def.end && shift(def.end, def.allDay) }));
    const grabbed = { ...leaving.grabbed, start: shift(leaving.grabbed.start, leaving.grabbed.allDay) };
    const [main] = copies;
    const next = moveDates(main, grabbed, to, host.options().allDayMaintainDuration);
    const changes = [[main, next] as const, ...linkedDates(main, next, copies, host.durations())];
    const defs: EventDef[] = changes.map(([def, dates]) => ({
      ...def,
      ...dates,
      uid: nextUid(),
      source: undefined,
      series: undefined,
      recurrenceId: undefined,
      resourceIds: to.resourceId === undefined ? def.resourceIds : [to.resourceId],
    }));
    const spans = defs.map((def) => ({ ...spanOf(def, host.durations()), resourceId: to.resourceId }));
    const ok = defs.every((def, i) => this.#allowed(spans[i], def, 'event', defs));
    const removes = defs.map((def, i) => surface!.mark(spans[i], { def, start: spans[i].start, end: spans[i].end }, !ok));
    host.root.classList.add('kairos-dragging');
    host.root.classList.toggle('kairos-not-allowed', !ok);
    clear(() => {
      for (const remove of removes) remove();
      host.root.classList.remove('kairos-dragging', 'kairos-not-allowed');
    });
    if (!ok) return null;
    return (
      draggedEl: HTMLElement,
      jsEvent: Event,
      leave: (revert: () => void, cancelled: () => boolean) => (() => void) | undefined,
    ) => {
      let reverted = false;
      let added = false;
      let restore: (() => void) | undefined;
      // One revert for both calendars, so an event is never lost or doubled.
      const revert = () => {
        if (reverted) return;
        reverted = true;
        if (added) host.discard(defs);
        restore?.();
      };
      restore = leave(revert, () => reverted);
      if (reverted) return;
      added = true;
      const arg = host.add(defs, revert);
      if (reverted) return;
      const view = host.view();
      host.emit('drop', { date: toInstant(to.start, host.zone()), dateStr: toISO(to.start, host.zone(), to.allDay), allDay: to.allDay, draggedEl, jsEvent, view, ...this.#resource(to.resourceId) });
      host.emit('eventReceive', { ...arg, draggedEl, view });
    };
  }

  /** Shows a refused event going back to where it was. */
  #snapBack(node: HTMLElement, { x, y }: { x: number; y: number }): void {
    const duration = this.#host.options().dragRevertDuration ?? 500;
    if (!duration || !node.isConnected || !node.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const ghost = ghostOf(node, this.#host.root, node.getBoundingClientRect());
    const animation = ghost.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration, easing: 'ease-out' });
    animation.onfinish = animation.oncancel = () => ghost.remove();
  }

  /** Moves or resizes an event from the slot it was grabbed on. */
  edit(node: HTMLElement, { def }: Occurrence, edge: 'start' | 'end' | undefined, grabbed: Span): Edit {
    const host = this.#host;
    const can = this.can(def, node);
    const kind = edge ? 'Resize' : 'Drag';
    const arg = (jsEvent?: Event) => ({ event: host.api(def), el: node, jsEvent, view: host.view() });
    const originals = () => [...host.root.querySelectorAll('.kairos-event')].filter((n) => eventMeta.get(n)?.def === def);
    let unmark: (() => void) | undefined;
    let dates: Dates | null = null;
    let resourceIds = def.resourceIds;
    let newResource: string | undefined;
    let started = false;

    const clear = () => {
      unmark?.();
      for (const n of originals()) n.classList.remove('kairos-event-dragging');
      host.root.classList.remove('kairos-dragging', 'kairos-not-allowed');
    };
    const finish = (jsEvent?: Event) => {
      clear();
      if (started) host.emit(`event${kind}Stop`, arg(jsEvent));
      started = false;
    };

    return {
      begin: (e) => {
        started = true;
        this.unselect(e);
        host.root.classList.add('kairos-dragging');
        host.emit(`event${kind}Start`, arg(e));
      },
      update: (to) => {
        unmark?.();
        unmark = undefined;
        for (const n of originals()) n.classList.add('kairos-event-dragging');
        dates = null;
        let next: Dates | null = null;
        let ids = def.resourceIds;
        // The resource under the pointer, when a move leaves the one it was grabbed on.
        const target = !edge && to && grabbed.resourceId !== undefined && to.resourceId !== grabbed.resourceId ? to.resourceId : undefined;
        if (to) {
          if (edge) next = resizeDates(def, edge, grabbed, to, this.#snap(), host.durations());
          // Without start editing only the resource may change.
          else next = can.start ? moveDates(def, grabbed, to, host.options().allDayMaintainDuration) : { start: def.start, end: def.end, allDay: def.allDay };
          if (target !== undefined) {
            if (can.resource) ids = swapResource(def.resourceIds, grabbed.resourceId!, target);
            else next = null;
          }
        }
        if (!next) {
          host.root.classList.add('kairos-not-allowed');
          return { dates: null };
        }
        const linked = linkedDates(def, next, host.defs(), host.durations());
        const moving = [def, ...linked.map(([other]) => other)];
        const onto = edge ? grabbed.resourceId : to!.resourceId;
        const changes = [[def, next] as const, ...linked].map(([event, d], i) => ({
          target: event,
          d,
          ids: i ? event.resourceIds : ids,
          span: { ...spanOf(d, host.durations()), resourceId: i ? undefined : onto } as Span,
        }));
        const ok = changes.every((c) => this.#allowed(c.span, c.target, 'event', moving, c.ids)) && !this.#breaksLink(changes);
        host.root.classList.toggle('kairos-not-allowed', !ok);
        const removes = changes.map(({ target, d, ids: on, span }) => {
          const mirror = { ...target, start: d.start, end: d.end, allDay: d.allDay, resourceIds: on };
          return host.surface()!.mark(span, { def: mirror, start: span.start, end: span.end }, !ok);
        });
        unmark = () => removes.forEach((remove) => remove());
        if (ok) {
          dates = next;
          resourceIds = ids;
          newResource = ids === def.resourceIds ? undefined : target;
        }
        return { dates, resourceId: to!.resourceId };
      },
      commit: (e) => {
        finish(e);
        if (!dates) return false;
        const oldEnd = effectiveEnd(def, host.durations().timed, host.durations().allDay);
        const startDelta = dates.start.getTime() - def.start.getTime();
        const endDelta = (dates.end ?? oldEnd).getTime() - oldEnd.getTime();
        const same = startDelta === 0 && newResource === undefined && dates.allDay === def.allDay && +(dates.end ?? 0) === +(def.end ?? 0);
        if (same) return false;
        const deltas = edge
          ? { startDelta: toDuration(startDelta), endDelta: toDuration(endDelta) }
          : { delta: toDuration(startDelta) };
        const moved =
          newResource === undefined
            ? {}
            : { oldResource: this.#resource(grabbed.resourceId).resource, newResource: this.#resource(newResource).resource };
        host.change(def, { ...dates, resourceIds }, (change) => {
          host.emit(edge ? 'eventResize' : 'eventDrop', { ...change, ...deltas, ...moved, el: node, jsEvent: e, view: host.view() });
        });
        return true;
      },
      cancel: (e) => finish(e),
    };
  }

  #pickDate(down: PointerEvent): void {
    const host = this.#host;
    const from = host.surface()?.hit(down.clientX, down.clientY);
    const valid = host.validRange();
    if (!from || from.start < valid.start || from.end > valid.end) return;
    const selectable = !!host.options().selectable;
    const touch = down.pointerType === 'touch';
    let span: Span | null = null;

    const move = (to: Hit | null | undefined) => {
      if (!to || to.allDay !== from.allDay) return;
      // A selection stays on the resource it started on.
      const next = selectionSpan(from, to);
      const ok = this.#allowed(next, null, 'select');
      host.root.classList.toggle('kairos-not-allowed', !ok);
      span = ok ? next : null;
      this.#unmark?.();
      this.#unmark = (ok && host.surface()?.mark(next, this.#mirrorOfSelection(next))) || null;
    };
    const commit = (jsEvent: Event) => {
      host.root.classList.remove('kairos-not-allowed');
      if (span) this.select(span, jsEvent);
      else {
        this.#unmark?.();
        this.#unmark = null;
      }
    };

    const gesture = this.#gesture('select');
    const minimum = host.options().selectMinDistance ?? 0;
    if (selectable && minimum > 0) gesture.distance = minimum;
    // Without selection a long press does nothing, so touch scrolling is never held back.
    if (!selectable) Object.assign(gesture, { delay: 1e9, autoScroll: false });
    this.#cancel = track(down, gesture, {
      start: (e) => {
        if (selectable) this.unselect(e);
      },
      move: (x, y) => {
        if (selectable) move(host.surface()?.hit(x, y));
      },
      end: (e, started) => {
        if (!started) {
          this.#dateClick(from, from.el, e);
          // A tap is not a selection on touch screens; a click is with a mouse or pen.
          if (!selectable || touch || minimum > 0) return;
          this.unselect(e);
          move(from);
        } else if (!selectable) return;
        commit(e);
      },
      cancel: () => {
        host.root.classList.remove('kairos-not-allowed');
        this.#unmark?.();
        this.#unmark = null;
        if (this.#selection) this.#draw(this.#selection);
      },
    });
  }

  /** Previews an external element at a point. Returns how to drop it there, if it may be. */
  external(x: number, y: number, data: ExternalData | undefined, clear: (fn: () => void) => void, draggedEl: HTMLElement) {
    const host = this.#host;
    const surface = host.surface();
    const { droppable, dropAccept } = host.options();
    const accepted = !dropAccept || (typeof dropAccept === 'function' ? dropAccept(draggedEl) : draggedEl.matches(dropAccept));
    const to = droppable && accepted ? surface?.hit(x, y) : null;
    if (!to) return null;
    // A dropped element becomes one event, never a series.
    const { duration, rrule, exrule, daysOfWeek, startTime, endTime, startRecur, endRecur, create, ...input } = data ?? {};
    const def = parseEvent({ ...input, start: 0 }, { zone: 'UTC' })!;
    // `startTime` gives a time to an element dropped on a whole day.
    const timed = to.allDay && startTime != null && input.allDay !== true;
    const start = timed ? addDuration(startOfDay(to.start), parseDuration(startTime)) : to.start;
    const dates: Dates = {
      start,
      end: duration == null ? null : addDuration(start, parseDuration(duration)),
      allDay: to.allDay && !timed,
    };
    Object.assign(def, dates);
    if (to.resourceId !== undefined) def.resourceIds = [to.resourceId];
    const span = { ...spanOf(dates, host.durations()), resourceId: to.resourceId };
    const ok = this.#allowed(span, def, 'event');
    clear(surface!.mark(span, data ? { def, start: span.start, end: span.end } : undefined, !ok));
    if (!ok) return null;
    return (draggedEl: HTMLElement, jsEvent: Event) => {
      const view = host.view();
      const date = toInstant(to.start, host.zone());
      host.emit('drop', { date, dateStr: toISO(to.start, host.zone(), to.allDay), allDay: to.allDay, draggedEl, jsEvent, view, ...this.#resource(to.resourceId) });
      // Without event data the element is only reported, not turned into an event.
      if (data && create !== false) host.emit('eventReceive', { ...host.add([def], undefined, true), draggedEl, view });
    };
  }
}

function noop(): void {}
