import { ArrowRight, Copy, Hash, KeyRound, Landmark, Lock, ReceiptText, ShieldCheck, TriangleAlert } from 'lucide-react';
import { AnimatedNumber } from '@/components/data-display/animated-number';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { fecha } from '@/lib/dates';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { LecturaVoucherApi } from '@/services/pagos-api';
import { EstadoLectura } from './voucher-estados';

export function importe(d: Pick<LecturaVoucherApi, 'monto' | 'moneda'>) {
  if (d.monto === null) return null;
  return !d.moneda || d.moneda === 'PEN' ? money(d.monto) : `${d.moneda} ${d.monto.toFixed(2)}`;
}
/**
 * Cómo se verificará (lo decide el servidor; esto solo lo anticipa): un pago a una cuenta bancaria, con la constancia; uno a
 * Yape o Plin, en NotiPagos.
 */
export const esPagoACuenta = (d: Pick<LecturaVoucherApi, 'destinoTipo' | 'destinoEntidad' | 'destinatarioNombre' | 'destinatarioCuenta'>) => {
  if (d.destinoTipo) return d.destinoTipo === 'CUENTA';
  const destino = `${d.destinoEntidad ?? ''} ${d.destinatarioNombre ?? ''}`.toLowerCase();
  if (/yape|plin|celular/.test(destino)) return false;
  return (d.destinatarioCuenta?.replace(/[^0-9*•x]/gi, '').length ?? 0) >= 12 || /bcp|cr[eé]dito|cuenta|cci/.test((d.destinoEntidad ?? '').toLowerCase());
};
/** Pago hecho desde la app Yape: el único que trae código de seguridad (un yapeo desde la app de un banco no lo tiene). */
const esYape = (d: LecturaVoucherApi) => !esPagoACuenta(d)
  && (d.origenEntidad ? d.origenEntidad.toLowerCase().includes('yape') : [d.medio, d.tipoDocumento].some((s) => s?.toLowerCase().includes('yape')));

const dia = (iso: string | null) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? fecha(iso) : iso);

type Fila = [etiqueta: string, valor: string | null];

function filasDe(d: LecturaVoucherApi): { emisor: Fila[]; receptor: Fila[]; operacion: Fila[] } {
  return {
    emisor: [['Nombre', d.emisorNombre], ['Cuenta o celular', d.emisorCuenta], ['Banco o billetera', d.origenEntidad]],
    receptor: [['Nombre', d.destinatarioNombre], ['Cuenta o celular', d.destinatarioCuenta], ['Banco o billetera', d.destinoEntidad]],
    operacion: [...(d.codigoSeguridad || esYape(d) ? [['Código de seguridad', d.codigoSeguridad] as Fila] : []), ['Número de operación', d.numeroOperacion], ['Fecha', dia(d.fecha)], ['Hora', d.hora], ['Medio', d.medio],
      ['Estado que indica el documento', d.estadoOperacion], ['Concepto', d.concepto], ['Comisión', d.comision]]
  };
}

function comoTexto(d: LecturaVoucherApi) {
  const f = filasDe(d);
  const seccion = (titulo: string, filas: Fila[]) => [titulo, ...filas.map(([k, v]) => `  ${k}: ${v ?? 'No figura'}`)];
  return [`Monto: ${importe(d) ?? 'No figura'}`, ...seccion('Quién envía', f.emisor), ...seccion('Quién recibe', f.receptor),
    ...seccion('Operación', f.operacion), ...d.otrosDatos.map((o) => `${o.etiqueta}: ${o.valor}`)].join('\n');
}

async function copiar(texto: string, que: string) {
  try {
    await navigator.clipboard.writeText(texto);
    toast.success(`${que} copiado`);
  } catch {
    toast.info('No se pudo copiar: selecciona el texto y cópialo a mano.');
  }
}

function Campo({ k, v, destacado }: { k: string; v: string | null; destacado?: boolean }) {
  return (
    <div className="group flex items-start justify-between gap-2 py-2">
      <div className="min-w-0">
        <dt className="text-xs text-ink-muted">{k}</dt>
        <dd className={cn('num mt-0.5 break-words font-semibold', destacado ? 'text-base' : 'text-sm', v ? 'text-ink' : 'font-normal italic text-ink-muted')}>{v || 'No figura'}</dd>
      </div>
      {v && (
        <Button size="iconSm" variant="ghost" aria-label={`Copiar ${k.toLowerCase()}`} className="opacity-60 group-hover:opacity-100" onClick={() => void copiar(v, k)}>
          <Copy className="size-3.5" aria-hidden />
        </Button>
      )}
    </div>
  );
}

const iniciales = (nombre: string | null) => (nombre ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '?';

function Parte({ titulo, filas }: { titulo: string; filas: Fila[] }) {
  return (
    <section aria-label={titulo} className="rounded-card border border-line bg-gradient-to-b from-teal-soft/50 to-transparent px-4 py-3.5 transition-shadow hover:shadow-pop">
      <div className="flex items-center gap-3">
        <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-brand text-sm font-bold text-brand-ink">{iniciales(filas[0]?.[1] ?? null)}</span>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-teal-ink">{titulo}</h3>
      </div>
      <dl className="mt-1 divide-y divide-line">{filas.map(([k, v]) => <Campo key={k} k={k} v={v} />)}</dl>
    </section>
  );
}

function Avisos({ lista }: { lista: string[] }) {
  if (!lista.length) return null;
  return (
    <div role="note" aria-label="Observaciones de la lectura" className="flex items-start gap-3 rounded-control border border-warning/40 bg-warning-soft p-3.5 text-sm text-warning-ink">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <ul className="space-y-1">{lista.map((o) => <li key={o}>{o}</li>)}</ul>
    </div>
  );
}

/** Cuántos de los campos esperados traía el documento. No mide si se leyeron bien. */
function Completitud({ valores }: { valores: (string | number | null)[] }) {
  const hallados = valores.filter((v) => v !== null && v !== '').length;
  return (
    <div className="rounded-card border border-line px-4 py-3">
      <p className="flex items-center justify-between gap-3 text-sm">
        <span className="font-semibold text-ink">{hallados} de {valores.length} datos encontrados</span>
        <span className="num text-xs text-ink-muted">{Math.round((hallados / valores.length) * 100)}%</span>
      </p>
      <div aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
        <span className="block h-full rounded-full bg-gradient-to-r from-brand to-teal transition-[width] duration-700" style={{ width: `${(hallados / valores.length) * 100}%` }} />
      </div>
    </div>
  );
}

/** Lo que impedirá verificar la captura. */
function Faltantes({ lista }: { lista: string[] }) {
  if (!lista.length) return null;
  return (
    <div role="alert" aria-label="No se podrá verificar" className="flex items-start gap-3 rounded-control border border-danger/40 bg-danger-soft p-3.5 text-sm text-danger-ink">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>
        <p className="font-semibold">Esta captura no se podrá verificar</p>
        <ul className="mt-1 space-y-0.5">{lista.map((o) => <li key={o}>{o}</li>)}</ul>
        <p className="mt-1.5">Quítala y sube una captura más nítida o completa.</p>
      </div>
    </div>
  );
}

export function TarjetaLectura({ datos: d, faltantes = [] }: { datos: LecturaVoucherApi; faltantes?: string[] }) {
  if (!d.esComprobante) {
    return (
      <EstadoLectura tono="aviso" titulo="No parece un comprobante de pago">
        <p className="mt-2 max-w-md text-sm text-ink-muted">Pide al cliente una captura o PDF del voucher y súbelo otra vez.</p>
        <div className="mt-5 w-full max-w-md text-left"><Avisos lista={d.observaciones} /></div>
      </EstadoLectura>
    );
  }
  const f = filasDe(d);
  return (
    <article aria-label="Datos del voucher" className="animate-rise overflow-hidden rounded-panel border border-line bg-surface shadow-card">
      <header className="voucher-noche relative overflow-hidden px-5 py-4 text-white sm:px-6">
        <ReceiptText aria-hidden className="pointer-events-none absolute -right-5 -top-5 size-28 text-white/[0.05]" />
        <div className="relative flex flex-wrap items-center gap-3">
          <span aria-hidden className="grid size-10 animate-pop place-items-center rounded-xl bg-[#2fe0c8] text-[#0b1830]"><ReceiptText className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.18em] text-[#2fe0c8]">Comprobante leído</p>
            <h2 className="text-base font-bold">{d.tipoDocumento ?? 'Comprobante de pago'}</h2>
          </div>
        </div>
        <p className="relative mt-3 text-xs uppercase tracking-wider text-[#b9c9dc]">Monto</p>
        <p className="relative text-3xl font-bold tracking-tight">{d.monto === null ? '—' : <AnimatedNumber value={d.monto} format={(n) => importe({ monto: n, moneda: d.moneda }) ?? ''} />}</p>
        <ul aria-label="Resumen" className="relative mt-3 flex flex-wrap gap-2">
          {d.codigoSeguridad ? (
            <li className="num inline-flex items-center gap-1.5 rounded-full bg-[#2fe0c8] px-3 py-1 text-xs font-bold text-[#0b1830]"><KeyRound className="size-3.5" aria-hidden />Código {d.codigoSeguridad}</li>
          ) : d.numeroOperacion && (
            <li className="num inline-flex items-center gap-1.5 rounded-full bg-[#2fe0c8] px-3 py-1 text-xs font-bold text-[#0b1830]"><Hash className="size-3.5" aria-hidden />Op. {d.numeroOperacion}</li>
          )}
          {[d.medio, dia(d.fecha), d.hora].filter(Boolean).map((t, i) => (
            <li key={i} className="num rounded-full border border-white/15 bg-white/[0.08] px-3 py-1 text-xs font-medium text-[#e6eef8]">{t}</li>
          ))}
        </ul>
        <p className="relative mt-3 inline-flex items-center gap-1.5 text-xs text-[#b9c9dc]">
          {esPagoACuenta(d)
            ? <><Landmark className="size-3.5 text-[#2fe0c8]" aria-hidden />Transferencia o depósito a cuenta: se valida con la constancia (cuenta de destino, beneficiario y n.º de operación).</>
            : <><ShieldCheck className="size-3.5 text-[#2fe0c8]" aria-hidden />Pago a Yape o Plin: se confirmará en NotiPagos.</>}
        </p>
      </header>
      <div className="space-y-4 p-5 sm:p-6">
        <Faltantes lista={faltantes} />
        <Completitud valores={[d.monto, ...[...f.emisor, ...f.receptor, ...f.operacion].map(([, v]) => v)]} />
        <div className="grid items-stretch gap-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          <Parte titulo="Quién envía" filas={f.emisor} />
          <span aria-hidden className="hidden size-9 place-items-center self-center rounded-full bg-teal-soft text-teal-ink md:grid"><ArrowRight className="size-4" /></span>
          <Parte titulo="Quién recibe" filas={f.receptor} />
        </div>
        <section aria-label="Operación">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-teal-ink">Operación</h3>
          <dl className="mt-1 grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
            {f.operacion.map(([k, v], i) => <Campo key={k} k={k} v={v} destacado={i === 0} />)}
          </dl>
        </section>
        {d.otrosDatos.length > 0 && (
          <section aria-label="Otros datos" className="border-t border-line pt-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-teal-ink">Otros datos del documento</h3>
            <dl className="mt-1 grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
              {d.otrosDatos.map((o, i) => <Campo key={`${o.etiqueta}-${i}`} k={o.etiqueta} v={o.valor} />)}
            </dl>
          </section>
        )}
        <Avisos lista={d.observaciones} />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="flex items-center gap-2 text-xs text-ink-muted"><Lock className="size-4 text-teal-ink" aria-hidden />Los datos no se editan: si algo se leyó mal, sube otra captura.</p>
          <Button onClick={() => void copiar(comoTexto(d), 'Resumen')}><Copy className="size-4" aria-hidden />Copiar todo</Button>
        </div>
      </div>
    </article>
  );
}
