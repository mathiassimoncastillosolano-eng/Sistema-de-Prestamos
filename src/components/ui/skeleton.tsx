import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Esqueleto con un brillo que lo recorre (sensación de contenido que está llegando). */
export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return <div aria-hidden className={cn('skeleton-brillo animate-shimmer rounded-lg bg-line-strong/35', className)} {...props} />;
}
