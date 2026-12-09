import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Esqueleto premium: base que respira y un destello que lo recorre. Decorativo (el contenedor anuncia la carga). */
export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return <div aria-hidden className={cn('sk rounded-lg bg-line-strong/35', className)} {...props} />;
}
