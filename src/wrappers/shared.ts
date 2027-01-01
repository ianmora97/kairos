// What every framework wrapper shares: options diffing and the nodes that hold framework content.
import Kairos, { type Callbacks, type Content, type Options } from '@ianmora97/kairos';

export const CALLBACKS = Object.keys({
  dateClick: 1, select: 1, unselect: 1, eventDragStart: 1, eventDragStop: 1, eventDrop: 1, eventResizeStart: 1,
  eventResizeStop: 1, eventResize: 1, drop: 1, eventReceive: 1, eventLeave: 1, eventClick: 1, eventMouseEnter: 1, eventMouseLeave: 1,
  eventAdd: 1, eventChange: 1, eventRemove: 1, datesSet: 1, viewDidMount: 1, viewWillUnmount: 1, loading: 1,
  eventsSet: 1, eventSourceFailure: 1, dependencyAdd: 1, dependencyRemove: 1, dependencyReject: 1, dependencyClick: 1,
  moreLinkClick: 1, resourceAdd: 1, resourceChange: 1, resourceRemove: 1, resourcesSet: 1,
} satisfies Record<keyof Callbacks, 1>) as (keyof Callbacks)[];

/** Hooks that draw content, so a wrapper can fill them with framework content. */
export const CONTENT_HOOKS = [
  'eventContent', 'dayCellContent', 'dayHeaderContent', 'slotLabelContent', 'resourceLabelContent',
  'moreLinkContent', 'noEventsContent', 'eventDialogContent', 'resourceColumnHeaderContent', 'resourceDayHeaderContent',
  'resourceLaneTopContent', 'resourceLaneBottomContent', 'resourceGroupHeaderContent', 'resourceGroupLaneContent',
  'resourceExpanderContent', 'slotLaneContent', 'allDayContent', 'nowIndicatorContent', 'popoverCloseContent',
  'slotHeaderContent', 'listDayHeaderContent', 'allDayHeaderContent', 'dayCellTopContent', 'backgroundEventContent',
  'rowEventBeforeContent', 'rowEventAfterContent', 'nowIndicatorLineContent', 'nowIndicatorHeaderContent',
  'weekNumberContent', 'weekNumberHeaderContent', 'inlineWeekNumberContent', 'resourceCellContent',
  'buttonIconContent', 'toolbarElementContent',
] as const;
export type ContentHook = (typeof CONTENT_HOOKS)[number];
export type HookArg<K extends ContentHook> = Parameters<NonNullable<Options[K]>>[0];

// Functions that report without drawing: a new identity must not redraw the calendar. So do all lifecycle hooks.
const REPORTS = new Set<string>(CALLBACKS);
const reports = (name: string) => REPORTS.has(name) || /(DidMount|WillUnmount)$/.test(name);

// The depth limit also stops cycles (extendedProps may hold back references).
const DEPTH = 8;
const plain = (value: unknown): value is Record<string, unknown> =>
  !!value && [Object.prototype, null].includes(Object.getPrototypeOf(value));

/** Copies arrays and plain objects; everything else is kept by reference. */
export function clone<T>(value: T, depth = 0): T {
  if (depth > DEPTH) return value;
  if (Array.isArray(value)) return value.map((v) => clone(v, depth + 1)) as T;
  if (!plain(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clone(v, depth + 1)])) as T;
}

/** Equality of arrays, plain objects and dates; functions and instances by identity. */
export function same(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (depth > DEPTH) return false;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (!(Array.isArray(a) && Array.isArray(b)) && !(plain(a) && plain(b))) return false;
  const [x, y] = [a, b] as Record<string, unknown>[];
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => k in y && same(x[k], y[k], depth + 1));
}

export interface ContentRenderer {
  has(hook: ContentHook): boolean;
  /** Returns nothing to keep the default content. */
  content(hook: ContentHook, arg: any): Content;
}

/** Owns one calendar: creates it, applies changed options without remounting, and destroys it. */
export function createBinding(renderer?: ContentRenderer) {
  let calendar: Kairos | null = null;
  let raw: Record<string, any> = {};
  let applied: Record<string, any> = {};
  const stable: Record<string, (...args: any[]) => unknown> = {};

  function build(options: Options): Record<string, any> {
    raw = options;
    const out: Record<string, any> = { ...options };
    for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
    for (const name of Object.keys(out).filter(reports)) {
      if (typeof out[name] === 'function') out[name] = stable[name] ??= (...args) => raw[name]?.(...args);
    }
    for (const name of CONTENT_HOOKS) {
      if (renderer?.has(name)) out[name] = stable[name] ??= (arg) => renderer.content(name, arg);
    }
    return clone(out);
  }

  return {
    get calendar() {
      return calendar;
    },
    /** The caller adds its listeners, then calls `render()`. */
    mount(element: HTMLElement, options: Options): Kairos {
      applied = build(options);
      // The core gets its own copy, so that it cannot change what is compared later.
      return (calendar = new Kairos(element, clone(applied)));
    },
    update(options: Options): void {
      if (!calendar) return;
      const next = build(options);
      const changed = [...new Set([...Object.keys(applied), ...Object.keys(next)])].filter((k) => !same(applied[k], next[k]));
      applied = next;
      if (!changed.length) return;
      calendar.batch(() => {
        for (const key of changed) calendar!.setOption(key as keyof Options, clone(next[key]));
      });
    },
    destroy(): void {
      calendar?.destroy();
      calendar = null;
    },
  };
}

export interface Slot {
  id: number;
  hook: ContentHook;
  arg: any;
  node: HTMLElement;
}

/**
 * The nodes given to the core for framework content. Not every hook has an unmount
 * counterpart, so a slot ends when its node leaves the calendar element.
 */
export function createSlots(added: (slot: Slot) => void, removed: (slot: Slot) => void) {
  const live = new Set<Slot>();
  let observer: MutationObserver | undefined;
  let ids = 0;
  const end = (slot: Slot) => {
    live.delete(slot);
    removed(slot);
  };
  return {
    live,
    watch(root: HTMLElement): void {
      observer = new MutationObserver(() => {
        for (const slot of live) if (!root.contains(slot.node)) end(slot);
      });
      observer.observe(root, { childList: true, subtree: true });
    },
    add(hook: ContentHook, arg: unknown): HTMLElement {
      const node = document.createElement('span');
      node.className = 'kairos-portal';
      node.style.display = 'contents';
      const slot = { id: ++ids, hook, arg, node };
      live.add(slot);
      added(slot);
      return node;
    },
    dispose(): void {
      observer?.disconnect();
      for (const slot of live) end(slot);
    },
  };
}
