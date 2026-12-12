import { CalendarCheck, Check, Layers, Minus, OctagonAlert, Plus, Zap, type LucideIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { fecha } from '@/lib/dates';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';

interface CuotaMini { numero: number; vencimiento: string; totalPendiente: number }

/**
 * Selector de cuántas cuotas cobrar: tarjetas de cuota (tocar una elige desde la primera hasta ella), paso a paso (− / +),
 * deslizador y tres opciones directas. Sirve para cualquier cantidad N. El importe lo calcula el padre.
 */
export function SelectorCuotas({ cuotas, vencidas, seleccion, sugerida, onElegir }: {
  cuotas: CuotaMini[]; vencidas: number; seleccion: number | null; sugerida: number; onElegir: (n: number) => void;
}) {
  const total = cuotas.length;
  const n = Math.min(Math.max(seleccion ?? sugerida, 1), Math.max(total, 1));
  const riel = useRef<HTMLUListElement>(null);

  // Mantiene a la vista la última cuota elegida sin mover el resto de la página.
  useEffect(() => {
    const r = riel.current;
    const t = r?.children[n - 1] as HTMLElement | undefined;
    if (r && t) r.scrollTo?.({ left: t.offsetLeft - r.clientWidth / 2 + t.clientWidth / 2, behavior: 'smooth' });
  }, [n]);

  if (total === 0) return null;
  const suma = (k: number) => cuotas.slice(0, k).reduce((a, c) => a + c.totalPendiente, 0);
  const frac = total > 1 ? (n - 1) / (total - 1) : 1;
  const primera = cuotas[0], ultima = cuotas[n - 1];
  const rango = seleccion != null && primera && ultima
    ? (n === 1 ? `Cuota ${primera.numero} · vence ${fecha(primera.vencimiento)}` : `Cuotas ${primera.numero} a ${ultima.numero} · del ${fecha(primera.vencimiento)} al ${fecha(ultima.vencimiento)}`)
    : null;

  const opciones: { k: number; titulo: string; etiqueta: string; icono: LucideIcon }[] = [
    { k: 1, titulo: 'Siguiente cuota', etiqueta: '1 cuota', icono: Zap },
    ...(vencidas > 1 && vencidas < total ? [{ k: vencidas, titulo: 'Ponerse al día', etiqueta: `${vencidas} cuotas`, icono: CalendarCheck }] : []),
    ...(total > 1 ? [{ k: total, titulo: 'Toda la deuda', etiqueta: 'Toda la deuda', icono: Layers }] : [])
  ];
  const atajos = [2, 3, 6, 12].filter((x) => x < total && x !== vencidas);

  return (
    <div role="group" aria-label="Cuotas a pagar" className="space-y-4">
      <div className={cn('grid gap-2.5', opciones.length === 3 ? 'sm:grid-cols-3' : opciones.length === 2 && 'sm:grid-cols-2')}>
        {opciones.map(({ k, titulo, etiqueta, icono: Icono }) => {
          const activa = seleccion === k;
          return (
            <button key={titulo} type="button" aria-label={etiqueta} aria-pressed={activa} onClick={() => onElegir(k)}
              className={cn('group flex items-center gap-3 rounded-card border p-3 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-teal/30',
                activa ? 'border-teal bg-teal-soft shadow-card' : 'border-line bg-surface hover:-translate-y-0.5 hover:border-teal/60 hover:shadow-pop')}>
              <span aria-hidden className={cn('grid size-10 shrink-0 place-items-center rounded-xl transition-colors', activa ? 'bg-teal text-on-teal' : 'bg-surface-2 text-ink-muted group-hover:text-teal-ink')}><Icono className="size-5" /></span>
              <span className="min-w-0">
                <span className="block truncate text-xs font-medium text-ink-muted">{titulo}{k > 1 && ` · ${k}`}</span>
                <span className="num block truncate text-base font-bold text-ink">{money(suma(k))}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="rounded-panel border border-line bg-gradient-to-b from-surface-2/80 to-surface-2/30 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-ink">Cuotas a pagar</p>
            <p className="text-xs text-ink-muted">{total} pendientes{vencidas > 0 && <> · <span className="font-semibold text-danger-ink">{vencidas} vencidas</span></>}</p>
          </div>
          {total > 1 && (
            <div className="flex items-center gap-1 rounded-full border border-line bg-surface p-1 shadow-card">
              <button type="button" aria-label="Una cuota menos" disabled={n <= 1} onClick={() => onElegir(n - 1)} className={paso}><Minus className="size-4" aria-hidden /></button>
              <span aria-live="polite" className="num min-w-[5.5rem] px-1 text-center text-sm font-bold text-ink">{n} {n === 1 ? 'cuota' : 'cuotas'}</span>
              <button type="button" aria-label="Una cuota más" disabled={n >= total} onClick={() => onElegir(n + 1)} className={paso}><Plus className="size-4" aria-hidden /></button>
            </div>
          )}
        </div>

        <ul ref={riel} aria-label="Detalle de cuotas" className="relative -mx-1 mt-3 flex snap-x gap-2.5 overflow-x-auto px-1 pb-2 pt-1 [scrollbar-width:thin]">
          {cuotas.map((c, i) => {
            const elegida = i < n;
            const vencida = i < vencidas;
            return (
              <li key={c.numero} className="shrink-0 snap-start">
                <button type="button" aria-pressed={elegida} aria-label={`Hasta la cuota ${c.numero}`} onClick={() => onElegir(i + 1)}
                  className={cn('relative w-36 overflow-hidden rounded-card border p-3 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-teal/30',
                    elegida ? 'border-transparent bg-brand text-brand-ink shadow-pop' : 'border-dashed border-line-strong bg-surface text-ink hover:border-teal hover:bg-teal-soft/40')}>
                  <span className="flex items-center justify-between">
                    <span className="num text-xs font-semibold opacity-80">Cuota {c.numero}</span>
                    <span aria-hidden className={cn('grid size-5 place-items-center rounded-full border transition-all', elegida ? 'scale-100 border-transparent bg-teal text-on-teal' : 'border-line-strong')}>{elegida && <Check className="size-3.5" strokeWidth={3} />}</span>
                  </span>
                  <span className="num mt-2 block text-base font-bold">{money(c.totalPendiente)}</span>
                  <span className="mt-0.5 block text-[0.6875rem] opacity-75">{fecha(c.vencimiento)}</span>
                  <span className={cn('mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.625rem] font-bold uppercase tracking-wide',
                    elegida ? 'bg-surface text-ink' : vencida ? 'bg-danger-soft text-danger-ink' : 'bg-neutral-soft text-neutral-ink')}>
                    {vencida && <OctagonAlert className="size-3" aria-hidden />}{vencida ? 'Vencida' : 'Por vencer'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        {total > 1 && (
          <div className="relative mt-1 h-7">
            <input type="range" min={1} max={total} step={1} value={n} onChange={(e) => onElegir(Number(e.target.value))}
              aria-label="Cantidad de cuotas a pagar" aria-valuetext={`${n} ${n === 1 ? 'cuota' : 'cuotas'}`}
              className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0" />
            <div aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 overflow-hidden rounded-full bg-line">
              <span className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-brand to-teal transition-[width] duration-300 ease-out" style={{ width: `calc(0.625rem + (100% - 1.25rem) * ${frac})` }} />
            </div>
            <span aria-hidden className="pointer-events-none absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-teal bg-surface shadow-pop transition-[left] duration-300 ease-out peer-focus-visible:ring-[3px] peer-focus-visible:ring-teal/30" style={{ left: `calc(0.625rem + (100% - 1.25rem) * ${frac})` }} />
          </div>
        )}

        {atajos.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-ink-muted">Atajos</span>
            {atajos.map((a) => (
              <button key={a} type="button" aria-pressed={seleccion === a} aria-label={`${a} cuotas`} onClick={() => onElegir(a)}
                className={cn('num inline-flex h-8 min-w-9 items-center justify-center rounded-full border px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-teal/30',
                  seleccion === a ? 'border-teal bg-teal-soft font-semibold text-teal-ink' : 'border-line bg-surface text-ink hover:border-teal hover:bg-teal-soft/50')}>{a}</button>
            ))}
          </div>
        )}
        {rango && <p className="mt-3 border-t border-line pt-3 text-xs text-ink-muted">{rango} · <b className="num font-semibold text-ink">{money(suma(n))}</b></p>}
      </div>
    </div>
  );
}

const paso = 'grid size-9 place-items-center rounded-full text-ink transition-colors hover:bg-teal-soft hover:text-teal-ink disabled:pointer-events-none disabled:opacity-35 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-teal/30';
