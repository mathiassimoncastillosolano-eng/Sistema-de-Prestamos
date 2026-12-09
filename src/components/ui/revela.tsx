import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * Entrada escalonada: cada bloque sube y se aclara con un retraso según su posición (i), de modo que la pantalla
 * se va «construyendo» fila por fila en vez de aparecer de golpe. Con movimiento reducido no anima.
 */
export function Revela({ i = 0, className, style, ...props }: ComponentProps<'div'> & { i?: number }) {
  return <div className={cn('animate-revela', className)} style={{ animationDelay: `${Math.min(i, 12) * 75}ms`, ...style }} {...props} />;
}
