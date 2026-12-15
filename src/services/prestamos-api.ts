/* =========================================================
   CLIENTE DE LA API DE PRÉSTAMOS (US-04, US-05, US-06).
   - Misma sesión por cookie HttpOnly y protección CSRF que auth-api.ts.
   - El servidor fija fecha, tasa, asesor, agencia y estado: aquí solo se envían cliente, capital, plazo y observaciones.
   - El navegador NO calcula cuotas, fechas ni saldos: simulación, listado y detalle vienen del servidor (misma fórmula
     y misma fecha de Lima que el registro).
   ========================================================= */

export type CodigoPrestamo =
  | 'DATOS_INVALIDOS'
  | 'SIN_PERMISO'
  | 'CLIENTE_NO_ENCONTRADO'
  | 'PRESTAMO_NO_ENCONTRADO'
  | 'CLIENTE_NO_APTO'
  | 'CLIENTE_EXTRAJUDICIAL'
  | 'LECTURA_NO_CONFIGURADA'
  | 'LECTURA_FALLIDA'
  | 'CAPITAL_BAJO_MINIMO'
  | 'PLAZO_FUERA_DE_RANGO'
  | 'MONEDA_NO_PERMITIDA'
  | 'LIMITE_EXCEDIDO'
  | 'FECHA_PRESTAMO_REQUERIDA'
  | 'FECHA_PRESTAMO_INVALIDA'
  | 'PAGO_IMPORTE_INVALIDO'
  | 'PAGO_FECHA_INVALIDA'
  | 'PAGO_FECHA_ANTERIOR_A_PAGOS'
  | 'PAGO_SIN_DEUDA'
  | 'PAGO_CLAVE_REQUERIDA'
  | 'PAGO_MEDIOS_NO_COINCIDEN'
  | 'PAGO_EFECTIVO_INSUFICIENTE'
  | 'PAGO_REFERENCIA_DUPLICADA'
  | 'PAGO_COMPONENTE_PENDIENTE'
  | 'COBRO_NO_ENCONTRADO'
  | 'COBRO_CERRADO'
  | 'COMPONENTE_NO_ENCONTRADO'
  | 'COMPONENTE_CERRADO'
  | 'COMPROBANTE_NO_ENCONTRADO'
  | 'VOUCHER_ARCHIVO_INVALIDO'
  | 'VOUCHER_DUPLICADO'
  | 'VOUCHER_SELLO_INVALIDO'
  | 'VOUCHER_VERIFICACION_VENCIDA'
  | 'NOTIPAGOS_NO_CONFIGURADO'
  | 'PAGO_CLAVE_CONFLICTO'
  | 'PAGO_EXCEDENTE_DIGITAL'
  | 'VERIFICACION_REAL_REQUERIDA'
  | 'CONDICIONES_DESACTUALIZADAS'
  | 'CONTRATO_NO_DISPONIBLE'
  | 'NO_AUTENTICADO'
  | 'RED'
  | 'DESCONOCIDO';

/** Estados permitidos (CHECK de la BD). Los de cuota se muestran tal cual. */
export type EstadoPrestamoApi = 'Vigente' | 'En mora' | 'Cancelado';
export type EstadoCuotaApi = 'PENDIENTE' | 'PAGADA' | 'VENCIDA';

export interface CuotaApi {
  numero: number;
  fechaVencimiento: string; // yyyy-MM-dd
  capital: number;
  interes: number;
  importeCuota: number;
  saldo: number;
}

export interface PrestamoApi {
  id: string;
  numero: number;
  clienteId: string;
  agenciaId: string;
  asesorId: string;
  moneda: string;
  capital: number;
  plazoMeses: number;
  tea: number;
  fechaDesembolso: string;
  fechaPrimerVencimiento: string;
  estado: EstadoPrestamoApi;
  cuotaMensual: number;
  totalIntereses: number;
  totalContractual: number;
  cuotas: CuotaApi[];
}

/** Fila de GET /api/prestamos?clienteId=… (mismos saldos y estados que el listado y el detalle). */
export interface PrestamoResumenApi {
  id: string;
  numero: number;
  capital: number;
  plazoMeses: number;
  fechaDesembolso: string; // yyyy-MM-dd
  estado: PrestamoApi['estado'];
  totalContractual: number;
  capitalPendiente: number;
  totalPendiente: number;
  proximoVencimiento: string | null;
}

export interface SolicitudPrestamoApi {
  clienteId: string;
  capital: number;
  plazoMeses: number;
  observaciones?: string;
  /** Fecha del préstamo elegida por el asesor (pasada, presente o futura). Obligatoria; el servidor no la reemplaza. */
  fechaPrestamo: string;
  /** Lo que el asesor revisó: si el servidor calcula otro total, rechaza el registro (CONDICIONES_DESACTUALIZADAS). */
  totalContractualEsperado?: number;
}

/** GET /api/prestamos/condiciones: reglas vigentes y fechas de una solicitud nueva (fecha de Lima). */
export interface CondicionesApi {
  moneda: string;
  tea: number;
  capitalMinimo: number;
  limiteEndeudamiento: number;
  plazoMinimoMeses: number;
  plazoMaximoMeses: number;
  zonaHoraria: string;
  /** Hoy en Lima: solo la sugerencia inicial del selector. */
  fechaActual: string;
  fechaMinima: string;
  fechaMaxima: string;
  fechaPrimerVencimiento: string;
}

/**
 * GET /api/prestamos/capacidad?clienteId=…: capacidad de endeudamiento del cliente en toda la empresa.
 * La calcula el servidor (la misma que muestra el perfil y la que valida el registro).
 */
export interface CapacidadApi {
  limite: number;
  /** Capital de las cuotas no pagadas de sus préstamos no cancelados: es lo que cuenta para el límite. */
  capitalPendiente: number;
  /** Capital + intereses de esas cuotas (informativo). */
  importePendiente: number;
  /** limite − capitalPendiente (nunca negativo). Máximo que puede solicitar ahora. */
  disponible: number;
  /** Clientes cuyo endeudamiento se suma (DNI + sus RUC 10). 1 = sin vinculados; más de 1 = deuda consolidada. */
  integrantes?: number;
}

export type RelacionApi = 'TITULAR' | 'NEGOCIO_DEL_TITULAR' | 'SIN_VINCULO';

export interface IntegrantePerfilApi {
  clienteId: string;
  nombre: string;
  tipoDocumento: string;
  numeroDocumento: string;
  relacion: RelacionApi;
  consultado: boolean;
  /** Sin permiso de detalle, los contadores de cuotas vienen en null (el capital pendiente sí se informa). */
  detalleVisible: boolean;
  capitalPendiente: number;
  importePendiente: number;
  prestamosConSaldo: number;
  cuotasPendientes: number | null;
  cuotasVencidas: number | null;
  cuotasPagadas: number | null;
}

export interface PrestamoConsolidadoApi {
  id: string;
  numero: number;
  clienteId: string;
  clienteNombre: string;
  clienteTipoDocumento: string;
  clienteNumeroDocumento: string;
  capital: number;
  plazoMeses: number;
  fechaDesembolso: string;
  estado: EstadoPrestamoApi;
  totalContractual: number;
  capitalPendiente: number;
  totalPendiente: number;
  proximoVencimiento: string | null;
  cuotasPendientes: number;
  cuotasVencidas: number;
  cuotasPagadas: number;
}

/** GET /api/prestamos/perfil-financiero?clienteId=…: perfil consolidado DNI ↔ RUC 10 (la misma cifra que valida el registro). */
export interface PerfilFinancieroApi {
  clienteId: string;
  tipoDocumento: string;
  numeroDocumento: string;
  nombre: string;
  limite: number;
  /** Deuda consolidada del grupo. */
  capitalPendiente: number;
  importePendiente: number;
  disponible: number;
  deudaPropia: number;
  deudaVinculada: number;
  consolidada: boolean;
  cuotasPendientes: number;
  cuotasVencidas: number;
  cuotasPagadas: number;
  integrantes: IntegrantePerfilApi[];
  prestamos: PrestamoConsolidadoApi[];
}

/** Contrato de un préstamo (borrador antes de confirmar, definitivo después). `datos` es el JSON de la instantánea. */
export interface ContratoApi {
  estado: 'BORRADOR' | 'DEFINITIVO';
  codigo: string | null;
  version: number;
  totalVersiones: number;
  plantillaVersion: string;
  generadoEn: string;
  huella: string;
  datos: string;
}

/** POST /api/prestamos/simulacion: cronograma que se guardaría hoy. No se persiste nada. */
export interface SimulacionApi {
  moneda: string;
  capital: number;
  plazoMeses: number;
  tea: number;
  fechaDesembolso: string;
  fechaPrimerVencimiento: string;
  cuotaMensual: number;
  totalIntereses: number;
  totalContractual: number;
  cuotas: CuotaApi[];
}

/** Fila de GET /api/prestamos (alcance de la sesión). */
export interface PrestamoListadoApi {
  id: string;
  numero: number;
  clienteId: string;
  clienteNombre: string;
  clienteTipoDocumento: string;
  clienteNumeroDocumento: string;
  agenciaNombre: string;
  asesorNombre: string;
  propio: boolean;
  capital: number;
  plazoMeses: number;
  fechaDesembolso: string;
  estado: EstadoPrestamoApi;
  totalContractual: number;
  capitalPendiente: number;
  totalPendiente: number;
  proximoVencimiento: string | null;
  cuotasVencidas: number;
  agenciaId: string;
  moraPendiente: number;
  deudaTotal: number;
  senal: SenalApi;
  estadoCliente: string;
  situacionJudicial: 'EXTRAJUDICIAL' | 'SIN_PROCESO';
  venceEnPeriodo: boolean;
  puedeOperar: boolean;
  /**
   * Se ve al entrar (cuota del período por cobrar o moroso). false = solo lo cuenta y muestra el chip de su color.
   * Opcional: un servidor anterior no lo envía y todo se trata como visible.
   */
  enVistaInicial?: boolean;
}

export type SenalApi = 'NEGRO' | 'ROJO' | 'AMARILLO' | 'VERDE' | 'NEUTRO';

/** GET /api/prestamos: cartera de una sucursal y un período. Dice qué se ve y cuánto queda fuera. */
export interface ListadoCarteraApi {
  agenciaId: string | null;
  agenciaNombre: string | null;
  periodo: string; // yyyy-MM
  alcance: 'CARTERA' | 'TODOS';
  soloMios: boolean;
  fechaCorte: string;
  semanaDesde: string;
  semanaHasta: string;
  totalSucursal: number;
  mostrados: number;
  puedeOperar: boolean;
  agencias: { id: string; nombre: string; propia: boolean }[];
  prestamos: PrestamoListadoApi[];
}

export interface FiltroCarteraApi { agenciaId?: string; periodo?: string; alcance?: 'CARTERA' | 'TODOS'; soloMios?: boolean; estado?: EstadoPrestamoApi }

export interface CuotaDetalleApi extends CuotaApi {
  estado: EstadoCuotaApi;
  /** Parte de la cuota que aún no figura como pagada. */
  importePendiente: number;
  diasAtraso: number;
  pagadoCuota: number;
  moraDevengada: number;
  moraPagada: number;
  moraPendiente: number;
  /** Cuota + mora que se debe hoy. */
  totalPendiente: number;
  pausaMoraHasta: string | null;
  senal: SenalApi;
}

/** Datos estructurados de un pago dentro del historial (solo en los eventos «Pago registrado»). */
export interface PagoEventoApi {
  /** Ej.: CP-000007 */
  comprobante: string;
  importe: number;
  mora: number;
  cuota: number;
  /** Códigos: EFECTIVO, YAPE, TRANSFERENCIA, TARJETA, MERCADOPAGO. */
  medios: string[];
}

export interface EventoHistorialApi {
  /** yyyy-MM-dd HH:mm (America/Lima) */
  fechaHora: string;
  tipo: string;
  descripcion: string;
  usuario: string;
  /** Solo en «Pago registrado»; en «Préstamo registrado» viene null. */
  pago?: PagoEventoApi | null;
}

/** GET /api/prestamos/{id}. */
export interface PrestamoDetalleApi {
  id: string;
  numero: number;
  clienteId: string;
  clienteNombre: string;
  clienteTipoDocumento: string;
  clienteNumeroDocumento: string;
  /** Código de cliente (clientes.numero) y celular; el celular puede no existir. */
  clienteCodigo: number | null;
  clienteTelefono: string | null;
  agenciaNombre: string;
  asesorNombre: string;
  moneda: string;
  capital: number;
  plazoMeses: number;
  tea: number;
  fechaDesembolso: string;
  fechaPrimerVencimiento: string;
  fechaUltimoVencimiento: string;
  estado: EstadoPrestamoApi;
  observaciones: string | null;
  cuotaMensual: number;
  totalIntereses: number;
  totalContractual: number;
  capitalPendiente: number;
  totalPendiente: number;
  proximoVencimiento: string | null;
  cuotasVencidas: number;
  cuotas: CuotaDetalleApi[];
  historial: EventoHistorialApi[];
  agenciaId: string;
  /** Marca REAL del registro (distinta de la fecha del préstamo). */
  registradoEn: string;
  moraPendiente: number;
  deudaTotal: number;
  senal: SenalApi;
  estadoCliente: string;
  situacionJudicial: 'EXTRAJUDICIAL' | 'SIN_PROCESO';
  /** Fecha en que el cliente pasó a cobranza extrajudicial; null si no lo es. */
  extrajudicialDesde?: string | null;
  puedeOperar: boolean;
  fechaCorte: string;
}

/** Detalle que acompaña a LIMITE_EXCEDIDO. */
export interface DetalleLimite {
  acumulado: number;
  limite: number;
  excedente: number;
  disponible?: number;
}

export class PrestamoApiError extends Error {
  constructor(
    readonly codigo: CodigoPrestamo,
    mensaje: string,
    readonly status = 0,
    readonly detalle: unknown = null
  ) {
    super(mensaje);
    this.name = 'PrestamoApiError';
  }
}

const CODIGOS = new Set<string>([
  'DATOS_INVALIDOS', 'SIN_PERMISO', 'CLIENTE_NO_ENCONTRADO', 'PRESTAMO_NO_ENCONTRADO', 'CLIENTE_NO_APTO',
  'CAPITAL_BAJO_MINIMO', 'PLAZO_FUERA_DE_RANGO', 'MONEDA_NO_PERMITIDA', 'LIMITE_EXCEDIDO',
  'FECHA_PRESTAMO_REQUERIDA', 'FECHA_PRESTAMO_INVALIDA', 'PAGO_IMPORTE_INVALIDO', 'PAGO_FECHA_INVALIDA', 'PAGO_FECHA_ANTERIOR_A_PAGOS',
  'PAGO_SIN_DEUDA', 'PAGO_CLAVE_REQUERIDA', 'PAGO_MEDIOS_NO_COINCIDEN', 'PAGO_EFECTIVO_INSUFICIENTE', 'PAGO_REFERENCIA_DUPLICADA',
  'PAGO_COMPONENTE_PENDIENTE', 'COBRO_NO_ENCONTRADO', 'COBRO_CERRADO', 'COMPONENTE_NO_ENCONTRADO', 'COMPONENTE_CERRADO',
  'COMPROBANTE_NO_ENCONTRADO', 'VOUCHER_ARCHIVO_INVALIDO', 'VOUCHER_DUPLICADO', 'VOUCHER_SELLO_INVALIDO',
  'VOUCHER_VERIFICACION_VENCIDA', 'NOTIPAGOS_NO_CONFIGURADO', 'PAGO_CLAVE_CONFLICTO', 'PAGO_EXCEDENTE_DIGITAL',
  'VERIFICACION_REAL_REQUERIDA',
  'CONDICIONES_DESACTUALIZADAS', 'CONTRATO_NO_DISPONIBLE'
]);

const MSG_RED = 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo nuevamente.';
const MSG_SESION = 'Tu sesión ha expirado. Inicia sesión nuevamente.';
const MSG_GENERICO = 'No se pudo completar la operación. Inténtalo nuevamente.';

/** Extrae el detalle del límite si el error es LIMITE_EXCEDIDO; si no, devuelve null. */
export function detalleLimite(e: unknown): DetalleLimite | null {
  if (!(e instanceof PrestamoApiError) || e.codigo !== 'LIMITE_EXCEDIDO') return null;
  const d = e.detalle as Partial<DetalleLimite> | null;
  if (!d || typeof d.acumulado !== 'number' || typeof d.limite !== 'number' || typeof d.excedente !== 'number') return null;
  return { acumulado: d.acumulado, limite: d.limite, excedente: d.excedente, disponible: typeof d.disponible === 'number' ? d.disponible : undefined };
}

function leerCookie(nombre: string): string | null {
  const par = document.cookie.split('; ').find((c) => c.startsWith(nombre + '='));
  return par ? decodeURIComponent(par.slice(nombre.length + 1)) : null;
}

/** Si no hay cookie XSRF-TOKEN, el servidor la emite en una consulta GET inofensiva. */
async function asegurarCsrf(): Promise<void> {
  if (leerCookie('XSRF-TOKEN')) return;
  try {
    await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' });
  } catch {
    /* si es un fallo de red, la llamada principal informará del suyo */
  }
}

async function llamar<T>(ruta: string, init: { method: 'GET' | 'POST'; body?: unknown }): Promise<T> {
  const cabeceras: Record<string, string> = { Accept: 'application/json' };
  if (init.body !== undefined) cabeceras['Content-Type'] = 'application/json';
  if (init.method !== 'GET') {
    await asegurarCsrf();
    const xsrf = leerCookie('XSRF-TOKEN');
    if (xsrf) cabeceras['X-XSRF-TOKEN'] = xsrf;
  }

  let r: Response;
  try {
    r = await fetch('/api/prestamos' + ruta, {
      method: init.method,
      headers: cabeceras,
      credentials: 'same-origin',
      cache: 'no-store',
      body: init.body === undefined ? undefined : JSON.stringify(init.body)
    });
  } catch {
    throw new PrestamoApiError('RED', MSG_RED);
  }

  if (r.ok) {
    try {
      return (await r.json()) as T;
    } catch {
      throw new PrestamoApiError('DESCONOCIDO', MSG_GENERICO, r.status);
    }
  }

  if (r.status === 401) throw new PrestamoApiError('NO_AUTENTICADO', MSG_SESION, 401);

  // Cuerpo de error del servidor: { codigo, mensaje, detalle }
  let codigo: CodigoPrestamo = 'DESCONOCIDO';
  let mensaje = MSG_GENERICO;
  let detalle: unknown = null;
  try {
    const j = (await r.json()) as { codigo?: string; mensaje?: string; detalle?: unknown };
    if (j.codigo && CODIGOS.has(j.codigo)) codigo = j.codigo as CodigoPrestamo;
    if (r.status < 500 && typeof j.mensaje === 'string' && j.mensaje) mensaje = j.mensaje;
    detalle = j.detalle ?? null;
  } catch {
    /* cuerpo no JSON */
  }
  throw new PrestamoApiError(codigo, mensaje, r.status, detalle);
}

export const prestamosApi = {
  /** US-04/05/06: registra el préstamo y su cronograma de forma atómica. */
  registrar(solicitud: SolicitudPrestamoApi): Promise<PrestamoApi> {
    return llamar<PrestamoApi>('', { method: 'POST', body: solicitud });
  },
  /** Reglas vigentes y fechas de desembolso / primera cuota (fecha de Lima, calculadas por el servidor). */
  condiciones(): Promise<CondicionesApi> {
    return llamar<CondicionesApi>('/condiciones', { method: 'GET' });
  },
  /** Cronograma que se guardaría hoy con ese capital y plazo. No registra nada. */
  simular(solicitud: { capital: number; plazoMeses: number; fechaPrestamo: string }): Promise<SimulacionApi> {
    return llamar<SimulacionApi>('/simulacion', { method: 'POST', body: solicitud });
  },
  /** Cartera por sucursal y período (cuotas sin pagar que vencen en el período + morosos; «TODOS» no excluye nada). */
  listar(f: FiltroCarteraApi = {}): Promise<ListadoCarteraApi> {
    const q = new URLSearchParams();
    if (f.agenciaId) q.set('agenciaId', f.agenciaId);
    if (f.periodo) q.set('periodo', f.periodo);
    if (f.alcance) q.set('alcance', f.alcance);
    if (f.soloMios) q.set('soloMios', 'true');
    if (f.estado) q.set('estado', f.estado);
    const t = q.toString();
    return llamar<ListadoCarteraApi>(t ? `?${t}` : '', { method: 'GET' });
  },
  /**
   * Todas las agencias. El servidor solo filtra por una sucursal (y sin indicarla usa la del asesor), así que se piden
   * una por una y se unen. Para gerencia sin sucursal la primera respuesta ya las trae todas.
   */
  async listarTodasLasAgencias(f: Omit<FiltroCarteraApi, 'agenciaId'> = {}): Promise<ListadoCarteraApi> {
    const base = await this.listar(f);
    if (base.agenciaId === null) return base;
    const otras = await Promise.all(base.agencias.filter((a) => a.id !== base.agenciaId).map((a) => this.listar({ ...f, agenciaId: a.id })));
    const todas = [base, ...otras];
    return {
      ...base, agenciaId: null, agenciaNombre: null,
      totalSucursal: todas.reduce((n, l) => n + l.totalSucursal, 0),
      mostrados: todas.reduce((n, l) => n + l.mostrados, 0),
      prestamos: todas.flatMap((l) => l.prestamos)
    };
  },
  /** Préstamos de un cliente en todas las agencias, del más reciente al más antiguo. */
  listarPorCliente(clienteId: string): Promise<PrestamoResumenApi[]> {
    return llamar<PrestamoResumenApi[]>(`?clienteId=${encodeURIComponent(clienteId)}`, { method: 'GET' });
  },
  /** Capacidad de endeudamiento del cliente (perfil y formulario de solicitud). */
  capacidad(clienteId: string): Promise<CapacidadApi> {
    return llamar<CapacidadApi>(`/capacidad?clienteId=${encodeURIComponent(clienteId)}`, { method: 'GET' });
  },
  /** Perfil financiero consolidado del cliente (deuda, cuotas, límite, capacidad y vinculados). */
  perfilFinanciero(clienteId: string): Promise<PerfilFinancieroApi> {
    return llamar<PerfilFinancieroApi>(`/perfil-financiero?clienteId=${encodeURIComponent(clienteId)}`, { method: 'GET' });
  },
  /** Borrador del contrato con las condiciones revisadas. No registra nada. */
  contratoPreliminar(solicitud: SolicitudPrestamoApi): Promise<ContratoApi> {
    return llamar<ContratoApi>('/contrato-preliminar', { method: 'POST', body: solicitud });
  },
  /** Contrato guardado del préstamo (siempre el mismo: no se recalcula). */
  contrato(id: string): Promise<ContratoApi> {
    return llamar<ContratoApi>(`/${encodeURIComponent(id)}/contrato`, { method: 'GET' });
  },
  /** US-06: consulta el préstamo con el cronograma guardado. */
  consultar(id: string): Promise<PrestamoDetalleApi> {
    return llamar<PrestamoDetalleApi>(`/${encodeURIComponent(id)}`, { method: 'GET' });
  }
};