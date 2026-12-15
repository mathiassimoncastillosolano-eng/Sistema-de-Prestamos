import { CalendarCheck, CalendarClock, CircleCheck, Clock, OctagonAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { SenalApi } from '@/services/prestamos-api';

/*
 * Señales de cobranza. El color NUNCA va solo: cada señal lleva un icono de forma distinta y un texto, y los tonos salen de
 * los tokens semánticos (claro y oscuro). Cuota: negro = pagada completa · rojo = vencida con saldo · amarillo = vence hoy ·
 * verde = vence esta semana (lunes–domingo, Lima) · neutro = el resto. Préstamo: rojo > amarillo > verde > negro > neutro;
 * negro = todo pagado o, si sigue vigente, ya pagó la cuota de este mes.
 */
const TONOS: Record<SenalApi, { clase: string; icono: typeof Clock }> = {
  /* Negro de verdad en los dos temas (no el color de texto del tema, que es azul marino en claro y casi blanco en oscuro). */
  NEGRO: { clase: 'border-black bg-black text-white dark:border-white/40', icono: CircleCheck },
  ROJO: { clase: 'border-danger/30 bg-danger-soft text-danger-ink', icono: OctagonAlert },
  AMARILLO: { clase: 'border-warning/40 bg-warning-soft text-warning-ink', icono: Clock },
  VERDE: { clase: 'border-success/30 bg-success-soft text-success-ink', icono: CalendarClock },
  NEUTRO: { clase: 'border-line bg-neutral-soft text-neutral-ink', icono: CalendarCheck }
};

export const TEXTO_SENAL_CUOTA: Record<SenalApi, string> = {
  NEGRO: 'Pagada', ROJO: 'Vencida', AMARILLO: 'Vence hoy', VERDE: 'Vence esta semana', NEUTRO: 'Al día'
};
export const TEXTO_SENAL_PRESTAMO: Record<SenalApi, string> = {
  NEGRO: 'Pagado', ROJO: 'Con atraso', AMARILLO: 'Vence hoy', VERDE: 'Vence esta semana', NEUTRO: 'Al día'
};

export function SenalBadge({ senal, tipo = 'prestamo', texto, className }: { senal: SenalApi; tipo?: 'prestamo' | 'cuota'; texto?: string; className?: string }) {
  const t = TONOS[senal];
  const Icono = t.icono;
  texto ??= (tipo === 'cuota' ? TEXTO_SENAL_CUOTA : TEXTO_SENAL_PRESTAMO)[senal];
  return (
    <span data-senal={senal} className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium leading-5', t.clase, className)}>
      <Icono className="size-3.5 shrink-0" aria-hidden />{texto}
    </span>
  );
}

/** Un préstamo negro que sigue vigente no está pagado del todo: solo pagó la cuota de este mes. */
export const textoSenalPrestamo = (senal: SenalApi, estado: string) =>
  senal === 'NEGRO' && estado !== 'Cancelado' ? 'Cuota pagada' : TEXTO_SENAL_PRESTAMO[senal];
