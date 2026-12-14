import type { ColumnDef } from '@tanstack/react-table';
import { Link } from 'react-router-dom';
import { fecha } from '@/lib/dates';
import { money } from '@/lib/format';
import type { PrestamoListadoApi } from '@/services/prestamos-api';
import { BadgeExtrajudicial } from './extrajudicial';
import { SenalBadge, textoSenalPrestamo } from './senal';
import { MenuAccionesPrestamo } from './loan-actions';
import { codigoPrestamo } from './loan-utils';
import type { useAccionesPrestamo } from './use-contrato';

const ORDEN_SENAL = ['ROJO', 'AMARILLO', 'VERDE', 'NEUTRO', 'NEGRO'];
const sinDato = <span className="text-ink-subtle" aria-label="No aplica">—</span>;
const plural = (n: number) => `${n} ${n === 1 ? 'cuota vencida' : 'cuotas vencidas'}`;

/** Texto en el que busca el listado: código (PR-1001 o 1001), nombre del cliente y su documento. */
export const textoBusquedaPrestamo = (p: PrestamoListadoApi) =>
  [codigoPrestamo(p.numero), String(p.numero), p.clienteNombre, p.clienteNumeroDocumento].join(' ');

/**
 * Columnas del listado de préstamos (datos reales del servidor). La fila completa es clicable y se activa con teclado; el
 * código es además un enlace real. No hay icono de ojo. Para que la tabla quepa sin scroll horizontal comparten celda código
 * y fecha, cliente y documento, agencia y asesor, y deuda total y mora. Los nombres nunca se cortan: si no caben, pasan a
 * una segunda línea.
 */
export function columnasPrestamo(acciones: ReturnType<typeof useAccionesPrestamo>): ColumnDef<PrestamoListadoApi>[] {
  return [
    {
      id: 'codigo', header: 'Préstamo', accessorFn: (p) => p.numero, meta: { className: 'w-[7rem]' },
      cell: ({ row: { original: p } }) => (
        <div>
          <Link to={`/prestamos/${p.id}`} className="num whitespace-nowrap font-semibold text-teal-ink hover:underline">{codigoPrestamo(p.numero)}</Link>
          <p className="num whitespace-nowrap text-xs text-ink-muted" title="Fecha del préstamo">{fecha(p.fechaDesembolso)}</p>
        </div>
      )
    },
    {
      id: 'cliente', header: 'Cliente', accessorFn: (p) => p.clienteNombre,
      cell: ({ row: { original: p } }) => (
        <div className="min-w-[11rem]">
          <p className="text-pretty font-semibold leading-snug text-ink [overflow-wrap:anywhere]">{p.clienteNombre}</p>
          <p className="num mt-0.5 whitespace-nowrap text-xs text-ink-muted">{p.clienteTipoDocumento} {p.clienteNumeroDocumento}</p>
          <p className="mt-0.5 text-pretty text-xs text-ink-subtle min-[1400px]:hidden">{p.agenciaNombre} · {p.asesorNombre}</p>
        </div>
      )
    },
    {
      id: 'responsable', header: 'Agencia / asesor', accessorFn: (p) => `${p.agenciaNombre} ${p.asesorNombre}`, meta: { className: 'hidden min-[1400px]:table-cell' },
      cell: ({ row: { original: p } }) => (
        <div className="min-w-[7rem]">
          <p className="text-pretty leading-snug text-ink">{p.agenciaNombre}</p>
          <p className="mt-0.5 text-pretty text-xs text-ink-muted">{p.asesorNombre}</p>
        </div>
      )
    },
    { id: 'capital', header: 'Capital', accessorFn: (p) => p.capital, meta: { derecha: true, className: 'hidden min-[1800px]:table-cell' }, cell: ({ row: { original: p } }) => money(p.capital) },
    { id: 'capitalPend', header: 'Cap. pend.', accessorFn: (p) => p.capitalPendiente, meta: { derecha: true, descripcion: 'Capital que aún no figura como pagado' }, cell: ({ row: { original: p } }) => money(p.capitalPendiente) },
    {
      id: 'pendiente', header: 'Deuda total', accessorFn: (p) => p.deudaTotal,
      meta: { derecha: true, descripcion: 'Cuotas pendientes (capital + intereses) más la mora pendiente al cierre de ayer, que se indica debajo' },
      cell: ({ row: { original: p } }) => (
        <div>
          <p className="font-semibold text-ink">{money(p.deudaTotal)}</p>
          {p.moraPendiente > 0
            ? <p className="mt-0.5 text-xs font-medium text-danger-ink">{money(p.moraPendiente)} de mora</p>
            : <p className="mt-0.5 text-xs text-ink-subtle">Sin mora</p>}
        </div>
      )
    },
    {
      id: 'proxima', header: 'Próx. venc.', accessorFn: (p) => p.proximoVencimiento ?? '9999-12-31',
      cell: ({ row: { original: p } }) => <span className="num whitespace-nowrap">{p.proximoVencimiento ? fecha(p.proximoVencimiento) : sinDato}</span>
    },
    {
      id: 'estado', header: 'Estado', accessorFn: (p) => p.senal, filterFn: 'equalsString',
      sortingFn: (a, b) => ORDEN_SENAL.indexOf(a.original.senal) - ORDEN_SENAL.indexOf(b.original.senal),
      cell: ({ row: { original: p } }) => (
        <div className="flex flex-col items-start gap-1">
          {p.situacionJudicial === 'EXTRAJUDICIAL' ? <BadgeExtrajudicial /> : <SenalBadge senal={p.senal} texto={textoSenalPrestamo(p.senal, p.estado)} />}
          {p.cuotasVencidas > 0 && <span className="num text-xs text-ink-muted">{plural(p.cuotasVencidas)}</span>}
        </div>
      )
    },
    {
      id: 'acciones', header: () => <span className="sr-only">Acciones</span>, enableSorting: false, meta: { className: 'w-10' },
      cell: ({ row: { original: p } }) => <MenuAccionesPrestamo id={p.id} numero={p.numero} acciones={acciones} />
    }
  ];
}

/** Tarjeta móvil: toda la tarjeta es un enlace al detalle. */
export function TarjetaPrestamo({ p, acciones }: { p: PrestamoListadoApi; acciones: ReturnType<typeof useAccionesPrestamo> }) {
  return (
    <div className="relative h-full bg-surface">
    <Link to={`/prestamos/${p.id}`} className="block h-full space-y-2.5 p-4 pb-12 transition-colors hover:bg-surface-2/60 active:bg-surface-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="num font-semibold text-teal-ink">{codigoPrestamo(p.numero)}</p>
          <p className="text-pretty text-sm font-semibold leading-snug text-ink [overflow-wrap:anywhere]">{p.clienteNombre}</p>
          <p className="num text-xs text-ink-muted">{p.clienteTipoDocumento} {p.clienteNumeroDocumento}</p>
          <p className="text-pretty text-xs text-ink-subtle">{p.agenciaNombre} · {p.asesorNombre}</p>
        </div>
        {p.situacionJudicial === 'EXTRAJUDICIAL' ? <BadgeExtrajudicial className="shrink-0" /> : <SenalBadge senal={p.senal} texto={textoSenalPrestamo(p.senal, p.estado)} className="shrink-0" />}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
        <div><dt className="text-xs text-ink-muted">Capital</dt><dd className="num text-ink">{money(p.capital)}</dd></div>
        <div><dt className="text-xs text-ink-muted">Cap. pendiente</dt><dd className="num text-ink">{money(p.capitalPendiente)}</dd></div>
        <div><dt className="text-xs text-ink-muted">Deuda total</dt><dd className="num font-medium text-ink">{money(p.deudaTotal)}</dd></div>
        <div><dt className="text-xs text-ink-muted">Próx. vencimiento</dt><dd className="text-ink">{p.proximoVencimiento ? fecha(p.proximoVencimiento) : '—'}</dd></div>
      </dl>
      {p.cuotasVencidas > 0 && <p className="num text-xs font-medium text-danger-ink">{plural(p.cuotasVencidas)}{p.moraPendiente > 0 ? ` · mora ${money(p.moraPendiente)}` : ''}</p>}
    </Link>
    <div className="absolute bottom-2 right-2"><MenuAccionesPrestamo id={p.id} numero={p.numero} acciones={acciones} /></div>
    </div>
  );
}
