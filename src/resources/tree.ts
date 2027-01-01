// Pure resource hierarchy: ordering, grouping, collapsing and filtering into display rows.
import type { ColorProps, BusinessHoursInput, ResourceInput } from '../types';

/** The settings a resource has for its events. */
export const EVENT_SETTINGS = [
  'eventColor', 'eventBackgroundColor', 'eventBorderColor', 'eventTextColor', 'eventContrastColor', 'eventClass',
  'eventEditable', 'eventStartEditable', 'eventDurationEditable', 'eventOverlap', 'eventConstraint', 'eventAllow',
] as const;

export interface Resource extends ColorProps, Pick<ResourceInput, (typeof EVENT_SETTINGS)[number]> {
  id: string;
  title: string;
  parentId: string;
  businessHours?: BusinessHoursInput;
  extendedProps: Record<string, unknown>;
}

export type ResourceRow =
  | { resource: Resource; depth: number; hasChildren: boolean; expanded: boolean; group?: undefined; groups: string[] }
  | { resource?: undefined; group: string; key: string; depth: 0; hasChildren: true; expanded: boolean };

export interface RowSettings {
  /** Comma separated fields ("-title,id") or a comparator; `''` keeps input order. */
  order?: string | ((a: Resource, b: Resource) => number);
  groupField?: string;
  /** Keys are resource ids and `group:<value>`. Everything is expanded when omitted. */
  expanded?: (key: string) => boolean;
  /** When given, only these resources and their ancestors are shown. */
  only?: Set<string>;
  /** Fields whose equal values are kept together, for merged group cells. Used instead of `groupField`. */
  mergeBy?: string[];
}

export const fieldOf = (r: Resource, name: string): unknown =>
  name === 'id' || name === 'title' || name === 'parentId' ? r[name] : r.extendedProps[name];

function comparator(order: RowSettings['order']): ((a: Resource, b: Resource) => number) | null {
  if (typeof order !== 'string') return order ?? null;
  const fields = order.split(',').map((raw) => {
    const name = raw.trim();
    return name.startsWith('-') ? { name: name.slice(1), sign: -1 } : { name, sign: 1 };
  });
  return (a, b) => {
    for (const { name, sign } of fields) {
      const result = String(fieldOf(a, name) ?? '').localeCompare(String(fieldOf(b, name) ?? ''), undefined, { numeric: true });
      if (result) return sign * result;
    }
    return 0;
  };
}

export function resourceRows(
  resources: Resource[],
  { order = 'id,title', groupField, expanded = () => true, only, mergeBy = [] }: RowSettings = {},
): ResourceRow[] {
  const byId = new Map(resources.map((r) => [r.id, r]));
  let shown = resources;
  if (only) {
    const keep = new Set<string>();
    for (const id of only) {
      for (let r = byId.get(id); r && !keep.has(r.id); r = byId.get(r.parentId)) keep.add(r.id);
    }
    shown = resources.filter((r) => keep.has(r.id));
  }
  const children = new Map<string, Resource[]>();
  for (const r of shown) {
    const parent = byId.has(r.parentId) ? r.parentId : '';
    const list = children.get(parent);
    if (list) list.push(r);
    else children.set(parent, [r]);
  }
  const compare = comparator(order);
  if (compare) for (const list of children.values()) list.sort(compare);

  const rows: ResourceRow[] = [];
  // A parentId cycle is never reached from the roots, so its members are left out.
  const add = (r: Resource, depth: number, groups: string[]) => {
    const own = children.get(r.id);
    const open = expanded(r.id);
    rows.push({ resource: r, depth, hasChildren: !!own, expanded: open, groups });
    if (own && open) for (const child of own) add(child, depth + 1, groups);
  };
  const roots = children.get('') ?? [];
  if (mergeBy.length) {
    // Stable, so `order` still applies inside a group.
    roots.sort(comparator(mergeBy.join(','))!);
    for (const r of roots) add(r, 0, mergeBy.map((field) => String(fieldOf(r, field) ?? '')));
    return rows;
  }
  if (!groupField) {
    for (const r of roots) add(r, 0, []);
    return rows;
  }
  const groups = new Map<string, Resource[]>();
  for (const r of roots) {
    const value = String(fieldOf(r, groupField) ?? '');
    const list = groups.get(value);
    if (list) list.push(r);
    else groups.set(value, [r]);
  }
  for (const [group, list] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
    const key = `group:${group}`;
    const open = expanded(key);
    rows.push({ group, key, depth: 0, hasChildren: true, expanded: open });
    if (open) for (const r of list) add(r, 0, []);
  }
  return rows;
}
