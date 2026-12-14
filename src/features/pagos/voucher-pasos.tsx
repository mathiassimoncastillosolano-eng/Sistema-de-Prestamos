import { Check, CloudUpload, Link2, ShieldCheck, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';

const PASOS = [{ i: CloudUpload, t: 'Subir capturas' }, { i: Sparkles, t: 'Lectura inteligente' }, { i: ShieldCheck, t: 'Verificación NotiPagos' }, { i: Link2, t: 'Asociar pago' }];

/** @param actual paso en curso (0 a 3); 4 = todo terminado */
export function Pasos({ actual }: { actual: 0 | 1 | 2 | 3 | 4 }) {
  return (
    <div className="mb-5">
    <ol aria-label="Pasos del pago con voucher" className="flex items-center gap-2 rounded-panel border border-line bg-surface px-4 py-3 shadow-card sm:px-5">
      {PASOS.map(({ i: Icono, t }, i) => {
        const hecho = i < actual;
        return (
          <li key={t} aria-current={i === actual ? 'step' : undefined} className={cn('flex items-center gap-2.5', i < PASOS.length - 1 && 'flex-1')}>
            <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-xl transition-all duration-300',
              hecho ? 'bg-teal text-on-teal' : i === actual ? 'bg-teal-soft text-teal-ink ring-2 ring-teal/40' : 'bg-surface-2 text-ink-muted')}>
              {hecho ? <Check className="size-4" strokeWidth={3} /> : <Icono className="size-4" />}
            </span>
            <span className={cn('whitespace-nowrap text-sm', i === actual ? 'hidden font-semibold text-ink sm:block' : 'hidden text-ink-muted xl:block')}>{t}</span>
            {i < PASOS.length - 1 && <span aria-hidden className="h-0.5 min-w-3 flex-1 overflow-hidden rounded bg-line"><span className={cn('block h-full bg-teal transition-[width] duration-500', i < actual ? 'w-full' : 'w-0')} /></span>}
          </li>
        );
      })}
    </ol>
      {actual < PASOS.length && <p aria-hidden className="mt-1.5 text-center text-xs font-semibold text-ink-muted sm:hidden">Paso {actual + 1} de {PASOS.length} · {PASOS[actual]!.t}</p>}
    </div>
  );
}
