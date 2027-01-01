import type Kairos from '@ianmora97/kairos';
import type { Options } from '@ianmora97/kairos';
import { defineComponent, getCurrentInstance, h, onBeforeUnmount, onMounted, onUpdated, ref, render, watch, type PropType } from 'vue';
import { CALLBACKS, clone, createBinding, createSlots } from './shared';

/**
 * `:options` are the calendar options, callbacks are events (`@event-click`), and slots named like
 * the content hooks (`#eventContent="{ event }"`) draw with Vue. `ref.value.getApi()` is the instance.
 */
export const KairosCalendar = defineComponent({
  name: 'KairosCalendar',
  props: { options: { type: Object as PropType<Options>, default: () => ({}) } },
  emits: CALLBACKS as string[],
  setup(props, { slots, emit, expose }) {
    const host = ref<HTMLElement>();
    const instance = getCurrentInstance() as any;
    const content = createSlots(
      (slot) => {
        const vnode = h({ render: () => slots[slot.hook]?.(slot.arg) });
        // The app's components and everything provided above stay reachable.
        vnode.appContext = { ...instance.appContext, provides: instance.provides };
        render(vnode, slot.node);
      },
      (slot) => render(null, slot.node),
    );
    const binding = createBinding({ has: (hook) => !!slots[hook], content: content.add });

    onMounted(() => {
      content.watch(host.value!);
      const calendar: Kairos = binding.mount(host.value!, props.options);
      for (const name of CALLBACKS) calendar.on(name, (arg: unknown) => emit(name, arg));
      calendar.render();
    });
    // Copying reads every nested value, so changes made in place are seen too.
    watch(() => clone(props.options), (options) => binding.update(options), { flush: 'post' });
    // A slot may appear or go.
    onUpdated(() => binding.update(props.options));
    onBeforeUnmount(() => {
      binding.destroy();
      content.dispose();
    });
    expose({ getApi: () => binding.calendar });

    // Two elements: a class patched by Vue must not erase the ones the calendar adds.
    return () => h('div', [h('div', { ref: host })]);
  },
});
export default KairosCalendar;
