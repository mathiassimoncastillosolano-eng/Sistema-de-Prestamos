import { Minus, Plus } from 'lucide-react';
import { fecha } from '@/lib/dates';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';

interface CuotaMini { numero: number; vencimiento: string; totalPendiente: number }

/**
 * Selector de cuántas cuotas cobrar: un deslizador con las vencidas marcadas, paso a paso (− / +), atajos y «Toda la deuda».
 * Sirve para cualquier cantidad N (incluidas cuotas que aún no vencen). El importe lo calcula el padre.
 */
export function SelectorCuotas({ cuotas, vencidas, seleccion, sugerida, onElegir }: {
  cuotas: CuotaMini[]; vencidas: number; seleccion: number | null; sugerida: number; onElegir: (n: number) => void;
}) {
  const total = cuotas.length;
  if (total === 0) return null;
  const n = Math.min(Math.max(seleccion ?? sugerida, 1), total);
  const frac = total > 1 ? (n - 1) / (total - 1) : 1;
  const pos = `calc(0.625rem + (100% - 1.25rem) * ${frac})`;
  const posV = vencidas > 0 ? `calc(0.625rem + (100% - 1.25rem) * ${total > 1 ? Math.min(vencidas - 1, total - 1) / (total - 1) : 1})` : '0px';
  const atajos = [...new Set([1, 2, 3, 6, 12, vencidas].filter((x) => x >= 1 && x < total))].sort((a, b) => a - b);
  const toda = seleccion === total;
  const primera = cuotas[0], ultima = cuotas[n - 1];
  const rango = seleccion != null && primera && ultima
    ? (n === 1 ? `Cuota ${primera.numero} · vence ${fecha(primera.vencimiento)}` : `Cuotas ${primera.numero} a ${ultima.numero} · del ${fecha(primera.vencimiento)} al ${fecha(ultima.vencimiento)}`)
    : null;

  return (
    <div role="group" aria-label="Cuotas a pagar" className="rounded-card border border-line bg-surface-2/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div>
          <p className="text-sm font-semibold text-ink">Cuotas a pagar</p>
          <p className="text-xs text-ink-muted">{total} pendientes{vencidas > 0 && <> · <span className="font-medium text-danger-ink">{vencidas} vencidas</span></>}</p>
        </div>
        <div className="flex items-center gap-2.5">
          {total > 1 && (
            <div className="flex items-center gap-1 rounded-full border border-line bg-surface p-1 shadow-card">
              <button type="button" aria-label="Una cuota menos" disabled={n <= 1} onClick={() => onElegir(n - 1)} className={paso}><Minus className="size-4" aria-hidden /></button>
              <span aria-live="polite" className="num min-w-[4.5rem] px-1 text-center text-sm font-semibold text-ink">{n} {n === 1 ? 'cuota' : 'cuotas'}</span>
              <button type="button" aria-label="Una cuota más" disabled={n >= total} onClick={() => onElegir(n + 1)} className={paso}><Plus className="size-4" aria-hidden /></button>
            </div>
          )}
          <button type="button" aria-pressed={toda} onClick={() => onElegir(total)} className={cn(pill, toda ? pillOn : 'border-line bg-surface text-ink hover:border-teal hover:bg-teal-soft/50')}>Toda la deuda</button>
        </div>
      </div>

      {total > 1 && (
        <div className="relative mt-4 h-7">
          <input type="range" min={1} max={total} step={1} value={n} onChange={(e) => onElegir(Number(e.target.value))}
            aria-label="Cantidad de cuotas a pagar" aria-valuetext={`${n} ${n === 1 ? 'cuota' : 'cuotas'}`}
            className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0" />
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 overflow-hidden rounded-full bg-line">
            {vencidas > 0 && <span className="absolute inset-y-0 left-0 bg-danger/25" style={{ width: posV }} />}
            <span className="absolute inset-y-0 left-0 rounded-full bg-teal transition-[width] duration-300 ease-out" style={{ width: pos }} />
          </div>
          <span aria-hidden className="pointer-events-none absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-teal bg-surface shadow-card transition-[left] duration-300 ease-out peer-focus-visible:ring-[3px] peer-focus-visible:ring-teal/30" style={{ left: pos }} />
        </div>
      )}

      {atajos.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-ink-muted">Atajos</span>
          {atajos.map((a) => (
            <button key={a} type="button" aria-pressed={seleccion === a} aria-label={a === 1 ? '1 cuota' : `${a} cuotas`} onClick={() => onElegir(a)}
              className={cn(pill, 'h-8 px-3', seleccion === a ? pillOn : 'border-line bg-surface text-ink hover:border-teal hover:bg-teal-soft/50')}>
              {a === vencidas && vencidas > 3 ? <>Vencidas <b className="num ml-1 font-semibold">{a}</b></> : <span className="num">{a}</span>}
            </button>
          ))}
        </div>
      )}
      {rango && <p className="mt-3 text-xs text-ink-muted">{rango} · <b className="num font-semibold text-ink">{money(cuotas.slice(0, n).reduce((a, c) => a + c.totalPendiente, 0))}</b></p>}
    </div>
  );
}

const pill = 'inline-flex h-9 items-center rounded-full border text-sm transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-teal/30 px-3.5';
const pillOn = 'border-teal bg-teal-soft font-medium text-teal-ink';
const paso = 'grid size-8 place-items-center rounded-full text-ink transition-colors hover:bg-surface-2 disabled:pointer-events-none disabled:opacity-35 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-teal/30';
