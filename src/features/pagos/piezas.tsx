import { Download, ReceiptText, ShieldCheck } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { fecha } from '@/lib/dates';
import { money } from '@/lib/format';
import { descargarComprobantePdf, leerComprobante } from '@/lib/pdf-comprobante';
import { NOMBRE_COMPROBANTE, NOMBRE_CORTO, tipoDeComprobante } from '@/lib/tipo-comprobante';
import { cn } from '@/lib/utils';
import { pagosApi, type AplicacionVistaApi, type ComponenteApi, type PagoRegistradoApi } from '@/services/pagos-api';

/** De dónde viene cada operación digital del cobro: Mercado Pago o el POS de la agencia. */
export function EtiquetaProcedencia({ c }: { c: ComponenteApi }) {
  if (c.procedencia === 'MERCADOPAGO') {
    return <span className="inline-flex items-center gap-1 rounded-full border border-success/40 bg-success-soft px-2 py-0.5 text-xs font-medium text-success-ink"><ShieldCheck className="size-3" aria-hidden />Aprobado por Mercado Pago</span>;
  }
  if (c.procedencia === 'POS') {
    return <span className="inline-flex items-center rounded-full border border-line px-2 py-0.5 text-xs font-medium text-ink-muted">POS de la agencia</span>;
  }
  return null;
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
  const tipo = tipoDeComprobante(r.comprobante);
  return (
    <section aria-label="Pago registrado" className="rounded-card border border-success/30 bg-success-soft p-5 text-success-ink">
      <div className="flex items-start gap-3">
        <ReceiptText className="mt-0.5 size-6 shrink-0" aria-hidden />
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{r.repetido ? 'Este pago ya estaba registrado' : 'Pago registrado'}</h2>
          <p className="mt-0.5 text-sm font-medium">{NOMBRE_COMPROBANTE[tipo]} <span className="num font-semibold">{r.comprobante}</span></p>
          <p className="mt-1 text-sm">
            Se aplicaron <b className="num">{money(r.importeAplicado)}</b> con fecha efectiva {fecha(r.fechaEfectiva)}. Saldo pendiente del préstamo: <b className="num">{money(r.saldoPendiente)}</b>.
            {r.repetido && ' No se duplicó ningún cargo.'}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" loading={generando} onClick={() => void descargar(r.pagoId)}><Download className="size-4" aria-hidden />{fallo ? `Regenerar ${NOMBRE_CORTO[tipo]} PDF` : `Descargar ${NOMBRE_CORTO[tipo]} PDF`}</Button>
            <Button asChild><Link to={`/prestamos/${prestamoId}`}>Volver al préstamo</Link></Button>
          </div>
        </div>
      </div>
    </section>
  );
}
