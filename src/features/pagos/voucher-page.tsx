import { ArrowRight, BadgeCheck, Check, ChevronLeft, CloudUpload, FileText, Loader2, PencilLine, ScanLine, SearchX, ShieldCheck, Sparkles, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AnimatedNumber } from '@/components/data-display/animated-number';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NumericInput } from '@/components/ui/numeric-input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { AvisoExtrajudicial, clienteEsExtrajudicial } from '@/features/loans/extrajudicial';
import { codigoPrestamo } from '@/features/loans/loan-utils';
import { fecha } from '@/lib/dates';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { pagosApi, nuevaClave, type LecturaVoucher, type PagoRegistradoApi, type VistaPreviaApi, type VoucherApi } from '@/services/pagos-api';
import { PrestamoApiError, prestamosApi, type PrestamoDetalleApi } from '@/services/prestamos-api';
import { AvisoSimulacion, PagoConfirmado, TablaAplicacion } from './piezas';

/*
 * PAGO CON VOUCHER · SIMULADO. No hay IA, OCR ni conexión bancaria: el servidor propone datos de demostración a partir
 * de la huella del archivo y la «verificación» es una puesta en escena del navegador (ver docs/CAMBIOS_BACKEND_PENDIENTES.md).
 * Para ensayar el caso negativo basta un archivo cuyo nombre contenga «falso», «rechazado», «anulado» o «invalido».
 */
const MAX_BYTES = 5 * 1024 * 1024;
const TIPOS = ['image/png', 'image/jpeg', 'application/pdf'];
const NO_ENCONTRADA = /falso|rechaz|anulad|inv[aá]lid/i;
const PAUSA_MS = 650;
const FASES = ['Recibiendo el comprobante', 'Leyendo el documento con IA', 'Extrayendo monto, fecha y operación', 'Verificando la transacción'];
const PASOS = ['Subir voucher', 'Lectura IA', 'Verificación', 'Aplicar pago'];
type Etapa = 'subir' | 'analizando' | 'verificado' | 'rechazado' | 'resumen';
const PASO_DE: Record<Etapa, number> = { subir: 0, analizando: 1, verificado: 2, rechazado: 2, resumen: 3 };

function leerExtraccion(v: VoucherApi): LecturaVoucher {
  try { return JSON.parse(v.extraccion ?? '{}') as LecturaVoucher; } catch { return { titularOrigen: null, destinatario: null, fechaHoraOperacion: null, monto: null, moneda: null, numeroOperacion: null, medioPago: null }; }
}

/** Caso habitual: el cliente pagó el día anterior (feriado) y hoy presenta el voucher. */
function operacionSimulada(p: PrestamoDetalleApi, semilla: string) {
  const d = new Date(`${p.fechaCorte}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  const ayer = d.toISOString().slice(0, 10);
  const dia = ayer < p.fechaDesembolso ? p.fechaCorte : ayer;
  const h = [...semilla].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 100000, 7);
  return `${dia}T${String(9 + (h % 11)).padStart(2, '0')}:${String(h % 60).padStart(2, '0')}`;
}

function Progreso({ actual }: { actual: number }) {
  return (
    <ol aria-label="Pasos del pago con voucher" className="mb-6 flex items-center gap-2">
      {PASOS.map((p, i) => (
        <li key={p} aria-current={i === actual ? 'step' : undefined} className={cn('flex items-center gap-2', i < PASOS.length - 1 && 'flex-1')}>
          <span className={cn('grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold transition-all duration-300',
            i < actual ? 'bg-teal text-on-teal' : i === actual ? 'bg-brand text-brand-ink ring-4 ring-teal/25' : 'bg-surface-2 text-ink-muted')}>
            {i < actual ? <Check className="size-4" strokeWidth={3} aria-hidden /> : i + 1}
          </span>
          <span className={cn('whitespace-nowrap text-sm', i === actual ? 'font-semibold text-ink' : 'hidden text-ink-muted md:block')}>{p}</span>
          {i < PASOS.length - 1 && <span aria-hidden className="h-0.5 min-w-3 flex-1 overflow-hidden rounded bg-line"><span className={cn('block h-full bg-teal transition-[width] duration-500', i < actual ? 'w-full' : 'w-0')} /></span>}
        </li>
      ))}
    </ol>
  );
}

/** Miniatura del archivo; durante el análisis lo recorre un haz de lectura. */
function Documento({ url, pdf, nombre, escaneando }: { url: string | null; pdf: boolean; nombre: string; escaneando?: boolean }) {
  return (
    <figure className="relative overflow-hidden rounded-panel border border-line bg-[#0b1830]">
      <div className="grid h-80 place-items-center p-4">
        {url && !pdf
          ? <img src={url} alt={`Voucher adjunto ${nombre}`} className="max-h-72 max-w-full rounded-lg object-contain" />
          : <FileText className="size-20 text-white/40" aria-hidden />}
      </div>
      {escaneando && <span aria-hidden className="voucher-haz" />}
      {['left-3 top-3 border-l-2 border-t-2', 'right-3 top-3 border-r-2 border-t-2', 'bottom-12 left-3 border-b-2 border-l-2', 'bottom-12 right-3 border-b-2 border-r-2'].map((c) => (
        <span key={c} aria-hidden className={cn('absolute size-6 border-[#2fe0c8]', c)} />
      ))}
      <figcaption className="truncate border-t border-white/10 px-4 py-2 text-xs text-[#b9c9dc]">{nombre}</figcaption>
    </figure>
  );
}

function Dato({ k, v, ancho }: { k: string; v: ReactNode; ancho?: boolean }) {
  return (
    <div className={cn('rounded-card border border-line bg-surface-2/50 px-3.5 py-2.5', ancho && 'sm:col-span-2')}>
      <dt className="text-xs text-ink-muted">{k}</dt>
      <dd className="num mt-0.5 break-words text-sm font-semibold text-ink">{v || '—'}</dd>
    </div>
  );
}

export default function VoucherPage() {
  const { id = '' } = useParams();
  return <FlujoVoucher key={id} id={id} />;
}

function FlujoVoucher({ id }: { id: string }) {
  const [prestamo, setPrestamo] = useState<PrestamoDetalleApi | null>(null);
  const [judicial, setJudicial] = useState(false);
  const [error, setError] = useState<PrestamoApiError | null>(null);
  const [etapa, setEtapa] = useState<Etapa>('subir');
  const [fase, setFase] = useState(0);
  const [archivo, setArchivo] = useState<{ nombre: string; pdf: boolean; url: string | null } | null>(null);
  const [voucher, setVoucher] = useState<VoucherApi | null>(null);
  const [editando, setEditando] = useState(false);
  const [errorArchivo, setErrorArchivo] = useState<string | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);
  const clave = useRef(nuevaClave());
  const enviando = useRef(false);
  const [guardando, setGuardando] = useState(false);
  const [errorServidor, setErrorServidor] = useState<string | null>(null);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [resultado, setResultado] = useState<PagoRegistradoApi | null>(null);
  const [vista, setVista] = useState<VistaPreviaApi | null>(null);
  const [intento, setIntento] = useState(0);

  // Datos revisables (la lectura simulada solo los propone; el asesor los corrige).
  const [titular, setTitular] = useState('');
  const [destinatario, setDestinatario] = useState('');
  const [fechaHora, setFechaHora] = useState('');
  const [fechaEfectiva, setFechaEfectiva] = useState('');
  const [monto, setMonto] = useState<number>(NaN);
  const [operacion, setOperacion] = useState('');
  const [medio, setMedio] = useState<'YAPE' | 'TRANSFERENCIA'>('YAPE');

  useEffect(() => {
    let vigente = true;
    setError(null);
    prestamosApi.consultar(id)
      .then(async (p) => {
        const j = await clienteEsExtrajudicial(p);
        if (vigente) { setJudicial(j); setPrestamo(p); }
      })
      .catch((e: unknown) => { if (vigente) setError(e instanceof PrestamoApiError ? e : new PrestamoApiError('DESCONOCIDO', 'No se pudo cargar el préstamo.')); });
    return () => { vigente = false; };
  }, [id, intento]);

  useEffect(() => () => { if (archivo?.url) URL.revokeObjectURL?.(archivo.url); }, [archivo]);

  const montoOk = Number.isFinite(monto) && monto > 0;
  useEffect(() => {
    if (!voucher || !fechaEfectiva) return;
    let vigente = true;
    setVista(null);
    const t = setTimeout(() => {
      pagosApi.vistaPrevia(id, { fecha: fechaEfectiva, importe: montoOk ? monto : undefined })
        .then((v) => { if (vigente) setVista(v); }).catch(() => { if (vigente) setVista(null); });
    }, 250);
    return () => { vigente = false; clearTimeout(t); };
  }, [id, voucher, fechaEfectiva, monto, montoOk]);

  const reiniciar = () => {
    if (voucher) void pagosApi.descartarVoucher(voucher.id).catch(() => undefined);
    setVoucher(null); setArchivo(null); setErrores({}); setErrorServidor(null); setErrorArchivo(null); setEditando(false); setEtapa('subir');
  };

  const subir = async (f: File | undefined) => {
    if (!f || !prestamo) return;
    setErrorArchivo(null);
    if (!TIPOS.includes(f.type)) { setErrorArchivo('Formato no admitido: adjunta una imagen PNG o JPG, o un PDF.'); return; }
    if (f.size > MAX_BYTES) { setErrorArchivo('El archivo supera el máximo de 5 MB.'); return; }
    setArchivo({ nombre: f.name, pdf: f.type === 'application/pdf', url: URL.createObjectURL?.(f) ?? null });
    setFase(0);
    setEtapa('analizando');
    const pausa = () => new Promise((r) => setTimeout(r, PAUSA_MS));
    try {
      const v = await pagosApi.subirVoucher(prestamo.id, f);
      // Lectura SIMULADA: las fases se muestran una a una; no registran ningún pago.
      for (let i = 1; i <= FASES.length; i++) { await pausa(); setFase(i); }
      if (NO_ENCONTRADA.test(f.name)) {
        void pagosApi.descartarVoucher(v.id).catch(() => undefined);
        setEtapa('rechazado');
        return;
      }
      const l = leerExtraccion(v);
      const operado = l.fechaHoraOperacion ?? operacionSimulada(prestamo, l.numeroOperacion ?? f.name);
      setTitular(l.titularOrigen ?? ''); setDestinatario(l.destinatario ?? ''); setFechaHora(operado);
      setMonto(l.monto ?? NaN); setOperacion(l.numeroOperacion ?? ''); setMedio(l.medioPago === 'TRANSFERENCIA' ? 'TRANSFERENCIA' : 'YAPE');
      setFechaEfectiva(operado.slice(0, 10));
      setVoucher(v);
      setEtapa('verificado');
    } catch (e) {
      setArchivo(null);
      setEtapa('subir');
      // El cliente pasó a extrajudicial con la pantalla abierta: se muestra el aviso formal, no un error genérico.
      if (e instanceof PrestamoApiError && e.codigo === 'CLIENTE_EXTRAJUDICIAL') { setJudicial(true); return; }
      setErrorArchivo(e instanceof PrestamoApiError ? (e.status >= 500 ? 'El servidor no pudo guardar el archivo. Si el problema continúa, avisa a soporte: puede faltar aplicar la migración de pagos o actualizar el servidor.' : e.message) : 'No se pudo subir el archivo. Inténtalo de nuevo.');
    }
  };

  const soltar = (e: DragEvent) => { e.preventDefault(); setArrastrando(false); void subir(e.dataTransfer.files[0]); };

  const validar = () => {
    const faltan: Record<string, string> = {};
    if (!titular.trim()) faltan.titularOrigen = 'Falta el titular de origen.';
    if (!destinatario.trim()) faltan.destinatario = 'Falta el destinatario o la cuenta de la agencia.';
    if (!fechaHora) faltan.fechaHoraOperacion = 'Indica la fecha y hora de la operación.';
    if (!fechaEfectiva) faltan.fechaEfectiva = 'Indica la fecha efectiva del pago.';
    if (!montoOk) faltan.monto = 'Indica el monto del voucher.';
    if (!operacion.trim()) faltan.numeroOperacion = 'Falta el número de operación.';
    setErrores(faltan);
    setErrorServidor(Object.keys(faltan).length ? 'Completa los datos marcados antes de continuar.' : null);
    return Object.keys(faltan).length === 0;
  };

  const continuar = () => { if (validar()) setEtapa('resumen'); else setEditando(true); };

  const confirmar = async () => {
    if (!voucher || enviando.current || !validar()) return;
    enviando.current = true;
    setGuardando(true);
    try {
      const r = await pagosApi.confirmarVoucher(voucher.id, {
        titularOrigen: titular.trim(), destinatario: destinatario.trim(), fechaHoraOperacion: fechaHora, fechaEfectiva, monto, moneda: 'PEN',
        numeroOperacion: operacion.trim(), medioPago: medio, claveIdempotencia: clave.current
      });
      setResultado(r);
      toast.success(`Pago ${r.comprobante} registrado`);
    } catch (e) {
      enviando.current = false;
      if (e instanceof PrestamoApiError && e.codigo === 'CLIENTE_EXTRAJUDICIAL') { setJudicial(true); return; }
      if (e instanceof PrestamoApiError) {
        setErrorServidor(e.message);
        const campos = e.codigo === 'VOUCHER_DATOS_INCONSISTENTES' && e.detalle && typeof e.detalle === 'object' ? e.detalle as Record<string, string>
          : e.codigo === 'PAGO_REFERENCIA_DUPLICADA' ? { numeroOperacion: e.message } : null;
        if (campos) { setErrores(campos); setEditando(true); setEtapa('verificado'); }
      } else setErrorServidor('No se pudo registrar el pago. Tus datos se conservaron: inténtalo de nuevo.');
    } finally {
      setGuardando(false);
    }
  };

  if (error) return <EmptyState icon={TriangleAlert} title="No se pudo preparar el voucher" description={error.message} action={<div className="flex gap-2"><Button asChild><Link to="/prestamos">Ver préstamos</Link></Button><Button variant="primary" onClick={() => setIntento((n) => n + 1)}>Reintentar</Button></div>} />;
  if (!prestamo) return <div role="status" aria-label="Cargando préstamo" className="space-y-4"><Skeleton className="h-10 w-72" /><Skeleton className="h-64 w-full" /></div>;
  const volver = { to: `/prestamos/${id}`, label: codigoPrestamo(prestamo.numero) };
  const alPrestamo = <Button asChild><Link to={`/prestamos/${id}`}>Volver al préstamo</Link></Button>;
  if (judicial) return (<><PageHeader back={volver} title="Pago con voucher bloqueado" /><AvisoExtrajudicial nombre={prestamo.clienteNombre} desde={prestamo.proximoVencimiento} acciones={alPrestamo} /></>);
  if (resultado) return (<><PageHeader back={volver} title="Pago con voucher registrado" /><PagoConfirmado r={resultado} prestamoId={id} /></>);
  if (!prestamo.puedeOperar) return <EmptyState icon={TriangleAlert} title="Solo consulta" description="Registrar pagos y vouchers requiere ser asesor de la sucursal del préstamo." action={alPrestamo} />;

  const tardio = !!fechaEfectiva && fechaEfectiva < prestamo.fechaCorte;
  const aplicaciones = vista?.aplicaciones ?? [];
  const completas = aplicaciones.filter((a) => a.saldoCuotaDespues === 0 && a.moraPendienteDespues === 0).length;
  const deudaDespues = vista ? (aplicaciones.length ? vista.deudaDespues : vista.deudaTotal) : null;
  const medioTexto = medio === 'YAPE' ? 'Yape' : 'Transferencia';

  return (
    <>
      <PageHeader back={volver} title={`Pago con voucher · ${codigoPrestamo(prestamo.numero)}`}
        description={<>{prestamo.clienteNombre} · {prestamo.clienteTipoDocumento} {prestamo.clienteNumeroDocumento} · {prestamo.agenciaNombre}</>} />
      <AvisoSimulacion className="mb-5">La lectura con IA y la verificación son simuladas: no se consulta a ningún banco. Subir el archivo no registra el pago.</AvisoSimulacion>
      <Progreso actual={PASO_DE[etapa]} />

      {etapa === 'subir' && (
        <section aria-label="Subir voucher" className="animate-rise rounded-panel border border-line bg-surface p-4 shadow-card sm:p-6">
          <div onDragOver={(e) => { e.preventDefault(); setArrastrando(true); }} onDragLeave={() => setArrastrando(false)} onDrop={soltar}
            className={cn('grid place-items-center rounded-panel border-2 border-dashed px-6 py-14 text-center transition-all duration-200',
              arrastrando ? 'scale-[1.01] border-teal bg-teal-soft' : 'border-line-strong bg-gradient-to-b from-teal-soft/40 to-transparent')}>
            <span aria-hidden className="relative grid size-20 place-items-center">
              <span className="absolute inset-0 animate-ping rounded-full bg-teal/15 [animation-duration:2.4s]" />
              <span className="relative grid size-16 place-items-center rounded-2xl bg-brand text-brand-ink shadow-pop"><CloudUpload className="size-8" /></span>
            </span>
            <h2 className="mt-4 text-xl font-semibold text-ink">{arrastrando ? 'Suéltalo aquí' : 'Arrastra el voucher del cliente'}</h2>
            <p className="mt-1 text-sm text-ink-muted">Foto, captura o PDF · PNG, JPG o PDF de hasta 5 MB</p>
            <input ref={entrada} type="file" accept="image/png,image/jpeg,application/pdf" className="sr-only" aria-label="Archivo del voucher" onChange={(e) => { void subir(e.target.files?.[0]); e.target.value = ''; }} />
            <Button className="mt-5" variant="primary" size="lg" onClick={() => entrada.current?.click()}><ScanLine className="size-4" aria-hidden />Elegir archivo</Button>
          </div>
          {errorArchivo && <p role="alert" className="mt-3 rounded-control bg-danger-soft p-3 text-sm font-medium text-danger-ink">{errorArchivo}</p>}
          <ul className="mt-5 grid gap-3 sm:grid-cols-3">
            {[{ i: Sparkles, t: 'Lectura con IA', d: 'Extrae monto, fecha y número de operación.' }, { i: ShieldCheck, t: 'Verificación', d: 'Indica si la transacción se realizó.' }, { i: BadgeCheck, t: 'Aplicación', d: 'Muestra las cuotas cubiertas antes de confirmar.' }].map(({ i: Icono, t, d }) => (
              <li key={t} className="flex items-start gap-3 rounded-card border border-line p-3.5">
                <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-lg bg-teal-soft text-teal-ink"><Icono className="size-4" /></span>
                <span><span className="block text-sm font-semibold text-ink">{t}</span><span className="block text-xs text-ink-muted">{d}</span></span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {etapa === 'analizando' && archivo && (
        <section aria-label="Analizando voucher" className="grid animate-rise gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
          <Documento {...archivo} escaneando />
          <div role="status" aria-live="polite" className="rounded-panel border border-line bg-surface p-6 shadow-card">
            <p className="flex items-center gap-2 text-lg font-semibold text-ink"><Sparkles className="size-5 text-teal-ink" aria-hidden />Analizando el comprobante…</p>
            <p className="mt-1 text-sm text-ink-muted">Lectura simulada: tarda unos segundos.</p>
            <ul className="mt-5 space-y-3">
              {FASES.map((t, i) => (
                <li key={t} className={cn('flex items-center gap-3 text-sm transition-opacity', i > fase && 'opacity-40')}>
                  <span aria-hidden className={cn('grid size-7 place-items-center rounded-full', i < fase ? 'bg-teal text-on-teal' : 'bg-surface-2 text-ink-muted')}>
                    {i < fase ? <Check className="size-4" strokeWidth={3} /> : i === fase ? <Loader2 className="size-4 animate-spin" /> : <span className="size-1.5 rounded-full bg-current" />}
                  </span>
                  <span className={cn('text-ink', i === fase && 'font-semibold')}>{t}</span>
                </li>
              ))}
            </ul>
            <div aria-hidden className="mt-6 h-1.5 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-gradient-to-r from-brand to-teal transition-[width] duration-500" style={{ width: `${(fase / FASES.length) * 100}%` }} /></div>
          </div>
        </section>
      )}

      {etapa === 'rechazado' && (
        <section role="alert" className="animate-rise rounded-panel border border-danger/30 bg-danger-soft p-8 text-center">
          <span aria-hidden className="mx-auto grid size-20 animate-pop place-items-center rounded-full bg-danger text-white"><SearchX className="size-10" /></span>
          <h2 className="mt-4 text-2xl font-bold text-danger-ink">Transacción no encontrada</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-danger-ink">La verificación simulada no halló una operación que respalde «{archivo?.nombre}». No se registró ningún pago: pide al cliente el comprobante original.</p>
          <Button className="mt-5" variant="primary" onClick={reiniciar}>Probar con otro archivo</Button>
        </section>
      )}

      {etapa === 'verificado' && voucher && archivo && (
        <section aria-label="Resultado de la verificación" className="grid animate-rise items-start gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
          <div>
            <Documento {...archivo} />
            <Button className="mt-2" size="sm" variant="ghost" onClick={reiniciar}>Usar otro archivo</Button>
          </div>
          <div className="min-w-0 overflow-hidden rounded-panel border border-line bg-surface shadow-card">
            <div className="flex flex-wrap items-center gap-4 bg-gradient-to-r from-[#0b1830] to-[#12395b] p-5 text-white sm:p-6">
              <span aria-hidden className="grid size-14 animate-pop place-items-center rounded-full bg-[#2fe0c8] text-[#0b1830]"><Check className="size-8" strokeWidth={3} /></span>
              <div className="min-w-0 flex-1">
                <h2 className="text-xl font-bold">Transacción realizada</h2>
                <p className="text-sm text-[#b9c9dc]">Verificación simulada · estos son los datos observados</p>
              </div>
              <p className="num text-4xl font-bold tracking-tight"><AnimatedNumber value={montoOk ? monto : 0} format={money} duration={0.7} /></p>
            </div>
            <div className="p-5 sm:p-6">
              {editando ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Titular de origen" error={errores.titularOrigen}><Input value={titular} onChange={(e) => setTitular(e.target.value)} /></Field>
                  <Field label="Destinatario / cuenta de la agencia" error={errores.destinatario}><Input value={destinatario} onChange={(e) => setDestinatario(e.target.value)} /></Field>
                  <Field label="Fecha y hora de la operación" error={errores.fechaHoraOperacion}>
                    <DatePicker conHora value={fechaHora} onChange={setFechaHora} max={prestamo.fechaCorte} hoy={prestamo.fechaCorte} invalido={!!errores.fechaHoraOperacion} placeholder="Elegir fecha y hora" />
                  </Field>
                  <Field label="Fecha efectiva del pago" hint="Día en que el cliente pagó." error={errores.fechaEfectiva}>
                    <DatePicker value={fechaEfectiva} onChange={setFechaEfectiva} min={prestamo.fechaDesembolso} max={prestamo.fechaCorte} hoy={prestamo.fechaCorte} invalido={!!errores.fechaEfectiva} placeholder="Elegir fecha efectiva" />
                  </Field>
                  <Field label="Monto" error={errores.monto}><NumericInput value={monto} onValueChange={setMonto} decimals={2} maxIntegerDigits={6} prefix="S/" placeholder="0.00" /></Field>
                  <Field label="Número de operación" error={errores.numeroOperacion}><Input value={operacion} onChange={(e) => setOperacion(e.target.value)} /></Field>
                  <Field label="Medio" error={errores.medioPago}>
                    <Select value={medio} onChange={(e) => setMedio(e.target.value as 'YAPE' | 'TRANSFERENCIA')}><option value="YAPE">Yape</option><option value="TRANSFERENCIA">Transferencia</option></Select>
                  </Field>
                </div>
              ) : (
                <dl className="grid gap-2.5 sm:grid-cols-2">
                  <Dato k="Titular de origen" v={titular} />
                  <Dato k="Destinatario" v={destinatario} />
                  <Dato k="Fecha y hora de la operación" v={fechaHora && `${fecha(fechaHora.slice(0, 10))} · ${fechaHora.slice(11, 16)}`} />
                  <Dato k="Medio" v={`${medioTexto} · Soles (PEN)`} />
                  <Dato k="Número de operación" v={operacion} ancho />
                </dl>
              )}
              {errorServidor && <p role="alert" className="mt-4 rounded-control bg-danger-soft p-3 text-sm font-medium text-danger-ink">{errorServidor}</p>}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <Button variant="ghost" onClick={() => setEditando((v) => !v)}><PencilLine className="size-4" aria-hidden />{editando ? 'Ocultar edición' : 'Corregir datos'}</Button>
                <Button variant="primary" size="lg" onClick={continuar}>Continuar<ArrowRight className="size-4" aria-hidden /></Button>
              </div>
            </div>
          </div>
        </section>
      )}

      {etapa === 'resumen' && voucher && (
        <section aria-label="Aplicación del pago" className="grid animate-rise items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 rounded-panel border border-line bg-surface p-5 shadow-card sm:p-6">
            <h2 className="text-lg font-semibold text-ink">{!vista ? 'Calculando cuotas…' : aplicaciones.length === 0 ? 'Sin cuotas por cubrir' : `Este pago alcanza ${aplicaciones.length} ${aplicaciones.length === 1 ? 'cuota' : 'cuotas'}`}</h2>
            <p className="text-sm text-ink-muted">{completas} {completas === 1 ? 'queda pagada' : 'quedan pagadas'} · fecha efectiva {fecha(fechaEfectiva)}</p>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {aplicaciones.map((a) => {
                const antes = a.moraPendienteAntes + a.saldoCuotaAntes;
                const pct = antes > 0 ? Math.min(100, Math.round(((a.aMora + a.aCuota) / antes) * 100)) : 100;
                const pagada = a.saldoCuotaDespues === 0 && a.moraPendienteDespues === 0;
                return (
                  <li key={a.cuota} className={cn('rounded-card border p-4', pagada ? 'border-success/40 bg-success-soft/50' : 'border-warning/40 bg-warning-soft/40')}>
                    <p className="flex items-center justify-between gap-2 text-sm font-semibold text-ink">Cuota {a.cuota}
                      <span className={cn('rounded-full px-2 py-0.5 text-[0.6875rem] font-bold uppercase', pagada ? 'bg-success-soft text-success-ink' : 'bg-warning-soft text-warning-ink')}>{pagada ? 'Se paga' : 'Abono parcial'}</span>
                    </p>
                    <p className="num mt-1.5 text-xl font-bold text-ink">{money(a.aMora + a.aCuota)}</p>
                    <p className="text-xs text-ink-muted">de {money(antes)} · vence {fecha(a.vencimiento)}</p>
                    <div aria-hidden className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-line"><span className={cn('block h-full rounded-full transition-[width] duration-700', pagada ? 'bg-success' : 'bg-warning')} style={{ width: `${pct}%` }} /></div>
                  </li>
                );
              })}
            </ul>
            {tardio && <p role="note" className="mt-4 rounded-control bg-info-soft p-3 text-sm text-info-ink">Pago presentado después de la fecha efectiva: la mora se calcula hasta el {fecha(fechaEfectiva)}, no hasta hoy.</p>}
            {aplicaciones.length > 0 && (
              <details className="mt-4 rounded-control border border-line px-3 py-2 text-sm">
                <summary className="cursor-pointer font-medium text-ink-muted">Ver detalle contable</summary>
                <div className="mt-3"><TablaAplicacion filas={aplicaciones} /></div>
              </details>
            )}
          </div>
          <aside aria-label="Confirmación del pago" className="overflow-hidden rounded-panel border border-line bg-surface shadow-card xl:sticky xl:top-24">
            <div className="bg-brand px-5 py-5 text-brand-ink">
              <p className="text-xs font-medium opacity-80">Monto del voucher · {medioTexto}</p>
              <p className="num text-4xl font-bold tracking-tight">{money(montoOk ? monto : 0)}</p>
              <p className="num mt-1 text-xs opacity-80">Operación {operacion}</p>
            </div>
            <div className="p-5">
              <dl className="space-y-2.5 text-sm">
                <div className="flex justify-between gap-3"><dt className="text-ink-muted">Deuda actual</dt><dd className="num font-medium text-ink">{vista ? money(vista.deudaTotal) : '—'}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-ink-muted">A mora</dt><dd className="num font-medium text-ink">{money(vista?.totalMora ?? 0)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-ink-muted">A cuotas</dt><dd className="num font-medium text-ink">{money(vista?.totalCuota ?? 0)}</dd></div>
                <div className="flex items-baseline justify-between gap-3 border-t border-line pt-3"><dt className="font-semibold text-ink">Deuda después</dt><dd className="num text-xl font-bold text-success-ink">{deudaDespues === null ? '—' : <AnimatedNumber value={deudaDespues} format={money} duration={0.7} />}</dd></div>
              </dl>
              {errorServidor && <p role="alert" className="mt-4 rounded-control bg-danger-soft p-3 text-sm font-medium text-danger-ink">{errorServidor}</p>}
              <Button variant="primary" size="lg" className="mt-4 w-full" loading={guardando} onClick={() => void confirmar()}>Confirmar pago</Button>
              <Button variant="ghost" className="mt-2 w-full" disabled={guardando} onClick={() => setEtapa('verificado')}><ChevronLeft className="size-4" aria-hidden />Volver a los datos</Button>
              <p className="mt-2 text-center text-xs text-ink-muted">Al confirmar se actualiza la deuda y se genera el comprobante (simulado).</p>
            </div>
          </aside>
        </section>
      )}
    </>
  );
}
