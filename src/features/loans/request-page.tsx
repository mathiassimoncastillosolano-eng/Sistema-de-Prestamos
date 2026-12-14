import { zodResolver } from '@hookform/resolvers/zod';
import { AnimatePresence, motion } from 'motion/react';
import { CalendarClock, CalendarDays, Check, Download, FileText, Percent, Search, Send, TriangleAlert, UserRound } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { InfoFact, InfoPanel } from '@/components/data-display/info-fact';
import { PageHeader } from '@/components/layout/page-header';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { FormSection } from '@/components/ui/form-section';
import { Input, Textarea } from '@/components/ui/input';
import { NumericInput } from '@/components/ui/numeric-input';
import { DatePicker } from '@/components/ui/date-picker';
import { Modal } from '@/components/ui/modal';
import { Revela, useCascadaEntrada } from '@/components/ui/revela';
import { Skeleton } from '@/components/ui/skeleton';
import { Stepper } from '@/components/ui/stepper';
import { toast } from '@/components/ui/toast';
import { useUsuario } from '@/hooks/use-auth';
import { useCapacidad } from '@/hooks/use-capacidad';
import { fecha } from '@/lib/dates';
import { money } from '@/lib/format';
import { DUR, EASE } from '@/lib/motion';
import { cn, normalizar } from '@/lib/utils';
import { codigoPrestamo } from './loan-utils';
import { StatusBadge } from '@/components/data-display/status-badge';
import { listarClientes, puedeSolicitarPrestamo, type ClienteListado } from '@/services/clientes-api';
import { detalleLimite, prestamosApi, PrestamoApiError, type CondicionesApi } from '@/services/prestamos-api';
import { CapacidadCliente } from './capacidad-cliente';
import { ClienteCard } from './client-card';
import { ContractViewerModal } from './contract-viewer';
import { useContratoBorrador } from './use-contrato-borrador';
import { useDescargaContrato } from './use-contrato';
import { BotonPdfSimulacion, ResumenFinanciero, ScheduleReviewModal } from './schedule-review';
import { aFilas } from './loan-utils';
import { ScheduleTable } from './schedule-table';
import { SimulationSummary } from './simulation-summary';
import { useSimulacion } from './use-simulacion';

/* Las reglas (mínimo, límite, plazos, TEA) llegan del servidor en GET /api/prestamos/condiciones; el servidor las vuelve a validar. */
const MAX_CAPITAL_ENTRADA = 999999; // 6 cifras
const MAX_PLAZO_ENTRADA = 999;      // 3 cifras
const MAX_OBSERVACIONES = 250;

/** El máximo es la capacidad disponible del cliente elegido; mientras no se conoce, solo rige el límite general. */
const crearEsquema = (c: CondicionesApi | null, disponible: number | null) => z.object({
  clienteId: z.string().min(1, 'Selecciona un cliente.'),
  capital: z
    .number({ error: 'Ingresa un monto válido.' })
    .min(c?.capitalMinimo ?? 0.01, 'Ingresa un monto mayor a cero.')
    .max(disponible ?? c?.limiteEndeudamiento ?? MAX_CAPITAL_ENTRADA, mensajeMaximo(c, disponible))
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'El monto admite como máximo 2 decimales.'),
  fechaPrestamo: z
    .string()
    .min(1, 'Indica la fecha del préstamo.')
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha no es válida.')
    .refine((v) => !c || v >= c.fechaMinima, `La fecha no puede ser anterior al ${c ? fecha(c.fechaMinima) : ''}.`)
    .refine((v) => !c || v <= c.fechaMaxima, `La fecha no puede ser posterior al ${c ? fecha(c.fechaMaxima) : ''}.`),
  plazo: z
    .number({ error: 'Ingresa el plazo en meses.' })
    .int('El plazo debe ser un número entero de meses.')
    .min(c?.plazoMinimoMeses ?? 1, `El plazo mínimo es ${c?.plazoMinimoMeses ?? 1} mes${(c?.plazoMinimoMeses ?? 1) === 1 ? '' : 'es'}.`)
    .max(c?.plazoMaximoMeses ?? MAX_PLAZO_ENTRADA, `El plazo máximo es ${c?.plazoMaximoMeses ?? MAX_PLAZO_ENTRADA} meses.`),
  observaciones: z.string().max(MAX_OBSERVACIONES, `Máximo ${MAX_OBSERVACIONES} caracteres.`)
});
type SolicitudForm = z.infer<ReturnType<typeof crearEsquema>>;

function mensajeMaximo(c: CondicionesApi | null, disponible: number | null) {
  if (disponible === null) return `El monto no puede superar ${money(c?.limiteEndeudamiento ?? MAX_CAPITAL_ENTRADA)} (límite por cliente).`;
  if (c && disponible < c.capitalMinimo) return 'El cliente no tiene capacidad suficiente para un préstamo nuevo.';
  return `El monto supera la capacidad disponible del cliente (${money(disponible)}).`;
}

const PASOS = [
  { titulo: 'Cliente', descripcion: 'Quién solicita' },
  { titulo: 'Condiciones', descripcion: 'Monto y plazo' },
  { titulo: 'Confirmación', descripcion: 'Revisar y registrar' }
];

/** Dato de la cuadrícula de confirmación. */
function Dato({ k, v, fuerte }: { k: string; v: string; fuerte?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ink-muted">{k}</dt>
      <dd className={cn('num mt-0.5 truncate text-ink', fuerte ? 'text-lg font-semibold' : 'text-sm font-medium')} title={v}>{v}</dd>
    </div>
  );
}

export default function RequestPage() {
  const { clienteId: param } = useParams();
  const usuario = useUsuario();
  const navigate = useNavigate();

  const [paso, setPaso] = useState(1);
  const [q, setQ] = useState('');
  const [confirmar, setConfirmar] = useState(false);
  const [descartar, setDescartar] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [errorServidor, setErrorServidor] = useState<PrestamoApiError | null>(null);
  const [verCronograma, setVerCronograma] = useState(false);
  const enviando = useRef(false); // bloquea el doble envío aunque el estado aún no se haya repintado

  const [cond, setCond] = useState<CondicionesApi | null>(null);
  const [errorCond, setErrorCond] = useState<string | null>(null);
  const [intentoCond, setIntentoCond] = useState(0);

  const [clientes, setClientes] = useState<ClienteListado[]>([]);
  const [cargandoClientes, setCargandoClientes] = useState(true);
  const cascadaClientes = useCascadaEntrada(cargandoClientes);
  const [errorClientes, setErrorClientes] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const preseleccionado = useRef(false);

  // El esquema cambia con las condiciones y con la capacidad del cliente elegido: cada validación usa el último.
  const esquemaActual = useRef(crearEsquema(null, null));

  const form = useForm<SolicitudForm>({
    resolver: (v, ctx, opciones) => zodResolver(esquemaActual.current)(v, ctx, opciones),
    defaultValues: { clienteId: '', capital: 0, plazo: 0, fechaPrestamo: '', observaciones: '' },
    mode: 'all'
  });
  const { register, control, setValue, trigger, watch, formState: { errors, isDirty } } = form;
  const valores = watch();

  useEffect(() => {
    let vigente = true;
    setCargandoClientes(true);
    setErrorClientes(null);
    listarClientes()
      .then((l) => { if (vigente) setClientes(l); })
      .catch((e: unknown) => { if (vigente) setErrorClientes(e instanceof Error ? e.message : 'No se pudieron cargar los clientes.'); })
      .finally(() => { if (vigente) setCargandoClientes(false); });
    return () => { vigente = false; };
  }, [intento]);

  useEffect(() => {
    let vigente = true;
    setErrorCond(null);
    prestamosApi.condiciones()
      .then((c) => { if (vigente) { setCond(c); if (!form.getValues('fechaPrestamo')) setValue('fechaPrestamo', c.fechaActual); } })
      .catch((e: unknown) => { if (vigente) setErrorCond(e instanceof Error ? e.message : 'No se pudieron cargar las condiciones del préstamo.'); });
    return () => { vigente = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intentoCond]);

  /* /solicitud/:clienteId → preselecciona ese cliente y salta a las condiciones. */
  useEffect(() => {
    if (preseleccionado.current || !param || clientes.length === 0) return;
    const elegido = clientes.find((c) => c.id === param);
    if (elegido) {
      preseleccionado.current = true;
      setValue('clienteId', param, { shouldValidate: true });
      // Un cliente MOROSO o EXTRAJUDICIAL se queda en el paso 1, con el aviso de que no puede solicitar.
      if (puedeSolicitarPrestamo(elegido.estado)) setPaso(2);
    }
  }, [clientes, param, setValue]);

  const cliente = clientes.find((c) => c.id === valores.clienteId) ?? null;
  const clienteBloqueado = !!cliente && !puedeSolicitarPrestamo(cliente.estado);
  const { capacidad, cargando: cargandoCapacidad, error: errorCapacidad, recargar: recargarCapacidad } = useCapacidad(cliente?.id);
  const disponible = capacidad?.disponible ?? null;
  const sinCapacidad = !!cond && disponible !== null && disponible < cond.capitalMinimo;

  const maximo = disponible;

  const esquema = useMemo(() => crearEsquema(cond, disponible), [cond, disponible]);
  esquemaActual.current = esquema;

  // Al cambiar de cliente (o al llegar su capacidad) el monto ya escrito se vuelve a validar con el nuevo máximo.
  useEffect(() => {
    if (form.getFieldState('capital').isDirty) void trigger('capital');
  }, [esquema, form, trigger]);

  const lista = useMemo(() => {
    const nq = normalizar(q);
    return clientes
      .filter((c) => !nq || normalizar(`${c.nombre} ${c.numeroDocumento}`).includes(nq))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [clientes, q]);

  const capitalNum = Number.isFinite(valores.capital) ? valores.capital : 0;
  const plazoNum = Number.isFinite(valores.plazo) ? valores.plazo : 0;
  // Sin la capacidad del cliente actual no hay simulación ni registro: nunca se usa un valor viejo o inventado.
  const condicionesValidas = !!cond && !!capacidad && esquema.safeParse(valores).success;
  const { sim, estado: estadoSim, error: errorSim, recalcular } = useSimulacion(capitalNum, plazoNum, valores.fechaPrestamo, condicionesValidas);
  const simVigente = estadoSim === 'lista' && !!sim && sim.capital === capitalNum && sim.plazoMeses === plazoNum && sim.fechaDesembolso === valores.fechaPrestamo;
  const desembolso = valores.fechaPrestamo;
  const primerVencimiento = sim?.fechaPrimerVencimiento ?? '';
  const extras = { asesor: usuario.nombre, agencia: usuario.agencia?.nombre };
  const filasSim = useMemo(() => (sim ? aFilas(sim.cuotas) : []), [sim]);

  // Borrador del contrato: solo en la confirmación y solo con el cronograma vigente; se regenera si cambia algo revisado.
  const solicitudContrato = paso === 3 && simVigente && sim && valores.clienteId && !clienteBloqueado
    ? { clienteId: valores.clienteId, capital: capitalNum, plazoMeses: plazoNum, observaciones: valores.observaciones.trim() || undefined, fechaPrestamo: valores.fechaPrestamo, totalContractualEsperado: sim.totalContractual }
    : null;
  const borrador = useContratoBorrador(solicitudContrato);
  const borradorListo = !!borrador.contrato;
  // Si el día cambió, el servidor rechaza el borrador: se vuelve a calcular el cronograma vigente para revisarlo.
  useEffect(() => { if (borrador.error?.codigo === 'CONDICIONES_DESACTUALIZADAS') recalcular(); }, [borrador.error, recalcular]);
  const [verContrato, setVerContrato] = useState(false);
  const { generando: descargandoContrato, descargar: descargarContrato } = useDescargaContrato();

  const elegir = (id: string) => {
    setErrorServidor(null);
    setValue('clienteId', id, { shouldValidate: true, shouldDirty: true });
  };

  const siguiente = async () => {
    if (paso === 1) { if (!clienteBloqueado && await trigger('clienteId')) setPaso(2); return; }
    if (paso === 2) { if (await trigger(['capital', 'plazo', 'fechaPrestamo', 'observaciones'])) { setErrorServidor(null); setPaso(3); } }
  };

  const enviar = async () => {
    if (enviando.current) return; // evita envíos duplicados
    if (clienteBloqueado) { setConfirmar(false); setPaso(1); return; }
    if (!simVigente || !sim || !capacidad || !borradorListo || !esquema.safeParse(valores).success) { setConfirmar(false); if (!condicionesValidas) { setPaso(2); void trigger(); } return; }
    enviando.current = true;
    setGuardando(true);
    setErrorServidor(null);
    try {
      const p = await prestamosApi.registrar({
        clienteId: valores.clienteId,
        capital: valores.capital,
        plazoMeses: valores.plazo,
        observaciones: valores.observaciones.trim() || undefined,
        // La fecha elegida viaja tal cual: el servidor no la reemplaza por «hoy».
        fechaPrestamo: valores.fechaPrestamo,
        // Lo que el asesor revisó: si el servidor calcula otro total, rechaza y se vuelve a revisar.
        totalContractualEsperado: sim.totalContractual
      });
      toast.success(`Préstamo ${codigoPrestamo(p.numero)} registrado con su cronograma`);
      navigate(`/prestamos/${p.id}`); // el bloqueo se mantiene hasta salir de la página
    } catch (e) {
      enviando.current = false;
      setGuardando(false);
      setConfirmar(false);
      const err = e instanceof PrestamoApiError ? e : new PrestamoApiError('DESCONOCIDO', 'No se pudo registrar el préstamo. Inténtalo nuevamente.');
      setErrorServidor(err);
      if (err.codigo === 'CONDICIONES_DESACTUALIZADAS') recalcular(); // vuelve a mostrar el cronograma vigente para revisarlo
      if (err.codigo === 'LIMITE_EXCEDIDO') recargarCapacidad(); // la deuda cambió: se muestra la capacidad actual
    }
  };

  const cancelar = () => (isDirty || paso > 1 ? setDescartar(true) : navigate('/prestamos'));
  const limite = detalleLimite(errorServidor);

  /** Acciones del flujo. En la confirmación quedan fijas al borde inferior para no perderlas con un cronograma largo. */
  const acciones = (
    <div className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between', paso === 3 ? 'sticky bottom-3 z-10 mt-4 rounded-card border border-line bg-surface/95 px-4 py-3 shadow-pop backdrop-blur' : 'mt-6 border-t border-line pt-5')}>
      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        <Button variant="ghost" onClick={cancelar}>Cancelar</Button>
        {paso === 3 && simVigente && sim && <BotonPdfSimulacion sim={sim} cliente={cliente} extras={extras} />}
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        {paso > 1 && <Button onClick={() => setPaso(paso - 1)}>Atrás</Button>}
        {paso < 3
          ? <Button variant="primary" onClick={siguiente} disabled={(paso === 1 && (!valores.clienteId || clienteBloqueado)) || (paso === 2 && (!simVigente || clienteBloqueado))}>Continuar</Button>
          : <Button variant="primary" onClick={() => setConfirmar(true)} disabled={!simVigente || !borradorListo || !valores.clienteId || clienteBloqueado || guardando}><Send className="size-4" />Registrar préstamo</Button>}
      </div>
    </div>
  );

  return (
    <>
      <Revela i={0}><PageHeader title="Registrar préstamo" description="Elige al cliente, define el monto y el plazo, y registra el préstamo con su cronograma. El sistema valida el límite de endeudamiento por cliente. La fecha del préstamo la eliges tú: puede ser pasada, de hoy o futura." /></Revela>
      <Revela i={1} className="mb-6"><Stepper pasos={PASOS} actual={paso} onIr={(n) => { if (n < paso) setPaso(n); }} /></Revela>

      <Revela i={2} className={cn('grid gap-5', paso === 2 && 'xl:grid-cols-[minmax(0,1fr)_21.5rem] xl:items-start')}>
      <div className="min-w-0">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={paso} initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} transition={{ duration: DUR.base, ease: EASE }}>
            <Card className={paso === 3 ? 'border-0 bg-transparent shadow-none' : undefined}>
              <CardBody className={paso === 3 ? 'p-0' : undefined}>
                {paso === 1 && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-lg font-semibold text-ink">Selecciona al cliente</h2>
                        <p className="mt-0.5 text-sm text-ink-muted">Elige un cliente ya registrado para continuar con las condiciones del préstamo.</p>
                      </div>
                      <Button asChild size="sm"><Link to="/clientes">Ir a clientes</Link></Button>
                    </div>
                    <div className="mt-4">
                      <Input type="search" aria-label="Buscar cliente" placeholder="Buscar por nombre, DNI o RUC" prefix={<Search className="size-4" />} value={q} onChange={(e) => setQ(e.target.value)} />
                    </div>

                    {cargandoClientes && (
                      <div role="status" aria-label="Cargando clientes" className="mt-3 space-y-1.5">
                        <span className="sr-only">Cargando clientes…</span>
                        {Array.from({ length: 5 }, (_, k) => (
                          <Revela key={k} i={k * 0.6} aria-hidden className="flex items-center gap-3 rounded-control border border-line p-3">
                            <Skeleton className="size-9 shrink-0 rounded-full" />
                            <div className="min-w-0 flex-1 space-y-2"><Skeleton className={k % 2 ? 'h-4 w-1/3' : 'h-4 w-2/5'} /><Skeleton className="h-3 w-1/4" /></div>
                          </Revela>
                        ))}
                      </div>
                    )}
                    {!cargandoClientes && errorClientes && (
                      <EmptyState icon={TriangleAlert} title="No se pudieron cargar los clientes" description={errorClientes} className="py-8"
                        action={<Button variant="primary" onClick={() => setIntento((n) => n + 1)}>Reintentar</Button>} />
                    )}
                    {!cargandoClientes && !errorClientes && (
                      <div role="group" aria-label="Clientes" className="mt-3 max-h-[min(34rem,60vh)] space-y-1.5 overflow-y-auto pr-1">
                        {lista.length === 0 && <EmptyState icon={Search} title="Sin coincidencias" description="Busca por nombre o documento, o registra primero al cliente en la sección Clientes." className="py-8" />}
                        {lista.map((c, i) => {
                          const sel = valores.clienteId === c.id;
                          return (
                            <button key={c.id} type="button" aria-pressed={sel} onClick={() => elegir(c.id)} style={cascadaClientes.retraso(i)}
                              className={cn('flex w-full items-center gap-3 rounded-control border p-3 text-left transition-colors', cascadaClientes.clase, sel ? 'border-teal bg-teal-soft' : 'border-line hover:bg-surface-2')}>
                              <Avatar nombre={c.nombre} tipo={c.tipoDocumento} />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium text-ink">{c.nombre}</span>
                                <span className="num block truncate text-xs text-ink-muted">{c.tipoDocumento} {c.numeroDocumento}</span>
                              </span>
                              {c.telefono && <span className="num hidden shrink-0 text-sm text-ink-muted sm:block">{c.telefono}</span>}
                              {!puedeSolicitarPrestamo(c.estado) && <StatusBadge estado={c.estado} className="shrink-0" />}
                              {sel && <Check className="size-5 shrink-0 text-teal-ink" aria-hidden />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {errors.clienteId && <p role="alert" className="mt-3 text-sm font-medium text-danger-ink">{errors.clienteId.message}</p>}
                    {cliente && clienteBloqueado && (
                      <p role="alert" className="mt-4 rounded-control bg-danger-soft p-3 text-sm text-danger-ink">
                        <b className="font-semibold">{cliente.nombre}</b> está en estado <b className="font-semibold">{cliente.estado}</b>: tiene cuotas vencidas sin pagar y no puede solicitar nuevos préstamos.
                      </p>
                    )}
                    {cliente && !clienteBloqueado && (
                      <p className="mt-4 rounded-control bg-success-soft p-3 text-sm text-success-ink">
                        Cliente seleccionado: <b className="font-semibold">{cliente.nombre}</b>. {capacidad ? <>Capacidad disponible: <b className="num font-semibold">{money(capacidad.disponible)}</b></> : 'Su capacidad de endeudamiento se consulta en el siguiente paso'}, considerando sus préstamos en toda la empresa.
                      </p>
                    )}
                  </>
                )}

                {paso === 2 && (
                  <>
                    <h2 className="text-lg font-semibold text-ink">Condiciones del préstamo</h2>
                    <p className="mt-0.5 text-sm text-ink-muted">Define el importe y el plazo. El cronograma se calcula en el servidor con las condiciones vigentes.</p>
                    {!cond && !errorCond && <p role="status" className="py-8 text-center text-sm text-ink-muted">Cargando condiciones…</p>}
                    {!cond && errorCond && (
                      <EmptyState icon={TriangleAlert} title="No se pudieron cargar las condiciones" description={errorCond} className="py-8"
                        action={<Button variant="primary" onClick={() => setIntentoCond((n) => n + 1)}>Reintentar</Button>} />
                    )}
                    {cliente && (
                      <div className="mt-4 grid gap-3 lg:grid-cols-2">
                        <ClienteCard cliente={cliente} />
                        <CapacidadCliente capacidad={capacidad} cargando={cargandoCapacidad} error={errorCapacidad} onReintentar={recargarCapacidad} />
                      </div>
                    )}
                    {sinCapacidad && (
                      <p role="alert" className="mt-3 rounded-control bg-danger-soft p-3 text-sm text-danger-ink">
                        El cliente no tiene capacidad suficiente para un préstamo nuevo: dispone de {money(disponible ?? 0)}.
                      </p>
                    )}
                    {cond && (
                    <div className="mt-5 space-y-5">
                      <FormSection title="Importe y plazo">
                        <Controller name="capital" control={control} render={({ field }) => (
                          <Field label="Monto solicitado" error={errors.capital?.message} hint={maximo === null ? 'Consultando el máximo disponible…' : `Máximo disponible: ${money(maximo)}`}>
                            <NumericInput name={field.name} ref={field.ref} value={field.value} onValueChange={(v) => field.onChange(typeof v === 'number' && v > MAX_CAPITAL_ENTRADA ? MAX_CAPITAL_ENTRADA : v)} onBlur={field.onBlur} decimals={2} maxIntegerDigits={6} prefix="S/" placeholder="0.00" />
                          </Field>
                        )} />
                        <Controller name="plazo" control={control} render={({ field }) => (
                          <Field label={`Plazo (${cond.plazoMinimoMeses}–${cond.plazoMaximoMeses} meses)`} error={errors.plazo?.message} hint="Cuotas iguales cada 30 días">
                            <NumericInput name={field.name} ref={field.ref} value={field.value} onValueChange={(v) => field.onChange(typeof v === 'number' && v > MAX_PLAZO_ENTRADA ? MAX_PLAZO_ENTRADA : v)} onBlur={field.onBlur} maxIntegerDigits={3} suffix="meses" placeholder="0" />
                          </Field>
                        )} />
                      </FormSection>
                      <FormSection title="Fechas">
                        <Controller name="fechaPrestamo" control={control} render={({ field }) => (
                          <Field label="Fecha del préstamo" error={errors.fechaPrestamo?.message}
                            hint="Obligatoria. Puede ser pasada, de hoy o futura; es la que usan el cronograma, el contrato y todos los documentos.">
                            <DatePicker id={field.name} value={field.value} onChange={(v) => field.onChange(v)} min={cond.fechaMinima} max={cond.fechaMaxima}
                              hoy={cond.fechaActual} invalido={!!errors.fechaPrestamo} placeholder="Elegir fecha del préstamo" />
                          </Field>
                        )} />
                        <div className="sm:col-span-2">
                          <InfoPanel aria-label="Fechas del préstamo">
                            <InfoFact icon={CalendarDays} label="Fecha del préstamo" value={valores.fechaPrestamo ? fecha(valores.fechaPrestamo) : '—'} helper={valores.fechaPrestamo > cond.fechaActual ? 'Fecha futura · aún no genera mora' : valores.fechaPrestamo < cond.fechaActual ? 'Fecha pasada · se evalúa con la fecha de hoy (Lima)' : 'Hoy · Lima, Perú'} />
                            <InfoFact icon={CalendarClock} label="Primera cuota" value={primerVencimiento ? fecha(primerVencimiento) : '—'} helper="Fecha del préstamo + 29 días (la fecha cuenta como día 1)" />
                          </InfoPanel>
                          {valores.fechaPrestamo && valores.fechaPrestamo < cond.fechaActual && (
                            <p role="note" className="mt-2 rounded-control bg-warning-soft p-3 text-sm text-warning-ink">
                              Con esta fecha pasada, las cuotas que ya vencieron aparecerán como atrasadas y generarán mora desde el día siguiente al vencimiento.
                            </p>
                          )}
                        </div>
                      </FormSection>
                      <FormSection title="Condiciones y responsable">
                        <div className="sm:col-span-2">
                          <InfoPanel aria-label="Condiciones y responsable">
                            <InfoFact icon={Percent} label="Tasa efectiva anual" value={`${(cond.tea * 100).toFixed(0)} %`} helper="Fijada por política de crédito" />
                            <InfoFact icon={UserRound} label="Asesor responsable" value={usuario.nombre} helper="Usuario en sesión" />
                          </InfoPanel>
                        </div>
                      </FormSection>
                      <Field label="Observaciones" optional error={errors.observaciones?.message}>
                        <Textarea rows={3} maxLength={MAX_OBSERVACIONES} className="min-h-[5.5rem] max-h-56" placeholder="Información adicional" {...register('observaciones')} />
                      </Field>
                      <p className="mt-1 text-right text-xs text-ink-muted">{valores.observaciones.length}/{MAX_OBSERVACIONES}</p>
                    </div>
                    )}
                  </>
                )}

                {paso === 3 && (
                  <>
                    <div>
                      <h2 className="text-lg font-semibold text-ink">Revisión y confirmación</h2>
                      <p className="mt-0.5 text-sm text-ink-muted">Verifica los datos antes de registrar el préstamo.</p>
                    </div>

                    {errorServidor && (
                      <div role="alert" className="mt-4 rounded-control bg-danger-soft p-3 text-sm text-danger-ink">
                        <p className="font-medium">{errorServidor.codigo === 'LIMITE_EXCEDIDO' ? 'Se supera el límite de endeudamiento' : errorServidor.codigo === 'FECHA_PRESTAMO_INVALIDA' ? 'La fecha del préstamo no es válida' : errorServidor.codigo === 'CONDICIONES_DESACTUALIZADAS' ? 'Las condiciones cambiaron' : errorServidor.codigo === 'CLIENTE_NO_APTO' ? 'El cliente no puede solicitar nuevos préstamos' : 'No se pudo registrar el préstamo'}</p>
                        {limite ? (
                          <dl className="num mt-2 grid max-w-xs grid-cols-[1fr_auto] gap-x-4 gap-y-1">
                            <dt>Acumulado actual</dt><dd className="text-right font-semibold">{money(limite.acumulado)}</dd>
                            <dt>Límite</dt><dd className="text-right font-semibold">{money(limite.limite)}</dd>
                            <dt>Excedente</dt><dd className="text-right font-semibold">{money(limite.excedente)}</dd>
                            {limite.disponible !== undefined && <><dt>Capacidad disponible</dt><dd className="text-right font-semibold">{money(limite.disponible)}</dd></>}
                          </dl>
                        ) : (
                          <p className="mt-1">{errorServidor.message}</p>
                        )}
                        <p className="mt-2 text-[0.8125rem]">
                          {limite ? 'Reduce el monto en el paso anterior para continuar.' : errorServidor.codigo === 'CONDICIONES_DESACTUALIZADAS' ? 'Revisa el cronograma actualizado y confirma de nuevo.' : 'Revisa los datos o inténtalo nuevamente.'}
                        </p>
                      </div>
                    )}

                    <div className="mt-4 space-y-4">
                      {/* 1 · Cliente */}
                      {cliente && <ClienteCard cliente={cliente} variante="destacada" />}

                      {/* 2 · Condiciones del préstamo */}
                      <Card aria-label="Condiciones del préstamo">
                        <CardHeader title="Condiciones del préstamo" as="h3" />
                        <CardBody>
                          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                            <Dato k="Capital solicitado" v={money(capitalNum)} fuerte />
                            <Dato k="Plazo" v={`${plazoNum} meses`} fuerte />
                            <Dato k="Tasa aplicada" v={cond ? `TEA ${(cond.tea * 100).toFixed(0)} %` : '—'} fuerte />
                          </dl>
                          <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 border-t border-line pt-4 sm:grid-cols-2 lg:grid-cols-3">
                            <Dato k="Moneda" v={cond?.moneda === 'PEN' ? 'Soles (PEN)' : (cond?.moneda ?? '—')} />
                            <Dato k="Frecuencia de cuotas" v="Cada 30 días" />
                            <Dato k="Asesor responsable" v={usuario.nombre} />
                            <Dato k="Fecha del préstamo" v={desembolso ? fecha(desembolso) : '—'} />
                            <Dato k="Primera fecha de vencimiento" v={primerVencimiento ? fecha(primerVencimiento) : '—'} />
                            {valores.observaciones.trim() && <Dato k="Observaciones" v={valores.observaciones.trim()} />}
                          </dl>
                        </CardBody>
                      </Card>

                      {/* Contrato (borrador) */}
                      {simVigente && sim && (
                        <Card aria-label="Contrato del préstamo">
                          <CardHeader title="Contrato del préstamo" as="h3" description="Borrador para revisar antes de registrar. Se actualiza solo si cambian las condiciones; el préstamo no se registra hasta que confirmes." />
                          <CardBody>
                            {borrador.cargando && <p role="status" className="text-sm text-ink-muted">Preparando el borrador del contrato…</p>}
                            {borrador.error && (
                              <div role="alert" className="rounded-control bg-danger-soft p-3 text-sm text-danger-ink">
                                <p>{borrador.error.message}</p>
                                <button type="button" onClick={borrador.reintentar} className="mt-1 font-medium underline">Reintentar</button>
                              </div>
                            )}
                            {borrador.contrato && (
                              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                <Button onClick={() => setVerContrato(true)}><FileText className="size-4" aria-hidden />Ver contrato</Button>
                                <Button onClick={() => void descargarContrato(borrador.contrato!)} loading={descargandoContrato}><Download className="size-4" aria-hidden />Descargar borrador PDF</Button>
                                <p className="text-xs text-ink-muted sm:ml-2">Estado: BORRADOR · sin valor contractual hasta registrar el préstamo.</p>
                              </div>
                            )}
                          </CardBody>
                        </Card>
                      )}

                      {/* 3 · Resumen financiero */}
                      {simVigente && sim && <ResumenFinanciero sim={sim} />}

                      {/* 4 · Detalle de cuotas */}
                      <Card aria-label="Detalle de cuotas" className="overflow-hidden">
                        <CardHeader title="Detalle de cuotas" as="h3" description="Cronograma de amortización. El PDF incluye todas las cuotas, no solo la página visible."
                          action={sim ? <Badge tone="neutral" className="num">{sim.plazoMeses} cuotas</Badge> : undefined} className="pb-3" />
                        {simVigente && sim && (
                          <ScheduleTable filas={filasSim} totales={{ capital: sim.capital, intereses: sim.totalIntereses, total: sim.totalContractual }} etiqueta="Cronograma de cuotas a registrar" />
                        )}
                        {estadoSim === 'cargando' && <p role="status" className="px-5 pb-5 text-center text-sm text-ink-muted">Calculando cronograma…</p>}
                        {estadoSim === 'error' && (
                          <div role="alert" className="mx-5 mb-5 rounded-control bg-danger-soft p-3 text-sm text-danger-ink">
                            <p>{errorSim?.message ?? 'No se pudo calcular el cronograma.'}</p>
                            <button type="button" onClick={recalcular} className="mt-1 font-medium underline">Reintentar</button>
                          </div>
                        )}
                      </Card>
                    </div>
                  </>
                )}

                {/* 5 · Acciones */}
                {acciones}
              </CardBody>
            </Card>
          </motion.div>
        
        </AnimatePresence>
      </div>
      {paso === 2 && cond && (
          <motion.div key="resumen" className="min-w-0 xl:sticky xl:top-24" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: DUR.base, ease: EASE }}>
            <SimulationSummary
              sim={simVigente ? sim : null}
              estado={estadoSim}
              tea={cond.tea}
              errorMensaje={errorSim?.message}
              ayuda="Ingresa un monto y un plazo válidos para ver la estimación y el cronograma."
              onVerCronograma={() => setVerCronograma(true)}
              onReintentar={recalcular}
            />
          </motion.div>
        )}
        </Revela>

      <ContractViewerModal contrato={verContrato && paso === 3 ? borrador.contrato : null} onClose={() => setVerContrato(false)} />

      <ScheduleReviewModal open={verCronograma} onOpenChange={setVerCronograma} sim={simVigente ? sim : null} cliente={cliente} extras={extras} />

      <Modal open={confirmar} onOpenChange={(o) => { if (!guardando) setConfirmar(o); }} size="sm" title="Registrar préstamo"
        description={`Vas a registrar un préstamo de ${money(capitalNum)} a ${plazoNum} meses para ${cliente?.nombre ?? ''}. Se guardará junto con su cronograma de cuotas.`}
        footer={<><Button variant="secondary" onClick={() => setConfirmar(false)} disabled={guardando}>Cancelar</Button><Button variant="primary" loading={guardando} onClick={enviar}>Registrar</Button></>} />

      <Modal open={descartar} onOpenChange={setDescartar} size="sm" title="¿Descartar el registro?" description="Se perderán los datos ingresados. No se ha registrado ningún préstamo."
        footer={<><Button variant="secondary" onClick={() => setDescartar(false)}>Seguir editando</Button><Button variant="danger" onClick={() => navigate('/prestamos')}>Descartar</Button></>} />
    </>
  );
}