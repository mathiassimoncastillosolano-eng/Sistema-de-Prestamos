import { Link2, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { prepararFoto } from '@/lib/optimizar-foto';
import { BotonMediosPago } from './boton-medios-pago';
import { Revela } from '@/components/ui/revela';
import { Skeleton } from '@/components/ui/skeleton';
import { AvisoExtrajudicial, clienteEsExtrajudicial, esRechazoExtrajudicial } from '@/features/loans/extrajudicial';
import { codigoPrestamo } from '@/features/loans/loan-utils';
import { money } from '@/lib/format';
import { lecturasStore, useLecturas, useRechazos, type Lectura } from '@/services/lecturas-store';
import { nuevaClave, pagosApi, type VerificacionVoucherApi, type VoucherAsociadoApi } from '@/services/pagos-api';
import { PrestamoApiError, prestamosApi, type PrestamoDetalleApi } from '@/services/prestamos-api';
import { TarjetaLectura } from './tarjeta-lectura';
import { LecturaEnCurso } from './voucher-en-curso';
import { ErrorLectura } from './voucher-estados';
import { Historial } from './voucher-historial';
import { Pasos } from './voucher-pasos';
import { PantallaProceso } from './voucher-proceso';
import { EvidenciaRepetida } from './voucher-repetida';
import { BarraVerificacion, PagoAsociado, ResultadoVerificacion } from './voucher-verificacion';
import { VisorDocumento } from './voucher-visor';
import { ZonaCarga } from './voucher-zona-carga';

/*
 * PAGO CON VOUCHER. 1) El asesor sube una o varias capturas de pago (Yape, Plin, apps de bancos, transferencias, depósitos) o fotos
 * de vouchers impresos. 2) La IA (OpenAI, desde el servidor) lee cada una y el servidor sella lo leído: los datos no se editan.
 * 3) «Verificar pagos» confirma que cada operación fue a la empresa (Yape y Plin en NotiPagos; transferencias y depósitos a la
 * cuenta BCP, con la constancia) y no se usó antes, y calcula cómo se aplica. 4) Solo «Asociar pago» registra el pago. Las capturas viven en memoria
 * (services/lecturas-store.ts) y nunca se guardan.
 */
const MAX_BYTES = 5 * 1024 * 1024;
const TIPOS = ['image/png', 'image/jpeg', 'application/pdf'];
/** Lo mínimo que se ve la pantalla de proceso, para que una respuesta rápida no parpadee. Un error no espera. */
const PAUSA = 800;

async function conPausa<T>(peticion: Promise<T>): Promise<T> {
  const [r] = await Promise.all([peticion, new Promise((ok) => window.setTimeout(ok, PAUSA))]);
  return r;
}

type Fase =
  | { tipo: 'capturas' }
  | { tipo: 'resultado'; v: VerificacionVoucherApi; enviadas: Lectura[] }
  | { tipo: 'asociado'; r: VoucherAsociadoApi };

export default function VoucherPage() {
  const { id = '' } = useParams();
  return <FlujoVoucher key={id} id={id} />;
}

/** Lo que impide verificar las capturas, o null si se puede. */
function bloqueoDe(lista: Lectura[]) {
  if (lista.length === 0) return 'Sube al menos una captura de pago.';
  if (lista.some((l) => l.estado === 'leyendo')) return 'Espera a que termine la lectura de todas las capturas.';
  if (lista.some((l) => l.estado === 'error')) return 'Reintenta o quita las capturas que no se pudieron leer.';
  if (lista.some((l) => !l.datos?.lectura.esComprobante || (l.datos?.faltantes.length ?? 0) > 0)) return 'Quita las capturas que no se podrán verificar.';
  return null;
}

function FlujoVoucher({ id }: { id: string }) {
  const [prestamo, setPrestamo] = useState<PrestamoDetalleApi | null>(null);
  const [judicial, setJudicial] = useState(false);
  const [error, setError] = useState<PrestamoApiError | null>(null);
  const [intento, setIntento] = useState(0);
  const [aviso, setAviso] = useState<string | null>(null);
  const [elegida, setElegida] = useState<string | null>(null);
  const [fase, setFase] = useState<Fase>({ tipo: 'capturas' });
  const [ocupado, setOcupado] = useState<'verificando' | 'asociando' | null>(null);
  const clave = useRef(nuevaClave());
  const todas = useLecturas();
  const rechazos = useRechazos().filter((r) => r.prestamoId === id);
  const lista = todas.filter((l) => l.prestamoId === id);
  const activa = lista.find((l) => l.id === elegida) ?? lista[0];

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

  // Una verificación vale solo para las capturas que se enviaron: si se quita o agrega una, se vuelve a verificar.
  const firma = lista.map((l) => l.id).sort().join();
  const resultado = fase.tipo === 'resultado' && fase.enviadas.map((l) => l.id).sort().join() === firma ? fase : null;

  const subir = async (elegidos: File[]) => {
    if (!prestamo || elegidos.length === 0) return;
    setAviso(null);
    // Las fotos de vouchers impresos se reducen en el navegador: suelen pesar más de 5 MB.
    const archivos = await Promise.all(elegidos.map(prepararFoto));
    const malos = archivos.filter((f) => !TIPOS.includes(f.type) || f.size > MAX_BYTES);
    if (malos.length) setAviso(`${malos.map((f) => f.name).join(', ')}: formato no admitido o más de 5 MB. Adjunta imágenes PNG o JPG, o PDF.`);
    let ultima: string | null = null;
    for (const f of archivos.filter((x) => !malos.includes(x))) ultima = lecturasStore.leer(prestamo.id, f);
    if (ultima) { setElegida(ultima); setFase({ tipo: 'capturas' }); }
  };

  const errorDe = (e: unknown) => (e instanceof PrestamoApiError ? e : new PrestamoApiError('DESCONOCIDO', 'No se pudo completar la operación.'));

  const verificar = async () => {
    const enviadas = [...lista];
    setAviso(null);
    setOcupado('verificando');
    try {
      const v = await conPausa(pagosApi.verificarVouchers(id, enviadas.map((l) => l.datos!.sello)));
      clave.current = nuevaClave();
      setFase({ tipo: 'resultado', v, enviadas });
    } catch (e) {
      const err = errorDe(e);
      if (esRechazoExtrajudicial(err)) setJudicial(true);
      setAviso(err.message);
    } finally {
      setOcupado(null);
    }
  };

  const asociar = async () => {
    if (!resultado?.v.sello) return;
    setAviso(null);
    setOcupado('asociando');
    try {
      const r = await conPausa(pagosApi.asociarVoucher(id, resultado.v.sello, clave.current));
      lecturasStore.vaciar(id);
      setFase({ tipo: 'asociado', r });
    } catch (e) {
      const err = errorDe(e);
      if (esRechazoExtrajudicial(err)) setJudicial(true);
      // Si la verificación ya no vale (venció, la deuda cambió o una operación se usó entretanto), se vuelve a verificar.
      if (['VOUCHER_VERIFICACION_VENCIDA', 'VOUCHER_SELLO_INVALIDO', 'VOUCHER_DUPLICADO'].includes(err.codigo)) setFase({ tipo: 'capturas' });
      setAviso(err.message);
    } finally {
      setOcupado(null);
    }
  };

  const quitar = (lecturaId: string) => {
    lecturasStore.quitar(lecturaId);
    setFase({ tipo: 'capturas' });
  };

  if (error) return <EmptyState icon={TriangleAlert} title="No se pudo preparar el voucher" description={error.message} action={<div className="flex gap-2"><Button asChild><Link to="/prestamos">Ver préstamos</Link></Button><Button variant="primary" onClick={() => setIntento((n) => n + 1)}>Reintentar</Button></div>} />;
  if (!prestamo) return <div role="status" aria-label="Cargando préstamo" className="space-y-4"><Revela i={0}><Skeleton className="h-10 w-72" /></Revela><Revela i={1}><Skeleton className="h-64 w-full" /></Revela></div>;
  const volver = { to: `/prestamos/${id}`, label: codigoPrestamo(prestamo.numero) };
  const alPrestamo = <Button asChild><Link to={`/prestamos/${id}`}>Volver al préstamo</Link></Button>;
  if (judicial || esRechazoExtrajudicial(activa?.error)) return (<><PageHeader back={volver} title="Pago con voucher bloqueado" /><AvisoExtrajudicial nombre={prestamo.clienteNombre} desde={prestamo.extrajudicialDesde} acciones={alPrestamo} /></>);
  if (!prestamo.puedeOperar) return <EmptyState icon={TriangleAlert} title="Solo consulta" description="El pago con voucher requiere ser asesor de la sucursal del préstamo." action={alPrestamo} />;

  const leidas = lista.filter((l) => l.estado === 'lista' && l.datos?.lectura.esComprobante);
  const total = leidas.reduce((s, l) => s + (l.datos?.lectura.monto ?? 0), 0);
  const paso = fase.tipo === 'asociado' ? 4 : resultado ? (resultado.v.lista ? 3 : 2) : lista.length === 0 ? 0 : bloqueoDe(lista) ? 1 : 2;

  return (
    <>
      <Revela i={0}><PageHeader back={volver} title={`Pago con voucher · ${codigoPrestamo(prestamo.numero)}`}
        description={<>{prestamo.clienteNombre} · {prestamo.clienteTipoDocumento} {prestamo.clienteNumeroDocumento} · {prestamo.agenciaNombre}</>}
        actions={<BotonMediosPago prestamo={prestamo} />} /></Revela>
      <Revela i={1}><p role="note" className="mb-5 flex items-start gap-2 rounded-control border border-info/30 bg-info-soft px-3 py-2 text-sm text-info-ink">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span><b className="font-semibold">Nada se registra hasta «Asociar pago».</b> Cada captura pasa por la lectura inteligente: los pagos a Yape o Plin se confirman en NotiPagos y las transferencias o depósitos a la cuenta BCP, con la constancia. La misma evidencia no puede usarse dos veces. Las imágenes no se guardan.</span>
      </p></Revela>

      <Revela i={2}><Pasos actual={paso} /></Revela>
      <EvidenciaRepetida rechazos={rechazos} />
      <PantallaProceso abierto={ocupado === 'verificando'} icono={ShieldCheck} titulo="Verificando los pagos"
        detalle={leidas.length === 1 ? 'Comprobamos que el pago llegó a la empresa.' : `Comprobamos que los ${leidas.length} pagos llegaron a la empresa.`}
        importe={money(total)} puntos={['Que el pago fue a la empresa', 'Monto, fecha y hora de la operación', 'Yape y Plin: confirmación en NotiPagos', 'Que no respalde otro pago']} />
      <PantallaProceso abierto={ocupado === 'asociando'} icono={Link2} titulo="Asociando el pago"
        detalle="Un momento: no cierres esta pantalla." importe={money(resultado?.v.resumen?.importeAplicado ?? 0)}
        puntos={['Registrando el pago', 'Actualizando la deuda', 'Generando el comprobante']} />
      {aviso && <p role="alert" className="mb-5 rounded-control bg-danger-soft p-3 text-sm font-medium text-danger-ink">{aviso}</p>}

      {fase.tipo === 'asociado' && <PagoAsociado r={fase.r} prestamoId={id} />}

      {fase.tipo !== 'asociado' && resultado && (
        <ResultadoVerificacion v={resultado.v} lecturas={resultado.enviadas} asociando={ocupado === 'asociando'}
          alQuitar={quitar} alVolver={() => setFase({ tipo: 'capturas' })} alAsociar={() => void asociar()} />
      )}

      {fase.tipo !== 'asociado' && !resultado && (
        <>
          <Revela i={3}><ZonaCarga compacta={lista.length > 0} alElegir={(a) => void subir(a)} /></Revela>
          {activa && (
            <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
              <div className="space-y-4 lg:sticky lg:top-24">
                <VisorDocumento key={activa.id} l={activa} />
                <Historial lista={lista} activa={activa.id} elegir={setElegida} />
              </div>
              <div className="min-w-0">
                {activa.estado === 'leyendo' && <LecturaEnCurso key={activa.id} desde={activa.leidaEn} />}
                {activa.estado === 'error' && <ErrorLectura mensaje={activa.error?.message} alReintentar={() => lecturasStore.reintentar(activa.id)} />}
                {activa.estado === 'lista' && activa.datos && <TarjetaLectura key={activa.id} datos={activa.datos.lectura} faltantes={activa.datos.faltantes} />}
              </div>
            </div>
          )}
          {lista.length > 0 && (
            <BarraVerificacion cantidad={leidas.length} total={total} bloqueo={bloqueoDe(lista)} verificando={ocupado === 'verificando'} alVerificar={() => void verificar()} />
          )}
        </>
      )}
    </>
  );
}
