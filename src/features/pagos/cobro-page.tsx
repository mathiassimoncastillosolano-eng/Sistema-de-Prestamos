import { Banknote, ChevronDown, CircleCheck, CircleX, CreditCard, Hourglass, MonitorSmartphone, Plus, QrCode, RotateCcw, Smartphone, TriangleAlert, Landmark } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader } from '@/components/layout/page-header';
import { PantallaCobro } from '@/components/ui/pantallas-carga';
import { Revela } from '@/components/ui/revela';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NumericInput } from '@/components/ui/numeric-input';
import { toast } from '@/components/ui/toast';
import { fecha } from '@/lib/dates';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { pagosApi, nuevaClave, type CobroApi, type ComponenteApi, type PagoRegistradoApi, type VistaPreviaApi, type YapeReceptorApi } from '@/services/pagos-api';
import { PrestamoApiError, prestamosApi, type PrestamoDetalleApi } from '@/services/prestamos-api';
import { codigoPrestamo } from '@/features/loans/loan-utils';
import { AvisoExtrajudicial, clienteEsExtrajudicial, esRechazoExtrajudicial } from '@/features/loans/extrajudicial';
import { AvisoSimulacion, Linea, PagoConfirmado, QrDemo, TablaAplicacion } from './piezas';
import { SelectorCuotas } from './selector-cuotas';
import { EtiquetaProcedencia, PanelYape } from './yape-panel';
import { crearEmisor, type EstadoPantallaCliente } from './canal-cliente';
import { PanelMercadoPago } from './mercadopago-panel';

/** Abre la pantalla del cliente en otra ventana (para el segundo monitor o la laptop volteada). */
function abrirPantallaCliente() {
  window.open(`${window.location.pathname}#/pantalla-cliente`, 'pantalla-cliente', 'popup,width=1100,height=720');
}

const r2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
const num = (v: number) => (Number.isFinite(v) ? v : 0);

const ICONO_ESTADO = { EN_ESPERA: Hourglass, CONFIRMADO: CircleCheck, CANCELADO: CircleX, FALLIDO: TriangleAlert } as const;
const TEXTO_ESTADO = { EN_ESPERA: 'En espera', CONFIRMADO: 'Confirmado', CANCELADO: 'Cancelado', FALLIDO: 'Fallido' } as const;

function TarjetaComponente({ c, ocupado, onResolver }: { c: ComponenteApi; ocupado: boolean; onResolver: (r: 'CONFIRMADO' | 'CANCELADO' | 'FALLIDO') => void }) {
  const Icono = ICONO_ESTADO[c.estado];
  const nombre = NOMBRE_MEDIO[c.medio];
  const Logo = c.medio === 'YAPE' ? Smartphone : c.medio === 'TARJETA' ? CreditCard : c.medio === 'MERCADOPAGO' ? QrCode : Landmark;
  const tarjeta = c.medio === 'TARJETA';
  const real = tarjeta || c.medio === 'MERCADOPAGO';
  return (
    <li className={cn('rounded-control border p-3', c.estado === 'CONFIRMADO' ? 'border-success/40 bg-success-soft/50' : c.estado === 'EN_ESPERA' ? 'border-warning/40 bg-warning-soft/40' : 'border-line bg-surface-2/50')}>
      <div className="flex flex-wrap items-start gap-4">
        {c.medio === 'YAPE' && c.estado === 'EN_ESPERA' && <QrDemo semilla={c.referencia} />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink"><Logo className="size-4" aria-hidden />{nombre} <EtiquetaProcedencia c={c} /></p>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink"><Icono className="size-3.5" aria-hidden />{TEXTO_ESTADO[c.estado]}</span>
          </div>
          <p className="num mt-1 text-lg font-semibold text-ink">{money(c.importe)}</p>
          <p className="text-xs text-ink-muted">{real ? 'N.º de operación' : 'Referencia ficticia'} <span className="num font-medium text-ink">{c.referencia}</span></p>
          {c.estado === 'EN_ESPERA' && tarjeta && (
            <>
              <p className="mt-2 text-xs text-warning-ink">Revisa el voucher del POS. Confírmalo solo si dice APROBADO; mientras tanto no se aplica a la deuda.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="primary" disabled={ocupado} onClick={() => onResolver('CONFIRMADO')}>Voucher aprobado</Button>
                <Button size="sm" disabled={ocupado} onClick={() => onResolver('FALLIDO')}>Rechazado</Button>
                <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => onResolver('CANCELADO')}>Cancelar</Button>
              </div>
            </>
          )}
          {c.estado === 'EN_ESPERA' && !tarjeta && (
            <>
              <p className="mt-2 text-xs text-warning-ink">En espera: este importe todavía NO se aplica a la deuda. Simulación: no realiza un cobro real.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="primary" disabled={ocupado} onClick={() => onResolver('CONFIRMADO')}>Simular confirmación</Button>
                <Button size="sm" disabled={ocupado} onClick={() => onResolver('FALLIDO')}>Simular fallo</Button>
                <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => onResolver('CANCELADO')}>Cancelar</Button>
              </div>
            </>
          )}
          {c.estado === 'CONFIRMADO' && <p className="mt-1 text-xs text-success-ink">{c.procedencia === 'NOTIPAGOS' ? 'Verificado, pendiente de aplicar: guardado, se conserva aunque recargues.' : tarjeta ? 'Voucher aprobado y guardado: se aplica al registrar el cobro.' : c.medio === 'MERCADOPAGO' ? 'Pago aprobado por Mercado Pago: se aplica al registrar el cobro.' : 'Confirmado (simulado) y guardado: se conserva aunque recargues la página.'}</p>}
          {(c.estado === 'FALLIDO' || c.estado === 'CANCELADO') && <p className="mt-1 text-xs text-ink-muted">No se aplica a la deuda. Puedes agregar otro componente por el importe que falte.</p>}
        </div>
      </div>
    </li>
  );
}

/**
 * Cobro: una cuota completa, un abono parcial o un abono repartido en varias cuotas, con efectivo, Yape y transferencia en
 * cualquier combinación y orden. El efectivo distingue lo APLICADO a la deuda de lo ENTREGADO (la diferencia es el vuelto y
 * no amortiza nada). Lo digital solo cuenta cuando está CONFIRMADO. El servidor calcula la aplicación y registra todo en una
 * sola transacción; un reintento con la misma clave no duplica nada.
 */
export default function CobroPage() {
  const { id = '' } = useParams();
  const [prestamo, setPrestamo] = useState<PrestamoDetalleApi | null>(null);
  const [cobro, setCobro] = useState<CobroApi | null>(null);
  const [error, setError] = useState<PrestamoApiError | null>(null);
  const [intento, setIntento] = useState(0);
  const [hastaCuota, setHastaCuota] = useState<number | undefined>(undefined);
  /** Cuotas elegidas con los atajos (null = importe escrito a mano, el servidor reparte automáticamente). */
  const [cuotasSel, setCuotasSel] = useState<number | null>(null);
  const inicializado = useRef(false);
  const importeTocado = useRef(false);
  const [importe, setImporte] = useState<number>(NaN);
  const [efectivoAplicado, setEfectivoAplicado] = useState<number>(NaN);
  const [efectivoEntregado, setEfectivoEntregado] = useState<number>(NaN);
  const [vista, setVista] = useState<VistaPreviaApi | null>(null);
  const [errorVista, setErrorVista] = useState<string | null>(null);
  const [medio, setMedio] = useState<Medio>('EFECTIVO');
  const [numeroOperacion, setNumeroOperacion] = useState('');
  const [linkMp, setLinkMp] = useState<string | null>(null);
  const [verDetalle, setVerDetalle] = useState(false);
  const [importeNuevo, setImporteNuevo] = useState<number>(NaN);
  const [ocupado, setOcupado] = useState(false);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [resultado, setResultado] = useState<PagoRegistradoApi | null>(null);
  const [yapeInfo, setYapeInfo] = useState<YapeReceptorApi | null>(null);
  /** «Registrar abono recibido»: el objetivo de esta atención pasa a ser SOLO lo confirmado (no la deuda ni la cuota). */
  const [soloRecibido, setSoloRecibido] = useState(false);
  const [bloqueado, setBloqueado] = useState<PrestamoDetalleApi | null>(null);
  /** Cobro abierto de un cliente extrajudicial con dinero digital ya confirmado: es lo único que aún puede registrarse. */
  const [cobroRetenido, setCobroRetenido] = useState<CobroApi | null>(null);
  const clave = useRef(nuevaClave());
  const enviando = useRef(false);

  useEffect(() => {
    let vigente = true;
    setError(null);
    setBloqueado(null);
    setCobroRetenido(null);
    // Primero el préstamo. A un cliente extrajudicial no se le abre un cobro nuevo: el servidor solo devuelve el que ya
    // tiene dinero confirmado, para poder registrarlo. Si responde CLIENTE_EXTRAJUDICIAL, la pantalla queda bloqueada.
    prestamosApi.consultar(id)
      .then(async (p) => {
        const extrajudicial = await clienteEsExtrajudicial(p);
        try {
          const c = await pagosApi.abrirCobro(id);
          if (!vigente) return;
          if (extrajudicial) { setBloqueado(p); setCobroRetenido(c.totalConfirmado > 0 ? c : null); return; }
          setPrestamo(p); setCobro(c);
        } catch (e) {
          if (!esRechazoExtrajudicial(e)) throw e;
          if (vigente) setBloqueado(p);
        }
      })
      .catch((e: unknown) => { if (vigente) setError(e instanceof PrestamoApiError ? e : new PrestamoApiError('DESCONOCIDO', 'No se pudo preparar el cobro.')); });
    return () => { vigente = false; };
  }, [id, intento]);

  const digitalConfirmado = cobro?.totalConfirmado ?? 0;
  const digitalEspera = cobro?.totalEnEspera ?? 0;
  const efAplicado = r2(num(efectivoAplicado));
  const efEntregado = Number.isFinite(efectivoEntregado) ? r2(efectivoEntregado) : efAplicado;
  const confirmadoTotal = r2(digitalConfirmado + efAplicado);
  const impTecleado = r2(num(importe));
  const imp = soloRecibido ? confirmadoTotal : impTecleado;
  const diferencia = r2(imp - confirmadoTotal);
  const vuelto = efAplicado > 0 ? r2(Math.max(0, efEntregado - efAplicado)) : 0;
  const entregadoInsuficiente = efAplicado > 0 && efEntregado < efAplicado;

  useEffect(() => {
    if (!cobro) return;
    let vigente = true;
    pagosApi.yapeReceptor(id).then((i) => { if (vigente) setYapeInfo(i); }).catch(() => { if (vigente) setYapeInfo(null); });
    return () => { vigente = false; };
  }, [id, cobro?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pantalla del cliente: cada cambio del cobro se le envía a la otra ventana.
  const estadoCliente = useMemo<EstadoPantallaCliente | null>(() => {
    if (!prestamo || !(imp > 0)) return null;
    const fase = resultado ? 'REGISTRADO' : diferencia <= 0 ? 'RECIBIDO' : 'ESPERANDO';
    return {
      cliente: prestamo.clienteNombre, agencia: prestamo.agenciaNombre, monto: imp, falta: Math.max(diferencia, 0), medio,
      qrTexto: medio === 'MERCADOPAGO' ? linkMp : yapeInfo?.qrTexto ?? null, fase, comprobante: resultado?.comprobante ?? null
    };
  }, [prestamo, imp, diferencia, medio, yapeInfo, resultado, linkMp]);
  const estadoClienteRef = useRef(estadoCliente);
  estadoClienteRef.current = estadoCliente;
  const emisor = useRef<ReturnType<typeof crearEmisor> | null>(null);
  useEffect(() => {
    emisor.current = crearEmisor(() => estadoClienteRef.current);
    return () => emisor.current?.cerrar();
  }, []);
  useEffect(() => { emisor.current?.enviar(); }, [estadoCliente]);

  // Vista previa en el servidor (mora → cuota por cuota) con el importe y el tope de cuota elegidos.
  useEffect(() => {
    if (!prestamo) return;
    let vigente = true;
    const t = setTimeout(() => {
      pagosApi.vistaPrevia(id, { hastaCuota, importe: imp > 0 ? imp : undefined })
        .then((v) => { if (vigente) { setVista(v); setErrorVista(null); } })
        .catch((e: unknown) => { if (vigente) setErrorVista(e instanceof PrestamoApiError ? e.message : 'No se pudo calcular la aplicación.'); });
    }, 250);
    return () => { vigente = false; clearTimeout(t); };
  }, [id, prestamo, hastaCuota, imp]);

  const cuotasConDeuda = useMemo(() => (vista?.cuotas ?? []).filter((c) => !c.pagada), [vista]);
  const primera = cuotasConDeuda[0];
  const saldoDespues = vista?.aplicaciones.length ? vista.deudaDespues : (vista?.deudaTotal ?? 0);
  const excede = !!vista && imp > 0 && imp > r2(vista.deudaHastaCuota);

  /** Tope de lo que puede aplicarse en efectivo: el importe a pagar menos lo digital ya registrado. */
  const topeEfectivo = imp > 0 && !soloRecibido ? Math.max(0, r2(imp - digitalConfirmado - digitalEspera)) : undefined;
  const totalHasta = useCallback((n: number) => r2(cuotasConDeuda.slice(0, n).reduce((a, c) => a + c.totalPendiente, 0)), [cuotasConDeuda]);
  const elegirCuotas = useCallback((n: number) => {
    const c = cuotasConDeuda[n - 1];
    if (!c) return;
    setSoloRecibido(false); setCuotasSel(n); setHastaCuota(c.numero); setImporte(totalHasta(n)); setEfectivoAplicado(NaN);
  }, [cuotasConDeuda, totalHasta]);
  // Por defecto el cobro empieza con la primera cuota completa; el asesor puede cambiarla o escribir otro importe.
  useEffect(() => {
    if (inicializado.current || !vista || cuotasConDeuda.length === 0) return;
    inicializado.current = true;
    if (!importeTocado.current) elegirCuotas(1); // no pisa lo que el asesor ya escribió mientras cargaba
  }, [vista, cuotasConDeuda, elegirCuotas]);
  useEffect(() => {
    if (topeEfectivo !== undefined && Number.isFinite(efectivoAplicado) && efectivoAplicado > topeEfectivo) setEfectivoAplicado(topeEfectivo);
  }, [topeEfectivo, efectivoAplicado]);
  const cobertura = useMemo(() => {
    if (!(imp > 0) || cuotasConDeuda.length === 0) return { texto: null as string | null, completas: 0 };
    let resto = imp, completas = 0;
    for (const c of cuotasConDeuda) { if (resto + 0.004 >= c.totalPendiente) { resto = r2(resto - c.totalPendiente); completas++; } else break; }
    const siguiente = cuotasConDeuda[completas];
    const parcial = resto > 0.004 && siguiente ? siguiente : null;
    if (completas === 0 && !parcial) return { texto: null, completas };
    if (completas === 0 && parcial) return { texto: `Abono parcial de la cuota ${parcial.numero}: queda ${money(r2(parcial.totalPendiente - resto))} pendiente.`, completas };
    const base = `Cubre ${completas} ${completas === 1 ? 'cuota completa' : 'cuotas completas'}`;
    return { texto: parcial ? `${base} y parte de la cuota ${parcial.numero}.` : `${base}.`, completas };
  }, [imp, cuotasConDeuda]);
  const vencidas = vista ? cuotasConDeuda.filter((c) => c.vencimiento < vista.fechaEfectiva).length : 0;

  const accion = useCallback(async (fn: () => Promise<CobroApi>) => {
    setOcupado(true);
    setErrorAccion(null);
    try {
      setCobro(await fn());
    } catch (e) {
      // El cliente pasó a extrajudicial con la pantalla abierta: se recarga para mostrar el aviso (y lo ya confirmado, si hay).
      if (esRechazoExtrajudicial(e)) { setIntento((n) => n + 1); return; }
      setErrorAccion(e instanceof PrestamoApiError ? e.message : 'No se pudo completar la acción. Inténtalo de nuevo.');
    } finally {
      setOcupado(false);
    }
  }, []);

  const agregar = () => {
    const monto = r2(num(importeNuevo));
    if (!cobro || monto <= 0) { setErrorAccion('Indica el importe del componente digital.'); return; }
    if (medio === 'TARJETA') {
      if (!/^[0-9]{4,12}$/.test(numeroOperacion)) { setErrorAccion('Escribe el número de operación del voucher (solo dígitos).'); return; }
      void accion(async () => { const c = await pagosApi.agregarComponente(cobro.id, 'TARJETA', monto, numeroOperacion); setImporteNuevo(NaN); setNumeroOperacion(''); return c; });
      return;
    }
    void accion(async () => { const c = await pagosApi.agregarComponente(cobro.id, medio === 'TRANSFERENCIA' ? 'TRANSFERENCIA' : 'YAPE', monto); setImporteNuevo(NaN); return c; });
  };

  const confirmar = async () => {
    if (!cobro || enviando.current) return;
    enviando.current = true;
    setOcupado(true);
    setErrorAccion(null);
    try {
      const r = await pagosApi.confirmarCobro(cobro.id, {
        claveIdempotencia: clave.current, hastaCuota: vista?.hastaCuota || undefined, importe: imp,
        efectivoAplicado: efAplicado, efectivoEntregado: efAplicado > 0 ? efEntregado : 0, descartarPendientes: soloRecibido || undefined
      });
      setResultado(r);
      toast.success(`Pago ${r.comprobante} registrado`);
    } catch (e) {
      enviando.current = false;
      // El cliente pasó a extrajudicial con la pantalla abierta: se recarga para mostrar el aviso (y lo ya confirmado, si hay).
      if (esRechazoExtrajudicial(e)) { setIntento((n) => n + 1); return; }
      setErrorAccion(e instanceof PrestamoApiError ? e.message : 'No se pudo registrar el pago. Tus datos se conservaron: inténtalo de nuevo.');
    } finally {
      setOcupado(false);
    }
  };

  /** Cliente extrajudicial: registra SOLO el dinero digital ya confirmado, sin efectivo ni operaciones en espera. */
  const registrarRetenido = async () => {
    if (!cobroRetenido || enviando.current) return;
    enviando.current = true;
    setOcupado(true);
    setErrorAccion(null);
    try {
      const r = await pagosApi.confirmarCobro(cobroRetenido.id, {
        claveIdempotencia: clave.current, importe: cobroRetenido.totalConfirmado,
        efectivoAplicado: 0, efectivoEntregado: 0, descartarPendientes: true
      });
      setResultado(r);
      toast.success(`Pago ${r.comprobante} registrado`);
    } catch (e) {
      enviando.current = false;
      setErrorAccion(e instanceof PrestamoApiError ? e.message : 'No se pudo registrar el pago. Inténtalo de nuevo.');
    } finally {
      setOcupado(false);
    }
  };

  if (error) {
    const sinPermiso = error.codigo === 'SIN_PERMISO';
    return (
      <EmptyState icon={TriangleAlert} title={sinPermiso ? 'No puedes registrar cobros en este préstamo' : 'No se pudo preparar el cobro'}
        description={sinPermiso ? error.message : error.message}
        action={<div className="flex gap-2"><Button asChild><Link to={`/prestamos/${id}`}>Volver al préstamo</Link></Button>{!sinPermiso && <Button variant="primary" onClick={() => setIntento((n) => n + 1)}>Reintentar</Button>}</div>} />
    );
  }
  if (bloqueado) {
    const volver = { to: `/prestamos/${id}`, label: codigoPrestamo(bloqueado.numero) };
    if (resultado) return (<><PageHeader back={volver} title="Cobro registrado" /><PagoConfirmado r={resultado} prestamoId={id} /></>);
    return (
      <>
        <PageHeader back={volver} title="Cobro bloqueado" />
        <AvisoExtrajudicial nombre={bloqueado.clienteNombre} desde={bloqueado.proximoVencimiento}
          acciones={<Button asChild><Link to={`/prestamos/${id}`}>Volver al préstamo</Link></Button>} />
        {cobroRetenido && (
          <section aria-label="Dinero ya confirmado" className="mt-4 rounded-card border border-line bg-surface p-5 shadow-card">
            <h2 className="text-base font-semibold text-ink">Dinero ya confirmado pendiente de registrar</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Este cobro quedó abierto con <b className="num font-semibold text-ink">{money(cobroRetenido.totalConfirmado)}</b> ya
              confirmados antes del bloqueo. Solo ese importe puede registrarse: no se acepta efectivo ni nuevas operaciones,
              y las que estén en espera se cancelan.
            </p>
            {errorAccion && <p role="alert" className="mt-3 rounded-control bg-danger-soft p-3 text-sm text-danger-ink">{errorAccion}</p>}
            <Button className="mt-3" variant="primary" disabled={ocupado} onClick={() => void registrarRetenido()}>
              Registrar lo ya confirmado ({money(cobroRetenido.totalConfirmado)})
            </Button>
          </section>
        )}
      </>
    );
  }
  if (!prestamo || !cobro) return <PantallaCobro />;
  if (resultado) return (<><PageHeader back={{ to: `/prestamos/${id}`, label: codigoPrestamo(prestamo.numero) }} title="Cobro registrado" /><PagoConfirmado r={resultado} prestamoId={id} /></>);

  const puedeConfirmar = imp > 0 && diferencia === 0 && (digitalEspera === 0 || soloRecibido) && !entregadoInsuficiente && !excede && !ocupado && !!vista?.aplicaciones.length;
  const cubierto = imp > 0 ? Math.min(100, Math.round((confirmadoTotal / imp) * 100)) : 0;
  const digitalDe = (m: ComponenteApi['medio']) => r2(cobro.componentes.filter((c) => c.medio === m && (c.estado === 'CONFIRMADO' || c.estado === 'EN_ESPERA')).reduce((a, c) => a + c.importe, 0));
  const montoMedio: Record<Medio, number> = { EFECTIVO: efAplicado, YAPE: digitalDe('YAPE'), TRANSFERENCIA: digitalDe('TRANSFERENCIA'), TARJETA: digitalDe('TARJETA'), MERCADOPAGO: digitalDe('MERCADOPAGO') };
  const resumenAplicacion = vista?.aplicaciones.length
    ? `A mora ${money(vista.totalMora)} · a cuotas ${money(vista.totalCuota)}`
    : 'Indica un importe para ver cómo se aplica.';

  return (
    <>
      <Revela i={0}><PageHeader back={{ to: `/prestamos/${id}`, label: codigoPrestamo(prestamo.numero) }} title={`Cobro · ${codigoPrestamo(prestamo.numero)}`}
        actions={<Button onClick={abrirPantallaCliente}><MonitorSmartphone className="size-4" aria-hidden />Pantalla del cliente</Button>} /></Revela>
      {cobro.modoVerificacion === 'REAL' ? (
        <p role="note" className="mb-6 rounded-control border border-line bg-surface-2/60 px-3 py-2 text-sm text-ink-muted">
          <b className="font-semibold text-ink">Yape verificado con NotiPagos.</b> {cobro.aviso || 'Es evidencia de notificaciones recibidas: no es conciliación bancaria certificada ni garantía antifraude.'} La transferencia sigue siendo simulada.
        </p>
      ) : cobro.modoVerificacion === 'MAL_CONFIGURADO' ? (
        <p role="alert" className="mb-6 rounded-control border border-danger/40 bg-danger-soft px-3 py-2 text-sm text-danger-ink">La verificación de Yape está mal configurada: no se simula ningún éxito. Avisa al administrador. El efectivo sigue disponible.</p>
      ) : <AvisoSimulacion className="mb-6" />}

      <Revela i={1} role="region" aria-label="Cliente, préstamo y saldo" className="mb-6 grid gap-px overflow-hidden rounded-panel border border-line bg-line shadow-card sm:grid-cols-2 xl:grid-cols-4">
        <div className="min-w-0 bg-surface px-5 py-4"><p className="text-xs font-medium text-ink-muted">Cliente</p><p className="mt-1 truncate text-sm font-semibold text-ink" title={prestamo.clienteNombre}>{prestamo.clienteNombre}</p><p className="num mt-0.5 text-xs text-ink-muted">{prestamo.clienteTipoDocumento} {prestamo.clienteNumeroDocumento}</p></div>
        <div className="min-w-0 bg-surface px-5 py-4"><p className="text-xs font-medium text-ink-muted">Préstamo</p><p className="mt-1 truncate text-sm font-semibold text-ink">{codigoPrestamo(prestamo.numero)}</p><p className="mt-0.5 truncate text-xs text-ink-muted">{prestamo.agenciaNombre}</p></div>
        <div className="min-w-0 bg-surface px-5 py-4">
          <p className="flex items-center gap-2 text-xs font-medium text-ink-muted">{primera ? `Cuota ${primera.numero}` : 'Cuota en curso'}{primera && vista && primera.vencimiento < vista.fechaEfectiva && <span className="rounded-full bg-danger-soft px-1.5 py-px text-[0.6875rem] font-semibold text-danger-ink">Vencida</span>}</p>
          {primera ? (<>
            <p className="num mt-1 text-sm font-semibold text-ink">{money(primera.totalPendiente)}</p>
            <p className="num mt-0.5 text-xs text-ink-muted">Vence {fecha(primera.vencimiento)}{primera.moraPendiente > 0 && <> · mora {money(primera.moraPendiente)}</>}</p>
          </>) : <p className="mt-1 text-sm text-ink-muted">{vista ? 'Sin cuotas con deuda' : 'Calculando…'}</p>}
        </div>
        <div className="min-w-0 bg-surface px-5 py-4"><p className="text-xs font-medium text-ink-muted">Deuda total</p><p className="num mt-1 text-sm font-semibold text-ink">{vista ? money(vista.deudaTotal) : '—'}</p><p className="mt-0.5 text-xs text-ink-muted">{cuotasConDeuda.length} {cuotasConDeuda.length === 1 ? 'cuota pendiente' : 'cuotas pendientes'}</p></div>
      </Revela>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem] xl:items-start">
        <div className="min-w-0 space-y-6">
          <Revela i={3} role="region" aria-labelledby="paso-importe" className="rounded-panel border border-line bg-surface p-5 shadow-card sm:p-6">
            <Paso n={1} id="paso-importe" titulo="¿Cuánto paga el cliente?" detalle="Elige cuántas cuotas cobrar o escribe un importe." />
            <div className="mt-5">
              <SelectorCuotas cuotas={cuotasConDeuda} vencidas={vencidas} seleccion={soloRecibido ? null : cuotasSel} sugerida={Math.max(1, cobertura.completas)} onElegir={elegirCuotas} />
            </div>
            <div aria-hidden className="mt-5 flex items-center gap-3 text-xs font-medium text-ink-muted"><span className="h-px flex-1 bg-line" />o ingresa otro monto<span className="h-px flex-1 bg-line" /></div>
            <div className="mt-3 rounded-panel border border-teal/30 bg-teal-soft/30 p-4 [&_input]:h-16 [&_input]:text-3xl [&_input]:font-bold [&_input]:tracking-tight">
              <Field label="Importe a pagar" error={excede ? `Supera la deuda hasta la cuota ${vista?.hastaCuota}: ${money(vista?.deudaHastaCuota ?? 0)}.` : undefined}>
                <NumericInput value={soloRecibido ? confirmadoTotal : importe} onValueChange={(v) => { importeTocado.current = true; setSoloRecibido(false); setCuotasSel(null); setHastaCuota(undefined); setImporte(v); }} decimals={2} maxIntegerDigits={6} prefix="S/" placeholder="0.00" />
              </Field>
            </div>
            {cuotasSel === null && !soloRecibido && cobertura.texto && <p role="status" className="mt-2 text-sm font-medium text-teal-ink">{cobertura.texto}</p>}
            {soloRecibido && (
              <p role="status" className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-control border border-teal/40 bg-teal-soft/50 px-3 py-2 text-sm text-ink">
                <span><b className="font-semibold">Abono parcial:</b> esta atención registra solo lo recibido ({money(confirmadoTotal)}). La deuda restante sigue exigible.</span>
                <button type="button" className="font-medium text-teal-ink underline underline-offset-2" onClick={() => setSoloRecibido(false)}>Volver al importe completo</button>
              </p>
            )}
            {errorVista && <p role="alert" className="mt-3 text-sm font-medium text-danger-ink">{errorVista}</p>}

            <div className="mt-5 border-t border-line pt-4">
              <button type="button" aria-expanded={verDetalle} onClick={() => setVerDetalle((v) => !v)} className="flex w-full items-center justify-between gap-3 rounded-control py-1 text-left text-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-teal/30">
                <span><span className="font-semibold text-ink">Cómo se aplicaría</span><span className="ml-2 text-ink-muted">{resumenAplicacion}</span></span>
                <ChevronDown className={cn('size-4 shrink-0 text-ink-muted transition-transform duration-200', verDetalle && 'rotate-180')} aria-hidden />
              </button>
              {verDetalle && (
                <div className="mt-3 animate-rise space-y-4">
                  <TablaAplicacion filas={vista?.aplicaciones ?? []} />
                </div>
              )}
            </div>
          </Revela>

          <Revela i={4} role="region" aria-labelledby="paso-medio" className="rounded-panel border border-line bg-surface p-5 shadow-card sm:p-6">
            <Paso n={2} id="paso-medio" titulo="¿Con qué paga?" detalle="Puedes combinar medios en cualquier orden. Lo digital solo cuenta cuando está confirmado." />
            <div role="radiogroup" aria-label="Medio de pago" className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 2xl:grid-cols-5">
              {MEDIOS.map(({ id: m, nombre, icono: Icono }) => {
                const activo = medio === m;
                const monto = montoMedio[m];
                return (
                  <button key={m} type="button" role="radio" aria-checked={activo} onClick={() => setMedio(m)}
                    className={cn('relative flex flex-col items-start gap-2 rounded-card border p-3.5 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-teal/30',
                      activo ? 'border-teal bg-teal-soft/50 shadow-card' : 'border-line bg-surface hover:border-line-strong hover:bg-surface-2/60')}>
                    <span aria-hidden className={cn('grid size-9 place-items-center rounded-lg transition-colors', activo ? 'bg-teal text-on-teal' : 'bg-surface-2 text-ink-muted')}><Icono className="size-[1.125rem]" /></span>
                    <span className="text-sm font-semibold text-ink">{nombre}</span>
                    <span className={cn('num text-xs', monto > 0 ? 'font-semibold text-teal-ink' : 'text-ink-muted')}>{monto > 0 ? money(monto) : 'Sin importe'}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-5 animate-rise" key={medio}>
              {medio === 'EFECTIVO' ? (
                <div className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Aplicado a la deuda" hint={topeEfectivo !== undefined ? `Máximo ${money(topeEfectivo)}` : undefined}>
                      <NumericInput value={efectivoAplicado} onValueChange={setEfectivoAplicado} maxValue={topeEfectivo} decimals={2} maxIntegerDigits={6} prefix="S/" placeholder="0.00" />
                    </Field>
                    <Field label="Dinero recibido del cliente" error={entregadoInsuficiente ? 'Lo recibido no puede ser menor que lo aplicado.' : undefined}>
                      <NumericInput value={efectivoEntregado} onValueChange={setEfectivoEntregado} decimals={2} maxIntegerDigits={6} prefix="S/" placeholder="0.00" />
                    </Field>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-control bg-surface-2/70 px-4 py-3">
                    <p className="text-sm text-ink-muted">Vuelto a entregar <b className={cn('num ml-1.5 text-lg', vuelto > 0 ? 'text-ink' : 'text-ink-muted')}>{money(vuelto)}</b></p>
                    <Button size="sm" disabled={diferencia <= 0} onClick={() => { const v = r2(efAplicado + diferencia); setEfectivoAplicado(v); if (!(efEntregado >= v)) setEfectivoEntregado(v); }}>Completar con efectivo ({money(Math.max(diferencia, 0))})</Button>
                  </div>
                </div>
              ) : medio === 'YAPE' ? (
                <div className="space-y-4">
                  <PanelYape info={yapeInfo} cobro={cobro} maximo={imp > 0 && !soloRecibido ? Math.max(diferencia, 0) : undefined} ocupado={ocupado}
                    onVerificar={async (v) => {
                      try {
                        const r = await pagosApi.verificarYape(cobro.id, v);
                        setCobro(r.cobro);
                        return r;
                      } catch (e) {
                        // El servidor recalculó el estado al verificar: si ya es extrajudicial, la pantalla se recarga con el aviso.
                        if (esRechazoExtrajudicial(e)) setIntento((n) => n + 1);
                        throw e;
                      }
                    }} />
                  {(cobro.modoVerificacion ?? yapeInfo?.modo ?? 'SIMULADO') === 'SIMULADO' && (
                    <details className="rounded-control border border-line px-3 py-2 text-sm">
                      <summary className="cursor-pointer font-medium text-ink-muted">Agregar un Yape simulado sin verificar (solo pruebas)</summary>
                      <div className="mt-3 flex flex-wrap items-end gap-3">
                        <div className="w-full sm:w-56"><Field label="Importe"><NumericInput value={importeNuevo} onValueChange={setImporteNuevo} decimals={2} maxIntegerDigits={6} prefix="S/" placeholder="0.00" /></Field></div>
                        <Button variant="primary" disabled={ocupado} onClick={agregar}><Plus className="size-4" aria-hidden />Agregar Yape simulado</Button>
                        <p className="basis-full text-xs text-ink-muted">Simulación: no realiza un cobro real. El QR y la referencia son ficticios y no apuntan a ninguna cuenta.</p>
                      </div>
                    </details>
                  )}
                </div>
              ) : medio === 'MERCADOPAGO' ? (
                <PanelMercadoPago cobro={cobro} falta={Math.max(diferencia, 0)} link={linkMp} ocupado={ocupado} onLink={setLinkMp} onCobro={setCobro} />
              ) : medio === 'TARJETA' ? (
                <div className="flex flex-wrap items-end gap-3">
                  <div className="w-full sm:w-48"><Field label="Importe cobrado en el POS"><NumericInput value={importeNuevo} onValueChange={setImporteNuevo} decimals={2} maxIntegerDigits={6} prefix="S/" placeholder="0.00" /></Field></div>
                  <div className="w-full sm:w-48">
                    <Field label="N.º de operación del voucher">
                      <Input value={numeroOperacion} onChange={(e) => setNumeroOperacion(e.target.value.replace(/\D/g, '').slice(0, 12))} inputMode="numeric" placeholder="Ej. 004512" />
                    </Field>
                  </div>
                  <Button variant="primary" disabled={ocupado} onClick={agregar}><Plus className="size-4" aria-hidden />Agregar pago con tarjeta</Button>
                  {diferencia > 0 && <Button size="sm" variant="ghost" onClick={() => setImporteNuevo(diferencia)}>Usar lo que falta ({money(diferencia)})</Button>}
                  <p className="basis-full text-xs text-ink-muted">Primero cobra en el POS de la agencia. Después copia aquí el importe y el número de operación que sale en el voucher.</p>
                </div>
              ) : (
                <div className="flex flex-wrap items-end gap-3">
                  <div className="w-full sm:w-56"><Field label="Importe"><NumericInput value={importeNuevo} onValueChange={setImporteNuevo} decimals={2} maxIntegerDigits={6} prefix="S/" placeholder="0.00" /></Field></div>
                  <Button variant="primary" disabled={ocupado} onClick={agregar}><Plus className="size-4" aria-hidden />Agregar transferencia</Button>
                  {diferencia > 0 && <Button size="sm" variant="ghost" onClick={() => setImporteNuevo(diferencia)}>Usar lo que falta ({money(diferencia)})</Button>}
                  <p className="basis-full text-xs text-ink-muted">Simulación: no realiza un cobro real. El QR y la referencia son ficticios y no apuntan a ninguna cuenta.</p>
                </div>
              )}
            </div>

            {cobro.componentes.length > 0 && (
              <div className="mt-6 border-t border-line pt-5">
                <h3 className="mb-3 text-sm font-semibold text-ink">Operaciones digitales de este cobro</h3>
                <ul className="space-y-2.5" aria-label="Componentes digitales">
                  {cobro.componentes.map((c) => <TarjetaComponente key={c.id} c={c} ocupado={ocupado} onResolver={(r) => void accion(() => pagosApi.resolverComponente(cobro.id, c.id, r))} />)}
                </ul>
              </div>
            )}
          </Revela>
        </div>

        <aside aria-label="Resumen del cobro" className="min-w-0 animate-revela [animation-delay:375ms] xl:sticky xl:top-24">
          <div className="overflow-hidden rounded-panel border border-line bg-surface shadow-card">
            <div className="bg-brand px-5 py-4 text-brand-ink">
              <p className="text-xs font-medium opacity-80">Importe a pagar</p>
              <p className="num mt-0.5 text-3xl font-semibold tracking-tight">{money(imp)}</p>
              <div role="progressbar" aria-label="Importe cubierto" aria-valuemin={0} aria-valuemax={100} aria-valuenow={cubierto} className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/20">
                <div className="h-full rounded-full bg-teal transition-[width] duration-500 ease-out" style={{ width: `${cubierto}%` }} />
              </div>
              <p className="num mt-1.5 text-xs opacity-80">{cubierto}% cubierto</p>
            </div>
            <div className="p-5">
              <dl className="divide-y divide-line">
                <Linea k="Digital confirmado" v={money(digitalConfirmado)} />
                {digitalEspera > 0 && <Linea k="Digital en espera" v={money(digitalEspera)} ayuda="No se aplica hasta confirmarse" tono="alerta" />}
                <Linea k="Efectivo aplicado" v={money(efAplicado)} />
                <Linea k="Total confirmado" v={money(confirmadoTotal)} fuerte />
                <Linea k="Diferencia pendiente" v={money(diferencia)} tono={diferencia === 0 && imp > 0 ? 'ok' : 'alerta'} ayuda={diferencia > 0 ? 'Falta cubrir con algún medio' : diferencia < 0 ? 'Los medios superan el importe' : undefined} />
                {efAplicado > 0 && <Linea k="Efectivo recibido" v={money(efEntregado)} />}
                {efAplicado > 0 && <Linea k="Vuelto" v={money(vuelto)} />}
                <Linea k="Saldo de la deuda después" v={money(saldoDespues)} fuerte />
              </dl>
              {errorAccion && <p role="alert" className="mt-3 rounded-control bg-danger-soft p-3 text-sm text-danger-ink">{errorAccion}</p>}
              <Button variant="primary" size="lg" className="mt-4 w-full" disabled={!puedeConfirmar} loading={ocupado && enviando.current} onClick={() => void confirmar()}>Confirmar pago</Button>
              {!soloRecibido && confirmadoTotal > 0 && (diferencia > 0 || digitalEspera > 0) && (
                <div className="mt-3 rounded-control border border-line p-3">
                  <Button className="w-full" disabled={ocupado} onClick={() => setSoloRecibido(true)}>Registrar abono recibido ({money(confirmadoTotal)})</Button>
                  <p className="mt-1.5 text-xs text-ink-muted">Registra solo lo ya recibido, sin completar la cuota. Lo que falta sigue siendo deuda exigible; las operaciones en espera se cancelan.</p>
                </div>
              )}
              <p className="mt-2 text-center text-xs text-ink-muted">
                {digitalEspera > 0 ? 'Resuelve las operaciones digitales en espera para continuar.' : diferencia !== 0 ? 'La suma de los medios debe ser igual al importe a pagar.' : 'Al confirmar se actualiza la deuda y se genera el comprobante (simulado).'}
              </p>
              {cobro.componentes.some((c) => c.estado === 'CONFIRMADO') && (
                <p className="mt-3 flex items-start gap-2 text-xs text-ink-muted"><RotateCcw className="mt-0.5 size-3.5 shrink-0" aria-hidden />Lo ya confirmado queda guardado: si algo falla o recargas, retomas este cobro donde estaba.</p>
              )}
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}

type Medio = 'EFECTIVO' | 'YAPE' | 'TRANSFERENCIA' | 'TARJETA' | 'MERCADOPAGO';
const MEDIOS: { id: Medio; nombre: string; icono: typeof Banknote }[] = [
  { id: 'EFECTIVO', nombre: 'Efectivo', icono: Banknote },
  { id: 'MERCADOPAGO', nombre: 'Mercado Pago', icono: QrCode },
  { id: 'TARJETA', nombre: 'Tarjeta', icono: CreditCard },
  { id: 'YAPE', nombre: 'Yape', icono: Smartphone },
  { id: 'TRANSFERENCIA', nombre: 'Transferencia', icono: Landmark }
];
const NOMBRE_MEDIO: Record<ComponenteApi['medio'], string> = { YAPE: 'Yape', TRANSFERENCIA: 'Transferencia', TARJETA: 'Tarjeta', MERCADOPAGO: 'Mercado Pago' };

function Paso({ n, id, titulo, detalle }: { n: number; id: string; titulo: string; detalle: string }) {
  return (
    <div className="flex items-start gap-3.5">
      <span aria-hidden className="num grid size-8 shrink-0 place-items-center rounded-full bg-brand text-sm font-semibold text-brand-ink">{n}</span>
      <div className="min-w-0">
        <h2 id={id} className="text-base font-semibold text-ink">{titulo}</h2>
        <p className="mt-0.5 text-sm text-ink-muted">{detalle}</p>
      </div>
    </div>
  );
}
