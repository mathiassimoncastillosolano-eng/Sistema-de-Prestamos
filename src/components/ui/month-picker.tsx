import * as Popover from '@radix-ui/react-popover';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

export const nombreMes = (p: string) => `${MESES[Number(p.slice(5, 7)) - 1] ?? ''} ${p.slice(0, 4)}`;
export const moverMes = (p: string, n: number) => {
  const d = new Date(Number(p.slice(0, 4)), Number(p.slice(5, 7)) - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

interface Props {
  /** «AAAA-MM». Vacío mientras se carga. */
  value: string;
  onChange: (periodo: string) => void;
  /** Mes de hoy (Lima), «AAAA-MM»: se marca en la rejilla. */
  hoy?: string;
  disabled?: boolean;
  /** Texto cuando no hay mes elegido. */
  placeholder?: string;
  'aria-label'?: string;
  className?: string;
}

/**
 * Selector de mes: flechas para ir al mes anterior o siguiente y, al abrir el centro, una rejilla de 12 meses con
 * navegación por año. Sustituye al calendario de días, que no aporta nada para elegir un período de vencimientos.
 */
export function MonthPicker({ value, onChange, hoy, disabled, placeholder = 'Elegir mes', 'aria-label': ariaLabel = 'Elegir el mes del período', className }: Props) {
  const [abierto, setAbierto] = useState(false);
  const [anio, setAnio] = useState(() => Number(value.slice(0, 4)) || new Date().getFullYear());
  const elegido = value.slice(0, 7);

  return (
    <div className={cn('inline-flex h-10 items-stretch rounded-control border border-line-strong bg-surface shadow-[0_1px_0_rgb(0_0_0/0.02)] transition-colors focus-within:border-teal focus-within:ring-[3px] focus-within:ring-teal/25', className)}>
      <button type="button" aria-label="Mes anterior" disabled={disabled || !elegido} onClick={() => onChange(moverMes(elegido, -1))}
        className="grid w-9 place-items-center rounded-l-control text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-none disabled:opacity-40">
        <ChevronLeft className="size-4" aria-hidden />
      </button>
      <Popover.Root open={abierto} onOpenChange={(o) => { setAbierto(o); if (o) setAnio(Number((elegido || hoy || '').slice(0, 4)) || new Date().getFullYear()); }}>
        <Popover.Trigger asChild>
          <button type="button" aria-label={ariaLabel} disabled={disabled}
            className="flex min-w-[10.5rem] flex-1 items-center justify-center gap-2 border-x border-line px-3 text-sm font-medium capitalize text-ink transition-colors hover:bg-surface-2 focus-visible:outline-none">
            <CalendarDays className="size-4 text-teal-ink" aria-hidden />{elegido ? nombreMes(elegido) : <span className="normal-case text-ink-muted">{placeholder}</span>}
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content align="center" sideOffset={8} className="z-50 w-[17rem] animate-pop rounded-card border border-line bg-surface p-3 shadow-pop focus-visible:outline-none">
            <div className="mb-2 flex items-center justify-between">
              <button type="button" aria-label="Año anterior" onClick={() => setAnio((a) => a - 1)} className="grid size-8 place-items-center rounded-md text-ink-muted hover:bg-surface-2 hover:text-ink"><ChevronLeft className="size-4" aria-hidden /></button>
              <span className="num text-sm font-semibold text-ink" aria-live="polite">{anio}</span>
              <button type="button" aria-label="Año siguiente" onClick={() => setAnio((a) => a + 1)} className="grid size-8 place-items-center rounded-md text-ink-muted hover:bg-surface-2 hover:text-ink"><ChevronRight className="size-4" aria-hidden /></button>
            </div>
            <div role="group" aria-label={`Meses de ${anio}`} className="grid grid-cols-3 gap-1.5">
              {CORTOS.map((c, i) => {
                const p = `${anio}-${String(i + 1).padStart(2, '0')}`;
                const sel = p === elegido;
                return (
                  <button key={p} type="button" aria-pressed={sel} aria-label={`${MESES[i]} ${anio}${p === hoy ? ', mes actual' : ''}`}
                    onClick={() => { onChange(p); setAbierto(false); }}
                    className={cn('h-10 rounded-control text-sm font-medium transition-colors', sel ? 'bg-brand text-brand-ink' : 'text-ink hover:bg-surface-2', p === hoy && !sel && 'ring-1 ring-inset ring-teal')}>
                    {c}
                  </button>
                );
              })}
            </div>
            {hoy && <button type="button" onClick={() => { onChange(hoy); setAbierto(false); }} className="mt-2 w-full rounded-control py-1.5 text-sm font-medium text-teal-ink hover:bg-teal-soft">Ir al mes actual</button>}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <button type="button" aria-label="Mes siguiente" disabled={disabled || !elegido} onClick={() => onChange(moverMes(elegido, 1))}
        className="grid w-9 place-items-center rounded-r-control text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-none disabled:opacity-40">
        <ChevronRight className="size-4" aria-hidden />
      </button>
    </div>
  );
}
