// Column virtualization for resource day and time grids: only the resources in view are rendered.
import { addDays, startOfDay } from '../date/date';
import { uniformWindow, type Window } from '../layout/virtual';
import { keepFocus } from '../render/focus';
import { unmount } from '../render/hooks';
import type { RenderContext } from './registry';
import { rowsOf } from './resource-area';
import type { Span, Surface } from './surface';

/** Fewer columns than this are all rendered. */
const LIMIT = 40;
const OVERSCAN = 300;

/** Rows are padded by the skipped columns, so that the grid keeps its full width. */
export function sizeColumns(grid: HTMLElement, ctx: RenderContext, lead: string, shown: number): void {
  const window = ctx.columns;
  if (!window) return;
  grid.classList.add('kairos-virtual');
  grid.style.setProperty('--kairos-tracks', `${lead} repeat(${shown}, ${window.width}px)`);
  grid.style.setProperty('--kairos-pad', `${window.pad}px`);
  grid.style.setProperty('--kairos-full', lead ? `calc(${lead} + ${window.total}px)` : `${window.total}px`);
}

/** Scrolls sideways until the resource's header starts right after the axis. */
function reveal(container: HTMLElement, id: string, rtl: boolean): void {
  const header = container.querySelector('.kairos-resource-header');
  const cells = [...(header?.querySelectorAll<HTMLElement>('[data-resource-id]') ?? [])];
  const cell = cells.find((c) => c.dataset.resourceId === id);
  if (!cell) return;
  const lead = (header!.querySelector(':scope > :first-child:not([data-resource-id])') as HTMLElement | null)?.offsetWidth ?? 0;
  // Only one of the two scrolls; after it has, the other has nothing left to move.
  for (const node of [container, container.querySelector(':scope > [role="grid"]')]) {
    if (!node) continue;
    const box = node.getBoundingClientRect();
    const at = cell.getBoundingClientRect();
    node.scrollLeft += rtl ? at.right - box.right + lead : at.left - box.left - lead;
  }
}

export function virtualColumns(render: (ctx: RenderContext) => Surface, minWidth: number, axis: boolean) {
  return (ctx: RenderContext): Surface => {
    const { container, options, memory, view, hidden } = ctx;
    const { active } = ctx.range;
    const list: number[] = [];
    for (let d = active.start; d < active.end; d = addDays(d, 1)) if (!hidden.has(d.getUTCDay())) list.push(+d);
    // A day grid shows one week per row; a time grid puts every day side by side.
    const days = axis ? list.length : Math.min(list.length, 7 - hidden.size);
    const ids = rowsOf(ctx, false).flatMap((r) => (r.resource ? [r.resource.id] : []));
    const total = ids.length * days;
    // Paper has no scrolling.
    if (ctx.print || total <= LIMIT) {
      const surface = render(ctx);
      return { ...surface, scrollToResource: (id) => reveal(container, id, options.direction === 'rtl') };
    }

    const lead = axis ? 52 : options.weekNumbers ? 40 : 0;
    const width = Math.max(options.dayMinWidth ?? minWidth, (container.clientWidth - lead) / total);
    // What is virtualized: whole resources, or, with dates above them, single columns.
    const above = !!options.datesAboveResources && days > 1;
    const count = above ? total : ids.length;
    const block = above ? width : width * days;
    const viewport = () => container.clientWidth || globalThis.innerWidth;
    const inner = () => container.querySelector<HTMLElement>(':scope > [role="grid"]');
    // Only one of the two actually scrolls sideways. Negative right to left.
    const left = () => Math.max(Math.abs(container.scrollLeft), Math.abs(inner()?.scrollLeft ?? 0));
    const key = `${view.type} ${active.start.toISOString()}`;
    const marks = new Set<{ args: Parameters<Surface['mark']>; remove: () => void }>();
    let shown: Window = uniformWindow(count, block, memory.key === key ? Math.abs(memory.left ?? 0) : 0, viewport(), OVERSCAN);
    let surface: Surface;
    const paint = () => {
      surface = render({ ...ctx, columns: { first: shown[0], last: shown[1], pad: shown[0] * block, width, total: total * width } });
      for (const mark of marks) mark.remove = surface.mark(...mark.args);
    };
    paint();

    const update = () => {
      const need = uniformWindow(count, block, left(), viewport(), 0);
      if (need[0] >= shown[0] && need[1] <= shown[1]) return;
      shown = uniformWindow(count, block, left(), viewport(), OVERSCAN);
      keepFocus(container, () => {
        const saved = [container, inner()!].map((n) => [n.scrollLeft, n.scrollTop]);
        surface.destroy();
        unmount(container, false);
        container.replaceChildren();
        paint();
        [container, inner()!].forEach((n, i) => ([n.scrollLeft, n.scrollTop] = saved[i]));
        ctx.drawn();
      });
    };
    container.addEventListener('scroll', update, true);

    const show = (id: string, date?: Date) => {
      let index = ids.indexOf(id);
      if (above && index >= 0 && date) index += (Math.max(0, list.indexOf(+startOfDay(date))) % days) * ids.length;
      if (index < 0 || (index >= shown[0] && index < shown[1])) return;
      const rtl = options.direction === 'rtl';
      for (const node of [container, inner()!]) node.scrollLeft = (rtl ? -1 : 1) * index * block;
      update();
    };

    return {
      scrollToResource(id) {
        show(id);
        reveal(container, id, options.direction === 'rtl');
      },
      hit(x, y) {
        update();
        return surface.hit(x, y);
      },
      mark(...args) {
        const mark = { args, remove: surface.mark(...args) };
        marks.add(mark);
        return () => {
          marks.delete(mark);
          mark.remove();
        };
      },
      grid: {
        at: (cell) => surface.grid!.at(cell),
        step: (from, dx, dy) => surface.grid!.step(from, dx, dy),
        // Time grids have no rows of weeks, so stepping reaches their ends.
        edge: axis ? undefined : (from, dx) => surface.grid!.edge!(from, dx),
        cursor: (...args) => surface.grid!.cursor(...args),
        slots: (span: Span) => !!surface.grid!.slots?.(span),
        cell(span) {
          show(span.resourceId!, span.start);
          return surface.grid!.cell(span);
        },
      },
      scrollers: () => surface.scrollers(),
      scrollToTime: (time) => surface.scrollToTime?.(time),
      destroy() {
        container.removeEventListener('scroll', update, true);
        surface.destroy();
      },
    };
  };
}
