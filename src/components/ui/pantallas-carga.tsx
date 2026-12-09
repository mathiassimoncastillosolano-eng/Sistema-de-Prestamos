import type { ReactNode } from 'react';
import { Revela } from '@/components/ui/revela';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/** Contenedor accesible de una pantalla en carga: anuncia el estado y marca el área como ocupada. */
function Escena({ etiqueta, children, className, anidada }: { etiqueta: string; children: ReactNode; className?: string; anidada?: boolean }) {
  if (anidada) return <div aria-hidden className={cn('space-y-5', className)}>{children}</div>;
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label={etiqueta} className={cn('space-y-5', className)}>
      <span className="sr-only">{etiqueta}</span>
      {children}
    </div>
  );
}

const panel = 'rounded-card border border-line bg-surface shadow-card';
const Bloque = ({ i, className, children }: { i: number; className?: string; children?: ReactNode }) => <Revela i={i} className={cn(panel, className)}>{children}</Revela>;

function Encabezado({ acciones = 0, subtitulo = true }: { acciones?: number; subtitulo?: boolean }) {
  return (
    <Revela i={0} className="space-y-3 pb-1">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-9 w-72 max-w-full rounded-xl" />
      {subtitulo && <Skeleton className="h-4 w-96 max-w-full" />}
      {acciones > 0 && <div className="flex flex-wrap gap-2.5 pt-2">{Array.from({ length: acciones }, (_, i) => <Skeleton key={i} className={cn('h-10 rounded-control', i === 0 ? 'w-40' : 'w-36 sm:w-44')} />)}</div>}
    </Revela>
  );
}

const COLUMNAS: Record<number, string> = { 3: 'sm:grid-cols-3 lg:grid-cols-3', 4: 'lg:grid-cols-4', 6: 'lg:grid-cols-6' };

function Indicadores({ n, i }: { n: number; i: number }) {
  return (
    <Revela i={i} className={cn('grid grid-cols-2 gap-px overflow-hidden bg-line', COLUMNAS[n] ?? 'lg:grid-cols-6', panel)}>
      {Array.from({ length: n }, (_, k) => (
        <div key={k} className="space-y-2.5 bg-surface p-4 sm:p-5"><Skeleton className="h-3.5 w-24" /><Skeleton className="h-6 w-28" /><Skeleton className="h-3 w-20" /></div>
      ))}
    </Revela>
  );
}

function Lineas({ n, ancho = 'w-full' }: { n: number; ancho?: string }) {
  return <div className="space-y-3.5">{Array.from({ length: n }, (_, k) => (
    <div key={k} className="flex items-center justify-between gap-6"><Skeleton className="h-4 w-28" /><Skeleton className={cn('h-4', k % 2 ? 'w-24' : 'w-32', ancho === 'w-full' ? '' : ancho)} /></div>
  ))}</div>;
}

function Tabla({ filas = 6, i }: { filas?: number; i: number }) {
  return (
    <Bloque i={i} className="overflow-hidden">
      <div className="space-y-2 border-b border-line p-5"><Skeleton className="h-5 w-48" /><Skeleton className="h-3.5 w-72 max-w-full" /></div>
      <div className="divide-y divide-line">
        {Array.from({ length: filas }, (_, k) => (
          <Revela key={k} i={i + 1 + k * 0.5} className="flex items-center gap-4 px-5 py-3.5">
            <Skeleton className="size-8 shrink-0 rounded-full" /><Skeleton className="h-4 w-1/4" /><Skeleton className="hidden h-4 w-1/5 sm:block" /><Skeleton className="ml-auto h-4 w-24" />
          </Revela>
        ))}
      </div>
    </Bloque>
  );
}

/** Préstamo: cabecera con acciones, seis indicadores, dos paneles y el cronograma. */
export function PantallaPrestamo() {
  return (
    <Escena etiqueta="Cargando préstamo…">
      <Encabezado acciones={5} />
      <Indicadores n={6} i={2} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Bloque i={3} className="space-y-5 p-5"><Skeleton className="h-5 w-36" /><Lineas n={6} /></Bloque>
        <Bloque i={4} className="space-y-5 p-5"><Skeleton className="h-5 w-44" /><div className="space-y-4">{[0, 1, 2].map((k) => <div key={k} className="space-y-2"><Skeleton className="h-4 w-4/5" /><Skeleton className="h-3 w-2/5" /></div>)}</div></Bloque>
      </div>
      <Tabla i={5} filas={6} />
    </Escena>
  );
}

/** Cliente: ficha lateral + resumen y listado de préstamos. */
export function PantallaCliente() {
  return (
    <Escena etiqueta="Cargando cliente…">
      <Encabezado acciones={2} />
      <div className="grid items-start gap-5 xl:grid-cols-[24rem_minmax(0,1fr)]">
        <Bloque i={2} className="space-y-5 p-5">
          <div className="flex items-center gap-4"><Skeleton className="size-14 shrink-0 rounded-full" /><div className="flex-1 space-y-2.5"><Skeleton className="h-5 w-44" /><Skeleton className="h-3.5 w-28" /></div></div>
          <Lineas n={5} />
        </Bloque>
        <div className="space-y-5">
          <Indicadores n={3} i={3} />
          <Bloque i={4} className="space-y-4 p-5"><Skeleton className="h-5 w-40" /><Skeleton className="h-2.5 w-full rounded-full" /><div className="grid grid-cols-3 gap-4"><Skeleton className="h-12" /><Skeleton className="h-12" /><Skeleton className="h-12" /></div></Bloque>
        </div>
      </div>
      <Tabla i={5} filas={4} />
    </Escena>
  );
}

/** Cobro: franja de cliente, los dos pasos y el resumen lateral. */
export function PantallaCobro() {
  return (
    <Escena etiqueta="Preparando el cobro…">
      <Encabezado subtitulo={false} />
      <Revela i={1}><Skeleton className="h-12 w-full rounded-control" /></Revela>
      <Indicadores n={4} i={2} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem] xl:items-start">
        <div className="space-y-6">
          <Bloque i={3} className="space-y-5 p-6">
            <div className="flex items-center gap-3.5"><Skeleton className="size-8 shrink-0 rounded-full" /><div className="space-y-2"><Skeleton className="h-5 w-48" /><Skeleton className="h-3.5 w-64" /></div></div>
            <Skeleton className="h-14 w-full rounded-control" />
            <div className="flex gap-2.5">{[0, 1, 2, 3].map((k) => <Skeleton key={k} className="h-10 w-24 rounded-full" />)}</div>
          </Bloque>
          <Bloque i={4} className="space-y-5 p-6">
            <div className="flex items-center gap-3.5"><Skeleton className="size-8 shrink-0 rounded-full" /><Skeleton className="h-5 w-40" /></div>
            <div className="grid grid-cols-3 gap-2.5">{[0, 1, 2].map((k) => <Skeleton key={k} className="h-24 rounded-card" />)}</div>
            <div className="grid gap-4 sm:grid-cols-2"><Skeleton className="h-10 rounded-control" /><Skeleton className="h-10 rounded-control" /></div>
          </Bloque>
        </div>
        <Bloque i={5} className="overflow-hidden">
          <div className="space-y-3 bg-brand/90 p-5"><Skeleton className="h-3.5 w-24 bg-white/25" /><Skeleton className="h-8 w-40 bg-white/25" /><Skeleton className="h-1.5 w-full rounded-full bg-white/25" /></div>
          <div className="space-y-4 p-5"><Lineas n={5} /><Skeleton className="h-12 w-full rounded-control" /></div>
        </Bloque>
      </div>
    </Escena>
  );
}

/** Dashboard: filtros, banda de indicadores y gráficos. */
export function PantallaDashboard() {
  return (
    <Escena etiqueta="Cargando dashboard…">
      <Encabezado subtitulo={false} />
      <Revela i={1} className="flex flex-wrap gap-2.5">{[0, 1, 2].map((k) => <Skeleton key={k} className="h-10 w-40 rounded-control" />)}</Revela>
      <Indicadores n={6} i={2} />
      <div className="grid gap-5 lg:grid-cols-12">
        <Bloque i={3} className="space-y-4 p-5 lg:col-span-8"><Skeleton className="h-5 w-48" /><Skeleton className="h-56 w-full rounded-xl" /></Bloque>
        <Bloque i={4} className="space-y-4 p-5 lg:col-span-4"><Skeleton className="h-5 w-36" /><Skeleton className="mx-auto size-40 rounded-full" /><Lineas n={3} /></Bloque>
      </div>
      <Tabla i={5} filas={4} />
    </Escena>
  );
}

/** Listado genérico de un módulo: título, barra de herramientas y tabla. */
export function PantallaModulo({ etiqueta = 'Cargando…', anidada }: { etiqueta?: string; anidada?: boolean }) {
  return (
    <Escena etiqueta={etiqueta} anidada={anidada}>
      <Encabezado />
      <Revela i={1} className="flex flex-wrap gap-2.5"><Skeleton className="h-10 w-72 max-w-full rounded-control" /><Skeleton className="h-10 w-36 rounded-control" /><Skeleton className="h-10 w-36 rounded-control" /></Revela>
      <Tabla i={2} filas={7} />
    </Escena>
  );
}

/** Verificación de sesión: solo formas neutras (la estructura de la app, sin datos ni rutas protegidas). */
export function PantallaSesion({ etiqueta = 'Verificando tu sesión…' }: { etiqueta?: string }) {
  return (
    <div role="status" aria-busy="true" aria-live="polite" aria-label={etiqueta} className="flex min-h-dvh bg-canvas">
      <span className="sr-only">{etiqueta}</span>
      <aside aria-hidden className="hidden w-80 shrink-0 space-y-4 bg-side p-6 lg:block">
        <Revela i={0} className="flex items-center gap-3"><Skeleton className="size-11 rounded-xl bg-white/15" /><Skeleton className="h-5 w-28 bg-white/15" /></Revela>
        {[1, 2, 3, 4].map((k) => <Revela key={k} i={k}><Skeleton className="h-11 w-full rounded-control bg-white/10" /></Revela>)}
      </aside>
      <div className="min-w-0 flex-1">
        <Revela i={1} className="flex h-20 items-center justify-between border-b border-line bg-surface px-6"><Skeleton className="h-5 w-32" /><Skeleton className="h-10 w-56 rounded-full" /></Revela>
        <div className="p-6 sm:p-8"><PantallaModulo anidada /></div>
      </div>
    </div>
  );
}
