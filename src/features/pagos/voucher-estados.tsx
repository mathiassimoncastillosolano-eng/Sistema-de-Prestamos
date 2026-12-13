import { FileQuestion, RotateCw, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Marco común de los resultados sin datos: fallo de lectura o archivo que no es un comprobante. */
export function EstadoLectura({ tono, titulo, children }: { tono: 'error' | 'aviso'; titulo: string; children: ReactNode }) {
  const Icono = tono === 'error' ? TriangleAlert : FileQuestion;
  return (
    <section role="alert" className="animate-rise overflow-hidden rounded-panel border border-line bg-surface text-center shadow-card">
      <div aria-hidden className={cn('h-1.5', tono === 'error' ? 'bg-danger' : 'bg-warning')} />
      <div className="flex flex-col items-center px-6 py-10">
        <span aria-hidden className={cn('grid size-20 animate-pop place-items-center rounded-3xl', tono === 'error' ? 'bg-danger-soft text-danger-ink' : 'bg-warning-soft text-warning-ink')}><Icono className="size-9" /></span>
        <h2 className="mt-4 text-xl font-bold tracking-tight text-ink">{titulo}</h2>
        {children}
      </div>
    </section>
  );
}

export function ErrorLectura({ mensaje, alReintentar }: { mensaje?: string; alReintentar: () => void }) {
  return (
    <EstadoLectura tono="error" titulo="No se pudo leer el archivo">
      <p className="mt-2 max-w-md text-sm text-ink-muted">{mensaje}</p>
      <Button className="mt-6" variant="primary" size="lg" onClick={alReintentar}><RotateCw className="size-4" aria-hidden />Reintentar</Button>
    </EstadoLectura>
  );
}
