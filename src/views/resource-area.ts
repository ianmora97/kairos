// Resource rows and their labels: what resource views share.
import { resourceRows, fieldOf, type Resource, type ResourceRow } from '../resources/tree';
import { el, setContent } from '../render/dom';
import { hook } from '../render/hooks';
import type { Content, ResourceColumn, ResourceParts } from '../types';
import type { RenderContext } from './registry';

/** The `…ClassNames` and `…DidMount` hooks of one resource part. */
export function decorate<K extends keyof ResourceParts>(ctx: RenderContext, part: K, node: HTMLElement, arg: ResourceParts[K]): void {
  hook(ctx.options, [part], node, { ...arg, view: ctx.view });
}

/** Rows in display order. Column views (`collapsible` false) list every resource, without groups. */
export function rowsOf(ctx: RenderContext, collapsible: boolean): ResourceRow[] {
  const { options } = ctx;
  let only: Set<string> | undefined;
  if (options.filterResourcesWithEvents) only = new Set(ctx.occurrences.flatMap((o) => o.def.resourceIds));
  const mergeBy = resourceColumns(ctx).flatMap((c) => (c.group ? [c.field] : []));
  return resourceRows(ctx.resources, {
    order: options.resourceOrder,
    only,
    ...(collapsible ? { groupField: options.resourceGroupField, mergeBy, expanded: ctx.expanded } : {}),
  });
}

/** Group columns first; `index` is the position as written. There is always a column of the rows' own. */
export function resourceColumns(ctx: RenderContext): (ResourceColumn & { index: number; flex?: string })[] {
  const given = ctx.options.resourceAreaColumns;
  const columns = (given?.length ? given : [{ field: 'title' } as ResourceColumn]).map((c, index) => ({ ...c, index }));
  const own = columns.filter((c) => !c.group);
  const sorted = [...columns.filter((c) => c.group), ...(own.length ? own : [{ field: 'title', index: columns.length }])];
  // Dragged widths are shares, so that they follow the width of the area.
  const dragged = ctx.memory.columns?.length === sorted.length ? ctx.memory.columns : undefined;
  return sorted.map((c: ResourceColumn & { index: number }, i) => ({ ...c, flex: dragged ? `${dragged[i]} 1 ${dragged[i]}px` : c.width ? `0 0 ${c.width}` : '' }));
}

export function resourceLabel(
  ctx: RenderContext,
  resource: Resource,
  field = 'title',
  text = String(fieldOf(resource, field) ?? ''),
  own?: (arg: any) => Content, // content that wins over `resourceLabelContent`
): HTMLElement {
  const label = el('span', { class: 'kairos-resource-title' });
  const arg = { resource: ctx.resourceApi(resource), field, text, view: ctx.view };
  setContent(label, own?.(arg) ?? ctx.options.resourceLabelContent?.(arg), () => text);
  hook(ctx.options, ['resourceLabel'], label, arg);
  return label;
}

/** Whether two rows share the merged cell of the group column `k`. */
const merged = (a: ResourceRow | undefined | null, b: ResourceRow, k: number) =>
  !!a?.resource && !!b.resource && b.groups.slice(0, k + 1).every((value, i) => a.groups[i] === value);

/** The frozen cells at the start of a resource timeline row; `above` and `below` are its neighbours. */
export function resourceCells(
  ctx: RenderContext,
  row: ResourceRow,
  columns: (ResourceColumn & { flex?: string })[],
  above?: ResourceRow | null,
  below?: ResourceRow | null,
): HTMLElement {
  const { options, view } = ctx;
  const area = el('div', { class: 'kairos-tl-area', role: 'presentation' });
  const expander = (key: string, name: string) => {
    const button = el('button', {
      type: 'button',
      class: 'kairos-expander',
      'aria-expanded': String(row.expanded),
      'aria-label': name,
      'data-kairos-key': `x:${key}`,
    });
    const content = options.resourceExpanderContent?.({
      isExpanded: row.expanded,
      resource: row.resource && ctx.resourceApi(row.resource),
      view,
    });
    if (content !== null && content !== undefined) {
      button.classList.add('kairos-expander-custom');
      setContent(button, content, () => '');
    }
    button.addEventListener('click', () => ctx.toggle(key));
    decorate(ctx, 'resourceExpander', button, { isExpanded: row.expanded, resource: row.resource && ctx.resourceApi(row.resource) });
    return button;
  };
  if (!row.resource) {
    const name = el('span');
    const group = { fieldValue: row.group, view, field: options.resourceGroupField };
    setContent(name, options.resourceCellContent?.(group) ?? options.resourceGroupHeaderContent?.(group), () => row.group);
    const cell = el('div', { class: 'kairos-tl-cell', role: 'rowheader' }, expander(row.key, row.group), name);
    area.append(cell);
    decorate(ctx, 'resourceCell', cell, { fieldValue: row.group, field: options.resourceGroupField });
    decorate(ctx, 'resourceGroupHeader', cell, { fieldValue: row.group });
    return area;
  }
  const { resource, depth, hasChildren } = row;
  const first = columns.findIndex((c) => !c.group);
  const api = ctx.resourceApi(resource);
  /** `resourceCell…` hooks and the column's own `cell…` settings. */
  const finish = (cell: HTMLElement, column: (typeof columns)[number] & { index?: number }, fieldValue: unknown) => {
    const arg = { resource: api, field: column.field, fieldValue, index: column.index ?? 0 };
    decorate(ctx, 'resourceCell', cell, arg);
    hook(column, ['cell'], cell, { ...arg, view });
  };
  const content = (column: ResourceColumn) => column.cellContent ?? options.resourceCellContent;
  columns.forEach((column, i) => {
    const cell = el('div', { class: 'kairos-tl-cell', role: i === first ? 'rowheader' : 'gridcell' });
    if (column.flex) cell.style.flex = column.flex;
    if (column.group) {
      // Looks like one tall cell: the text is not repeated, and inner borders are covered.
      if (merged(above, row, i)) cell.classList.add('kairos-tl-merged');
      if (merged(below, row, i)) cell.classList.add('kairos-tl-merge-down');
      cell.append(resourceLabel(ctx, resource, column.field, row.groups[i], content(column)));
      finish(cell, column, row.groups[i]);
      area.append(cell);
      return;
    }
    if (i === first) {
      cell.style.paddingInlineStart = `${0.25 + depth}rem`;
      cell.append(hasChildren ? expander(resource.id, resource.title) : el('span', { class: 'kairos-expander-gap' }));
    }
    cell.append(resourceLabel(ctx, resource, column.field, undefined, content(column)));
    finish(cell, column, fieldOf(resource, column.field));
    area.append(cell);
  });
  return area;
}
