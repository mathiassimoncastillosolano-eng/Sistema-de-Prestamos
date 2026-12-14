import { useEffect, useState, type ComponentProps, type CSSProperties } from 'react';
import { cn } from '@/lib/utils';

/**
 * Entrada escalonada: cada bloque sube y se aclara con un retraso según su posición (i), de modo que la pantalla
 * se va «construyendo» fila por fila en vez de aparecer de golpe. Con movimiento reducido no anima.
 */
export function Revela({ i = 0, className, style, ...props }: ComponentProps<'div'> & { i?: number }) {
  return <div className={cn('animate-revela', className)} style={{ animationDelay: `${Math.min(i, 12) * 75}ms`, ...style }} {...props} />;
}

/** Retraso entre elemento y elemento de una lista en cascada; desde el 12.º todos llegan a la vez. */
const PASO_MS = 40;
const TOPE = 12;

/**
 * Cascada de entrada para listas que llegan del servidor: los elementos aparecen uno a uno al abrir la pantalla y cada vez
 * que reemplazan a un esqueleto o aviso de carga. Buscar, ordenar o paginar (sin carga de por medio) actualiza al instante.
 * Se decide durante el render para que los elementos nazcan ya con la animación y no se vean un instante antes.
 */
export function useCascadaEntrada(cargando: boolean | undefined) {
  const [animar, setAnimar] = useState(true);
  const [cargandoPrevio, setCargandoPrevio] = useState(cargando);
  if (cargandoPrevio !== cargando) {
    setCargandoPrevio(cargando);
    if (!cargando) setAnimar(true);
  }
  useEffect(() => {
    if (!animar || cargando) return;
    const t = window.setTimeout(() => setAnimar(false), TOPE * PASO_MS + 700);
    return () => window.clearTimeout(t);
  }, [animar, cargando]);
  return {
    clase: animar ? 'animate-revela' : undefined,
    retraso: (i: number): CSSProperties | undefined => (animar ? { animationDelay: `${Math.min(i, TOPE) * PASO_MS}ms` } : undefined)
  };
}
