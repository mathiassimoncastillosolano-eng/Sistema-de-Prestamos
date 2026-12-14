import { ChevronDown } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface Props {
  titulo: ReactNode;
  /** Resumen que se lee aunque esté cerrado (por ejemplo, el total). */
  resumen?: ReactNode;
  abiertoAlInicio?: boolean;
  className?: string;
  children: ReactNode;
}

/** Sección que se abre y se cierra: un título con su resumen siempre visible y el detalle debajo. */
export function Disclosure({ titulo, resumen, abiertoAlInicio = false, className, children }: Props) {
  const [abierto, setAbierto] = useState(abiertoAlInicio);
  const idDetalle = useId();
  return (
    <div className={className}>
      <button type="button" aria-expanded={abierto} aria-controls={idDetalle} onClick={() => setAbierto((v) => !v)}
        className="flex w-full items-center justify-between gap-3 rounded-control py-1 text-left text-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-teal/30">
        <span><span className="font-semibold text-ink">{titulo}</span>{resumen && <span className="ml-2 text-ink-muted">{resumen}</span>}</span>
        <ChevronDown className={cn('size-4 shrink-0 text-ink-muted transition-transform duration-200', abierto && 'rotate-180')} aria-hidden />
      </button>
      {abierto && <div id={idDetalle} className="mt-3 animate-rise">{children}</div>}
    </div>
  );
}
