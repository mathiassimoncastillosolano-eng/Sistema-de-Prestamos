import { Check, CloudUpload, FileText, Loader2, RotateCw, ScanLine, ShieldCheck, Sparkles, TriangleAlert, X } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { AvisoExtrajudicial, clienteEsExtrajudicial, esRechazoExtrajudicial } from '@/features/loans/extrajudicial';
import { codigoPrestamo } from '@/features/loans/loan-utils';
import { cn } from '@/lib/utils';
import { lecturasStore, useLecturas, type Lectura } from '@/services/lecturas-store';
import { PrestamoApiError, prestamosApi, type PrestamoDetalleApi } from '@/services/prestamos-api';
import { importe, TarjetaLectura } from './tarjeta-lectura';

/*
 * PAGO CON VOUCHER · solo lectura. La IA (OpenAI, desde el servidor) rescata los datos del archivo y aquí se muestran.
 * No se registra ningún pago ni se guarda nada: las lecturas viven en memoria (services/lecturas-store.ts).
 */
const MAX_BYTES = 5 * 1024 * 1024;
const TIPOS = ['image/png', 'image/jpeg', 'application/pdf'];

/** Miniatura del archivo; durante el análisis lo recorre un haz de lectura. */
function Documento({ l }: { l: Lectura }) {
  const pdf = l.archivo.type === 'application/pdf';
  return (
    <figure className="relative overflow-hidden rounded-panel border border-line bg-[#0b1830]">
      <div className="grid h-80 place-items-center p-4">
        {l.url && !pdf
          ? <img src={l.url} alt={`Voucher adjunto ${l.archivo.name}`} className="max-h-72 max-w-full rounded-lg object-contain" />
          : <FileText className="size-20 text-white/40" aria-hidden />}
      </div>
      {l.estado === 'leyendo' && <span aria-hidden className="voucher-haz" />}
      <figcaption className="flex items-center justify-between gap-3 border-t border-white/10 px-4 py-2 text-xs text-[#b9c9dc]">
        <span className="truncate">{l.archivo.name}</span>
        {l.url && <a href={l.url} target="_blank" rel="noreferrer" className="shrink-0 font-semibold text-[#2fe0c8] hover:underline">Ver original</a>}
      </figcaption>
    </figure>
  );
}

const resumen = (l: Lectura) => {
  if (l.estado === 'leyendo') return 'Leyendo…';
  if (l.estado === 'error') return 'No se pudo leer';
  if (!l.datos?.esComprobante) return 'No es un comprobante';
  return [importe(l.datos), l.datos.emisorNombre].filter(Boolean).join(' · ') || 'Datos leídos';
};

function Historial({ lista, activa, elegir }: { lista: Lectura[]; activa: string; elegir: (id: string) => void }) {
  return (
    <nav aria-label="Vouchers leídos" className="rounded-panel border border-line bg-surface p-3 shadow-card">
      <p className="px-1 pb-2 text-xs font-semibold text-ink-muted">Leídos en esta sesión · se borran al recargar</p>
      <ul className="space-y-1.5">
        {lista.map((l) => (
          <li key={l.id} className={cn('flex items-center gap-1 rounded-control border', l.id === activa ? 'border-teal bg-teal-soft' : 'border-line')}>
            <button type="button" aria-current={l.id === activa ? 'true' : undefined} onClick={() => elegir(l.id)} className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left">
              <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-muted">
                {l.estado === 'leyendo' ? <Loader2 className="size-4 animate-spin" /> : l.estado === 'error' ? <TriangleAlert className="size-4 text-danger-ink" /> : <Check className="size-4 text-teal-ink" />}
              </span>
              <span className="min-w-0">
                <span className="num block truncate text-sm font-semibold text-ink">{resumen(l)}</span>
                <span className="block truncate text-xs text-ink-muted">{l.archivo.name}</span>
              </span>
            </button>
            <Button size="iconSm" variant="ghost" aria-label={`Quitar ${l.archivo.name}`} onClick={() => lecturasStore.quitar(l.id)}><X className="size-4" aria-hidden /></Button>
          </li>
        ))}
      </ul>
    </nav>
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
  const [intento, setIntento] = useState(0);
  const [errorArchivo, setErrorArchivo] = useState<string | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [elegida, setElegida] = useState<string | null>(null);
  const entrada = useRef<HTMLInputElement>(null);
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
  const soltar = (e: DragEvent) => { e.preventDefault(); setArrastrando(false); subir(e.dataTransfer.files[0]); };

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

      <section aria-label="Subir voucher" onDragOver={(e) => { e.preventDefault(); setArrastrando(true); }} onDragLeave={() => setArrastrando(false)} onDrop={soltar}
        className={cn('mb-5 flex animate-rise rounded-panel border-2 border-dashed transition-all duration-200',
          lista.length ? 'flex-wrap items-center justify-between gap-3 px-5 py-4' : 'flex-col items-center px-6 py-14 text-center',
          arrastrando ? 'border-teal bg-teal-soft' : 'border-line-strong bg-gradient-to-b from-teal-soft/40 to-transparent')}>
        {!lista.length && <span aria-hidden className="grid size-16 place-items-center rounded-2xl bg-brand text-brand-ink shadow-pop"><CloudUpload className="size-8" /></span>}
        <div>
          <h2 className={cn('font-semibold text-ink', lista.length ? 'text-sm' : 'mt-4 text-xl')}>{arrastrando ? 'Suéltalo aquí' : lista.length ? '¿Otro voucher?' : 'Arrastra el voucher del cliente'}</h2>
          <p className="mt-1 text-sm text-ink-muted">Foto, captura o PDF · PNG, JPG o PDF de hasta 5 MB</p>
        </div>
        <input ref={entrada} type="file" accept={TIPOS.join(',')} className="sr-only" aria-label="Archivo del voucher" onChange={(e) => { subir(e.target.files?.[0]); e.target.value = ''; }} />
        <Button className={lista.length ? '' : 'mt-5'} variant="primary" onClick={() => entrada.current?.click()}><ScanLine className="size-4" aria-hidden />Elegir archivo</Button>
      </section>
      {errorArchivo && <p role="alert" className="mb-5 rounded-control bg-danger-soft p-3 text-sm font-medium text-danger-ink">{errorArchivo}</p>}

      {activa && (
        <div className="grid items-start gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]">
          <div className="space-y-4">
            <Documento l={activa} />
            <Historial lista={lista} activa={activa.id} elegir={setElegida} />
          </div>
          <div className="min-w-0">
            {activa.estado === 'leyendo' && (
              <section role="status" aria-label="Leyendo voucher" className="rounded-panel border border-line bg-surface p-6 shadow-card">
                <p className="flex items-center gap-2 text-lg font-semibold text-ink"><Sparkles className="size-5 text-teal-ink" aria-hidden />Leyendo el comprobante con IA…</p>
                <p className="mt-1 text-sm text-ink-muted">Puede tardar unos segundos. Puedes cambiar de pantalla: la lectura continúa.</p>
                <div aria-hidden className="mt-5 space-y-3"><Skeleton className="h-16 w-full" /><Skeleton className="h-32 w-full" /><Skeleton className="h-24 w-full" /></div>
              </section>
            )}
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
