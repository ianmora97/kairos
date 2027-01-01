import type Kairos from '@ianmora97/kairos';
import type { ComponentChildren, FunctionComponent, Ref } from 'preact';
import * as compat from 'preact/compat';
import { createComponent, createControllerHook, type ComponentProps } from './react-like';

export type KairosCalendarProps = ComponentProps<ComponentChildren>;

/** `ref` is the Kairos instance. */
export const KairosCalendar: FunctionComponent<KairosCalendarProps & { ref?: Ref<Kairos> }> = createComponent(compat);
export default KairosCalendar;
export const useCalendarController = createControllerHook(compat);
