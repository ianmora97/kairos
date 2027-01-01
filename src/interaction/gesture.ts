// One pointer gesture at a time: mouse and pen start after a small move, touch after a long press.
export interface GestureHandlers {
  start(e: PointerEvent): void;
  move(x: number, y: number, e?: PointerEvent): void;
  /** The pointer was released. `started` is false for a click or tap. */
  end(e: PointerEvent, started: boolean): void;
  /** Escape, pointercancel, scrolling or a re-render. */
  cancel(): void;
}

export interface GestureOptions {
  delay: number; // long press, touch only
  autoScroll: boolean;
  scrollers?: () => (Element | null | undefined)[];
  /** Pixels a mouse or pen moves before the gesture starts. */
  distance?: number;
  /** Leaves touch scrolling, native dragging and the context menu to another library. */
  passive?: boolean;
}

const MOUSE_SLOP = 5;
const TOUCH_SLOP = 10;
const EDGE = 40;

let abort: (() => void) | null = null;

/** A fixed copy of `element`, `box` in size, to follow the pointer. */
export function ghostOf(element: HTMLElement, parent: Element, box: DOMRect): HTMLElement {
  const ghost = element.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('id');
  delete ghost.dataset.kairosKey;
  ghost.classList.add('kairos-drag-ghost');
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, { position: 'fixed', left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px` });
  parent.append(ghost);
  return ghost;
}

/** Stops the click that the browser fires after a drag. */
function swallowClick(released: boolean): void {
  const stop = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
  };
  const remove = () => setTimeout(() => window.removeEventListener('click', stop, true));
  window.addEventListener('click', stop, true);
  if (released) remove();
  else window.addEventListener('pointerup', remove, { capture: true, once: true });
}

export function track(down: PointerEvent, options: GestureOptions, handlers: GestureHandlers): () => void {
  abort?.();
  const touch = down.pointerType === 'touch';
  const target = down.target as HTMLElement;
  let x = down.clientX;
  let y = down.clientY;
  let started = false;
  let done = false;
  let frame = 0;

  const begin = (e: PointerEvent) => {
    started = true;
    handlers.start(e);
    if (done) return;
    handlers.move(x, y, e);
    if (options.autoScroll) frame = requestAnimationFrame(scroll);
  };
  // Without a delay a touch drags like a mouse: a timer could lose the race against the first move.
  const longPress = touch && options.delay > 0;
  const timer = longPress ? setTimeout(() => begin(down), options.delay) : undefined;

  function scroll() {
    const page = document.scrollingElement;
    for (const node of [...(options.scrollers?.() ?? []), page]) {
      if (!node) continue;
      const rect =
        node === page ? { top: 0, left: 0, bottom: window.innerHeight, right: window.innerWidth } : node.getBoundingClientRect();
      // Sticky heads and resource columns cover part of a grid; only the rest of it scrolls.
      const head = node.querySelector<HTMLElement>(':scope > .kairos-timegrid-head, :scope > .kairos-tl-head');
      const top = rect.top + (head?.offsetHeight ?? 0);
      const frozen = head?.querySelector<HTMLElement>(':scope > .kairos-tl-corner')?.offsetWidth ?? 0;
      const rtl = !!frozen && getComputedStyle(node).direction === 'rtl';
      const left = rect.left + (rtl ? 0 : frozen);
      const right = rect.right - (rtl ? frozen : 0);
      if (x < left || x > right || y < top || y > rect.bottom) continue;
      const speed = (value: number, low: number, high: number) =>
        value < low + EDGE ? -Math.ceil((low + EDGE - value) / 4) : value > high - EDGE ? Math.ceil((value - high + EDGE) / 4) : 0;
      const before = [node.scrollLeft, node.scrollTop];
      node.scrollTop += speed(y, top, rect.bottom);
      node.scrollLeft += speed(x, left, right);
      if (node.scrollTop !== before[1] || node.scrollLeft !== before[0]) {
        handlers.move(x, y);
        break;
      }
    }
    if (!done) frame = requestAnimationFrame(scroll);
  }

  const move = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    // The release happened somewhere we could not see it.
    if (e.pointerType === 'mouse' && e.buttons === 0) return stop();
    x = e.clientX;
    y = e.clientY;
    if (started) return handlers.move(x, y, e);
    const distance = Math.hypot(x - down.clientX, y - down.clientY);
    if (longPress) {
      if (distance > TOUCH_SLOP) stop(); // the user is scrolling
    } else if (distance >= Math.max(1, options.distance ?? MOUSE_SLOP)) begin(e);
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    if (started) {
      x = e.clientX;
      y = e.clientY;
      handlers.move(x, y, e);
    }
    if (done) return;
    finish();
    if (started) swallowClick(true);
    handlers.end(e, started);
  };
  const lost = (e: PointerEvent) => {
    if (e.pointerId === down.pointerId) stop();
  };
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    stop();
  };
  const hold = (e: Event) => {
    if (started && e.cancelable) e.preventDefault();
  };
  const menu = (e: Event) => {
    if (touch) e.preventDefault();
  };
  const listeners: [EventTarget, string, any, AddEventListenerOptions?][] = [
    [document, 'pointermove', move],
    [document, 'pointerup', up],
    [document, 'pointercancel', lost],
    [document, 'keydown', key, { capture: true }],
    [document, 'contextmenu', menu, { capture: true }],
    // On the pressed node itself, which keeps receiving its touch events even if removed.
    [target, 'touchmove', hold, { passive: false }],
    [target, 'dragstart', (e: Event) => e.preventDefault()],
    [window, 'blur', () => stop()],
  ];
  if (options.passive) {
    const own: string[] = ['contextmenu', 'touchmove', 'dragstart'];
    listeners.splice(0, listeners.length, ...listeners.filter(([, type]) => !own.includes(type)));
  }
  for (const [node, type, fn, opts] of listeners) node.addEventListener(type, fn, opts);

  function finish() {
    done = true;
    abort = null;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    for (const [node, type, fn, opts] of listeners) node.removeEventListener(type, fn, opts);
  }
  function stop() {
    if (done) return;
    finish();
    if (started) swallowClick(false);
    handlers.cancel();
  }
  abort = stop;
  return stop;
}
