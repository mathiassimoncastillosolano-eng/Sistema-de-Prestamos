import { Banknote, CircleCheck, CreditCard, Landmark, QrCode, Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { BRAND } from '@/lib/config';
import { money } from '@/lib/format';
import { escuchar, type EstadoPantallaCliente } from './canal-cliente';
import { QrDemo } from './piezas';
import { QrReal } from './yape-panel';

/**
 * Pantalla que mira el cliente (segundo monitor o laptop volteada). Es solo de lectura: todo lo decide la pantalla del
 * asesor, esta ventana únicamente muestra el monto, cómo pagar y si el pago ya llegó.
 */
export default function PantallaClientePage() {
  const [estado, setEstado] = useState<EstadoPantallaCliente | null>(null);

  useEffect(() => escuchar(setEstado), []);

  return (
    <main className="flex min-h-dvh flex-col bg-surface-2 text-ink">
      <header className="bg-brand px-8 py-5 text-brand-ink">
        <p className="text-sm opacity-80">{estado?.agencia ?? BRAND.nombre}</p>
        <p className="text-xl font-semibold">{estado ? `Hola, ${estado.cliente}` : 'Bienvenido'}</p>
      </header>

      <section className="flex flex-1 items-center justify-center p-8">
        {!estado ? (
          <p className="text-center text-2xl text-ink-muted">Su asesor está preparando la operación.</p>
        ) : estado.fase === 'ESPERANDO' ? (
          <Esperando estado={estado} />
        ) : (
          <div role="status" className="text-center">
            <CircleCheck className="mx-auto size-28 text-success" aria-hidden />
            <p className="mt-6 text-4xl font-bold">{estado.fase === 'REGISTRADO' ? '¡Gracias por su pago!' : 'Pago recibido'}</p>
            <p className="num mt-3 text-3xl font-semibold text-success-ink">{money(estado.monto)}</p>
            {estado.comprobante && <p className="mt-4 text-lg text-ink-muted">Comprobante {estado.comprobante}</p>}
          </div>
        )}
      </section>
    </main>
  );
}

function Esperando({ estado }: { estado: EstadoPantallaCliente }) {
  return (
    <div className="grid w-full max-w-4xl items-center gap-10 md:grid-cols-2">
      <div>
        <p className="text-lg text-ink-muted">Monto a pagar</p>
        <p className="num text-6xl font-bold tracking-tight">{money(estado.falta)}</p>
        {estado.falta < estado.monto && <p className="num mt-2 text-ink-muted">Ya recibido: {money(estado.monto - estado.falta)} de {money(estado.monto)}</p>}
        <p className="mt-8 flex items-center gap-3 text-xl font-medium"><Instruccion estado={estado} /></p>
      </div>
      <div className="flex justify-center">
        {estado.medio === 'MERCADOPAGO' && estado.qrTexto ? (
          <QrReal texto={estado.qrTexto} className="size-80" />
        ) : estado.medio === 'YAPE' ? (
          estado.qrTexto ? <QrReal texto={estado.qrTexto} className="size-80" /> : <div className="w-72 [&>div]:w-full"><QrDemo semilla={`${estado.cliente}-${estado.falta}`} /></div>
        ) : (
          <IconoMedio medio={estado.medio} />
        )}
      </div>
    </div>
  );
}

function Instruccion({ estado }: { estado: EstadoPantallaCliente }) {
  switch (estado.medio) {
    case 'YAPE': return <>Escanee el QR con Yape, Plin o la app de su banco y escriba {money(estado.falta)}.</>;
    case 'MERCADOPAGO': return estado.qrTexto
      ? <>Escanee el QR con la cámara de su celular y pague con tarjeta o Yape. El monto ya está puesto.</>
      : <>Su asesor está generando el QR de pago.</>;
    case 'TARJETA': return <>Acerque o inserte su tarjeta en el POS que le muestra el asesor.</>;
    case 'TRANSFERENCIA': return <>Haga la transferencia a la cuenta que le indica el asesor.</>;
    default: return <>Entregue el efectivo al asesor.</>;
  }
}

function IconoMedio({ medio }: { medio: EstadoPantallaCliente['medio'] }) {
  const Icono = medio === 'MERCADOPAGO' ? QrCode : medio === 'TARJETA' ? CreditCard : medio === 'TRANSFERENCIA' ? Landmark : medio === 'YAPE' ? Smartphone : Banknote;
  return <Icono className="size-40 text-ink-muted" aria-hidden />;
}
