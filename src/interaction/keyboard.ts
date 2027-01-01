// Keyboard operation of any Surface: a roving cursor over cells and slots, move and resize modes, and linking.
import { format } from '../date/format';
import type { Strings } from '../i18n/locales';
import { el, scopeOf, targetOf } from '../render/dom';
import type { DependencyType } from '../types';
import { eventMeta } from '../views/common';
import type { KeyGrid, Span } from '../views/surface';
import { selectionSpan } from './actions';
import type { Edit, Interaction, InteractionHost } from './controller';

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const JUMPS: Record<string, [number, number]> = { Home: [-1, 0], End: [1, 0], PageUp: [0, -1], PageDown: [0, 1] };
const TYPES: DependencyType[] = ['finish-to-start', 'start-to-start', 'finish-to-finish', 'start-to-finish'];

type Mode =
  | { kind: 'edit'; edit: Edit; cursor: Span; resize: boolean; ok: boolean; when: string }
  | { kind: 'link'; fromId: string; title: string; type: DependencyType };

const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? '');

export class Keyboard {
  #host: InteractionHost;
  #interaction: Interaction;
  #live: HTMLElement | null = null;
  #cursor: Span | null = null;
  /** The key of the cell the cursor is on. */
  #key = '';
  #unmark: (() => void) | null = null;
  #anchor: Span | null = null;
  #selecting: Span | null = null;
  #mode: Mode | null = null;
  /** Focus that comes from a click shows no slot cursor. */
  #pointing = false;

  constructor(host: InteractionHost, interaction: Interaction) {
    this.#host = host;
    this.#interaction = interaction;
  }

  attach(): void {
    this.#live = el('div', { class: 'kairos-live', 'aria-live': 'polite', 'aria-atomic': 'true' });
    this.#host.root.append(this.#live);
    document.addEventListener('keydown', this.#down, true);
    document.addEventListener('keyup', this.#up, true);
    document.addEventListener('pointerdown', this.#pointer, true);
    this.#host.root.addEventListener('focusin', this.#focus);
    this.#host.root.addEventListener('focusout', this.#blur);
  }

  detach(): void {
    this.cancel();
    document.removeEventListener('keydown', this.#down, true);
    document.removeEventListener('keyup', this.#up, true);
    document.removeEventListener('pointerdown', this.#pointer, true);
    this.#host.root.removeEventListener('focusin', this.#focus);
    this.#host.root.removeEventListener('focusout', this.#blur);
    this.#live?.remove();
    this.#cursor = this.#live = null;
    this.#key = '';
  }

  /** Abandons a move, resize or link that has not been confirmed. */
  cancel(): void {
    const mode = this.#mode;
    this.#mode = null;
    this.#anchor = this.#selecting = null;
    this.#host.root.classList.remove('kairos-linking');
    if (mode?.kind === 'edit') mode.edit.cancel();
  }

  /** Exactly one cell can be reached with Tab: the current one, else today, else the first. */
  rove(): void {
    const cells = [...this.#host.root.querySelectorAll<HTMLElement>('[data-kairos-cell]')];
    const current =
      cells.find((c) => c.dataset.kairosKey === this.#key) ?? cells.find((c) => c.classList.contains('kairos-day-today')) ?? cells[0];
    for (const cell of cells) cell.tabIndex = cell === current ? 0 : -1;
  }

  #say(text: string): void {
    if (this.#live) this.#live.textContent = text;
  }

  #strings(): Strings {
    return this.#host.strings();
  }

  /** A date, with its time unless whole days are meant, and the resource. */
  #when(start: Date, end: Date | null, allDay: boolean, resourceId?: string): string {
    const locale = this.#host.locale();
    const options: Intl.DateTimeFormatOptions = allDay ? { dateStyle: 'full' } : { dateStyle: 'full', timeStyle: 'short' };
    const last = end && allDay ? new Date(+end - 1) : end;
    let text = format(start, locale, options);
    if (last && format(last, locale, options) !== text) text += ` - ${format(last, locale, options)}`;
    const resource = resourceId === undefined ? undefined : this.#host.resource(resourceId)?.data.title;
    return resource ? `${text}, ${resource}` : text;
  }

  #focus = (e: Event): void => {
    const cell = e.target as HTMLElement;
    if (!cell.hasAttribute('data-kairos-cell')) return;
    if (cell.dataset.kairosKey !== this.#key) {
      this.#cursor = this.#host.surface()?.grid?.at(cell) ?? null;
      this.#key = cell.dataset.kairosKey!;
      this.rove();
    }
    if (!this.#pointing) this.#highlight();
  };

  #blur = (): void => {
    this.#unmark?.();
    this.#unmark = null;
  };

  #pointer = (): void => {
    this.#pointing = true;
    this.#blur();
    if (this.#mode) this.cancel();
  };

  /** Views with slots smaller than their cells show which slot is current. */
  #highlight(): void {
    this.#blur();
    const surface = this.#host.surface();
    const cursor = this.#cursor;
    if (!cursor || !surface?.grid?.slots?.(cursor)) return;
    this.#unmark = surface.mark(cursor);
    this.#say(this.#when(cursor.start, null, false, cursor.resourceId));
  }

  /** Arrow keys as [columns, rows], in reading order. */
  #arrow(key: string): [number, number] | undefined {
    const step = ARROWS[key];
    return step && this.#host.options().direction === 'rtl' ? [-step[0], step[1]] : step;
  }

  #down = (e: KeyboardEvent): void => {
    this.#pointing = false;
    const target = targetOf(e) as HTMLElement;
    const mode = this.#mode;
    if (e.ctrlKey || e.metaKey || e.altKey || (!mode && !this.#host.root.contains(target))) return;
    const handled = () => {
      e.preventDefault();
      e.stopPropagation();
    };

    if (mode) {
      if (e.key === 'Escape') {
        handled();
        this.cancel();
        this.#say(this.#strings().cancelled);
      } else if (mode.kind === 'link') this.#linkKey(mode, e, handled);
      else if (e.key === 'Tab') this.cancel();
      else if (e.key === 'Enter') {
        handled();
        this.#commit(mode, e);
      } else if (this.#arrow(e.key)) {
        handled();
        this.#move(mode, this.#arrow(e.key)!);
      }
      return;
    }

    if (target.hasAttribute('data-kairos-cell')) return this.#cellKey(target, e, handled);
    const node = target.closest<HTMLElement>('.kairos-event');
    const occurrence = node && eventMeta.get(node);
    if (!node || !occurrence) return;
    const key = e.key.toLowerCase();
    const { def } = occurrence;
    if (key === 'l' && node.classList.contains('kairos-linkable')) {
      handled();
      this.#mode = { kind: 'link', fromId: def.id, title: def.title, type: 'finish-to-start' };
      this.#host.root.classList.add('kairos-linking');
      this.#say(fill(this.#strings().linkStart, { title: def.title }));
      return;
    }
    if (key !== 'm' && key !== 'r') return;
    const grid = this.#host.surface()?.grid;
    const resize = key === 'r';
    const edge = resize ? (e.shiftKey ? 'start' : 'end') : undefined;
    const can = this.#interaction.can(def, node);
    const resourceId = node.dataset.kairosResource;
    handled();
    const fixedStart = edge === 'start' && this.#host.options().eventResizableFromStart === false;
    if (!grid || fixedStart || (resize ? !can.duration : !can.start && !(can.resource && resourceId !== undefined))) {
      this.#say(this.#strings().readOnly);
      return;
    }
    const cursor = grid.cursor({ start: occurrence.start, end: occurrence.end, allDay: def.allDay }, resourceId, edge);
    const edit = this.#interaction.edit(node, occurrence, edge, cursor);
    this.#mode = { kind: 'edit', edit, cursor, resize, ok: true, when: '' };
    edit.begin(e);
    this.#say(fill(resize ? this.#strings().resizeStart : this.#strings().moveStart, { title: def.title }));
  };

  #move(mode: Mode & { kind: 'edit' }, [dx, dy]: [number, number]): void {
    const grid = this.#host.surface()?.grid;
    // Resizing changes time only, never the resource row or column.
    const next = grid?.step(mode.cursor, dx, dy);
    if (!next || (mode.resize && next.resourceId !== mode.cursor.resourceId) || !grid!.cell(next)) return;
    mode.cursor = next;
    const { dates, resourceId } = mode.edit.update(next);
    mode.ok = !!dates;
    mode.when = dates ? this.#when(dates.start, dates.end, dates.allDay, resourceId) : this.#when(next.start, null, next.allDay, next.resourceId);
    this.#say(dates ? mode.when : `${this.#strings().notAllowed} ${mode.when}`);
  }

  #commit(mode: Mode & { kind: 'edit' }, e: KeyboardEvent): void {
    if (!mode.ok) return this.#say(this.#strings().notAllowed);
    this.#mode = null;
    const changed = mode.edit.commit(e);
    this.#say(changed ? `${this.#strings().saved} ${mode.when}` : this.#strings().cancelled);
  }

  #linkKey(mode: Mode & { kind: 'link' }, e: KeyboardEvent, handled: () => void): void {
    const strings = this.#strings();
    const type = TYPES[Number(e.key) - 1];
    if (type) {
      handled();
      mode.type = type;
      this.#say(fill(strings.linkType, { type: strings.linkTypes[type] }));
      return;
    }
    if (e.key !== 'Enter') return;
    handled();
    const node = targetOf(e).closest('.kairos-bar-event');
    const to = node && this.#host.root.contains(node) ? eventMeta.get(node) : undefined;
    if (!to) return;
    this.cancel();
    const reason = this.#host.link({ fromId: mode.fromId, toId: to.def.id, type: mode.type });
    this.#say(
      reason
        ? fill(strings.linkDenied, { reason: strings.linkReasons[reason] })
        : fill(strings.linked, { from: mode.title, to: to.def.title }),
    );
  }

  /** The last slot in one direction, or null when already there. */
  #far(grid: KeyGrid, from: Span, [dx, dy]: [number, number]): Span | null {
    if (dx && grid.edge) return grid.edge(from, dx);
    let at = from;
    for (;;) {
      const next = grid.step(at, dx, dy);
      if (!next || (+next.start === +at.start && next.resourceId === at.resourceId && next.allDay === at.allDay)) break;
      at = next;
    }
    return at === from ? null : at;
  }

  #cellKey(cell: HTMLElement, e: KeyboardEvent, handled: () => void): void {
    const surface = this.#host.surface();
    const grid = surface?.grid;
    const cursor = this.#cursor;
    if (!grid || !cursor) return;
    const selectable = !!this.#host.options().selectable;
    const step = this.#arrow(e.key);
    const jump = JUMPS[e.key];
    if (step || jump) {
      handled();
      const next = step ? grid.step(cursor, ...step) : this.#far(grid, cursor, jump);
      if (!next) return;
      const extend = e.shiftKey && selectable;
      const anchor = this.#anchor ?? cursor;
      // A selection stays on one resource and does not mix days with times.
      if (extend && (next.allDay !== anchor.allDay || next.resourceId !== anchor.resourceId)) return;
      const node = grid.cell(next);
      if (!node) return;
      this.#cursor = next;
      this.#key = node.dataset.kairosKey!;
      this.rove();
      node.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      if (node === scopeOf(node).activeElement) this.#highlight();
      else node.focus({ preventScroll: true });
      this.#anchor = extend ? anchor : null;
      this.#selecting = null;
      if (!extend) return;
      const span = selectionSpan(anchor, next);
      if (this.#interaction.preview(span)) this.#selecting = span;
      else this.#say(this.#strings().notAllowed);
    } else if (e.key === 'Enter' || e.key === ' ') {
      handled();
      this.#interaction.click(cursor, cell, e);
    } else if (e.key === 'Escape') {
      this.#anchor = this.#selecting = null;
      this.#interaction.unselect(e);
    }
  }

  /** Releasing Shift confirms the range, as releasing the pointer does. */
  #up = (e: KeyboardEvent): void => {
    const span = this.#selecting;
    if (e.key !== 'Shift') return;
    this.#anchor = this.#selecting = null;
    if (!span) return;
    this.#interaction.select(span, e);
    this.#say(`${this.#strings().selected} ${this.#when(span.start, span.end, span.allDay, span.resourceId)}`);
  };
}
