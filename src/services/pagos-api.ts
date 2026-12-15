import { PrestamoApiError, type CodigoPrestamo } from './prestamos-api';

/*
 * CLIENTE DE LA API DE PAGOS Y DEL PAGO CON VOUCHER (lectura con IA, verificación en NotiPagos o con la constancia, y asociación). Misma sesión por cookie y CSRF que prestamos-api.ts. Ningún importe se calcula
 * aquí: la vista previa de aplicación (mora → cuota, por cuota) la devuelve el servidor, y el navegador solo la muestra.
 */

export interface CuotaDeudaApi {
  numero: number; vencimiento: string; importeCuota: number; saldoCuota: number; moraPendiente: number;
  totalPendiente: number; pagada: boolean; pausaMoraHasta: string | null;
  /** De dónde sale la mora (moraPendiente = moraDevengada − moraPagada). Opcionales: un servidor anterior no los envía. */
  moraDevengada?: number; moraPagada?: number; tramosMora?: TramoMoraApi[];
}
/**
 * Días seguidos sin abonos de por medio: «del 6 al 9 · 4 días · base inicial S/ 100.00 · mora S/ 4.06». Mora compuesta:
 * la base es saldo de la cuota + mora pendiente. Pausado = sin mora por un abono.
 */
export interface TramoMoraApi {
  desde: string; hasta: string; dias: number; baseInicial: number; primerCargo: number; mora: number; pausado: boolean;
}
export interface AplicacionVistaApi {
  cuota: number; vencimiento: string; moraPendienteAntes: number; saldoCuotaAntes: number; aMora: number; aCuota: number;
  moraPendienteDespues: number; saldoCuotaDespues: number; pausaMoraHasta: string | null;
}
export interface VistaPreviaApi {
  fechaEfectiva: string; primeraCuotaConDeuda: number; hastaCuota: number; deudaTotal: number; deudaHastaCuota: number;
  importe: number; cuotas: CuotaDeudaApi[]; aplicaciones: AplicacionVistaApi[]; totalMora: number; totalCuota: number; deudaDespues: number;
}

export type EstadoComponente = 'EN_ESPERA' | 'CONFIRMADO' | 'CANCELADO' | 'FALLIDO';
export interface ComponenteApi {
  id: string; medio: 'YAPE' | 'TRANSFERENCIA' | 'TARJETA' | 'MERCADOPAGO'; importe: number; referencia: string; estado: EstadoComponente;
  creadoEn: string; resueltoEn: string | null; qrDemostracion: string | null;
  /** Procedencia propia del componente (nunca heredada del cobro). */
  procedencia?: 'SIMULADA' | 'POS' | 'MERCADOPAGO';
}
export interface CobroApi {
  id: string; prestamoId: string; estado: 'ABIERTO' | 'CONFIRMADO' | 'CANCELADO'; pagoId: string | null;
  componentes: ComponenteApi[]; totalConfirmado: number; totalEnEspera: number; simulado: boolean; aviso: string;
  procedenciaGeneral?: 'REAL' | 'SIMULADA' | 'MIXTA' | 'SIN_DIGITAL';
}
export interface PagoRegistradoApi {
  pagoId: string; numero: number; comprobante: string; repetido: boolean; fechaEfectiva: string; importeAplicado: number; saldoPendiente: number;
}
export interface PagoListadoApi {
  id: string; numero: string; origen: 'COBRO' | 'VOUCHER'; fechaEfectiva: string; registradoEn: string | null; importeAplicado: number;
  importeMora: number; importeCuota: number; vuelto: number; registradoPor: string; medios: string[];
}
export interface ComprobanteApi {
  id: string; numero: string; pagoId: string; prestamoId: string; plantilla: string; huella: string; generadoEn: string; datos: string;
}
/** Lo que la IA rescató de una captura. `null` = no figura en el documento. */
export interface LecturaVoucherApi {
  esComprobante: boolean; tipoDocumento: string | null; medio: string | null;
  emisorNombre: string | null; emisorCuenta: string | null; origenEntidad: string | null;
  destinatarioNombre: string | null; destinatarioCuenta: string | null; destinoEntidad: string | null;
  numeroOperacion: string | null;
  /** Código de seguridad de 3 dígitos (con sus ceros). Solo lo tienen las constancias de Yape. */
  codigoSeguridad: string | null;
  monto: number | null; moneda: string | null; fecha: string | null; hora: string | null;
  estadoOperacion: string | null; concepto: string | null; comision: string | null;
  otrosDatos: { etiqueta: string; valor: string }[]; observaciones: string[];
  /** BILLETERA: fue a un Yape o Plin (lo confirma NotiPagos). CUENTA: transferencia o depósito a una cuenta (se valida la constancia). */
  destinoTipo?: 'BILLETERA' | 'CUENTA' | null;
}
/**
 * Lectura sellada por el servidor: el navegador la devuelve tal cual para verificarla (no puede cambiar el monto ni los datos).
 * `faltantes`: lo que impedirá verificarla (vacío si nada). `huella`: SHA-256 de la captura; la imagen no se guarda.
 */
export interface LecturaSelladaApi { lectura: LecturaVoucherApi; huella: string; faltantes: string[]; sello: string }

export type EstadoOperacionVoucher = 'VERIFICADA' | 'NO_ENCONTRADA' | 'YA_UTILIZADA' | 'REPETIDA' | 'DATOS_INCOMPLETOS' | 'DESTINO_INCORRECTO' | 'SOBRANTE' | 'AMBIGUA' | 'SIN_RESPUESTA';
/** Cómo se comprobó el pago: en NotiPagos (Yape o Plin) o con la constancia (transferencia o depósito a la cuenta BCP). */
export type VerificacionVoucher = 'NOTIPAGOS' | 'CONSTANCIA';
/**
 * Resultado de una captura. `indice`: su posición en la lista enviada. `fechaHora`: «2026-12-13T09:58» (Lima).
 * `medio`: app o banco con que se pagó («Yape», «Plin», «Interbank»…). `codigoSeguridad` solo existe en los Yape.
 */
export interface OperacionVerificadaApi {
  indice: number; estado: EstadoOperacionVoucher; mensaje: string; medio: string | null; monto: number | null;
  codigoSeguridad: string | null; numeroOperacion: string | null; fechaHora: string | null; remitente: string | null; importeAplicado: number | null;
  verificacion?: VerificacionVoucher | null;
}
/** Cálculo con las capturas verificadas. `cuotasCubiertas` admite fracción (1.5 = una cuota y media). */
export interface ResumenVoucherApi {
  fechaEfectiva: string; totalAbonado: number; deudaAntes: number; importeAplicado: number; excedente: number; deudaDespues: number;
  totalMora: number; totalCuota: number; cuotasCubiertas: number; cuotasSaldadas: number; aplicaciones: AplicacionVistaApi[];
}
/** `lista`: todas verificadas; solo entonces llega `sello` para asociar el pago. */
export interface VerificacionVoucherApi { lista: boolean; operaciones: OperacionVerificadaApi[]; resumen: ResumenVoucherApi | null; sello: string | null }
export interface VoucherAsociadoApi { pago: PagoRegistradoApi; totalAbonado: number; excedente: number; operaciones: number }

export interface ConfirmarCobroApi {
  claveIdempotencia: string; hastaCuota?: number; importe: number; efectivoAplicado: number; efectivoEntregado: number; observaciones?: string;
  /** true = «Registrar abono recibido»: cancela lo que sigue en espera y cierra con lo confirmado. */
  descartarPendientes?: boolean;
}

const MSG_RED = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo nuevamente.';
const MSG_GENERICO = 'No se pudo completar la operación. Inténtalo nuevamente.';

const leerCookie = (n: string) => {
  const par = document.cookie.split('; ').find((c) => c.startsWith(n + '='));
  return par ? decodeURIComponent(par.slice(n.length + 1)) : null;
};
async function asegurarCsrf() {
  if (leerCookie('XSRF-TOKEN')) return;
  try { await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' }); } catch { /* lo informará la llamada principal */ }
}

async function llamar<T>(ruta: string, init: { method: 'GET' | 'POST'; body?: unknown; formData?: FormData }): Promise<T> {
  const cab: Record<string, string> = { Accept: 'application/json' };
  if (init.body !== undefined) cab['Content-Type'] = 'application/json';
  if (init.method !== 'GET') {
    await asegurarCsrf();
    const x = leerCookie('XSRF-TOKEN');
    if (x) cab['X-XSRF-TOKEN'] = x;
  }
  let r: Response;
  try {
    r = await fetch('/api' + ruta, {
      method: init.method, headers: cab, credentials: 'same-origin', cache: 'no-store',
      body: init.formData ?? (init.body === undefined ? undefined : JSON.stringify(init.body))
    });
  } catch {
    throw new PrestamoApiError('RED', MSG_RED);
  }
  if (r.ok) {
    try { return (await r.json()) as T; } catch { throw new PrestamoApiError('DESCONOCIDO', MSG_GENERICO, r.status); }
  }
  if (r.status === 401) throw new PrestamoApiError('NO_AUTENTICADO', 'Tu sesión ha expirado. Inicia sesión nuevamente.', 401);
  let codigo: CodigoPrestamo = 'DESCONOCIDO';
  let mensaje = MSG_GENERICO;
  let detalle: unknown = null;
  try {
    const j = (await r.json()) as { codigo?: string; mensaje?: string; detalle?: unknown };
    if (j.codigo) codigo = j.codigo as CodigoPrestamo;
    // Los errores de lectura con IA y de NotiPagos llegan como 502/503 pero su mensaje está redactado para el usuario.
    if ((r.status < 500 || codigo.startsWith('LECTURA_') || codigo.startsWith('NOTIPAGOS_')) && j.mensaje) mensaje = j.mensaje;
    detalle = j.detalle ?? null;
  } catch { /* cuerpo no JSON */ }
  throw new PrestamoApiError(codigo, mensaje, r.status, detalle);
}

const e = encodeURIComponent;

export const pagosApi = {
  vistaPrevia(prestamoId: string, p: { hastaCuota?: number; importe?: number; fecha?: string }) {
    const q = new URLSearchParams();
    if (p.hastaCuota) q.set('hastaCuota', String(p.hastaCuota));
    if (p.importe && p.importe > 0) q.set('importe', p.importe.toFixed(2));
    if (p.fecha) q.set('fecha', p.fecha);
    const t = q.toString();
    return llamar<VistaPreviaApi>(`/prestamos/${e(prestamoId)}/pagos/vista-previa${t ? `?${t}` : ''}`, { method: 'GET' });
  },
  pagos: (prestamoId: string) => llamar<PagoListadoApi[]>(`/prestamos/${e(prestamoId)}/pagos`, { method: 'GET' }),
  comprobante: (pagoId: string) => llamar<ComprobanteApi>(`/pagos/${e(pagoId)}/comprobante`, { method: 'GET' }),

  abrirCobro: (prestamoId: string) => llamar<CobroApi>(`/prestamos/${e(prestamoId)}/cobros`, { method: 'POST', body: {} }),
  /** numeroOperacion: solo para TARJETA, el número que imprime el POS en el voucher. */
  agregarComponente: (cobroId: string, medio: 'TRANSFERENCIA' | 'TARJETA', importe: number, numeroOperacion?: string) =>
    llamar<CobroApi>(`/cobros/${e(cobroId)}/componentes`, { method: 'POST', body: { medio, importe, numeroOperacion } }),
  /** Link de pago de Mercado Pago por un monto fijo; el frontend lo muestra como QR. */
  crearLinkMercadoPago: (cobroId: string, monto: number) =>
    llamar<{ url: string }>(`/cobros/${e(cobroId)}/mercadopago`, { method: 'POST', body: { monto } }),
  /** Pregunta a Mercado Pago si ya llegó el pago; si llegó, aparece como componente confirmado del cobro. */
  revisarMercadoPago: (cobroId: string) => llamar<CobroApi>(`/cobros/${e(cobroId)}/mercadopago/revisar`, { method: 'POST', body: {} }),
  resolverComponente: (cobroId: string, componenteId: string, resultado: 'CONFIRMADO' | 'CANCELADO' | 'FALLIDO') =>
    llamar<CobroApi>(`/cobros/${e(cobroId)}/componentes/${e(componenteId)}/resolver`, { method: 'POST', body: { resultado } }),
  cancelarCobro: (cobroId: string) => llamar<CobroApi>(`/cobros/${e(cobroId)}/cancelar`, { method: 'POST', body: {} }),
  confirmarCobro: (cobroId: string, s: ConfirmarCobroApi) => llamar<PagoRegistradoApi>(`/cobros/${e(cobroId)}/confirmar`, { method: 'POST', body: s }),

  leerVoucher(prestamoId: string, archivo: File) {
    const f = new FormData();
    f.append('archivo', archivo);
    return llamar<LecturaSelladaApi>(`/prestamos/${e(prestamoId)}/vouchers/lectura`, { method: 'POST', formData: f });
  },
  /** Verifica cada captura (Yape o Plin en NotiPagos; transferencias con la constancia) y calcula cómo se aplicaría. No registra nada. */
  verificarVouchers: (prestamoId: string, sellos: string[]) =>
    llamar<VerificacionVoucherApi>(`/prestamos/${e(prestamoId)}/vouchers/verificacion`, { method: 'POST', body: { sellos } }),
  /** Registra el pago con lo verificado. Repetir con la misma clave devuelve el mismo pago. */
  asociarVoucher: (prestamoId: string, sello: string, claveIdempotencia: string) =>
    llamar<VoucherAsociadoApi>(`/prestamos/${e(prestamoId)}/vouchers/asociacion`, { method: 'POST', body: { sello, claveIdempotencia } })
};

/** Clave de idempotencia: la misma para todos los reintentos de UN cobro (se conserva mientras la pantalla siga abierta). */
export const nuevaClave = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`);
