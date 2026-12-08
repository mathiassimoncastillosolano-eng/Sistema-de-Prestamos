import { BrandMark } from '@/components/layout/brand-mark';
import { cn } from '@/lib/utils';

/**
 * Cargador de marca: el símbolo respira dentro de un anillo giratorio y tres puntos suben y bajan.
 * Se usa en lugar de una pantalla en blanco al abrir la app y al cambiar de módulo. Siempre lleva texto
 * (role="status"), así que se entiende también con movimiento reducido o lector de pantalla.
 */
export function CargadorMarca({ texto = 'Cargando…', className, pantalla = false }: { texto?: string; className?: string; pantalla?: boolean }) {
  return (
    <div role="status" aria-live="polite" aria-label={texto}
      className={cn('flex flex-col items-center justify-center gap-5 text-center', pantalla ? 'min-h-dvh' : 'min-h-[55vh]', className)}>
      <div className="relative grid size-24 place-items-center">
        <span aria-hidden className="absolute inset-0 rounded-full border-[3px] border-line" />
        <span aria-hidden className="absolute inset-0 animate-orbit rounded-full border-[3px] border-transparent border-t-teal" />
        <span aria-hidden className="absolute inset-3 rounded-full bg-teal-soft/70" />
        <BrandMark decorative className="relative size-12 animate-breathe rounded-xl shadow-card" />
      </div>
      <div>
        <p className="text-sm font-medium text-ink">{texto}</p>
        <div aria-hidden className="mt-2 flex justify-center gap-1.5">
          {[0, 1, 2].map((i) => <span key={i} className="size-1.5 animate-dot rounded-full bg-teal" style={{ animationDelay: `${i * 0.16}s` }} />)}
        </div>
      </div>
    </div>
  );
}

/** Barra fina indeterminada para el borde superior del contenido mientras llega un módulo. */
export function BarraCarga({ className }: { className?: string }) {
  return (
    <div role="presentation" aria-hidden className={cn('relative h-0.5 w-full overflow-hidden rounded-full bg-line', className)}>
      <span className="absolute inset-y-0 left-0 w-1/4 animate-bar rounded-full bg-teal" />
    </div>
  );
}
