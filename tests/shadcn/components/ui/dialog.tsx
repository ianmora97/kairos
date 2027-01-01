import * as Primitive from '@radix-ui/react-dialog';
import type { ComponentProps } from 'react';

export const Dialog = Primitive.Root;
export const DialogTitle = Primitive.Title;
export const DialogDescription = Primitive.Description;
export const DialogHeader = (props: ComponentProps<'div'>) => <div {...props} />;
export const DialogContent = (props: ComponentProps<typeof Primitive.Content>) => (
  <Primitive.Portal>
    <Primitive.Overlay />
    <Primitive.Content {...props} />
  </Primitive.Portal>
);
