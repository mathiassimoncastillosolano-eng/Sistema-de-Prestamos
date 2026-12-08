import { FileUp, ImageIcon, Search, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NumericInput } from '@/components/ui/numeric-input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { codigoPrestamo } from '@/features/loans/loan-utils';
import { fecha } from '@/lib/dates';
import { money } from '@/lib/format';
import { normalizar } from '@/lib/utils';
import { pagosApi, nuevaClave, type LecturaVoucher, type PagoRegistradoApi, type VistaPreviaApi, type VoucherApi } from '@/services/pagos-api';
import { PrestamoApiError, prestamosApi, type PrestamoDetalleApi, type PrestamoListadoApi } from '@/services/prestamos-api';
import { AvisoSimulacion, Linea, PagoConfirmado, TablaAplicacion } from './piezas';

const MAX_BYTES = 5 * 1024 * 1024;
const TIPOS = ['image/png', 'image/jpeg', 'application/pdf'];

/** Paso 0: elegir cliente y préstamo (solo los de la sucursal del asesor y con deuda). */
function ElegirPrestamo() {
  const navigate = useNavigate();
  const [filas, setFilas] = useState<PrestamoListadoApi[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    let vigente = true;
    setError(null);
    prestamosApi.listar({ alcance: 'TODOS' })
      .then((l) => { if (vigente) setFilas(l.prestamos.filter((p) => p.puedeOperar && p.estado !== 'Cancelado')); })
      .catch((e: unknown) => { if (vigente) setError(e instanceof Error ? e.message : 'No se pudieron cargar los préstamos.'); });
    return () => { vigente = false; };
  }, [intento]);
  const lista = useMemo(() => {
    const nq = normalizar(q);
    return (filas ?? []).filter((p) => !nq || normalizar(`${p.clienteNombre} ${p.clienteNumeroDocumento} ${codigoPrestamo(p.numero)}`).includes(nq));
  }, [filas, q]);
  return (
    <>
      <PageHeader title="Registrar pago con voucher" description="Elige al cliente y el préstamo; luego adjunta el voucher, revisa los datos y confirma el pago." />
      <AvisoSimulacion className="mb-5">La lectura del voucher también es una simulación: no hay OCR y los datos propuestos no están verificados.</AvisoSimulacion>
      <Card>
        <CardBody>
          <Input type="search" aria-label="Buscar cliente o préstamo" placeholder="Buscar por cliente, documento o código" prefix={<Search className="size-4" />} value={q} onChange={(e) => setQ(e.target.value)} />
          {error && <EmptyState icon={TriangleAlert} title="No se pudo cargar" description={error} action={<Button variant="primary" onClick={() => setIntento((n) => n + 1)}>Reintentar</Button>} />}
          {!error && filas === null && <div role="status" aria-label="Cargando préstamos" className="mt-4 space-y-2"><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /></div>}
          {!error && filas && lista.length === 0 && <EmptyState icon={Search} title="Sin préstamos para cobrar" description="Solo aparecen préstamos con deuda de tu sucursal." className="py-8" />}
          {!error && filas && lista.length > 0 && (
            <ul className="mt-4 max-h-[min(34rem,60vh)] space-y-1.5 overflow-y-auto pr-1" aria-label="Préstamos">
              {lista.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => navigate(`/prestamos/${p.id}/voucher`)} className="flex w-full items-center gap-3 rounded-control border border-line p-3 text-left transition-colors hover:bg-surface-2">
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-ink">{p.clienteNombre}</span><span className="num block text-xs text-ink-muted">{p.clienteTipoDocumento} {p.clienteNumeroDocumento} · {codigoPrestamo(p.numero)}</span></span>
                    <span className="num shrink-0 text-sm font-medium text-ink">{money(p.deudaTotal)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </>
  );
}

function leerExtraccion(v: VoucherApi): LecturaVoucher {
  try { return JSON.parse(v.extraccion ?? '{}') as LecturaVoucher; } catch { return { titularOrigen: null, destinatario: null, fechaHoraOperacion: null, monto: null, moneda: null, numeroOperacion: null, medioPago: null }; }
}

export default function VoucherPage() {
  const { id } = useParams();
  return id ? <FlujoVoucher id={id} /> : <ElegirPrestamo />;
}

function FlujoVoucher({ id }: { id: string }) {
  const [prestamo, setPrestamo] = useState<PrestamoDetalleApi | null>(null);
  const [error, setError] = useState<PrestamoApiError | null>(null);
  const [voucher, setVoucher] = useState<VoucherApi | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [leyendo, setLeyendo] = useState(false);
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
  const [moneda] = useState('PEN');
  const [operacion, setOperacion] = useState('');
  const [medio, setMedio] = useState<'YAPE' | 'TRANSFERENCIA'>('YAPE');

  useEffect(() => {
    let vigente = true;
    setError(null);
    prestamosApi.consultar(id)
      .then((p) => { if (vigente) setPrestamo(p); })
      .catch((e: unknown) => { if (vigente) setError(e instanceof PrestamoApiError ? e : new PrestamoApiError('DESCONOCIDO', 'No se pudo cargar el préstamo.')); });
    return () => { vigente = false; };
  }, [id, intento]);

  const montoOk = Number.isFinite(monto) && monto > 0;
  useEffect(() => {
    if (!voucher || !fechaEfectiva) return;
    let vigente = true;
    const t = setTimeout(() => {
      pagosApi.vistaPrevia(id, { fecha: fechaEfectiva, importe: montoOk ? monto : undefined })
        .then((v) => { if (vigente) setVista(v); }).catch(() => { if (vigente) setVista(null); });
    }, 250);
    return () => { vigente = false; clearTimeout(t); };
  }, [id, voucher, fechaEfectiva, monto, montoOk]);

  const subir = async (archivo: File | undefined) => {
    if (!archivo) return;
    setErrorArchivo(null);
    if (!TIPOS.includes(archivo.type)) { setErrorArchivo('Formato no admitido: adjunta una imagen PNG o JPG, o un PDF.'); return; }
    if (archivo.size > MAX_BYTES) { setErrorArchivo('El archivo supera el máximo de 5 MB.'); return; }
    setSubiendo(true);
    try {
      const v = await pagosApi.subirVoucher(id, archivo);
      // Lectura SIMULADA: una pausa breve para que se note que es un paso aparte; no registra ningún pago.
      setLeyendo(true);
      await new Promise((r) => setTimeout(r, 900));
      const l = leerExtraccion(v);
      setTitular(l.titularOrigen ?? ''); setDestinatario(l.destinatario ?? ''); setFechaHora(l.fechaHoraOperacion ?? '');
      setMonto(l.monto ?? NaN); setOperacion(l.numeroOperacion ?? ''); setMedio(l.medioPago === 'TRANSFERENCIA' ? 'TRANSFERENCIA' : 'YAPE');
      setFechaEfectiva(prestamo?.fechaCorte ?? '');
      setVoucher(v);
    } catch (e) {
      setErrorArchivo(e instanceof PrestamoApiError ? (e.status >= 500 ? 'El servidor no pudo guardar el archivo. Si el problema continúa, avisa a soporte: puede faltar aplicar la migración de pagos o actualizar el servidor.' : e.message) : 'No se pudo subir el archivo. Inténtalo de nuevo.');
    } finally {
      setSubiendo(false);
      setLeyendo(false);
    }
  };

  const soltar = (e: DragEvent) => { e.preventDefault(); setArrastrando(false); void subir(e.dataTransfer.files[0]); };

  const confirmar = async () => {
    if (!voucher || enviando.current) return;
    const faltan: Record<string, string> = {};
    if (!titular.trim()) faltan.titularOrigen = 'Falta el titular de origen.';
    if (!destinatario.trim()) faltan.destinatario = 'Falta el destinatario o la cuenta de la agencia.';
    if (!fechaHora) faltan.fechaHoraOperacion = 'Indica la fecha y hora de la operación.';
    if (!fechaEfectiva) faltan.fechaEfectiva = 'Indica la fecha efectiva del pago.';
    if (!montoOk) faltan.monto = 'Indica el monto del voucher.';
    if (!operacion.trim()) faltan.numeroOperacion = 'Falta el número de operación.';
    setErrores(faltan);
    if (Object.keys(faltan).length) { setErrorServidor('Completa los datos marcados antes de confirmar.'); return; }
    enviando.current = true;
    setGuardando(true);
    setErrorServidor(null);
    try {
      const r = await pagosApi.confirmarVoucher(voucher.id, {
        titularOrigen: titular.trim(), destinatario: destinatario.trim(), fechaHoraOperacion: fechaHora, fechaEfectiva, monto, moneda,
        numeroOperacion: operacion.trim(), medioPago: medio, claveIdempotencia: clave.current
      });
      setResultado(r);
      toast.success(`Pago ${r.comprobante} registrado`);
    } catch (e) {
      enviando.current = false;
      if (e instanceof PrestamoApiError) {
        setErrorServidor(e.message);
        if (e.codigo === 'VOUCHER_DATOS_INCONSISTENTES' && e.detalle && typeof e.detalle === 'object') setErrores(e.detalle as Record<string, string>);
        if (e.codigo === 'PAGO_REFERENCIA_DUPLICADA') setErrores({ numeroOperacion: e.message });
      } else setErrorServidor('No se pudo registrar el pago. Tus datos se conservaron: inténtalo de nuevo.');
    } finally {
      setGuardando(false);
    }
  };

  if (error) return <EmptyState icon={TriangleAlert} title="No se pudo preparar el voucher" description={error.message} action={<div className="flex gap-2"><Button asChild><Link to="/prestamos">Ver préstamos</Link></Button><Button variant="primary" onClick={() => setIntento((n) => n + 1)}>Reintentar</Button></div>} />;
  if (!prestamo) return <div role="status" aria-label="Cargando préstamo" className="space-y-4"><Skeleton className="h-10 w-72" /><Skeleton className="h-64 w-full" /></div>;
  if (resultado) return (<><PageHeader back={{ to: `/prestamos/${id}`, label: codigoPrestamo(prestamo.numero) }} title="Pago con voucher registrado" /><PagoConfirmado r={resultado} prestamoId={id} /></>);
  if (!prestamo.puedeOperar) return <EmptyState icon={TriangleAlert} title="Solo consulta" description="Registrar pagos y vouchers requiere ser asesor de la sucursal del préstamo." action={<Button asChild><Link to={`/prestamos/${id}`}>Volver al préstamo</Link></Button>} />;

  const esPdf = voucher?.contentType === 'application/pdf';
  const tardio = !!fechaEfectiva && !!prestamo.fechaCorte && fechaEfectiva < prestamo.fechaCorte;

  return (
    <>
      <PageHeader back={{ to: `/prestamos/${id}`, label: codigoPrestamo(prestamo.numero) }} title={`Pago con voucher · ${codigoPrestamo(prestamo.numero)}`}
        description={<>{prestamo.clienteNombre} · {prestamo.clienteTipoDocumento} {prestamo.clienteNumeroDocumento} · {prestamo.agenciaNombre}</>} />
      <AvisoSimulacion className="mb-5">La lectura del voucher es una simulación: no hay OCR ni verificación con ningún banco. Subir el archivo no registra el pago.</AvisoSimulacion>

      {!voucher ? (
        <Card>
          <CardHeader title="1 · Adjunta el voucher" description="Imagen PNG o JPG, o PDF, de hasta 5 MB. Se guarda vinculado a este préstamo." />
          <CardBody>
            <div onDragOver={(e) => { e.preventDefault(); setArrastrando(true); }} onDragLeave={() => setArrastrando(false)} onDrop={soltar}
              className={`grid place-items-center rounded-card border-2 border-dashed px-6 py-12 text-center transition-colors ${arrastrando ? 'border-teal bg-teal-soft' : 'border-line-strong bg-surface-2/40'}`}>
              <FileUp className="size-8 text-ink-muted" aria-hidden />
              <p className="mt-3 text-sm font-medium text-ink">{leyendo ? 'Leyendo el voucher… (simulado)' : subiendo ? 'Subiendo archivo…' : 'Arrastra el archivo aquí'}</p>
              <p className="mt-1 text-xs text-ink-muted">o elígelo desde tu equipo</p>
              <input ref={entrada} type="file" accept="image/png,image/jpeg,application/pdf" className="sr-only" aria-label="Archivo del voucher" onChange={(e) => { void subir(e.target.files?.[0]); e.target.value = ''; }} />
              <Button className="mt-4" variant="primary" loading={subiendo} onClick={() => entrada.current?.click()}>Elegir archivo</Button>
            </div>
            {errorArchivo && <p role="alert" className="mt-3 rounded-control bg-danger-soft p-3 text-sm font-medium text-danger-ink">{errorArchivo}</p>}
          </CardBody>
        </Card>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
          <div className="min-w-0 space-y-5">
            <Card>
              <CardHeader title="2 · Revisa y corrige los datos" description="Datos de demostración propuestos por la lectura simulada. Compáralos con el voucher y corrígelos." />
              <CardBody className="space-y-4">
                <p role="note" className="rounded-control bg-info-soft p-3 text-sm text-info-ink">Lectura simulada: estos datos no son reales ni están verificados. El titular debe ser el cliente y el destinatario, la agencia.</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Titular de origen" error={errores.titularOrigen}><Input value={titular} onChange={(e) => setTitular(e.target.value)} /></Field>
                  <Field label="Destinatario / cuenta de la agencia" error={errores.destinatario}><Input value={destinatario} onChange={(e) => setDestinatario(e.target.value)} /></Field>
                  <Field label="Fecha y hora de la operación" error={errores.fechaHoraOperacion}>
                    <DatePicker conHora value={fechaHora} onChange={setFechaHora} max={prestamo.fechaCorte} hoy={prestamo.fechaCorte} invalido={!!errores.fechaHoraOperacion} placeholder="Elegir fecha y hora" />
                  </Field>
                  <Field label="Fecha efectiva del pago" hint="Día en que el cliente pagó (declarado por ti). El registro en el sistema es otro dato." error={errores.fechaEfectiva}>
                    <DatePicker value={fechaEfectiva} onChange={setFechaEfectiva} min={prestamo.fechaDesembolso} max={prestamo.fechaCorte} hoy={prestamo.fechaCorte} invalido={!!errores.fechaEfectiva} placeholder="Elegir fecha efectiva" />
                  </Field>
                  <Field label="Monto" error={errores.monto}><NumericInput value={monto} onValueChange={setMonto} decimals={2} maxIntegerDigits={6} prefix="S/" placeholder="0.00" /></Field>
                  <Field label="Moneda"><Input value="Soles (PEN)" readOnly /></Field>
                  <Field label="Número de operación" error={errores.numeroOperacion}><Input value={operacion} onChange={(e) => setOperacion(e.target.value)} /></Field>
                  <Field label="Medio" error={errores.medioPago}>
                    <Select value={medio} onChange={(e) => setMedio(e.target.value as 'YAPE' | 'TRANSFERENCIA')}><option value="YAPE">Yape</option><option value="TRANSFERENCIA">Transferencia</option></Select>
                  </Field>
                </div>
                {tardio && <p role="note" className="rounded-control bg-info-soft p-3 text-sm text-info-ink">Pago presentado después de la fecha efectiva: la mora se calcula hasta el {fecha(fechaEfectiva)}, no hasta hoy. Si la agencia estuvo cerrada y el cliente pagó el día del vencimiento, no se le atribuye atraso posterior.</p>}
                {errorServidor && <p role="alert" className="rounded-control bg-danger-soft p-3 text-sm font-medium text-danger-ink">{errorServidor}</p>}
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="3 · Cómo se aplicaría" description={fechaEfectiva ? `Con fecha efectiva ${fecha(fechaEfectiva)}.` : 'Elige la fecha efectiva.'} />
              <CardBody><TablaAplicacion filas={vista?.aplicaciones ?? []} /></CardBody>
            </Card>
          </div>
          <aside aria-label="Voucher y confirmación" className="min-w-0 space-y-5 xl:sticky xl:top-24">
            <Card>
              <CardHeader title="Voucher adjunto" description={voucher.archivoNombre} />
              <CardBody>
                {esPdf
                  ? <a className="flex items-center gap-2 text-sm font-medium text-teal-ink hover:underline" href={pagosApi.urlArchivoVoucher(voucher.id)} target="_blank" rel="noreferrer"><ImageIcon className="size-4" aria-hidden />Abrir el PDF adjunto</a>
                  : <img src={pagosApi.urlArchivoVoucher(voucher.id)} alt={`Voucher adjunto ${voucher.archivoNombre}`} className="max-h-80 w-full rounded-control border border-line object-contain" />}
                <Button className="mt-3" size="sm" variant="ghost" onClick={() => { void pagosApi.descartarVoucher(voucher.id).catch(() => undefined); setVoucher(null); setErrores({}); setErrorServidor(null); }}>Usar otro archivo</Button>
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Confirmación" />
              <CardBody className="pt-0">
                <dl className="divide-y divide-line">
                  <Linea k="Monto del voucher" v={money(montoOk ? monto : 0)} fuerte />
                  <Linea k="A mora" v={money(vista?.totalMora ?? 0)} />
                  <Linea k="A cuotas" v={money(vista?.totalCuota ?? 0)} />
                  <Linea k="Deuda después" v={money(vista?.aplicaciones.length ? vista.deudaDespues : (vista?.deudaTotal ?? 0))} fuerte />
                </dl>
                <Button variant="primary" className="mt-4 w-full" loading={guardando} onClick={() => void confirmar()}>Confirmar pago</Button>
                <p className="mt-2 text-xs text-ink-muted">Recién al confirmar se registra el pago, se actualiza la deuda y se genera el comprobante (simulado).</p>
              </CardBody>
            </Card>
          </aside>
        </div>
      )}
    </>
  );
}
