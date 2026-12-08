import { Banknote, CircleCheck, CircleX, Hourglass, Plus, QrCode, RotateCcw, Smartphone, TriangleAlert, Landmark } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { NumericInput } from '@/components/ui/numeric-input';
import { Segmented } from '@/components/ui/segmented';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { fecha } from '@/lib/dates';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { pagosApi, nuevaClave, type CobroApi, type ComponenteApi, type PagoRegistradoApi, type VistaPreviaApi } from '@/services/pagos-api';
import { PrestamoApiError, prestamosApi, type PrestamoDetalleApi } from '@/services/prestamos-api';
import { codigoPrestamo } from '@/features/loans/loan-utils';
import { AvisoSimulacion, Linea, PagoConfirmado, QrDemo, TablaAplicacion } from './piezas';

const r2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
const num = (v: number) => (Number.isFinite(v) ? v : 0);

const ICONO_ESTADO = { EN_ESPERA: Hourglass, CONFIRMADO: CircleCheck, CANCELADO: CircleX, FALLIDO: TriangleAlert } as const;
const TEXTO_ESTADO = { EN_ESPERA: 'En espera', CONFIRMADO: 'Confirmado', CANCELADO: 'Cancelado', FALLIDO: 'Fallido' } as const;

function TarjetaComponente({ c, ocupado, onResolver }: { c: ComponenteApi; ocupado: boolean; onResolver: (r: 'CONFIRMADO' | 'CANCELADO' | 'FALLIDO') => void }) {
  const Icono = ICONO_ESTADO[c.estado];
  const nombre = c.medio === 'YAPE' ? 'Yape' : 'Transferencia';
  return (
    <li className={cn('rounded-control border p-3', c.estado === 'CONFIRMADO' ? 'border-success/40 bg-success-soft/50' : c.estado === 'EN_ESPERA' ? 'border-warning/40 bg-warning-soft/40' : 'border-line bg-surface-2/50')}>
      <div className="flex flex-wrap items-start gap-4">
        {c.medio === 'YAPE' && c.estado === 'EN_ESPERA' && <QrDemo semilla={c.referencia} />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink">{c.medio === 'YAPE' ? <Smartphone className="size-4" aria-hidden /> : <Landmark className="size-4" aria-hidden />}{nombre} · simulado</p>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink"><Icono className="size-3.5" aria-hidden />{TEXTO_ESTADO[c.estado]}</span>
          </div>
          <p className="num mt-1 text-lg font-semibold text-ink">{money(c.importe)}</p>
          <p className="text-xs text-ink-muted">Referencia ficticia <span className="num font-medium text-ink">{c.referencia}</span></p>
          {c.estado === 'EN_ESPERA' && (
            <>
              <p className="mt-2 text-xs text-warning-ink">En espera: este importe todavía NO se aplica a la deuda. Simulación: no realiza un cobro real.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="primary" disabled={ocupado} onClick={() => onResolver('CONFIRMADO')}>Simular confirmación</Button>
                <Button size="sm" disabled={ocupado} onClick={() => onResolver('FALLIDO')}>Simular fallo</Button>
                <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => onResolver('CANCELADO')}>Cancelar</Button>
              </div>
            </>
          )}
          {c.estado === 'CONFIRMADO' && <p className="mt-1 text-xs text-success-ink">Confirmado (simulado) y guardado: se conserva aunque recargues la página.</p>}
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
  const [importe, setImporte] = useState<number>(NaN);
  const [efectivoAplicado, setEfectivoAplicado] = useState<number>(NaN);
  const [efectivoEntregado, setEfectivoEntregado] = useState<number>(NaN);
  const [vista, setVista] = useState<VistaPreviaApi | null>(null);
  const [errorVista, setErrorVista] = useState<string | null>(null);
  const [medioNuevo, setMedioNuevo] = useState<'YAPE' | 'TRANSFERENCIA'>('YAPE');
  const [importeNuevo, setImporteNuevo] = useState<number>(NaN);
  const [ocupado, setOcupado] = useState(false);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [resultado, setResultado] = useState<PagoRegistradoApi | null>(null);
  const clave = useRef(nuevaClave());
  const enviando = useRef(false);

  useEffect(() => {
    let vigente = true;
    setError(null);
    Promise.all([prestamosApi.consultar(id), pagosApi.abrirCobro(id)])
      .then(([p, c]) => { if (vigente) { setPrestamo(p); setCobro(c); } })
      .catch((e: unknown) => { if (vigente) setError(e instanceof PrestamoApiError ? e : new PrestamoApiError('DESCONOCIDO', 'No se pudo preparar el cobro.')); });
    return () => { vigente = false; };
  }, [id, intento]);

  const imp = r2(num(importe));
  const digitalConfirmado = cobro?.totalConfirmado ?? 0;
  const digitalEspera = cobro?.totalEnEspera ?? 0;
  const efAplicado = r2(num(efectivoAplicado));
  const efEntregado = Number.isFinite(efectivoEntregado) ? r2(efectivoEntregado) : efAplicado;
  const confirmadoTotal = r2(digitalConfirmado + efAplicado);
  const diferencia = r2(imp - confirmadoTotal);
  const vuelto = efAplicado > 0 ? r2(Math.max(0, efEntregado - efAplicado)) : 0;
  const entregadoInsuficiente = efAplicado > 0 && efEntregado < efAplicado;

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

  const accion = useCallback(async (fn: () => Promise<CobroApi>) => {
    setOcupado(true);
    setErrorAccion(null);
    try { setCobro(await fn()); } catch (e) { setErrorAccion(e instanceof PrestamoApiError ? e.message : 'No se pudo completar la acción. Inténtalo de nuevo.'); } finally { setOcupado(false); }
  }, []);

  const agregar = () => {
    const monto = r2(num(importeNuevo));
    if (!cobro || monto <= 0) { setErrorAccion('Indica el importe del componente digital.'); return; }
    void accion(async () => { const c = await pagosApi.agregarComponente(cobro.id, medioNuevo, monto); setImporteNuevo(NaN); return c; });
  };

  const confirmar = async () => {
    if (!cobro || enviando.current) return;
    enviando.current = true;
    setOcupado(true);
    setErrorAccion(null);
    try {
      const r = await pagosApi.confirmarCobro(cobro.id, {
        claveIdempotencia: clave.current, hastaCuota: vista?.hastaCuota || undefined, importe: imp,
        efectivoAplicado: efAplicado, efectivoEntregado: efAplicado > 0 ? efEntregado : 0
      });
      setResultado(r);
      toast.success(`Pago ${r.comprobante} registrado`);
    } catch (e) {
      enviando.current = false;
      setErrorAccion(e instanceof PrestamoApiError ? e.message : 'No se pudo registrar el pago. Tus datos se conservaron: inténtalo de nuevo.');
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
  if (!prestamo || !cobro) return <div role="status" aria-label="Preparando el cobro" className="space-y-4"><Skeleton className="h-10 w-72" /><Skeleton className="h-64 w-full" /></div>;
  if (resultado) return (<><PageHeader back={{ to: `/prestamos/${id}`, label: codigoPrestamo(prestamo.numero) }} title="Cobro registrado" /><PagoConfirmado r={resultado} prestamoId={id} /></>);

  const puedeConfirmar = imp > 0 && diferencia === 0 && digitalEspera === 0 && !entregadoInsuficiente && !excede && !ocupado && !!vista?.aplicaciones.length;

  return (
    <>
      <PageHeader back={{ to: `/prestamos/${id}`, label: codigoPrestamo(prestamo.numero) }} title={`Registrar cobro · ${codigoPrestamo(prestamo.numero)}`}
        description={<>{prestamo.clienteNombre} · {prestamo.clienteTipoDocumento} {prestamo.clienteNumeroDocumento} · {prestamo.agenciaNombre}</>} />
      <AvisoSimulacion className="mb-5" />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_23rem] xl:items-start">
        <div className="min-w-0 space-y-5">
          <Card>
            <CardHeader title="1 · Qué se paga" description={vista ? `Deuda total a hoy: ${money(vista.deudaTotal)} (cuotas + mora devengada hasta ayer).` : 'Calculando la deuda…'} />
            <CardBody className="space-y-4">
              {primera && (
                <div className="flex flex-wrap gap-2" role="group" aria-label="Atajos de importe">
                  <Button size="sm" onClick={() => { setHastaCuota(primera.numero); setImporte(primera.totalPendiente); setEfectivoAplicado(NaN); }}>Cuota {primera.numero} completa · {money(primera.totalPendiente)}</Button>
                  <Button size="sm" onClick={() => { setHastaCuota(undefined); setImporte(vista?.deudaTotal ?? NaN); }}>Toda la deuda · {money(vista?.deudaTotal ?? 0)}</Button>
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Importe a pagar (a la deuda)" hint="Abono parcial o total. Se aplica a la cuota más antigua con deuda: primero la mora, luego la cuota."
                  error={excede ? `Supera la deuda hasta la cuota ${vista?.hastaCuota}: ${money(vista?.deudaHastaCuota ?? 0)}.` : undefined}>
                  <NumericInput value={importe} onValueChange={setImporte} decimals={2} maxIntegerDigits={6} prefix="S/" placeholder="0.00" />
                </Field>
                <Field label="Pagar hasta la cuota" hint="Déjalo en automático para cubrir las cuotas que alcance el importe.">
                  <Select value={hastaCuota ? String(hastaCuota) : ''} onChange={(e) => setHastaCuota(e.target.value ? Number(e.target.value) : undefined)} placeholder="Automático">
                    {cuotasConDeuda.map((c) => <option key={c.numero} value={c.numero}>Cuota {c.numero} · vence {fecha(c.vencimiento)}</option>)}
                  </Select>
                </Field>
              </div>
              {errorVista && <p role="alert" className="text-sm font-medium text-danger-ink">{errorVista}</p>}
              <div>
                <h3 className="mb-1 text-sm font-semibold text-ink">Cómo se aplicaría</h3>
                <TablaAplicacion filas={vista?.aplicaciones ?? []} />
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="2 · Con qué se paga" description="Combina efectivo, Yape y transferencia en el orden que quieras. Lo digital solo cuenta cuando está confirmado." />
            <CardBody className="space-y-5">
              <fieldset className="space-y-3">
                <legend className="flex items-center gap-2 text-sm font-semibold text-ink"><Banknote className="size-4" aria-hidden />Efectivo</legend>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Aplicado a la deuda" hint="Lo que amortiza el préstamo.">
                    <NumericInput value={efectivoAplicado} onValueChange={setEfectivoAplicado} decimals={2} maxIntegerDigits={6} prefix="S/" placeholder="0.00" />
                  </Field>
                  <Field label="Dinero recibido del cliente" hint="Puede ser mayor: la diferencia es el vuelto y no amortiza." error={entregadoInsuficiente ? 'Lo recibido no puede ser menor que lo aplicado.' : undefined}>
                    <NumericInput value={efectivoEntregado} onValueChange={setEfectivoEntregado} decimals={2} maxIntegerDigits={6} prefix="S/" placeholder="0.00" />
                  </Field>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" disabled={diferencia <= 0} onClick={() => { const v = r2(efAplicado + diferencia); setEfectivoAplicado(v); if (!(efEntregado >= v)) setEfectivoEntregado(v); }}>Completar con efectivo ({money(Math.max(diferencia, 0))})</Button>
                  <p className="text-sm text-ink-muted">Vuelto a entregar: <b className={cn('num', vuelto > 0 ? 'text-ink' : '')}>{money(vuelto)}</b></p>
                </div>
              </fieldset>

              <fieldset className="space-y-3 border-t border-line pt-4">
                <legend className="flex items-center gap-2 text-sm font-semibold text-ink"><QrCode className="size-4" aria-hidden />Yape y transferencia (simulados)</legend>
                {cobro.componentes.length > 0 && <ul className="space-y-2" aria-label="Componentes digitales">{cobro.componentes.map((c) => <TarjetaComponente key={c.id} c={c} ocupado={ocupado} onResolver={(r) => void accion(() => pagosApi.resolverComponente(cobro.id, c.id, r))} />)}</ul>}
                <div className="flex flex-wrap items-end gap-3">
                  <Segmented<'YAPE' | 'TRANSFERENCIA'> aria-label="Medio digital" size="sm" value={medioNuevo} onValueChange={setMedioNuevo}
                    options={[{ value: 'YAPE', label: 'Yape' }, { value: 'TRANSFERENCIA', label: 'Transferencia' }]} />
                  <div className="w-44"><Field label="Importe"><NumericInput value={importeNuevo} onValueChange={setImporteNuevo} decimals={2} maxIntegerDigits={6} prefix="S/" placeholder="0.00" /></Field></div>
                  <Button disabled={ocupado} onClick={agregar}><Plus className="size-4" aria-hidden />Agregar</Button>
                  {diferencia > 0 && <Button size="sm" variant="ghost" onClick={() => setImporteNuevo(diferencia)}>Usar lo que falta ({money(diferencia)})</Button>}
                </div>
                <p className="text-xs text-ink-muted">Simulación: no realiza un cobro real. Los QR y las referencias son ficticios y no apuntan a ninguna cuenta.</p>
              </fieldset>
            </CardBody>
          </Card>
        </div>

        <aside aria-label="Resumen del cobro" className="min-w-0 xl:sticky xl:top-24">
          <Card>
            <CardHeader title="Resumen" />
            <CardBody className="pt-0">
              <dl className="divide-y divide-line">
                <Linea k="Importe a pagar" v={money(imp)} fuerte />
                <Linea k="Digital confirmado" v={money(digitalConfirmado)} />
                {digitalEspera > 0 && <Linea k="Digital en espera" v={money(digitalEspera)} ayuda="No se aplica hasta confirmarse" tono="alerta" />}
                <Linea k="Efectivo aplicado" v={money(efAplicado)} />
                <Linea k="Total confirmado" v={money(confirmadoTotal)} fuerte />
                <Linea k="Diferencia pendiente" v={money(diferencia)} tono={diferencia === 0 && imp > 0 ? 'ok' : 'alerta'} ayuda={diferencia > 0 ? 'Falta cubrir con algún medio' : diferencia < 0 ? 'Los medios superan el importe' : undefined} />
                <Linea k="Efectivo recibido" v={money(efAplicado > 0 ? efEntregado : 0)} />
                <Linea k="Vuelto" v={money(vuelto)} />
                <Linea k="Saldo de la deuda después" v={money(saldoDespues)} fuerte />
              </dl>
              {errorAccion && <p role="alert" className="mt-3 rounded-control bg-danger-soft p-3 text-sm text-danger-ink">{errorAccion}</p>}
              <Button variant="primary" className="mt-4 w-full" disabled={!puedeConfirmar} loading={ocupado && enviando.current} onClick={() => void confirmar()}>Confirmar pago</Button>
              <p className="mt-2 text-xs text-ink-muted">
                {digitalEspera > 0 ? 'Resuelve las operaciones digitales en espera para continuar.' : diferencia !== 0 ? 'La suma de los medios debe ser igual al importe a pagar.' : 'Al confirmar se actualiza la deuda y se genera el comprobante (simulado).'}
              </p>
              {cobro.componentes.some((c) => c.estado === 'CONFIRMADO') && (
                <p className="mt-3 flex items-start gap-2 text-xs text-ink-muted"><RotateCcw className="mt-0.5 size-3.5 shrink-0" aria-hidden />Los componentes ya confirmados quedan guardados: si algo falla o recargas, retomas este cobro donde estaba.</p>
              )}
            </CardBody>
          </Card>
        </aside>
      </div>
    </>
  );
}
