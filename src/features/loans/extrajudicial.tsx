import { Ban, FilePlus2, Gavel, ReceiptText, Scale, Smartphone } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { fecha } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { PrestamoApiError, prestamosApi } from '@/services/prestamos-api';

/*
 * EXTRAJUDICIAL es un estado del CLIENTE: desde el vencimiento de su primera cuota impaga pasó un año o más (misma regla
 * que EstadoCliente.java). El estado guardado manda; además se deriva de los vencimientos porque el servidor solo lo
 * recalcula a medianoche y puede quedar atrasado si estuvo dormido.
 */
const sumarAnio = (iso: string) => {
  const [a = 0, m = 1, d = 1] = iso.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a + 1, m, 0)).getUTCDate();
  return `${a + 1}-${String(m).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
};

export const venceHaceUnAnio = (primeraImpaga: string | null | undefined, hoy: string | null | undefined) =>
  !!primeraImpaga && !!hoy && sumarAnio(primeraImpaga) <= hoy;

interface Evaluable {
  estadoCliente?: string; situacionJudicial?: string; cuotasVencidas?: number; proximoVencimiento: string | null;
}

export const esExtrajudicial = (p: Evaluable, hoy: string | null | undefined) =>
  p.estadoCliente === 'EXTRAJUDICIAL' || p.situacionJudicial === 'EXTRAJUDICIAL' ||
  ((p.cuotasVencidas ?? 0) > 0 && venceHaceUnAnio(p.proximoVencimiento, hoy));

/** Marca como extrajudiciales todas las filas de los clientes que tienen al menos un préstamo en esa situación. */
export function marcarExtrajudiciales<T extends Evaluable & { clienteId: string; situacionJudicial: 'EXTRAJUDICIAL' | 'SIN_PROCESO' }>(filas: T[], hoy: string | undefined): T[] {
  const clientes = new Set(filas.filter((p) => esExtrajudicial(p, hoy)).map((p) => p.clienteId));
  return filas.map((p) => (clientes.has(p.clienteId) ? { ...p, situacionJudicial: 'EXTRAJUDICIAL' as const } : p));
}

/** El servidor rechazó la operación porque el cliente está en cobranza extrajudicial (409 CLIENTE_EXTRAJUDICIAL). */
export const esRechazoExtrajudicial = (e: unknown) => e instanceof PrestamoApiError && e.codigo === 'CLIENTE_EXTRAJUDICIAL';

/** Para un préstamo abierto: mira el propio y, si no basta, los demás préstamos del cliente. */
export async function clienteEsExtrajudicial(p: Evaluable & { clienteId: string; fechaCorte: string }): Promise<boolean> {
  if (esExtrajudicial(p, p.fechaCorte)) return true;
  try {
    const otros = await prestamosApi.listarPorCliente(p.clienteId);
    return otros.some((o) => o.estado === 'En mora' && venceHaceUnAnio(o.proximoVencimiento, p.fechaCorte));
  } catch {
    return false; // Sin ese dato se respeta el estado guardado; el servidor sigue siendo la autoridad.
  }
}

/** `null` mientras se averigua. */
export function useExtrajudicial(p: (Evaluable & { id: string; clienteId: string; fechaCorte: string }) | null): boolean | null {
  const [r, setR] = useState<{ id: string; valor: boolean } | null>(null);
  useEffect(() => {
    if (!p) return;
    let vigente = true;
    void clienteEsExtrajudicial(p).then((valor) => { if (vigente) setR({ id: p.id, valor }); });
    return () => { vigente = false; };
  }, [p]);
  if (!p) return null;
  if (esExtrajudicial(p, p.fechaCorte)) return true;
  return r?.id === p.id ? r.valor : null;
}

export function BadgeExtrajudicial({ className }: { className?: string }) {
  return (
    <span data-senal="EXTRAJUDICIAL" className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-transparent bg-ink px-2.5 py-0.5 text-xs font-semibold leading-5 text-canvas', className)}>
      <Scale className="size-3.5 shrink-0" aria-hidden />Extrajudicial
    </span>
  );
}

const BLOQUEOS = [
  { icono: ReceiptText, texto: 'Registrar cobros' },
  { icono: Smartphone, texto: 'Pago con voucher' },
  { icono: FilePlus2, texto: 'Nuevos préstamos' }
];

/** Aviso formal de cliente en cobranza extrajudicial, con las operaciones bloqueadas a la vista. */
export function AvisoExtrajudicial({ nombre, desde, acciones, className }: { nombre: string; desde?: string | null; acciones?: ReactNode; className?: string }) {
  return (
    <section role="alert" aria-label="Cliente extrajudicial" className={cn('relative overflow-hidden rounded-panel border border-danger/30 bg-[#0b1830] text-white shadow-card', className)}>
      <div aria-hidden className="h-1.5 w-full bg-[repeating-linear-gradient(135deg,#d92d20_0_14px,#7a1a14_14px_28px)]" />
      <Scale aria-hidden className="pointer-events-none absolute -right-6 -top-4 size-44 text-white/[0.05]" />
      <div className="relative flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:p-6">
        <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-2xl bg-danger/20 text-[#ff9d93] ring-1 ring-danger/40"><Gavel className="size-7" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#ff9d93]">Cobranza extrajudicial</p>
          <h2 className="mt-1 text-lg font-semibold">{nombre} es un cliente extrajudicial</h2>
          <p className="mt-1 max-w-2xl text-sm text-[#b9c9dc]">
            {desde ? <>Pasó a cobranza extrajudicial el <b className="font-semibold text-white">{fecha(desde)}</b>, tras más de 12 meses con una cuota sin pagar.</> : <>Pasó a cobranza extrajudicial tras más de 12 meses con una cuota sin pagar.</>}
            {' '}Su caso ya no lo gestiona el asesor y no cambia aunque pague: no puede solicitar nuevos préstamos y los pagos de su cuenta están bloqueados.
          </p>
          <ul className="mt-3.5 flex flex-wrap gap-2" aria-label="Operaciones bloqueadas">
            {BLOQUEOS.map(({ icono: Icono, texto }) => (
              <li key={texto} className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-xs font-medium text-[#d6e0ec]">
                <Icono className="size-3.5" aria-hidden />{texto}<Ban className="size-3.5 text-[#ff9d93]" aria-hidden />
              </li>
            ))}
          </ul>
          {acciones && <div className="mt-4 flex flex-wrap gap-2">{acciones}</div>}
        </div>
      </div>
    </section>
  );
}
