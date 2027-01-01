// One mechanism for the per-element hooks: `<part>Class(Names)`, `<part>InnerClass`, `<part>DidMount`
// and `<part>WillUnmount`. Parts without an argument of their own are listed in `STATIC`.
import { toClassNames } from '../events/parse';
import type { ViewApi } from '../types';
import { el } from './dom';

type Options = object;

const get = (options: Options, name: string) => (options as Record<string, any>)[name];

/** The classes the parts ask for; `suffix` names a piece of the element ("Inner", "Title"). */
export function classes(options: Options, parts: string[], suffix: string, arg: unknown): string[] {
  return parts.flatMap((part) =>
    ['Class', 'ClassNames'].flatMap((end) => {
      const value = get(options, part + suffix + end);
      return toClassNames(typeof value === 'function' ? value(arg) : value);
    }),
  );
}

export function addClasses(node: Element | null | undefined, names: string[]): void {
  if (names.length) node?.classList.add(...names);
}

/** An inner element, made only when a hook asks for one, so that the default markup stays. */
export function innerOf(node: Element): Element {
  let inner = node.querySelector(':scope > .kairos-inner');
  if (inner) return inner;
  inner = el('span', { class: 'kairos-inner' });
  inner.append(...[...node.childNodes].filter((c) => !(c instanceof Element && c.matches('[data-kairos-resize], [data-kairos-link]'))));
  node.prepend(inner);
  return inner;
}

const mounted = new WeakMap<Element, (() => void)[]>();
let waiting = 0;

/** Runs the parts' class and did-mount hooks on a filled element. `inner: false` means it has none. */
export function hook(options: Options, parts: string[], node: Element, arg: object, inner?: Element | false, mount = true): void {
  addClasses(node, classes(options, parts, '', arg));
  const within = inner === false ? [] : classes(options, parts, 'Inner', arg);
  if (within.length) addClasses(inner || innerOf(node), within);
  if (!mount) return;
  const full = { ...arg, el: node };
  for (const part of parts) {
    get(options, `${part}DidMount`)?.(full);
    const leave = get(options, `${part}WillUnmount`);
    if (!leave) continue;
    const list = mounted.get(node);
    if (list) list.push(() => leave(full));
    else mounted.set(node, [() => leave(full)]);
    waiting++;
  }
}

/** Runs the will-unmount hooks of `root` (unless `self` is false) and of everything inside it. */
export function unmount(root: Element, self = true): void {
  if (!waiting) return;
  for (const node of [...(self ? [root] : []), ...root.querySelectorAll('*')]) {
    const list = mounted.get(node);
    if (!list) continue;
    mounted.delete(node);
    waiting -= list.length;
    for (const leave of list) leave();
  }
}

/** Parts that only take classes: hook name to the elements that are that part. */
const STATIC: Record<string, string> = {
  view: '',
  table: '.kairos-daygrid, .kairos-timegrid, .kairos-timeline, .kairos-list',
  tableHeader: '.kairos-daygrid-head, .kairos-timegrid-head, .kairos-tl-head, .kairos-daygrid > .kairos-day-header',
  tableBody: '.kairos-week:not(.kairos-allday), .kairos-timegrid-body, .kairos-tl-body',
  dayHeaderRow: '.kairos-day-header',
  dayHeaderDivider: '.kairos-day-header',
  dayRow: '.kairos-week:not(.kairos-allday)',
  allDayDivider: '.kairos-allday',
  slotHeaderRow: '.kairos-tl-major, .kairos-tl-minor',
  slotHeaderDivider: '.kairos-slot > .kairos-axis, .kairos-tl-corner',
  listDays: '.kairos-list',
  listDay: '.kairos-list-day',
  listDayBody: '.kairos-list-events',
  highlight: '.kairos-highlight',
  nonBusinessHours: '.kairos-non-business',
  resourceRow: '.kairos-tl-row',
  resourceHeaderRow: '.kairos-tl-corner',
  resourceIndent: '.kairos-expander-gap',
  resourceColumnResizer: '.kairos-tl-col-resizer',
  resourceColumnDivider: '.kairos-tl-resizer, .kairos-tl-area',
};

/** Safe to repeat: views call it again after drawing more rows or columns. */
export function paint(container: Element, options: Options, view: ViewApi): void {
  for (const [part, selector] of Object.entries(STATIC)) {
    const names = classes(options, [part], '', { view });
    if (!names.length) continue;
    for (const node of selector ? container.querySelectorAll(selector) : [container]) addClasses(node, names);
  }
}
