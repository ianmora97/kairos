import type Kairos from '@ianmora97/kairos';
import * as React from 'react';
import { createPortal } from 'react-dom';
import { createComponent, createControllerHook, type ComponentProps } from './react-like';

export type KairosCalendarProps = ComponentProps<React.ReactNode>;

/** `ref` is the Kairos instance. */
export const KairosCalendar: React.ForwardRefExoticComponent<KairosCalendarProps & React.RefAttributes<Kairos>> =
  createComponent({ ...React, createPortal });
export default KairosCalendar;
export const useCalendarController = createControllerHook(React);
