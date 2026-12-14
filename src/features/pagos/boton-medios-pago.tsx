import { QrCode } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { codigoPrestamo } from '@/features/loans/loan-utils';
import type { CobroDelPrestamo } from '@/lib/pdf-medios-pago';
import type { PrestamoDetalleApi } from '@/services/prestamos-api';

/** Lo que toca pagar: la primera cuota no pagada y lo vencido a hoy (cuota + mora), según el detalle del servidor. */
export function cobroDe(p: PrestamoDetalleApi): CobroDelPrestamo {
  const abiertas = p.cuotas.filter((c) => c.estado !== 'PAGADA' && c.totalPendiente > 0);
  const proxima = abiertas[0];
  const vencido = abiertas.filter((c) => c.estado === 'VENCIDA').reduce((s, c) => s + c.totalPendiente, 0);
  return {
    cliente: p.clienteNombre, prestamo: codigoPrestamo(p.numero), asesor: p.asesorNombre,
    proxima: proxima ? { numero: proxima.numero, vencimiento: proxima.fechaVencimiento, importe: proxima.totalPendiente } : null,
    vencido: Math.round(vencido * 100) / 100
  };
}

/** Descarga el PDF de medios de pago (Yape, Plin, cuenta BCP y CCI) para enviarlo al cliente. */
export function BotonMediosPago({ prestamo, className }: { prestamo?: PrestamoDetalleApi; className?: string }) {
  const [generando, setGenerando] = useState(false);
  const enCurso = useRef(false);
  const descargar = async () => {
    if (enCurso.current) return;
    enCurso.current = true;
    setGenerando(true);
    try {
      const { descargarMediosPagoPdf } = await import('@/lib/pdf-medios-pago');
      await descargarMediosPagoPdf(prestamo ? cobroDe(prestamo) : undefined);
      toast.success('PDF de medios de pago descargado: envíalo al cliente');
    } catch {
      toast.error('No se pudo generar el PDF. Inténtalo de nuevo.');
    } finally {
      enCurso.current = false;
      setGenerando(false);
    }
  };
  return <Button className={className} onClick={() => void descargar()} loading={generando}><QrCode className="size-4" />Medios de pago PDF</Button>;
}
