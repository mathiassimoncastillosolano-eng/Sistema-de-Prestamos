import { Banknote, ChevronDown, ChevronUp, CreditCard, FilePlus2, Landmark, QrCode, ReceiptText, Smartphone, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { useMediaQuery } from '@/hooks/use-media-query';
import { fecha } from '@/lib/dates';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { EventoHistorialApi } from '@/services/prestamos-api';

/** Mismos íconos y nombres que el formulario de cobro (cobro-page.tsx), copiados aquí para no tocar esa pantalla. */
const MEDIOS: Record<string, { nombre: string; icono: LucideIcon }> = {
  EFECTIVO: { nombre: 'Efectivo', icono: Banknote },
  MERCADOPAGO: { nombre: 'Mercado Pago', icono: QrCode },
  TARJETA: { nombre: 'Tarjeta', icono: CreditCard },
  YAPE: { nombre: 'Yape', icono: Smartphone },
  TRANSFERENCIA: { nombre: 'Transferencia', icono: Landmark }
};

/** Eventos visibles antes de pulsar «Ver todos». */
const LIMITE = 6;

const hora = (v: string) => v.slice(11, 16);

function Tile({ icono: Icono, className }: { icono: LucideIcon; className: string }) {
  return <span aria-hidden className={cn('grid size-8 shrink-0 place-items-center rounded-lg', className)}><Icono className="size-4" /></span>;
}

function TileEvento({ e }: { e: EventoHistorialApi }) {
  return e.pago
    ? <Tile icono={ReceiptText} className="bg-teal-soft text-teal-ink" />
    : <Tile icono={FilePlus2} className="bg-surface-2 text-ink-muted" />;
}

function MediosDePago({ medios }: { medios: string[] }) {
  if (medios.length === 0) {
    return <span className="text-ink-muted"><span aria-hidden>—</span><span className="sr-only">Sin medio de pago</span></span>;
  }
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
      {medios.map((m) => {
        const info = MEDIOS[m] ?? { nombre: m, icono: Banknote };
        return (
          <li key={m} className="flex items-center gap-2">
            <Tile icono={info.icono} className="bg-surface-2 text-ink-muted" />
            <span className="text-sm font-medium text-ink">{info.nombre}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Detalle({ e }: { e: EventoHistorialApi }) {
  if (!e.pago) return <span className="text-ink">{e.descripcion}</span>;
  return (
    <>
      <span className="num block font-medium text-ink">{`${e.pago.comprobante} · ${money(e.pago.importe)}`}</span>
      <span className="num block text-xs text-ink-muted">{`mora ${money(e.pago.mora)} · cuota ${money(e.pago.cuota)}`}</span>
    </>
  );
}

/**
 * Historial administrativo del préstamo: un evento por fila, el más reciente primero. Los pagos muestran comprobante, importe,
 * desglose y medio de pago con el mismo ícono del formulario de cobro. Todo viene del servidor; aquí no se calcula nada.
 * Estilo de tabla igual al cronograma; en móvil se presenta como tarjetas.
 */
export function HistorialAdministrativo({ eventos }: { eventos: EventoHistorialApi[] }) {
  const escritorio = useMediaQuery('(min-width: 768px)');
  const [todos, setTodos] = useState(false);
  const visibles = todos ? eventos : eventos.slice(0, LIMITE);
  const ocultos = eventos.length - LIMITE;
  const celda = 'px-3 py-2.5 align-middle first:pl-4 last:pr-4';

  return (
    <Card className="mt-5 overflow-hidden">
      <CardHeader title="Historial administrativo" description="Eventos registrados por el sistema para este préstamo" className="pb-4" />
      {eventos.length === 0 ? (
        <p className="px-4 pb-6 text-center text-sm text-ink-muted">Sin movimientos administrativos registrados.</p>
      ) : escritorio ? (
        <table className="w-full border-collapse text-sm" aria-label="Historial administrativo">
          <thead className="bg-surface-2/70 text-left text-xs font-medium text-ink-muted">
            <tr>
              <th scope="col" className={celda}>Fecha</th>
              <th scope="col" className={celda}>Evento</th>
              <th scope="col" className={celda}>Detalle</th>
              <th scope="col" className={celda}>Medio de pago</th>
              <th scope="col" className={celda}>Registrado por</th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((e, i) => (
              <tr key={`${e.fechaHora}-${i}`} className="border-t border-line transition-colors hover:bg-surface-2/40">
                <td className={cn(celda, 'whitespace-nowrap')}>
                  <span className="block text-ink">{fecha(e.fechaHora.slice(0, 10))}</span>
                  <span className="num block text-xs text-ink-muted">{hora(e.fechaHora)}</span>
                </td>
                <td className={celda}>
                  <span className="flex items-center gap-2.5"><TileEvento e={e} /><span className="font-medium text-ink">{e.tipo}</span></span>
                </td>
                <td className={cn(celda, 'min-w-0')}><Detalle e={e} /></td>
                <td className={celda}>{e.pago ? <MediosDePago medios={e.pago.medios} /> : <MediosDePago medios={[]} />}</td>
                <td className={cn(celda, 'whitespace-nowrap text-ink-muted')}>{e.usuario}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <ol className="divide-y divide-line border-t border-line" aria-label="Historial administrativo">
          {visibles.map((e, i) => (
            <li key={`${e.fechaHora}-${i}`} className="space-y-2.5 p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2.5"><TileEvento e={e} /><span className="text-sm font-medium text-ink">{e.tipo}</span></span>
                <span className="num text-xs text-ink-muted">{`${fecha(e.fechaHora.slice(0, 10))} · ${hora(e.fechaHora)}`}</span>
              </div>
              <p className="text-sm"><Detalle e={e} /></p>
              {e.pago && <MediosDePago medios={e.pago.medios} />}
              <p className="text-xs text-ink-muted">Registrado por {e.usuario}</p>
            </li>
          ))}
        </ol>
      )}
      {ocultos > 0 && (
        <div className="border-t border-line p-3 text-center">
          <Button variant="ghost" size="sm" aria-expanded={todos} onClick={() => setTodos((v) => !v)}>
            {todos ? <>Ver menos<ChevronUp className="size-4" aria-hidden /></> : <>{`Ver todos los eventos (${ocultos} más)`}<ChevronDown className="size-4" aria-hidden /></>}
          </Button>
        </div>
      )}
    </Card>
  );
}