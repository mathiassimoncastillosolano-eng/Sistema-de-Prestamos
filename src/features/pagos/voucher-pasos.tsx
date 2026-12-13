import { Check, CloudUpload, ReceiptText, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';

const PASOS = [{ i: CloudUpload, t: 'Subir archivo' }, { i: Sparkles, t: 'Lectura con IA' }, { i: ReceiptText, t: 'Datos rescatados' }];

export function Pasos({ actual }: { actual: 0 | 1 | 2 }) {
  return (
    <ol aria-label="Pasos de la lectura" className="mb-5 flex items-center gap-2 rounded-panel border border-line bg-surface px-4 py-3 shadow-card sm:px-5">
      {PASOS.map(({ i: Icono, t }, i) => {
        const hecho = i < actual || actual === 2;
        return (
          <li key={t} aria-current={i === actual ? 'step' : undefined} className={cn('flex items-center gap-2.5', i < PASOS.length - 1 && 'flex-1')}>
            <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-xl transition-all duration-300',
              hecho ? 'bg-teal text-on-teal' : i === actual ? 'bg-teal-soft text-teal-ink ring-2 ring-teal/40' : 'bg-surface-2 text-ink-muted')}>
              {hecho ? <Check className="size-4" strokeWidth={3} /> : <Icono className="size-4" />}
            </span>
            <span className={cn('whitespace-nowrap text-sm', i === actual ? 'font-semibold text-ink' : 'hidden text-ink-muted md:block')}>{t}</span>
            {i < PASOS.length - 1 && <span aria-hidden className="h-0.5 min-w-3 flex-1 overflow-hidden rounded bg-line"><span className={cn('block h-full bg-teal transition-[width] duration-500', i < actual ? 'w-full' : 'w-0')} /></span>}
          </li>
        );
      })}
    </ol>
  );
}
