import {
  ArrowLeft, Ban, BadgeCheck, CircleSlash, Copy, Download, FileWarning, HandCoins, Link2, PartyPopper, SearchX, ShieldCheck,
  Landmark, Trash2, UserX, UsersRound, WifiOff, type LucideIcon
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatedNumber } from '@/components/data-display/animated-number';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { fecha } from '@/lib/dates';
import { money } from '@/lib/format';
import { NOMBRE_COMPROBANTE, NOMBRE_CORTO, tipoDeComprobante } from '@/lib/tipo-comprobante';
import { cn } from '@/lib/utils';
import type { Lectura } from '@/services/lecturas-store';
import type {
  EstadoOperacionVoucher, OperacionVerificadaApi, ResumenVoucherApi, VerificacionVoucherApi, VoucherAsociadoApi
} from '@/services/pagos-api';
import { TablaAplicacion, useDescargaComprobante } from './piezas';

/*
 * Pasos 3 y 4 del pago con voucher: verificación (Yape y Plin en NotiPagos; transferencias y depósitos a la cuenta BCP con la
 * constancia) y asociación. Todo importe sale del servidor; aquí solo se muestra.
 */

const ESTADOS: Record<EstadoOperacionVoucher, { t: string; i: LucideIcon; tono: 'ok' | 'mal' | 'aviso' }> = {
  VERIFICADA: { t: 'Verificada', i: BadgeCheck, tono: 'ok' },
  NO_ENCONTRADA: { t: 'No encontrada', i: SearchX, tono: 'mal' },
  YA_UTILIZADA: { t: 'Ya utilizada', i: Ban, tono: 'mal' },
  REPETIDA: { t: 'Repetida', i: Copy, tono: 'aviso' },
  DATOS_INCOMPLETOS: { t: 'Datos incompletos', i: FileWarning, tono: 'aviso' },
  DESTINO_INCORRECTO: { t: 'Otro destinatario', i: UserX, tono: 'mal' },
  SOBRANTE: { t: 'No hace falta', i: CircleSlash, tono: 'aviso' },
  AMBIGUA: { t: 'Varias coincidencias', i: UsersRound, tono: 'aviso' },
  SIN_RESPUESTA: { t: 'Sin respuesta', i: WifiOff, tono: 'aviso' }
};
const TONO = {
  ok: 'border-success/40 bg-success-soft text-success-ink',
  mal: 'border-danger/40 bg-danger-soft text-danger-ink',
  aviso: 'border-warning/40 bg-warning-soft text-warning-ink'
};

const numero = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 2 });
export const cuotasTexto = (n: number) => `${numero.format(n)} ${n === 1 ? 'cuota' : 'cuotas'}`;
/** «2026-12-13T09:58» → «13 dic 2026 · 09:58». */
const momento = (v: string | null) => (v ? `${fecha(v.slice(0, 10))} · ${v.slice(11, 16)}` : 'Sin fecha');

// ------------------------------------------------------------------------------------------------ barra de verificación

/** Barra inferior del paso de capturas: total leído y el botón para verificar. */
export function BarraVerificacion({ cantidad, total, bloqueo, verificando, alVerificar }: {
  cantidad: number; total: number; bloqueo: string | null; verificando: boolean; alVerificar: () => void;
}) {
  return (
    <section aria-label="Verificación" className="voucher-noche sticky bottom-3 z-10 mt-5 overflow-hidden rounded-panel text-white shadow-pop">
      <div className="flex flex-wrap items-center gap-4 px-5 py-4 sm:px-6">
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/10 text-[#2fe0c8]"><ShieldCheck className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-wider text-[#b9c9dc]">{cantidad === 1 ? '1 captura leída' : `${cantidad} capturas leídas`}</p>
          <p className="num text-xl font-bold tracking-tight"><AnimatedNumber value={total} format={(n) => money(n)} /></p>
          <p className="text-xs text-[#b9c9dc]">{bloqueo ?? 'Yape y Plin se confirman en NotiPagos; las transferencias y depósitos a la cuenta BCP, con la constancia. No se registra nada todavía.'}</p>
        </div>
        <Button size="lg" loading={verificando} disabled={!!bloqueo} onClick={alVerificar}
          className="bg-[#2fe0c8] font-semibold text-[#0b1830] shadow-pop hover:bg-[#51d6c5] disabled:opacity-60">
          <ShieldCheck className="size-4" aria-hidden />Verificar pagos
        </Button>
      </div>
      {verificando && <div aria-hidden className="voucher-barra h-1 bg-white/10" />}
    </section>
  );
}

// ------------------------------------------------------------------------------------------------ resultado

function Operacion({ o, lectura, alQuitar }: { o: OperacionVerificadaApi; lectura?: Lectura; alQuitar?: () => void }) {
  const e = ESTADOS[o.estado];
  const Icono = e.i;
  const imagen = lectura?.url && lectura.archivo.type !== 'application/pdf' ? lectura.url : null;
  return (
    <li className={cn('animate-rise rounded-card border bg-surface p-3.5 shadow-card transition-shadow hover:shadow-pop', o.estado === 'VERIFICADA' ? 'border-success/40' : e.tono === 'mal' ? 'border-danger/40' : 'border-warning/40')}>
      <div className="flex items-start gap-3">
        <span aria-hidden className="relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl border border-line bg-surface-2">
          {imagen ? <img src={imagen} alt="" className="size-full object-cover" /> : <FileWarning className="size-5 text-ink-muted" />}
          <span className={cn('absolute -bottom-0.5 -right-0.5 grid size-6 place-items-center rounded-full border-2 border-surface', o.estado === 'VERIFICADA' ? 'bg-success text-white' : e.tono === 'mal' ? 'bg-danger text-white' : 'bg-warning text-white')}><Icono className="size-3.5" /></span>
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="num text-base font-bold text-ink">{o.monto === null ? 'Monto ilegible' : money(o.monto)}</p>
            {o.medio && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs font-semibold text-ink-muted">{o.medio}</span>}
            {o.verificacion && (o.estado === 'VERIFICADA' || o.estado === 'SOBRANTE') && (
              <span className="inline-flex items-center gap-1 rounded-full bg-info-soft px-2 py-0.5 text-xs font-semibold text-info-ink">
                {o.verificacion === 'CONSTANCIA' ? <><Landmark className="size-3" aria-hidden />Constancia bancaria</> : <><ShieldCheck className="size-3" aria-hidden />NotiPagos</>}
              </span>
            )}
            <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold', TONO[e.tono])}>{e.t}</span>
          </div>
          <p className="num text-xs text-ink-muted">{momento(o.fechaHora)}{o.codigoSeguridad ? ` · código ${o.codigoSeguridad}` : o.numeroOperacion && ` · op. ${o.numeroOperacion}`}{o.remitente && ` · de ${o.remitente}`}</p>
          <p className={cn('mt-1 text-sm', o.estado === 'VERIFICADA' ? 'text-ink-muted' : e.tono === 'mal' ? 'text-danger-ink' : 'text-warning-ink')}>{o.mensaje}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {o.importeAplicado !== null && (
            <p className="text-right"><span className="block text-xs text-ink-muted">Se aplica</span><span className="num font-semibold text-success-ink">{money(o.importeAplicado)}</span></p>
          )}
          {o.estado !== 'VERIFICADA' && alQuitar && (
            <Button size="sm" variant="ghost" onClick={alQuitar}><Trash2 className="size-4" aria-hidden />Quitar captura</Button>
          )}
        </div>
      </div>
    </li>
  );
}

function Indicador({ k, v, ayuda, tono }: { k: string; v: number; ayuda?: string; tono?: 'ok' | 'alerta' }) {
  return (
    <div className="rounded-card border border-line bg-surface px-3.5 py-2.5 shadow-card">
      <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">{k}</p>
      <p className={cn('num mt-0.5 text-lg font-bold tracking-tight', tono === 'ok' ? 'text-success-ink' : tono === 'alerta' ? 'text-danger-ink' : 'text-ink')}>
        <AnimatedNumber value={v} format={(n) => money(n)} />
      </p>
      {ayuda && <p className="mt-0.5 text-xs text-ink-muted">{ayuda}</p>}
    </div>
  );
}

/** Cuánto cubre el abono: la deuda de antes, lo aplicado y lo que queda, con las cuotas cubiertas. */
function Cobertura({ r }: { r: ResumenVoucherApi }) {
  const porcentaje = r.deudaAntes > 0 ? Math.min(100, (r.importeAplicado / r.deudaAntes) * 100) : 0;
  return (
    <section aria-label="Resumen del abono" className="overflow-hidden rounded-panel border border-line bg-surface shadow-card">
      <div className="voucher-noche relative px-5 py-4 text-white sm:px-6">
        <HandCoins aria-hidden className="pointer-events-none absolute -right-3 -top-3 size-24 text-white/[0.05]" />
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#2fe0c8]">Total abonado</p>
        <p className="num text-3xl font-bold tracking-tight"><AnimatedNumber value={r.totalAbonado} format={(n) => money(n)} /></p>
        <p className="mt-1 text-sm text-[#b9c9dc]">Fecha efectiva del pago: <b className="text-white">{fecha(r.fechaEfectiva)}</b> (la del pago más reciente)</p>
        <div className="mt-3">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="font-semibold">Cubre {cuotasTexto(r.cuotasCubiertas)}</span>
            <span className="num text-[#b9c9dc]">{Math.round(porcentaje)}% de la deuda</span>
          </div>
          <div aria-hidden className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
            <span className="block h-full rounded-full bg-gradient-to-r from-[#2fe0c8] to-[#7ef0de] transition-[width] duration-700" style={{ width: `${porcentaje}%` }} />
          </div>
          {r.cuotasSaldadas > 0 && <p className="mt-2 text-xs text-[#b9c9dc]">{r.cuotasSaldadas === 1 ? '1 cuota queda pagada por completo.' : `${r.cuotasSaldadas} cuotas quedan pagadas por completo.`}</p>}
        </div>
      </div>
      <div className="space-y-4 p-5 sm:p-6">
        <div className="grid gap-3 sm:grid-cols-3">
          <Indicador k="Deuda actual" v={r.deudaAntes} ayuda={`Con mora al ${fecha(r.fechaEfectiva)}`} />
          <Indicador k="Se aplica" v={r.importeAplicado} ayuda={`${money(r.totalMora)} a mora · ${money(r.totalCuota)} a cuotas`} tono="ok" />
          <Indicador k="Deuda restante" v={r.deudaDespues} ayuda={r.deudaDespues === 0 ? 'El préstamo queda sin deuda' : 'Después de este pago'} tono={r.deudaDespues === 0 ? 'ok' : undefined} />
        </div>
        {r.excedente > 0 && (
          <p role="note" className="flex items-start gap-2 rounded-control border border-warning/40 bg-warning-soft px-3 py-2.5 text-sm text-warning-ink">
            <HandCoins className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span><b className="num font-semibold">{money(r.excedente)}</b> superan la deuda: no se aplican y se devuelven al cliente.</span>
          </p>
        )}
        <div>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-teal-ink">Aplicación por cuota (mora primero)</h3>
          <TablaAplicacion filas={r.aplicaciones} />
        </div>
      </div>
    </section>
  );
}

/** Resultado de la verificación: estado de cada captura y, si hay verificadas, el cálculo del abono. */
export function ResultadoVerificacion({ v, lecturas, asociando, alQuitar, alVolver, alAsociar }: {
  v: VerificacionVoucherApi; lecturas: Lectura[]; asociando: boolean;
  alQuitar: (id: string) => void; alVolver: () => void; alAsociar: () => void;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const r = v.resumen;
  const pendientes = v.operaciones.filter((o) => o.estado !== 'VERIFICADA').length;
  return (
    <div className="space-y-5">
      <section aria-label="Resultado de la verificación" className={cn('animate-rise flex flex-wrap items-center gap-3 rounded-panel border px-5 py-3.5 shadow-card', v.lista ? 'border-success/40 bg-success-soft' : 'border-warning/40 bg-warning-soft')}>
        <span aria-hidden className={cn('grid size-10 shrink-0 animate-pop place-items-center rounded-xl text-white', v.lista ? 'bg-success' : 'bg-warning')}>
          {v.lista ? <BadgeCheck className="size-5" /> : <FileWarning className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className={cn('text-base font-bold tracking-tight', v.lista ? 'text-success-ink' : 'text-warning-ink')}>
            {v.lista ? (v.operaciones.length === 1 ? 'Pago verificado' : `${v.operaciones.length} pagos verificados`) : `${pendientes} de ${v.operaciones.length} capturas por revisar`}
          </h2>
          <p className={cn('text-sm', v.lista ? 'text-success-ink' : 'text-warning-ink')}>
            {v.lista ? 'Revisa el cálculo y asocia el pago. Hasta entonces no se registra nada.' : 'Quita las capturas marcadas y verifica otra vez. No se registró nada.'}
          </p>
        </div>
        <Button onClick={alVolver}><ArrowLeft className="size-4" aria-hidden />Volver a las capturas</Button>
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <section aria-label="Capturas verificadas">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">Capturas</h3>
          <ul className="space-y-2.5">
            {v.operaciones.map((o) => {
              const l = lecturas[o.indice];
              return <Operacion key={o.indice} o={o} lectura={l} alQuitar={l ? () => alQuitar(l.id) : undefined} />;
            })}
          </ul>
        </section>
        {r ? <Cobertura r={r} /> : (
          <section className="rounded-panel border border-dashed border-line p-8 text-center text-sm text-ink-muted">Ninguna captura quedó verificada: no hay nada que aplicar.</section>
        )}
      </div>

      {v.lista && r && (
        <section aria-label="Asociar pago" className="voucher-noche sticky bottom-3 z-10 flex flex-wrap items-center gap-4 rounded-panel px-5 py-4 text-white shadow-pop sm:px-6">
          <div className="min-w-0 flex-1">
            <p className="text-xs uppercase tracking-wider text-[#b9c9dc]">Se registrará un pago de</p>
            <p className="num text-xl font-bold">{money(r.importeAplicado)}</p>
          </div>
          <Button size="lg" loading={asociando} onClick={() => setConfirmar(true)} className="bg-[#2fe0c8] font-semibold text-[#0b1830] shadow-pop hover:bg-[#51d6c5]">
            <Link2 className="size-4" aria-hidden />Asociar pago
          </Button>
        </section>
      )}

      {r && (
        <Modal open={confirmar} onOpenChange={setConfirmar} title="¿Asociar este pago al préstamo?"
          description="Se registra el pago, se actualiza la deuda y se genera el comprobante. No se puede deshacer."
          footer={(
            <div className="flex justify-end gap-2">
              <Button onClick={() => setConfirmar(false)}>Cancelar</Button>
              <Button variant="primary" loading={asociando} onClick={() => { setConfirmar(false); alAsociar(); }}><Link2 className="size-4" aria-hidden />Sí, asociar pago</Button>
            </div>
          )}>
          <dl className="divide-y divide-line text-sm">
            {[['Pagos verificados', String(v.operaciones.length)], ['Total abonado', money(r.totalAbonado)], ['Se aplica a la deuda', money(r.importeAplicado)],
              ['Fecha efectiva', fecha(r.fechaEfectiva)], ['Deuda restante', money(r.deudaDespues)],
              ...(r.excedente > 0 ? [['A devolver al cliente', money(r.excedente)]] : [])].map(([k, val]) => (
              <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-ink-muted">{k}</dt><dd className="num font-semibold text-ink">{val}</dd></div>
            ))}
          </dl>
        </Modal>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ pago asociado

export function PagoAsociado({ r, prestamoId }: { r: VoucherAsociadoApi; prestamoId: string }) {
  const { generando, fallo, descargar } = useDescargaComprobante();
  const p = r.pago;
  const tipo = tipoDeComprobante(p.comprobante);
  return (
    <section aria-label="Pago asociado" className="animate-rise overflow-hidden rounded-panel border border-success/40 bg-surface shadow-pop">
      <div className="voucher-noche relative flex flex-col items-center px-6 py-6 text-center text-white">
        <span aria-hidden className="relative mb-3 grid size-14 place-items-center">
          <span className="voucher-pulso absolute inset-0 rounded-full border border-[#2fe0c8]/50" />
          <span className="grid size-12 animate-pop place-items-center rounded-xl bg-[#2fe0c8] text-[#0b1830]"><PartyPopper className="size-6" /></span>
        </span>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#2fe0c8]">{p.repetido ? 'Este pago ya estaba asociado' : 'Pago asociado'}</p>
        <h2 className="mt-1 text-xl font-bold tracking-tight">{p.comprobante}</h2>
        <p className="text-sm text-[#b9c9dc]">{NOMBRE_COMPROBANTE[tipo]}</p>
        <p className="num mt-2 text-3xl font-bold tracking-tight"><AnimatedNumber value={p.importeAplicado} format={(n) => money(n)} /></p>
        <p className="mt-2 text-sm text-[#b9c9dc]">
          {r.operaciones === 1 ? '1 pago verificado' : `${r.operaciones} pagos verificados`} · fecha efectiva {fecha(p.fechaEfectiva)}
        </p>
      </div>
      <div className="space-y-4 p-5 sm:p-6">
        <div className="grid gap-3 sm:grid-cols-3">
          <Indicador k="Total abonado" v={r.totalAbonado} />
          <Indicador k="Aplicado a la deuda" v={p.importeAplicado} tono="ok" />
          <Indicador k="Saldo pendiente" v={p.saldoPendiente} tono={p.saldoPendiente === 0 ? 'ok' : undefined} ayuda={p.saldoPendiente === 0 ? 'El préstamo queda sin deuda' : undefined} />
        </div>
        {r.excedente > 0 && (
          <p role="note" className="flex items-start gap-2 rounded-control border border-warning/40 bg-warning-soft px-3 py-2.5 text-sm text-warning-ink">
            <HandCoins className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>Devuelve al cliente <b className="num font-semibold">{money(r.excedente)}</b>: superaron la deuda y no se aplicaron.</span>
          </p>
        )}
        {p.repetido && <p className="text-sm text-ink-muted">No se duplicó nada: es el mismo pago registrado antes.</p>}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" loading={generando} onClick={() => void descargar(p.pagoId)}><Download className="size-4" aria-hidden />{fallo ? `Regenerar ${NOMBRE_CORTO[tipo]} PDF` : `Descargar ${NOMBRE_CORTO[tipo]} PDF`}</Button>
          <Button asChild><Link to={`/prestamos/${prestamoId}`}>Volver al préstamo</Link></Button>
        </div>
      </div>
    </section>
  );
}
