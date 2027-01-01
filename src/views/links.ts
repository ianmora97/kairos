// The SVG arrows over a timeline. Anchors come from the row layout, not the DOM, so unrendered ends still work.
import type { Range } from '../date/date';
import { isViolated } from '../dependencies/graph';
import { linkTargets } from '../dependencies/targets';
import type { Occurrence } from '../events/store';
import { routeLink } from '../layout/links';
import type { Axis } from '../layout/timeline';
import { fieldOf, type ResourceRow } from '../resources/tree';
import type { Dependency } from '../types';
import { displayOf } from './common';
import type { RenderContext } from './registry';
import type { Span } from './surface';

export interface LinkRow {
  info: ResourceRow | null;
  bars: { item: { occurrence: Occurrence }; lane: number }[];
  height: number;
  /** Room above the first lane. */
  top: number;
}

export interface LinkGeometry {
  rows: LinkRow[];
  offsets: number[];
  axis: Axis;
  /** Slot and total width in pixels. */
  width: number;
  timeWidth: number;
  /** Middle of the first lane within a row, and the lane height. */
  laneCenter: number;
  lane: number;
}

/** An event being dragged or resized. */
export interface Moved {
  span: Span;
  occurrence?: Occurrence;
}

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface Anchor {
  left: number;
  right: number;
  y: number;
  row: number;
  /** In its own resource row, not a collapsed ancestor. */
  direct: boolean;
  /** -1 before the visible range, 1 after it. */
  off: number;
  range: Range;
}

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag: string, attrs: Record<string, string | number>): SVGElement => {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  return node;
};

export function createLinks(ctx: RenderContext, geometry: LinkGeometry) {
  const { rows, offsets, axis, width, timeWidth, laneCenter, lane } = geometry;
  const { active } = ctx.range;
  const { strings } = ctx;
  const rtl = ctx.options.direction === 'rtl';
  const resourced = !!ctx.config.family.resources;
  const titled = new Set(ctx.dependencies.flatMap((d) => [d.fromId, d.toId]));
  const shown = ctx.occurrences.filter((o) => titled.has(o.def.id));
  const target = linkTargets(shown, ctx.defs.filter((d) => titled.has(d.id)), ctx.durations);

  // Keys are resource ids and `group:<value>`.
  const rowIndex = new Map<string, number>();
  rows.forEach(({ info }, i) => {
    if (info) rowIndex.set(info.resource ? info.resource.id : info.key, i);
  });
  const resources = new Map(ctx.resources.map((r) => [r.id, r]));

  /** The row of the closest collapsed ancestor or group of a hidden resource. */
  function ancestor(id: string): number | undefined {
    const seen = new Set<string>();
    let resource = resources.get(id);
    while (resource && !seen.has(resource.id)) {
      seen.add(resource.id);
      const index = rowIndex.get(resource.id);
      if (index !== undefined) return index;
      const parent = resources.get(resource.parentId);
      if (!parent) {
        const field = ctx.options.resourceGroupField;
        return field ? rowIndex.get(`group:${String(fieldOf(resource, field) ?? '')}`) : undefined;
      }
      resource = parent;
    }
    return undefined;
  }

  function anchor(id: string, moved: Moved[]): Anchor | null {
    const occurrence = target(id);
    if (!occurrence) return null;
    const { def } = occurrence;
    const mirror = moved.find((m) => m.occurrence?.def.uid === def.uid && m.occurrence.def.recurrenceId === def.recurrenceId);
    const range: Range = mirror?.span ?? occurrence;
    // Nothing to point at.
    if (['none', 'background', 'inverse-background'].includes(displayOf(ctx, occurrence))) return null;
    if (range.end <= ctx.validRange.start || range.start >= ctx.validRange.end) return null;
    let row: number | undefined = 0;
    let direct = true;
    if (resourced) {
      const ids = mirror?.span.resourceId !== undefined ? [mirror.span.resourceId] : (mirror?.occurrence ?? occurrence).def.resourceIds;
      const own = ids.flatMap((r) => rowIndex.get(r) ?? []);
      direct = own.length > 0;
      row = direct ? Math.min(...own) : ids.length ? ancestor(ids[0]) : undefined;
    }
    if (row === undefined) return null;
    const bar = mirror ? undefined : rows[row].bars.find((b) => b.item.occurrence === occurrence);
    return {
      left: axis.position(range.start) * width,
      right: axis.position(range.end) * width,
      y: offsets[row] + (direct ? rows[row].top + laneCenter + (bar?.lane ?? 0) * lane : rows[row].height / 2),
      row,
      direct,
      off: range.end <= active.start ? -1 : range.start >= active.end ? 1 : 0,
      range,
    };
  }

  // A row with one cell, so that the arrows are valid inside the grid.
  const layer = svg('svg', { class: 'kairos-dependencies', role: 'row', 'aria-label': strings.dependencies });
  const cell = svg('g', { role: 'gridcell' });
  layer.append(cell);
  const drawn = new Map<string, SVGElement>();

  function create(dependency: Dependency): SVGElement {
    const group = svg('g', { class: 'kairos-dependency', tabindex: 0, role: 'button', 'data-kairos-key': `d:${dependency.id}` });
    group.append(
      svg('path', { class: 'kairos-dependency-hit' }),
      svg('path', { class: 'kairos-dependency-line' }),
      svg('path', { class: 'kairos-dependency-head' }),
    );
    group.addEventListener('click', (jsEvent) => {
      // Not every browser focuses SVG elements on click.
      group.focus();
      ctx.emit('dependencyClick', { dependency: { ...dependency }, el: group, jsEvent, view: ctx.view });
    });
    group.addEventListener('keydown', (e) => {
      const { key } = e as KeyboardEvent;
      if (key !== 'Delete' && key !== 'Backspace') return;
      e.preventDefault();
      ctx.removeDependency(dependency.id);
    });
    return group;
  }

  /** Draws the links that cross `box`, keeping existing nodes so that focus survives scrolling. */
  function draw(box: Box, moved: Moved[]): void {
    const keep = new Set<string>();
    for (const dependency of ctx.dependencies) {
      const { id, fromId, toId, type } = dependency;
      const from = anchor(fromId, moved);
      const to = anchor(toId, moved);
      if (!from || !to || (from.off && from.off === to.off)) continue;
      // Both hidden inside the same collapsed row.
      if (!from.direct && !to.direct && from.row === to.row) continue;
      const points = routeLink(
        { x: type.startsWith('start') ? from.left : from.right, y: from.y },
        { x: type.endsWith('start') ? to.left : to.right, y: to.y },
        type,
      ).map((p) => ({ x: Math.max(1, Math.min(timeWidth - 1, p.x)), y: p.y }));
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      if (Math.max(...xs) < box.left || Math.min(...xs) > box.right || Math.max(...ys) < box.top || Math.min(...ys) > box.bottom) continue;

      let node = drawn.get(id);
      if (!node) {
        drawn.set(id, (node = create(dependency)));
        cell.append(node);
      }
      keep.add(id);
      const violated = isViolated(type, from.range, to.range);
      node.classList.toggle('kairos-dependency-violated', violated);
      const label = strings.dependency
        .replace('{from}', () => target(fromId)!.def.title)
        .replace('{to}', () => target(toId)!.def.title)
        .replace('{type}', strings.linkTypes[type]);
      node.setAttribute('aria-label', violated ? `${label}, ${strings.violated}` : label);
      const x = (value: number) => (rtl ? timeWidth - value : value);
      const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.x)} ${p.y}`).join('');
      const end = points[points.length - 1];
      const back = x(end.x) + (type.endsWith('start') !== rtl ? -6 : 6);
      const [hit, line, head] = node.children;
      hit.setAttribute('d', path);
      line.setAttribute('d', path);
      head.setAttribute('d', `M${x(end.x)} ${end.y}L${back} ${end.y - 4}V${end.y + 4}Z`);
    }
    for (const [id, node] of drawn) {
      if (keep.has(id)) continue;
      node.remove();
      drawn.delete(id);
    }
  }

  return { el: layer, draw };
}
