import { FileText, Loader2, TriangleAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { lecturasStore, type Lectura } from '@/services/lecturas-store';
import { importe } from './tarjeta-lectura';

const resumen = (l: Lectura) => {
  if (l.estado === 'leyendo') return 'Leyendo…';
  if (l.estado === 'error') return 'No se pudo leer';
  const d = l.datos?.lectura;
  if (!d?.esComprobante) return 'No es un comprobante';
  const id = d.codigoSeguridad ? `cód. ${d.codigoSeguridad}` : d.numeroOperacion && `op. ${d.numeroOperacion}`;
  return [importe(d), d.medio, id].filter(Boolean).join(' · ') || 'Datos leídos';
};
const incompleta = (l: Lectura) => l.estado === 'lista' && (l.datos?.faltantes.length ?? 0) > 0;
const hora = (d: Date) => d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });

function Miniatura({ l }: { l: Lectura }) {
  return (
    <span aria-hidden className="relative grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-line bg-surface-2 text-ink-muted">
      {l.url && l.archivo.type !== 'application/pdf' ? <img src={l.url} alt="" className="size-full object-cover" /> : <FileText className="size-5" />}
      {(l.estado !== 'lista' || incompleta(l)) && (
        <span className="absolute inset-0 grid place-items-center bg-surface/80">
          {l.estado === 'leyendo' ? <Loader2 className="size-5 animate-spin text-teal-ink" /> : <TriangleAlert className={cn('size-5', incompleta(l) ? 'text-warning-ink' : 'text-danger-ink')} />}
        </span>
      )}
    </span>
  );
}

export function Historial({ lista, activa, elegir }: { lista: Lectura[]; activa: string; elegir: (id: string) => void }) {
  return (
    <nav aria-label="Capturas leídas" className="rounded-panel border border-line bg-surface p-3 shadow-card">
      <div className="flex items-center justify-between gap-2 px-1 pb-2.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Capturas de este pago</p>
        <span className="num rounded-full bg-teal-soft px-2 py-0.5 text-xs font-bold text-teal-ink">{lista.length}</span>
      </div>
      <ul className="max-h-80 space-y-1.5 overflow-y-auto">
        {lista.map((l) => (
          <li key={l.id} className={cn('flex items-center gap-1 rounded-card border pr-1 transition-colors', l.id === activa ? 'border-teal bg-teal-soft' : 'border-line hover:bg-surface-2')}>
            <button type="button" aria-current={l.id === activa ? 'true' : undefined} onClick={() => elegir(l.id)} className="flex min-w-0 flex-1 items-center gap-3 p-2 text-left">
              <Miniatura l={l} />
              <span className="min-w-0">
                <span className="num block truncate text-sm font-semibold text-ink">{resumen(l)}</span>
                <span className={cn('block truncate text-xs', incompleta(l) ? 'font-medium text-warning-ink' : 'text-ink-muted')}>{incompleta(l) ? 'No se podrá verificar' : `${hora(l.leidaEn)} · ${l.archivo.name}`}</span>
              </span>
            </button>
            <Button size="iconSm" variant="ghost" aria-label={`Quitar ${l.archivo.name}`} onClick={() => lecturasStore.quitar(l.id)}><X className="size-4" aria-hidden /></Button>
          </li>
        ))}
      </ul>
      <p className="px-1 pt-2.5 text-xs text-ink-muted">No se guardan: se borran al recargar la página.</p>
    </nav>
  );
}
