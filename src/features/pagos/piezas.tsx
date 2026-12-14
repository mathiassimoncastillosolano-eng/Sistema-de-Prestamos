import { Download, FlaskConical, ReceiptText, ShieldCheck } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { fecha } from '@/lib/dates';
import { money } from '@/lib/format';
import { descargarComprobantePdf, leerComprobante } from '@/lib/pdf-comprobante';
import { cn } from '@/lib/utils';
import { pagosApi, type AplicacionVistaApi, type ComponenteApi, type PagoRegistradoApi } from '@/services/pagos-api';

/** De dónde viene cada operación digital del cobro: Mercado Pago, el POS de la agencia o una simulación. */
export function EtiquetaProcedencia({ c }: { c: ComponenteApi }) {
  if (c.procedencia === 'MERCADOPAGO') {
    return <span className="inline-flex items-center gap-1 rounded-full border border-success/40 bg-success-soft px-2 py-0.5 text-xs font-medium text-success-ink"><ShieldCheck className="size-3" aria-hidden />Aprobado por Mercado Pago</span>;
  }
  if (c.procedencia === 'POS') {
    return <span className="inline-flex items-center rounded-full border border-line px-2 py-0.5 text-xs font-medium text-ink-muted">POS de la agencia</span>;
  }
  return <span className="inline-flex items-center rounded-full border border-warning/40 bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning-ink">Simulado</span>;
}

/** Aviso permanente de que ningún cobro es real. Siempre visible en los flujos de pago. */
export function AvisoSimulacion({ className, children }: { className?: string; children?: ReactNode }) {
  return (
    <p role="note" className={cn('flex items-start gap-2 rounded-control border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-warning-ink', className)}>
      <FlaskConical className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span><b className="font-semibold">Simulación: no realiza un cobro real.</b> {children ?? 'No se mueve dinero ni se contacta a ningún banco; el saldo del préstamo sí se actualiza y queda guardado.'}</span>
    </p>
  );
}

/** Fila etiqueta/valor alineada: los importes comparten columna y se leen de un vistazo. */
export function Linea({ k, v, fuerte, tono, ayuda }: { k: ReactNode; v: ReactNode; fuerte?: boolean; tono?: 'ok' | 'alerta' | 'neutro'; ayuda?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className={cn('text-sm', fuerte ? 'font-semibold text-ink' : 'text-ink-muted')}>{k}{ayuda && <span className="block text-xs font-normal text-ink-muted">{ayuda}</span>}</dt>
      <dd className={cn('num shrink-0 text-right tabular-nums', fuerte ? 'text-lg font-semibold' : 'text-sm font-medium', tono === 'ok' ? 'text-success-ink' : tono === 'alerta' ? 'text-danger-ink' : 'text-ink')}>{v}</dd>
    </div>
  );
}

/** Aplicación del abono cuota por cuota: primero la mora devengada, después el importe contractual. */
export function TablaAplicacion({ filas }: { filas: AplicacionVistaApi[] }) {
  if (filas.length === 0) return <p className="text-sm text-ink-muted">Indica un importe para ver cómo se aplica a cada cuota.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[34rem] border-collapse text-sm" aria-label="Aplicación del abono por cuota">
        <thead className="text-left text-xs font-medium text-ink-muted">
          <tr>
            <th scope="col" className="py-2 pr-3">Cuota</th><th scope="col" className="px-3 text-right">A mora</th><th scope="col" className="px-3 text-right">A la cuota</th>
            <th scope="col" className="px-3 text-right">Mora que queda</th><th scope="col" className="pl-3 text-right">Saldo de la cuota</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((a) => (
            <tr key={a.cuota} className="border-t border-line align-top">
              <td className="py-2 pr-3"><span className="num font-medium text-ink">{a.cuota}</span><span className="block text-xs text-ink-muted">vence {fecha(a.vencimiento)}</span></td>
              <td className="num px-3 py-2 text-right">{money(a.aMora)}</td>
              <td className="num px-3 py-2 text-right font-medium">{money(a.aCuota)}</td>
              <td className="num px-3 py-2 text-right text-ink-muted">{money(a.moraPendienteDespues)}</td>
              <td className="num py-2 pl-3 text-right">
                {a.saldoCuotaDespues === 0 && a.moraPendienteDespues === 0 ? <span className="font-medium text-success-ink">Pagada</span> : money(a.saldoCuotaDespues)}
                {a.pausaMoraHasta && <span className="block text-xs font-normal text-ink-muted">sin nueva mora hasta el {fecha(a.pausaMoraHasta)}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Descarga (o regenera) el comprobante a partir del JSON guardado: el número y los datos son los originales. */
export function useDescargaComprobante() {
  const [generando, setGenerando] = useState(false);
  const [fallo, setFallo] = useState(false);
  const descargar = async (pagoId: string) => {
    if (generando) return;
    setGenerando(true);
    setFallo(false);
    try {
      const c = await pagosApi.comprobante(pagoId);
      await descargarComprobantePdf(leerComprobante(c.datos));
      toast.success(`Comprobante ${c.numero} descargado`);
    } catch {
      setFallo(true);
      toast.error('No se pudo generar el PDF. El pago sigue registrado: puedes volver a generarlo.');
    } finally {
      setGenerando(false);
    }
  };
  return { generando, fallo, descargar };
}

/** Confirmación final: el pago ya está guardado; el PDF puede regenerarse cuantas veces haga falta. */
export function PagoConfirmado({ r, prestamoId }: { r: PagoRegistradoApi; prestamoId: string }) {
  const { generando, fallo, descargar } = useDescargaComprobante();
  return (
    <section aria-label="Pago registrado" className="rounded-card border border-success/30 bg-success-soft p-5 text-success-ink">
      <div className="flex items-start gap-3">
        <ReceiptText className="mt-0.5 size-6 shrink-0" aria-hidden />
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{r.repetido ? 'Este pago ya estaba registrado' : 'Pago registrado'} · {r.comprobante}</h2>
          <p className="mt-1 text-sm">
            Se aplicaron <b className="num">{money(r.importeAplicado)}</b> con fecha efectiva {fecha(r.fechaEfectiva)}. Saldo pendiente del préstamo: <b className="num">{money(r.saldoPendiente)}</b>.
            {r.repetido && ' No se duplicó ningún cargo.'}
          </p>
          <p className="mt-1 text-xs">Operación simulada: el comprobante lo indica y no es una boleta ni factura.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" loading={generando} onClick={() => void descargar(r.pagoId)}><Download className="size-4" aria-hidden />{fallo ? 'Regenerar comprobante PDF' : 'Descargar comprobante PDF'}</Button>
            <Button asChild><Link to={`/prestamos/${prestamoId}`}>Volver al préstamo</Link></Button>
          </div>
        </div>
      </div>
    </section>
  );
}

/** QR de DEMOSTRACIÓN: patrón decorativo derivado de la referencia ficticia. No codifica ningún destino de cobro. */
export function QrDemo({ semilla }: { semilla: string }) {
  const n = 21;
  let h = 2166136261;
  for (const ch of semilla) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const celdas: boolean[] = [];
  for (let i = 0; i < n * n; i++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    celdas.push((h & 1) === 1);
  }
  const buscador = (x: number, y: number) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
  const marco = (x: number, y: number) => {
    const lx = x < 7 ? x : x >= n - 7 ? x - (n - 7) : -1;
    const ly = y < 7 ? y : y >= n - 7 ? y - (n - 7) : -1;
    return lx === 0 || lx === 6 || ly === 0 || ly === 6 || (lx >= 2 && lx <= 4 && ly >= 2 && ly <= 4);
  };
  return (
    <div className="relative w-32 shrink-0" role="img" aria-label="Código QR de demostración, sin destino de cobro real">
      <svg viewBox={`0 0 ${n} ${n}`} className="w-full rounded-control border border-line bg-white p-1.5" shapeRendering="crispEdges">
        {celdas.map((on, i) => {
          const x = i % n, y = Math.floor(i / n);
          const lleno = buscador(x, y) ? marco(x, y) : on;
          return lleno ? <rect key={i} x={x} y={y} width="1" height="1" fill="#0b172a" /> : null;
        })}
      </svg>
      <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 bg-warning-soft/95 py-0.5 text-center text-[0.625rem] font-bold uppercase tracking-wider text-warning-ink">Demo · no cobra</span>
    </div>
  );
}
