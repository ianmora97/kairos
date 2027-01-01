// @vitest-environment happy-dom
import * as preact from 'preact';
import { act as preactAct } from 'preact/test-utils';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, inject, nextTick, reactive, ref } from 'vue';
import type Kairos from '../src/index';
import { KairosCalendarElement } from '../src/wrappers/element';
import { KairosCalendar as PreactCalendar } from '../src/wrappers/preact';
import { KairosCalendar as ReactCalendar, useCalendarController } from '../src/wrappers/react';
import { KairosCalendar as VueCalendar } from '../src/wrappers/vue';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const base = { timeZone: 'UTC', initialDate: '2026-03-15', now: '2026-03-10T12:00' };
const meeting = { id: 'm', title: 'Review', start: '2026-03-11T10:00' };
const host = () => document.body.appendChild(document.createElement('div'));
const all = (root: ParentNode, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
const text = (root: ParentNode, selector: string) => all(root, selector).map((n) => n.textContent);
/** Lets MutationObservers and the renders they ask for run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

afterEach(() => document.body.replaceChildren());

describe('useCalendarController', () => {
  it('redraws its component on visible changes only, even with inline hooks', async () => {
    let renders = 0;
    let controller: ReturnType<typeof useCalendarController>;
    function App() {
      controller = useCalendarController();
      renders++;
      return React.createElement(
        'div',
        null,
        React.createElement('h1', null, controller.view?.title),
        React.createElement(ReactCalendar, { ...base, controller, eventClassNames: () => 'inline' }),
      );
    }
    const target = host();
    const root = createRoot(target);
    await React.act(async () => root.render(React.createElement(App)));
    expect(target.querySelector('h1')!.textContent).toBe('March 2026');
    await React.act(async () => controller.next());
    expect(target.querySelector('h1')!.textContent).toBe('April 2026');
    expect(renders).toBeLessThan(8);
    await React.act(async () => root.unmount());
  });
});

// React and Preact share one component; each is mounted with its own renderer.
const libs = [
  {
    name: 'react',
    h: React.createElement as any,
    Calendar: ReactCalendar as any,
    createContext: React.createContext,
    useContext: React.useContext,
    ref: () => React.createRef<Kairos>(),
    mount(target: HTMLElement) {
      const root = createRoot(target);
      return {
        render: (node: any) => React.act(async () => root.render(node)),
        unmount: () => React.act(async () => root.unmount()),
        flush: (fn: () => unknown = () => {}) => React.act(async () => void (fn(), await settle())),
      };
    },
    strict: (node: any) => React.createElement(React.StrictMode, null, node),
  },
  {
    name: 'preact',
    h: preact.h as any,
    Calendar: PreactCalendar as any,
    createContext: preact.createContext,
    useContext: null,
    ref: () => preact.createRef<Kairos>(),
    mount(target: HTMLElement) {
      const flush = async (fn: () => unknown = () => {}) => {
        await preactAct(async () => void (fn(), await settle()));
      };
      return {
        render: (node: any) => flush(() => preact.render(node, target)),
        unmount: () => flush(() => preact.render(null, target)),
        flush,
      };
    },
    strict: (node: any) => node,
  },
];

describe.each(libs)('$name component', (lib) => {
  const { h } = lib;

  it('mounts, updates without remounting, draws framework content and cleans up', async () => {
    const target = host();
    const root = lib.mount(target);
    const ref = lib.ref();
    const clicks: string[] = [];
    const Theme = (lib.createContext as any)('none');
    // Context from above reaches the content, through a portal.
    const Label = ({ title }: { title: string }) =>
      lib.useContext
        ? h('b', { className: 'fw' }, `${title}:${lib.useContext(Theme)}`)
        : h(Theme.Consumer, null, (theme: string) => h('b', { className: 'fw' }, `${title}:${theme}`));
    const view = (props: object, theme = 'dark') =>
      lib.strict(
        h(Theme.Provider, { value: theme },
          h(lib.Calendar, {
            ref,
            ...base,
            events: [meeting],
            eventContent: ({ event }: any) => h(Label, { title: event.title }),
            eventClick: ({ event }: any) => clicks.push(`${event.title} ${theme}`),
            eventDialogContent: ({ event }: any) => h('em', { className: 'dlg' }, `about ${event.title}`),
            ...props,
          })),
      );

    await root.render(view({}));
    const calendar = ref.current!;
    const setOption = vi.spyOn(calendar, 'setOption');
    expect(all(target, '.kairos')).toHaveLength(1);
    expect(text(target, '.fw')).toEqual(['Review:dark']);
    expect(all(target, '.kairos-slot-hold')).toHaveLength(0);

    // Equal values in new objects, and a new callback, change nothing.
    await root.render(view({}, 'light'));
    expect(setOption).not.toHaveBeenCalled();
    expect(text(target, '.fw')).toEqual(['Review:light']);
    await root.flush(() => all(target, '.kairos-event')[0].click());
    expect(clicks).toEqual(['Review light']);
    expect(text(target, '.dlg')).toEqual(['about Review']);
    await root.flush(() => calendar.closeEventDialog());
    expect(all(target, '.dlg')).toHaveLength(0);

    await root.render(view({ initialDate: '2026-03-15', weekends: false, events: [meeting, { title: 'Two', start: '2026-03-12' }] }));
    expect(ref.current).toBe(calendar);
    expect(setOption.mock.calls.map((c) => c[0]).sort()).toEqual(['events', 'weekends']);
    expect(text(target, '.fw').sort()).toEqual(['Review:dark', 'Two:dark']);

    // Without the render prop the default content comes back.
    await root.render(view({ eventContent: undefined }));
    expect(all(target, '.fw')).toHaveLength(0);
    expect(text(target, '.kairos-event-title')).toEqual(['Review']);

    const destroy = vi.spyOn(calendar, 'destroy');
    await root.unmount();
    expect(destroy).toHaveBeenCalled();
    expect(target.innerHTML).toBe('');
  });

  it('keeps the default content when the render prop returns nothing', async () => {
    const target = host();
    const root = lib.mount(target);
    await root.render(h(lib.Calendar, { ...base, events: [meeting], eventContent: () => undefined }));
    expect(text(target, '.kairos-event-title')).toEqual(['Review']);
    await root.unmount();
  });
});

describe('vue component', () => {
  it('mounts, updates, emits, draws slots and cleans up', async () => {
    const target = host();
    const options = reactive<any>({ ...base, events: [meeting] });
    const suffix = ref('a');
    const custom = ref(true);
    const clicks: string[] = [];
    const instance = ref<any>();
    const Label = { props: ['title'], setup: (p: any) => { const from = inject('from'); return () => h('b', { class: 'fw' }, `${p.title}:${from}:${suffix.value}`); } };
    const app = createApp({
      render: () =>
        h(VueCalendar, { ref: instance, options, onEventClick: ({ event }: any) => clicks.push(event.title) }, {
          ...(custom.value ? { eventContent: ({ event }: any) => h(Label, { title: event.title }) } : {}),
          eventDialogContent: ({ event }: any) => h('em', { class: 'dlg' }, `${event.title} ${suffix.value}`),
        }),
    });
    app.provide('from', 'app');
    app.mount(target);
    await settle();
    const calendar: Kairos = instance.value.getApi();
    expect(text(target, '.fw')).toEqual(['Review:app:a']);

    const setOption = vi.spyOn(calendar, 'setOption');
    suffix.value = 'b';
    await nextTick();
    expect(text(target, '.fw')).toEqual(['Review:app:b']);
    expect(setOption).not.toHaveBeenCalled();

    // A change made in place.
    options.events.push({ title: 'Two', start: '2026-03-12' });
    await settle();
    expect(setOption.mock.calls.map((c) => c[0])).toEqual(['events']);
    expect(text(target, '.fw')).toEqual(['Review:app:b', 'Two:app:b']);
    expect(instance.value.getApi()).toBe(calendar);

    all(target, '.kairos-event')[0].click();
    await settle();
    expect(clicks).toEqual(['Review']);
    expect(text(target, '.dlg')).toEqual(['Review b']);
    calendar.closeEventDialog();
    await settle();
    expect(all(target, '.dlg')).toHaveLength(0);

    custom.value = false;
    await settle();
    expect(all(target, '.fw')).toHaveLength(0);
    expect(text(target, '.kairos-event-title')).toEqual(['Review', 'Two']);

    const destroy = vi.spyOn(calendar, 'destroy');
    app.unmount();
    expect(destroy).toHaveBeenCalled();
    expect(target.innerHTML).toBe('');
  });
});

describe('<kairos-calendar>', () => {
  it('reads attributes and the options property, emits DOM events and destroys when removed', async () => {
    expect(customElements.get('kairos-calendar')).toBe(KairosCalendarElement);
    const target = host();
    target.innerHTML = `<kairos-calendar initial-date="2026-03-15" time-zone="UTC" weekends="false"
      events='[{"title":"Review","start":"2026-03-11T10:00"}]'></kairos-calendar>`;
    const element = target.querySelector('kairos-calendar')!;
    const calendar = element.calendar!;
    expect(element.classList.contains('kairos')).toBe(true);
    expect(calendar.getOption('weekends')).toBe(false);
    element.setAttribute('day-max-events', '2');
    expect(calendar.getOption('dayMaxEvents')).toBe(2);
    expect(text(element, '.kairos-event-title')).toEqual(['Review']);

    const clicks: string[] = [];
    target.addEventListener('kairos:eventClick', (e) => clicks.push((e as CustomEvent).detail.event.title));
    element.options = { eventDialog: false, eventContent: ({ event }) => `${event.title}!` };
    element.setAttribute('initial-view', 'listWeek');
    element.setAttribute('weekends', 'true');
    expect(element.calendar).toBe(calendar);
    expect(calendar.getOption('weekends')).toBe(true);
    all(element, '.kairos-event')[0].click();
    expect(clicks).toEqual(['Review']);
    expect(text(element, '.kairos-event')).toEqual(['Review!']);

    // Moving keeps the instance.
    document.body.append(element);
    await settle();
    expect(element.calendar).toBe(calendar);
    element.remove();
    await settle();
    expect(element.calendar).toBeNull();
    expect(element.innerHTML).toBe('');
  });
});
