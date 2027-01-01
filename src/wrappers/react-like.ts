// The React component, written against the hooks that preact/compat also has.
import Kairos from '@ianmora97/kairos';
import type { CalendarController, Options } from '@ianmora97/kairos';
import { createBinding, createSlots, type ContentHook, type HookArg, type Slot } from './shared';

/** Every calendar option, with content hooks returning the framework's nodes. */
export type ComponentProps<N> = Omit<Options, ContentHook> & {
  [K in ContentHook]?: (arg: HookArg<K>) => N;
} & {
  /** On the wrapping element, not the calendar's own, whose classes the core manages. */
  className?: string;
  style?: Record<string, string | number>;
};

/** A controller for the `controller` prop; the component using it redraws when the calendar changes. */
export function createControllerHook({ useState, useEffect }: any): () => CalendarController {
  return () => {
    const [controller] = useState(() => new Kairos.Controller());
    const [, setShown] = useState('');
    useEffect(() => {
      // Only a visible change redraws, so that inline hooks cannot start a loop.
      const read = () => setShown(JSON.stringify([controller.view, controller.getButtonState()]));
      read();
      return controller.subscribe(read);
    }, []);
    return controller;
  };
}

export function createComponent(lib: any): any {
  const { createElement: h, createPortal, forwardRef, Fragment, useImperativeHandle, useLayoutEffect, useRef, useState } = lib;

  return forwardRef(function KairosCalendar(props: Record<string, any>, ref: unknown) {
    const { className, style, ...options } = props;
    const host = useRef(null);
    const latest = useRef(options);
    latest.current = options;
    const seen = useRef(null);
    const tallest = useRef(0);
    const [, setVersion] = useState(0);
    const [state] = useState(() => {
      const changed = () => setVersion((v: number) => v + 1);
      const slots = createSlots((slot) => {
        // Content arrives with the next commit; this keeps one line of height for `dayMaxEvents: true`.
        // Taller content is measured after that commit, below.
        const hold = document.createElement('i');
        hold.className = 'kairos-portal-hold';
        hold.textContent = '\u00a0';
        slot.node.append(hold);
        changed();
      }, changed);
      const binding = createBinding({
        has: (hook) => typeof latest.current[hook] === 'function',
        content: (hook, arg) => {
          const out = latest.current[hook]?.(arg);
          return out === undefined || out === null || out === false ? undefined : slots.add(hook, arg);
        },
      });
      return { slots, binding };
    });
    const { slots, binding } = state;

    // Layout effects, so that the instance is there when the parent's effects run.
    useLayoutEffect(() => {
      seen.current = props;
      slots.watch(host.current);
      const calendar: Kairos = binding.mount(host.current, latest.current);
      calendar.render();
      return () => {
        binding.destroy();
        slots.dispose();
      };
    }, []);
    useImperativeHandle(ref, () => binding.calendar);
    useLayoutEffect(() => {
      // The same props object means a redraw for content only.
      if (seen.current === props) return;
      seen.current = props;
      binding.update(latest.current);
    });
    useLayoutEffect(() => {
      for (const slot of slots.live) slot.node.querySelector(':scope > .kairos-portal-hold')?.remove();
      // With "as many as fit", content taller than the placeholder changes the answer.
      const { dayMaxEvents, dayMaxEventRows } = latest.current;
      if (dayMaxEvents !== true && dayMaxEventRows !== true) return;
      const events = [...(host.current?.querySelectorAll('.kairos-week-events > .kairos-event') ?? [])] as HTMLElement[];
      const height = Math.max(0, ...events.map((node) => node.offsetHeight));
      // Only a new height draws again, so this cannot loop.
      if (height && height !== tallest.current) {
        tallest.current = height;
        binding.calendar?.updateSize();
      }
    });

    const portals = [...slots.live].map((slot: Slot) =>
      h(Fragment, { key: slot.id }, createPortal(options[slot.hook]?.(slot.arg) ?? null, slot.node)),
    );
    return h('div', { className, style }, h('div', { ref: host }), ...portals);
  });
}
