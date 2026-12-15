import { Banknote, Check, CircleCheck, CircleX, CreditCard, Hourglass, Landmark, MonitorSmartphone, QrCode, RotateCcw, Smartphone, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader } from '@/components/layout/page-header';
import { PantallaCobro } from '@/components/ui/pantallas-carga';
import { Revela } from '@/components/ui/revela';
import { Button } from '@/components/ui/button';
import { Disclosure } from '@/components/ui/disclosure';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { NumericInput } from '@/components/ui/numeric-input';
import { toast } from '@/components/ui/toast';
import { fecha } from '@/lib/dates';
import { techoDecimo } from '@/lib/efectivo';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { pagosApi, nuevaClave, type CobroApi, type ComponenteApi, type PagoRegistradoApi, type VistaPreviaApi } from '@/services/pagos-api';
import { PrestamoApiError, prestamosApi, type PrestamoDetalleApi } from '@/services/prestamos-api';
import { codigoPrestamo } from '@/features/loans/loan-utils';
import { AvisoExtrajudicial, clienteEsExtrajudicial, esRechazoExtrajudicial } from '@/features/loans/extrajudicial';
import { EtiquetaProcedencia, Linea, PagoConfirmado, TablaAplicacion } from './piezas';
import { SelectorCuotas } from './selector-cuotas';
import { DesgloseMora, cuotasConMora } from './desglose-mora';
import { crearEmisor, type EstadoPantallaCliente } from './canal-cliente';
import { PanelMercadoPago } from './mercadopago-panel';

/** Abre la pantalla del cliente en otra ventana (para el segundo monitor o la laptop volteada). */
function abrirPantallaCliente() {
  window.open(`${window.location.pathname}#/pantalla-cliente`, 'pantalla-cliente', 'popup,width=1100,height=720');
}

const r2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
const num = (v: number) => (Number.isFinite(v) ? v : 0);
const impTecleadoDe = (importe: number) => r2(num(importe));

const ICONO_ESTADO = { EN_ESPERA: Hourglass, CONFIRMADO: CircleCheck, CANCELADO: CircleX, FALLIDO: TriangleAlert } as const;
const TEXTO_ESTADO = { EN_ESPERA: 'En espera', CONFIRMADO: 'Confirmado', CANCELADO: 'Cancelado', FALLIDO: 'Fallido' } as const;

function TarjetaComponente({ c, ocupado, onResolver }: { c: ComponenteApi; ocupado: boolean; onResolver: (r: 'CANCELADO') => void }) {
  const Icono = ICONO_ESTADO[c.estado];
  const nombre = NOMBRE_MEDIO[c.medio];
  const Logo = c.medio === 'YAPE' ? Smartphone : c.medio === 'TARJETA' ? CreditCard : c.medio === 'MERCADOPAGO' ? QrCode : Landmark;
  return (
    <li className={cn('rounded-control border p-3', c.estado === 'CONFIRMADO' ? 'border-success/40 bg-success-soft/50' : c.estado === 'EN_ESPERA' ? 'border-warning/40 bg-warning-soft/40' : 'border-line bg-surface-2/50')}>
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink"><Logo className="size-4" aria-hidden />{nombre} <EtiquetaProcedencia c={c} /></p>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink"><Icono className="size-3.5" aria-hidden />{TEXTO_ESTADO[c.estado]}</span>
          </div>
          <p className="num mt-1 text-lg font-semibold text-ink">{money(c.importe)}</p>
          <p className="text-xs text-ink-muted">N.º de operación <span className="num font-medium text-ink">{c.referencia}</span></p>
          {c.estado === 'EN_ESPERA' && (
            <>
              <p className="mt-2 text-xs text-warning-ink">En espera: este importe todavía no se aplica a la deuda.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => onResolver('CANCELADO')}>Cancelar</Button>
              </div>
            </>
          )}
          {c.estado === 'CONFIRMADO' && <p className="mt-1 text-xs text-success-ink">{c.medio === 'MERCADOPAGO' ? 'Pago aprobado por Mercado Pago: se aplica al registrar el cobro.' : 'Confirmado y guardado: se aplica al registrar el cobro.'}</p>}
          {(c.estado === 'FALLIDO' || c.estado === 'CANCELADO') && <p className="mt-1 text-xs text-ink-muted">No se aplica a la deuda. Puedes agregar otro componente por el importe que falte.</p>}
        </div>
      </div>
    </li>
  );
}

/**
 * Cobro: una cuota completa, un abono parcial o un abono repartido en varias cuotas, con pago en efectivo y pago digital
 * (QR de Mercado Pago: el cliente paga con tarjeta o Yape desde su celular) en cualquier combinación y orden. El efectivo distingue lo APLICADO a la deuda de lo ENTREGADO (la diferencia es el vuelto y
 * no amortiza nada). El efectivo va con un decimal (no hay monedas de 1 ni 5 céntimos): si lo aplicado tiene céntimos se cobra
 * hacia arriba y la diferencia queda como redondeo a favor de la empresa (lib/efectivo.ts). Lo digital solo cuenta cuando está CONFIRMADO. El servidor calcula la aplicación y registra todo en una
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
  /** Efectivo que se cobra (múltiplo de S/ 0.10). Lo aplicado a la deuda puede ser menor: la diferencia es redondeo. */
  const [efectivoCobrado, setEfectivoCobrado] = useState<number>(NaN);
  const [efectivoEntregado, setEfectivoEntregado] = useState<number>(NaN);
  const [vista, setVista] = useState<VistaPreviaApi | null>(null);
  const [errorVista, setErrorVista] = useState<string | null>(null);
  const [medio, setMedio] = useState<Medio>('EFECTIVO');
  const [linkMp, setLinkMp] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [resultado, setResultado] = useState<PagoRegistradoApi | null>(null);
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
  /** Tope de lo que puede aplicarse en efectivo: el importe a pagar menos lo digital ya registrado. */
  const topeEfectivo = impTecleadoDe(importe) > 0 && !soloRecibido ? Math.max(0, r2(impTecleadoDe(importe) - digitalConfirmado - digitalEspera)) : undefined;
  /** Lo máximo que se cobra en efectivo: el tope redondeado hacia arriba a S/ 0.10 (nunca se regala un céntimo). */
  const topeCobro = topeEfectivo !== undefined ? techoDecimo(topeEfectivo) : undefined;
  const efCobrado = r2(num(efectivoCobrado));
  // Si se cobra hasta el tope redondeado, a la deuda va el tope exacto y la diferencia queda como redondeo.
  const efAplicado = topeEfectivo !== undefined ? Math.min(efCobrado, topeEfectivo) : efCobrado;
  const redondeo = r2(efCobrado - efAplicado);
  const efEntregado = Number.isFinite(efectivoEntregado) ? r2(efectivoEntregado) : efCobrado;
  const confirmadoTotal = r2(digitalConfirmado + efAplicado);
  const impTecleado = r2(num(importe));
  const imp = soloRecibido ? confirmadoTotal : impTecleado;
  const diferencia = r2(imp - confirmadoTotal);
  /** Efectivo que cubre lo que falta, redondeado hacia arriba a S/ 0.10. */
  const completarHasta = techoDecimo(r2(efAplicado + Math.max(diferencia, 0)));
  const vuelto = efCobrado > 0 ? r2(Math.max(0, efEntregado - efCobrado)) : 0;
  const entregadoInsuficiente = efCobrado > 0 && efEntregado < efCobrado;

  // Pantalla del cliente: cada cambio del cobro se le envía a la otra ventana.
  const estadoCliente = useMemo<EstadoPantallaCliente | null>(() => {
    if (!prestamo || !(imp > 0)) return null;
    const fase = resultado ? 'REGISTRADO' : diferencia <= 0 ? 'RECIBIDO' : 'ESPERANDO';
    return {
      cliente: prestamo.clienteNombre, agencia: prestamo.agenciaNombre, monto: imp, falta: Math.max(diferencia, 0), medio: medio === 'DIGITAL' ? 'MERCADOPAGO' : 'EFECTIVO',
      qrTexto: medio === 'DIGITAL' ? linkMp : null, fase, comprobante: resultado?.comprobante ?? null
    };
  }, [prestamo, imp, diferencia, medio, resultado, linkMp]);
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
  const conMora = useMemo(() => cuotasConMora(cuotasConDeuda), [cuotasConDeuda]);
  const resumenMora = `${money(r2(conMora.reduce((a, c) => a + c.moraPendiente, 0)))} · ${conMora.length === 1 ? `cuota ${conMora[0].numero}` : `${conMora.length} cuotas`}`;
  const primera = cuotasConDeuda[0];
  const saldoDespues = vista?.aplicaciones.length ? vista.deudaDespues : (vista?.deudaTotal ?? 0);
  const excede = !!vista && imp > 0 && imp > r2(vista.deudaHastaCuota);

  const totalHasta = useCallback((n: number) => r2(cuotasConDeuda.slice(0, n).reduce((a, c) => a + c.totalPendiente, 0)), [cuotasConDeuda]);
  const elegirCuotas = useCallback((n: number) => {
    const c = cuotasConDeuda[n - 1];
    if (!c) return;
    setSoloRecibido(false); setCuotasSel(n); setHastaCuota(c.numero); setImporte(totalHasta(n)); setEfectivoCobrado(NaN);
  }, [cuotasConDeuda, totalHasta]);
  // Por defecto el cobro empieza con la primera cuota completa; el asesor puede cambiarla o escribir otro importe.
  useEffect(() => {
    if (inicializado.current || !vista || cuotasConDeuda.length === 0) return;
    inicializado.current = true;
    if (!importeTocado.current) elegirCuotas(1); // no pisa lo que el asesor ya escribió mientras cargaba
  }, [vista, cuotasConDeuda, elegirCuotas]);
  useEffect(() => {
    if (topeCobro !== undefined && Number.isFinite(efectivoCobrado) && efectivoCobrado > topeCobro) setEfectivoCobrado(topeCobro);
  }, [topeCobro, efectivoCobrado]);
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

  const confirmar = async () => {
    if (!cobro || enviando.current) return;
    enviando.current = true;
    setOcupado(true);
    setErrorAccion(null);
    try {
      const r = await pagosApi.confirmarCobro(cobro.id, {
        claveIdempotencia: clave.current, hastaCuota: vista?.hastaCuota || undefined, importe: imp,
        efectivoAplicado: efAplicado, efectivoEntregado: efCobrado > 0 ? efEntregado : 0, descartarPendientes: soloRecibido || undefined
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
        <AvisoExtrajudicial nombre={bloqueado.clienteNombre} desde={bloqueado.extrajudicialDesde}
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
  const montoMedio: Record<Medio, number> = { EFECTIVO: efAplicado, DIGITAL: digitalDe('MERCADOPAGO') };
  const resumenAplicacion = vista?.aplicaciones.length
    ? `A mora ${money(vista.totalMora)} · a cuotas ${money(vista.totalCuota)}`
    : 'Indica un importe para ver cómo se aplica.';

  return (
    <>
      <Revela i={0}><PageHeader back={{ to: `/prestamos/${id}`, label: codigoPrestamo(prestamo.numero) }} title={`Cobro · ${codigoPrestamo(prestamo.numero)}`}
        actions={<Button onClick={abrirPantallaCliente}><MonitorSmartphone className="size-4" aria-hidden />Pantalla del cliente</Button>} /></Revela>

      <Revela i={1} role="region" aria-label="Cliente, préstamo y saldo" className="mb-6 mt-2 grid gap-px overflow-hidden rounded-panel border border-line bg-line shadow-card sm:grid-cols-2 xl:grid-cols-4">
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

            <div className="mt-5 divide-y divide-line border-t border-line [&>*]:py-3 [&>*:last-child]:pb-0">
              {vista && conMora.length > 0 && (
                <Disclosure titulo="¿De dónde sale la mora?" resumen={resumenMora} abiertoAlInicio>
                  <DesgloseMora cuotas={cuotasConDeuda} hoy={vista.fechaEfectiva} />
                </Disclosure>
              )}
              <Disclosure titulo="Cómo se aplicaría" resumen={resumenAplicacion}>
                <TablaAplicacion filas={vista?.aplicaciones ?? []} />
              </Disclosure>
            </div>
          </Revela>

          <Revela i={4} role="region" aria-labelledby="paso-medio" className="rounded-panel border border-line bg-surface p-5 shadow-card sm:p-6">
            <Paso n={2} id="paso-medio" titulo="¿Con qué paga?" detalle="Puedes combinar efectivo y pago digital." />
            <div role="radiogroup" aria-label="Medio de pago" className="mt-5 grid gap-3 sm:grid-cols-2">
              {MEDIOS.map(({ id: m, nombre, detalle, icono: Icono }) => {
                const activo = medio === m;
                const monto = montoMedio[m];
                return (
                  <button key={m} type="button" role="radio" aria-checked={activo} onClick={() => setMedio(m)}
                    className={cn('relative flex items-center gap-4 rounded-card border-2 px-5 py-4 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-teal/30',
                      activo ? 'border-teal bg-teal-soft/50 shadow-card' : 'border-line bg-surface hover:border-line-strong hover:bg-surface-2/60')}>
                    <span aria-hidden className={cn('grid size-12 shrink-0 place-items-center rounded-xl transition-colors', activo ? 'bg-teal text-on-teal' : 'bg-surface-2 text-ink-muted')}><Icono className="size-6" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-semibold leading-snug text-ink">{nombre}</span>
                      <span className="mt-1 block text-sm leading-normal text-ink-muted">{monto > 0 ? <span className="num font-semibold text-teal-ink">{money(monto)}</span> : detalle}</span>
                    </span>
                    <span aria-hidden className={cn('grid size-5 shrink-0 place-items-center self-start rounded-full border-2 transition-colors', activo ? 'border-teal bg-teal text-on-teal' : 'border-line-strong')}>
                      {activo && <Check className="size-3.5" strokeWidth={3} />}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-5 animate-rise" key={medio}>
              {medio === 'EFECTIVO' ? (
                <div className="space-y-4 rounded-panel border border-line bg-surface-2/40 p-4 sm:p-5">
                  <div className="grid gap-4 sm:grid-cols-2 [&_input]:h-12 [&_input]:text-base">
                    <Field label="Efectivo a cobrar" hint={redondeo > 0
                      ? `Se aplican ${money(efAplicado)} a la deuda y ${money(redondeo)} quedan como redondeo.`
                      : topeCobro !== undefined ? `Máximo ${money(topeCobro)} · con un decimal` : 'Con un decimal: en efectivo no hay céntimos sueltos.'}>
                      <NumericInput value={efectivoCobrado} onValueChange={setEfectivoCobrado} maxValue={topeCobro} decimals={1} maxIntegerDigits={6} prefix="S/" placeholder="0.0" aria-label="Efectivo a cobrar" />
                    </Field>
                    <Field label="Dinero recibido del cliente" error={entregadoInsuficiente ? 'Lo recibido no puede ser menor que lo que se cobra.' : undefined}>
                      <NumericInput value={efectivoEntregado} onValueChange={setEfectivoEntregado} decimals={1} maxIntegerDigits={6} prefix="S/" placeholder="0.0" aria-label="Dinero recibido del cliente" />
                    </Field>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-surface px-4 py-3">
                    <div>
                      <p className="text-sm text-ink-muted">Vuelto a entregar</p>
                      <p className={cn('num mt-0.5 text-xl font-semibold', vuelto > 0 ? 'text-teal-ink' : 'text-ink-muted')}>{money(vuelto)}</p>
                    </div>
                    <Button className="w-full sm:w-auto" disabled={diferencia <= 0} onClick={() => { setEfectivoCobrado(completarHasta); if (!(efEntregado >= completarHasta)) setEfectivoEntregado(completarHasta); }}><Banknote className="size-4" aria-hidden />Completar con efectivo ({money(Math.max(r2(completarHasta - efCobrado), 0))})</Button>
                  </div>
                </div>
              ) : (
                <PanelMercadoPago cobro={cobro} falta={Math.max(diferencia, 0)} link={linkMp} ocupado={ocupado} onLink={setLinkMp} onCobro={setCobro} />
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
                {redondeo > 0 && <Linea k="Redondeo" v={money(redondeo)} ayuda="A favor de la empresa: el efectivo va con un decimal" />}
                <Linea k="Total confirmado" v={money(confirmadoTotal)} fuerte />
                <Linea k="Diferencia pendiente" v={money(diferencia)} tono={diferencia === 0 && imp > 0 ? 'ok' : 'alerta'} ayuda={diferencia > 0 ? 'Falta cubrir con algún medio' : diferencia < 0 ? 'Los medios superan el importe' : undefined} />
                {efCobrado > 0 && <Linea k="Efectivo recibido" v={money(efEntregado)} />}
                {efCobrado > 0 && <Linea k="Vuelto" v={money(vuelto)} />}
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
                {digitalEspera > 0 ? 'Resuelve las operaciones digitales en espera para continuar.' : diferencia !== 0 ? 'La suma de los medios debe ser igual al importe a pagar.' : 'Al confirmar se actualiza la deuda y se genera el comprobante.'}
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

/** Pago Digital = QR de Mercado Pago (el cliente paga con tarjeta o Yape). Los componentes antiguos de otros medios se siguen mostrando. */
type Medio = 'EFECTIVO' | 'DIGITAL';
const MEDIOS: { id: Medio; nombre: string; detalle: string; icono: typeof Banknote }[] = [
  { id: 'EFECTIVO', nombre: 'Pago Efectivo', detalle: 'En caja', icono: Banknote },
  { id: 'DIGITAL', nombre: 'Pago Digital', detalle: 'QR', icono: Smartphone }
];
const NOMBRE_MEDIO: Record<ComponenteApi['medio'], string> = { YAPE: 'Yape', TRANSFERENCIA: 'Transferencia', TARJETA: 'Tarjeta', MERCADOPAGO: 'Pago Digital (Mercado Pago)' };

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
