import { Loader2, QrCode, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { NumericInput } from '@/components/ui/numeric-input';
import { money } from '@/lib/format';
import { PrestamoApiError } from '@/services/prestamos-api';
import { pagosApi, type CobroApi } from '@/services/pagos-api';
import { QrReal } from './yape-panel';

/** Cada cuánto se le pregunta a Mercado Pago si ya llegó el pago, mientras el QR está en pantalla. */
const REVISAR_CADA_MS = 5000;

const pagosMp = (c: CobroApi) => c.componentes.filter((k) => k.medio === 'MERCADOPAGO' && k.estado === 'CONFIRMADO').length;

/**
 * Mercado Pago: el asesor genera un QR con el monto ya puesto, el cliente lo escanea con su celular y paga con tarjeta o
 * Yape. Mientras el QR está en pantalla se revisa solo si el pago llegó; al llegar, queda como operación confirmada.
 */
export function PanelMercadoPago({ cobro, falta, link, ocupado, onLink, onCobro }: {
  cobro: CobroApi; falta: number; link: string | null; ocupado: boolean;
  onLink: (url: string | null) => void; onCobro: (c: CobroApi) => void;
}) {
  const [monto, setMonto] = useState<number>(falta > 0 ? falta : NaN);
  const [generando, setGenerando] = useState(false);
  const [revisando, setRevisando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pagosAlGenerar = useRef(0);

  const revisar = async () => {
    setRevisando(true);
    try {
      const c = await pagosApi.revisarMercadoPago(cobro.id);
      onCobro(c);
      if (pagosMp(c) > pagosAlGenerar.current) onLink(null); // ya pagó: el QR se retira
    } catch (e) {
      setError(e instanceof PrestamoApiError ? e.message : 'No se pudo revisar el pago.');
    } finally {
      setRevisando(false);
    }
  };

  // Mientras haya un QR esperando, se revisa cada pocos segundos.
  useEffect(() => {
    if (!link) return;
    const t = setInterval(() => { void revisar(); }, REVISAR_CADA_MS);
    return () => clearInterval(t);
  }, [link]); // eslint-disable-line react-hooks/exhaustive-deps

  const generar = async () => {
    if (!(monto > 0)) { setError('Indica el monto a cobrar.'); return; }
    setGenerando(true);
    setError(null);
    try {
      const r = await pagosApi.crearLinkMercadoPago(cobro.id, monto);
      pagosAlGenerar.current = pagosMp(cobro);
      onLink(r.url);
    } catch (e) {
      setError(e instanceof PrestamoApiError ? e.message : 'No se pudo generar el QR de Mercado Pago.');
    } finally {
      setGenerando(false);
    }
  };

  if (link) {
    return (
      <div className="flex flex-wrap items-start gap-5">
        <QrReal texto={link} className="size-48" />
        <div className="min-w-0 flex-1 space-y-2 text-sm">
          <p className="font-semibold text-ink">QR de pago por {money(monto)}</p>
          <p className="text-ink-muted">El cliente lo escanea con la cámara de su celular y paga con tarjeta o Yape. También aparece en la pantalla del cliente.</p>
          <p role="status" className="flex items-center gap-2 text-warning-ink"><Loader2 className="size-4 animate-spin" aria-hidden />Esperando el pago…</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={revisando} onClick={() => void revisar()}><RefreshCw className="size-4" aria-hidden />Revisar pago ahora</Button>
            <Button size="sm" variant="ghost" onClick={() => onLink(null)}>Quitar QR</Button>
          </div>
          {error && <p role="alert" className="text-danger-ink">{error}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="w-full sm:w-48"><Field label="Monto a cobrar con Mercado Pago"><NumericInput value={monto} onValueChange={setMonto} decimals={2} maxIntegerDigits={6} prefix="S/" placeholder="0.00" /></Field></div>
      <Button variant="primary" disabled={ocupado || generando} onClick={() => void generar()}><QrCode className="size-4" aria-hidden />Generar QR de pago</Button>
      {falta > 0 && <Button size="sm" variant="ghost" onClick={() => setMonto(falta)}>Usar lo que falta ({money(falta)})</Button>}
      <p className="basis-full text-xs text-ink-muted">Pago real: el dinero llega a la cuenta de Mercado Pago del negocio. El pago se registra solo cuando Mercado Pago lo aprueba.</p>
      {error && <p role="alert" className="basis-full text-sm text-danger-ink">{error}</p>}
    </div>
  );
}
