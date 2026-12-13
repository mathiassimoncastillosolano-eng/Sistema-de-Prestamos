import { PrestamoApiError, type CodigoPrestamo } from './prestamos-api';

/*
 * CLIENTE DE LA API DE PAGOS (SIMULADOS). Misma sesión por cookie y CSRF que prestamos-api.ts. Ningún importe se calcula
 * aquí: la vista previa de aplicación (mora → cuota, por cuota) la devuelve el servidor, y el navegador solo la muestra.
 */

export interface CuotaDeudaApi {
  numero: number; vencimiento: string; importeCuota: number; saldoCuota: number; moraPendiente: number;
  totalPendiente: number; pagada: boolean; pausaMoraHasta: string | null;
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
/** Datos mínimos de una evidencia verificada. fechaNotif NO es hora bancaria certificada; remitente puede ser parcial. */
export interface EvidenciaApi {
  modo: 'SIMULADO' | 'REAL'; remitente: string | null; receptor: string | null; fechaNotif: string | null;
  recibidoProveedor: string | null; registradoLocal: string; estado: 'RESERVADA' | 'CONSUMIDA';
}
export type ModoVerificacion = 'SIMULADO' | 'REAL' | 'MAL_CONFIGURADO';
export interface ComponenteApi {
  id: string; medio: 'YAPE' | 'TRANSFERENCIA'; importe: number; referencia: string; estado: EstadoComponente;
  creadoEn: string; resueltoEn: string | null; qrDemostracion: string | null;
  /** Procedencia propia del componente (nunca heredada del cobro). */
  procedencia?: 'SIMULADA' | 'NOTIPAGOS'; evidencia?: EvidenciaApi | null;
}
export interface CobroApi {
  id: string; prestamoId: string; estado: 'ABIERTO' | 'CONFIRMADO' | 'CANCELADO'; pagoId: string | null;
  componentes: ComponenteApi[]; totalConfirmado: number; totalEnEspera: number; simulado: boolean; aviso: string;
  procedenciaGeneral?: 'REAL' | 'SIMULADA' | 'MIXTA' | 'SIN_DIGITAL'; modoVerificacion?: ModoVerificacion;
}
export interface YapeReceptorApi {
  modo: ModoVerificacion; motivo: string; receptor: string | null; titularConfigurado: string | null; qrReal: boolean;
  qrTexto: string | null; puedeVerificar: boolean; aviso: string;
}
export type ResultadoVerificacion = 'VERIFICADO' | 'NO_ENCONTRADO' | 'VARIOS' | 'RECEPTOR_NO_AUTORIZADO' | 'YA_UTILIZADO' | 'EN_CURSO' | 'ERROR';
export interface VerificacionYapeApi {
  resultado: ResultadoVerificacion; codigo: string; mensaje: string; esperaSegundos: number | null; cobro: CobroApi;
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
export interface VoucherApi {
  id: string; prestamoId: string; archivoNombre: string; contentType: string; tamanoBytes: number; subidoEn: string;
  estado: 'SUBIDO' | 'CONFIRMADO' | 'DESCARTADO'; pagoId: string | null; extraccion: string | null; datosConfirmados: string | null; simulado: boolean;
}
export interface LecturaVoucher {
  titularOrigen: string | null; destinatario: string | null; fechaHoraOperacion: string | null; monto: number | null;
  moneda: string | null; numeroOperacion: string | null; medioPago: string | null; aviso?: string;
}
export interface ConfirmarVoucherApi {
  titularOrigen: string; destinatario: string; fechaHoraOperacion: string; fechaEfectiva: string; monto: number; moneda: string;
  numeroOperacion: string; medioPago: string; hastaCuota?: number; claveIdempotencia: string;
}
/** Lo que la IA rescató de un voucher. `null` = no figura en el documento. No se guarda ni registra ningún pago. */
export interface LecturaVoucherApi {
  esComprobante: boolean; tipoDocumento: string | null; medio: string | null;
  emisorNombre: string | null; emisorCuenta: string | null; origenEntidad: string | null;
  destinatarioNombre: string | null; destinatarioCuenta: string | null; destinoEntidad: string | null;
  numeroOperacion: string | null; monto: number | null; moneda: string | null; fecha: string | null; hora: string | null;
  estadoOperacion: string | null; concepto: string | null; comision: string | null;
  otrosDatos: { etiqueta: string; valor: string }[]; observaciones: string[];
}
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
    // Los errores de lectura con IA llegan como 502/503 pero su mensaje está redactado para el usuario.
    if ((r.status < 500 || codigo.startsWith('LECTURA_')) && j.mensaje) mensaje = j.mensaje;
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
  agregarComponente: (cobroId: string, medio: 'YAPE' | 'TRANSFERENCIA', importe: number) =>
    llamar<CobroApi>(`/cobros/${e(cobroId)}/componentes`, { method: 'POST', body: { medio, importe } }),
  resolverComponente: (cobroId: string, componenteId: string, resultado: 'CONFIRMADO' | 'CANCELADO' | 'FALLIDO') =>
    llamar<CobroApi>(`/cobros/${e(cobroId)}/componentes/${e(componenteId)}/resolver`, { method: 'POST', body: { resultado } }),
  /** Receptor/QR y modo de verificación Yape del préstamo (el servidor decide; el navegador solo lo muestra). */
  yapeReceptor: (prestamoId: string) => llamar<YapeReceptorApi>(`/prestamos/${e(prestamoId)}/yape`, { method: 'GET' }),
  /** Verifica UN Yape. POST con CSRF: monto y código nunca viajan en una URL. No aplica nada a la deuda. */
  verificarYape: (cobroId: string, s: { monto: number; codigo: string; minutosAprox?: number }) =>
    llamar<VerificacionYapeApi>(`/cobros/${e(cobroId)}/yape/verificar`, { method: 'POST', body: s }),
  cancelarCobro: (cobroId: string) => llamar<CobroApi>(`/cobros/${e(cobroId)}/cancelar`, { method: 'POST', body: {} }),
  confirmarCobro: (cobroId: string, s: ConfirmarCobroApi) => llamar<PagoRegistradoApi>(`/cobros/${e(cobroId)}/confirmar`, { method: 'POST', body: s }),
  leerVoucher(prestamoId: string, archivo: File) {
    const f = new FormData();
    f.append('archivo', archivo);
    return llamar<LecturaVoucherApi>(`/prestamos/${e(prestamoId)}/vouchers/lectura`, { method: 'POST', formData: f });
  },

  subirVoucher(prestamoId: string, archivo: File) {
    const f = new FormData();
    f.append('archivo', archivo);
    return llamar<VoucherApi>(`/prestamos/${e(prestamoId)}/vouchers`, { method: 'POST', formData: f });
  },
  vouchers: (prestamoId: string) => llamar<VoucherApi[]>(`/prestamos/${e(prestamoId)}/vouchers`, { method: 'GET' }),
  voucher: (id: string) => llamar<VoucherApi>(`/vouchers/${e(id)}`, { method: 'GET' }),
  urlArchivoVoucher: (id: string) => `/api/vouchers/${e(id)}/archivo`,
  confirmarVoucher: (id: string, s: ConfirmarVoucherApi) => llamar<PagoRegistradoApi>(`/vouchers/${e(id)}/confirmar`, { method: 'POST', body: s }),
  descartarVoucher: (id: string) => llamar<VoucherApi>(`/vouchers/${e(id)}/descartar`, { method: 'POST', body: {} })
};

/** Clave de idempotencia: la misma para todos los reintentos de UN cobro (se conserva mientras la pantalla siga abierta). */
export const nuevaClave = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`);
