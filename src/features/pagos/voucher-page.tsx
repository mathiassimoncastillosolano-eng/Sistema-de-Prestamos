import { RotateCw, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { AvisoExtrajudicial, clienteEsExtrajudicial, esRechazoExtrajudicial } from '@/features/loans/extrajudicial';
import { codigoPrestamo } from '@/features/loans/loan-utils';
import { lecturasStore, useLecturas } from '@/services/lecturas-store';
import { PrestamoApiError, prestamosApi, type PrestamoDetalleApi } from '@/services/prestamos-api';
import { TarjetaLectura } from './tarjeta-lectura';
import { LecturaEnCurso } from './voucher-en-curso';
import { Historial } from './voucher-historial';
import { Pasos } from './voucher-pasos';
import { VisorDocumento } from './voucher-visor';
import { ZonaCarga } from './voucher-zona-carga';

/*
 * PAGO CON VOUCHER · solo lectura. La IA (OpenAI, desde el servidor) rescata los datos del archivo y aquí se muestran.
 * No se registra ningún pago ni se guarda nada: las lecturas viven en memoria (services/lecturas-store.ts).
 */
const MAX_BYTES = 5 * 1024 * 1024;
const TIPOS = ['image/png', 'image/jpeg', 'application/pdf'];

export default function VoucherPage() {
  const { id = '' } = useParams();
  return <FlujoVoucher key={id} id={id} />;
}

function FlujoVoucher({ id }: { id: string }) {
  const [prestamo, setPrestamo] = useState<PrestamoDetalleApi | null>(null);
  const [judicial, setJudicial] = useState(false);
  const [error, setError] = useState<PrestamoApiError | null>(null);
  const [intento, setIntento] = useState(0);
  const [errorArchivo, setErrorArchivo] = useState<string | null>(null);
  const [elegida, setElegida] = useState<string | null>(null);
  const todas = useLecturas();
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

  const subir = (f: File | undefined) => {
    if (!f || !prestamo) return;
    setErrorArchivo(null);
    if (!TIPOS.includes(f.type)) { setErrorArchivo('Formato no admitido: adjunta una imagen PNG o JPG, o un PDF.'); return; }
    if (f.size > MAX_BYTES) { setErrorArchivo('El archivo supera el máximo de 5 MB.'); return; }
    setElegida(lecturasStore.leer(prestamo.id, f));
  };

  if (error) return <EmptyState icon={TriangleAlert} title="No se pudo preparar el voucher" description={error.message} action={<div className="flex gap-2"><Button asChild><Link to="/prestamos">Ver préstamos</Link></Button><Button variant="primary" onClick={() => setIntento((n) => n + 1)}>Reintentar</Button></div>} />;
  if (!prestamo) return <div role="status" aria-label="Cargando préstamo" className="space-y-4"><Skeleton className="h-10 w-72" /><Skeleton className="h-64 w-full" /></div>;
  const volver = { to: `/prestamos/${id}`, label: codigoPrestamo(prestamo.numero) };
  const alPrestamo = <Button asChild><Link to={`/prestamos/${id}`}>Volver al préstamo</Link></Button>;
  if (judicial || esRechazoExtrajudicial(activa?.error)) return (<><PageHeader back={volver} title="Pago con voucher bloqueado" /><AvisoExtrajudicial nombre={prestamo.clienteNombre} desde={prestamo.proximoVencimiento} acciones={alPrestamo} /></>);
  if (!prestamo.puedeOperar) return <EmptyState icon={TriangleAlert} title="Solo consulta" description="Leer vouchers requiere ser asesor de la sucursal del préstamo." action={alPrestamo} />;

  return (
    <>
      <PageHeader back={volver} title={`Pago con voucher · ${codigoPrestamo(prestamo.numero)}`}
        description={<>{prestamo.clienteNombre} · {prestamo.clienteTipoDocumento} {prestamo.clienteNumeroDocumento} · {prestamo.agenciaNombre}</>} />
      <p role="note" className="mb-5 flex items-start gap-2 rounded-control border border-info/30 bg-info-soft px-3 py-2 text-sm text-info-ink">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span><b className="font-semibold">Solo lectura.</b> No registra el pago ni comprueba que el dinero haya llegado. El archivo se envía a OpenAI para leerlo y el sistema no lo guarda.</span>
      </p>

      <Pasos actual={!activa ? 0 : activa.estado === 'lista' ? 2 : 1} />
      <ZonaCarga compacta={lista.length > 0} alElegir={subir} />
      {errorArchivo && <p role="alert" className="mb-5 rounded-control bg-danger-soft p-3 text-sm font-medium text-danger-ink">{errorArchivo}</p>}

      {activa && (
        <div className="grid items-start gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]">
          <div className="space-y-4">
            <VisorDocumento key={activa.id} l={activa} />
            <Historial lista={lista} activa={activa.id} elegir={setElegida} />
          </div>
          <div className="min-w-0">
            {activa.estado === 'leyendo' && <LecturaEnCurso key={activa.id} desde={activa.leidaEn} />}
            {activa.estado === 'error' && (
              <section role="alert" className="rounded-panel border border-danger/30 bg-danger-soft p-6 text-danger-ink">
                <h2 className="flex items-center gap-2 text-lg font-semibold"><TriangleAlert className="size-5" aria-hidden />No se pudo leer el archivo</h2>
                <p className="mt-1 text-sm">{activa.error?.message}</p>
                <Button className="mt-4" onClick={() => lecturasStore.reintentar(activa.id)}><RotateCw className="size-4" aria-hidden />Reintentar</Button>
              </section>
            )}
            {activa.estado === 'lista' && activa.datos && <TarjetaLectura key={activa.id} datos={activa.datos} />}
          </div>
        </div>
      )}
    </>
  );
}
