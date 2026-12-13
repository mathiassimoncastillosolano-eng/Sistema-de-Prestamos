/**
 * Conexión entre la pantalla del asesor y la pantalla que mira el cliente. Las dos ventanas están abiertas en la misma
 * computadora, así que se hablan con un BroadcastChannel del navegador: no pasa nada por el servidor.
 */
export type MedioCliente = 'EFECTIVO' | 'YAPE' | 'TRANSFERENCIA' | 'TARJETA' | 'MERCADOPAGO';

export interface EstadoPantallaCliente {
  cliente: string;
  agencia: string;
  /** Lo que el cliente tiene que pagar en esta atención. */
  monto: number;
  /** Lo que todavía falta cubrir con algún medio. */
  falta: number;
  medio: MedioCliente;
  /** Texto del QR: el de Yape de la agencia o el link de pago de Mercado Pago. null si todavía no hay QR. */
  qrTexto: string | null;
  /** ESPERANDO: falta dinero · RECIBIDO: todo confirmado, falta registrar · REGISTRADO: ya hay comprobante. */
  fase: 'ESPERANDO' | 'RECIBIDO' | 'REGISTRADO';
  comprobante: string | null;
}

type Mensaje = { tipo: 'estado'; estado: EstadoPantallaCliente | null } | { tipo: 'hola' };

const NOMBRE = 'nexora-pantalla-cliente';

function abrirCanal(): BroadcastChannel | null {
  return typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(NOMBRE);
}

/** Lado del asesor: publica el estado y lo vuelve a enviar cuando la pantalla del cliente recién se abre. */
export function crearEmisor(estadoActual: () => EstadoPantallaCliente | null) {
  const canal = abrirCanal();
  const enviar = () => canal?.postMessage({ tipo: 'estado', estado: estadoActual() } satisfies Mensaje);
  if (canal) canal.onmessage = (e: MessageEvent<Mensaje>) => { if (e.data?.tipo === 'hola') enviar(); };
  return { enviar, cerrar: () => canal?.close() };
}

/** Lado del cliente: escucha los cambios y pide el estado al abrirse. */
export function escuchar(alCambiar: (estado: EstadoPantallaCliente | null) => void) {
  const canal = abrirCanal();
  if (!canal) return () => undefined;
  canal.onmessage = (e: MessageEvent<Mensaje>) => { if (e.data?.tipo === 'estado') alCambiar(e.data.estado); };
  canal.postMessage({ tipo: 'hola' } satisfies Mensaje);
  return () => canal.close();
}
