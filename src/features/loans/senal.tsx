import { CalendarCheck, CalendarClock, CircleCheck, Clock, OctagonAlert, Scale } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { SenalApi } from '@/services/prestamos-api';

/*
 * Señales de cobranza. El color NUNCA va solo: cada señal lleva un icono de forma distinta y un texto, y los tonos salen de
 * los tokens semánticos (claro y oscuro). Cuota: negro = pagada completa · rojo = vencida con saldo · amarillo = vence hoy ·
 * verde = vence esta semana (lunes–domingo, Lima) · neutro = el resto. Préstamo: negro > rojo > amarillo > verde > neutro.
 */
const TONOS: Record<SenalApi, { clase: string; icono: typeof Clock }> = {
  NEGRO: { clase: 'border-transparent bg-ink text-canvas', icono: CircleCheck },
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

export function SenalBadge({ senal, tipo = 'prestamo', className }: { senal: SenalApi; tipo?: 'prestamo' | 'cuota'; className?: string }) {
  const t = TONOS[senal];
  const Icono = t.icono;
  const texto = (tipo === 'cuota' ? TEXTO_SENAL_CUOTA : TEXTO_SENAL_PRESTAMO)[senal];
  return (
    <span data-senal={senal} className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium leading-5', t.clase, className)}>
      <Icono className="size-3.5 shrink-0" aria-hidden />{texto}
    </span>
  );
}

/** Etiqueta INDEPENDIENTE del color: solo se afirma lo que el sistema registra (no se inventa un proceso judicial). */
export function EtiquetaJudicial({ situacion, className }: { situacion: 'EXTRAJUDICIAL' | 'SIN_PROCESO'; className?: string }): ReactNode {
  if (situacion === 'SIN_PROCESO') return null;
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-control border border-line-strong bg-surface px-1.5 py-0.5 text-xs font-medium text-ink', className)}>
      <Scale className="size-3.5" aria-hidden />Extrajudicial
    </span>
  );
}
