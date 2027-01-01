import type { ComponentProps } from 'react';

export function Button({ variant, size, ...props }: ComponentProps<'button'> & { variant?: string; size?: string }) {
  return <button data-variant={variant} data-size={size} {...props} />;
}
