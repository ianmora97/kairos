// Lets elements outside a calendar be dragged onto it.
import { scopeOf } from '../render/dom';
import { instances, type ExternalData, type Interaction } from './controller';
import { ghostOf, track } from './gesture';

export interface DraggableOptions {
  /** The event to create, optionally with a `duration`, a `startTime` or `create: false`. */
  eventData?: ExternalData | ((el: HTMLElement) => ExternalData);
  /** CSS selector of the draggable elements inside a container. */
  itemSelector?: string;
  longPressDelay?: number;
  /** Pixels a mouse or pen moves before a drag starts (default 5). */
  minDistance?: number;
  /** Parent of the copy that follows the pointer (default `document.body`, or the shadow root). */
  appendTo?: HTMLElement;
}

export interface ThirdPartyDraggableOptions {
  eventData?: DraggableOptions['eventData'];
  itemSelector?: string;
  /** The other library's moving element, hidden while a calendar previews the drop. */
  mirrorSelector?: string;
  longPressDelay?: number;
}

export function Draggable(element: HTMLElement, options: DraggableOptions = {}): { destroy(): void } {
  return listen(element, options, false);
}

/** For a drag and drop library that moves the element itself: only calendars are previewed and dropped on. */
export function ThirdPartyDraggable(element: HTMLElement, options: ThirdPartyDraggableOptions = {}): { destroy(): void } {
  return listen(element, options, true);
}

/** The page, or the shadow root the element is in, so that the copy keeps its styles. */
function defaultParent(element: HTMLElement): HTMLElement {
  const root = element.getRootNode();
  return root instanceof ShadowRoot ? (root as unknown as HTMLElement) : document.body;
}

function listen(element: HTMLElement, options: DraggableOptions & ThirdPartyDraggableOptions, thirdParty: boolean) {
  const down = (e: PointerEvent) => {
    if (e.button !== 0 || e.isPrimary === false) return;
    const { eventData, itemSelector, mirrorSelector, appendTo = defaultParent(element) } = options;
    const item = itemSelector ? (e.target as Element).closest<HTMLElement>(itemSelector) : element;
    if (!item || !element.contains(item)) return;
    const data = typeof eventData === 'function' ? eventData(item) : eventData;
    const rect = item.getBoundingClientRect();
    let ghost: HTMLElement | null = null;
    let unmark: (() => void) | null = null;
    let drop: ReturnType<Interaction['external']> = null;
    let mirror: { node: HTMLElement; visibility: string } | null = null;

    const clear = () => {
      unmark?.();
      unmark = drop = null;
      if (mirror) mirror.node.style.visibility = mirror.visibility;
      mirror = null;
    };
    const finish = () => {
      clear();
      ghost?.remove();
    };
    // The other library decides when its drag starts, so nothing is delayed by default.
    const delay = options.longPressDelay ?? (thirdParty ? 0 : 500);
    const scrollers = () => [...instances].flatMap((c) => c.scrollers());

    track(e, { delay, autoScroll: true, scrollers, distance: options.minDistance, passive: thirdParty }, {
      start: () => {
        if (!thirdParty) ghost = ghostOf(item, appendTo, rect);
      },
      move: (x, y) => {
        if (ghost) {
          ghost.style.left = `${x - (e.clientX - rect.left)}px`;
          ghost.style.top = `${y - (e.clientY - rect.top)}px`;
        }
        clear();
        for (const calendar of instances) {
          drop = calendar.external(x, y, data, (fn) => (unmark = fn), item);
          if (unmark) break;
        }
        const node = unmark && mirrorSelector ? (scopeOf(element).querySelector<HTMLElement>(mirrorSelector) ?? document.querySelector<HTMLElement>(mirrorSelector)) : null;
        if (node) {
          mirror = { node, visibility: node.style.visibility };
          node.style.visibility = 'hidden';
        }
      },
      end: (jsEvent) => {
        const apply = drop;
        finish();
        apply?.(item, jsEvent);
      },
      cancel: finish,
    });
  };
  // Capture: another library may stop the event on its way up.
  element.addEventListener('pointerdown', down, thirdParty);
  if (!thirdParty) element.addEventListener('touchmove', noop, { passive: false });
  const marker = thirdParty ? null : options.itemSelector ? 'kairos-draggable-list' : 'kairos-draggable';
  if (marker) element.classList.add(marker);
  return {
    destroy() {
      element.removeEventListener('pointerdown', down, thirdParty);
      element.removeEventListener('touchmove', noop);
      if (marker) element.classList.remove(marker);
    },
  };
}

function noop(): void {}
