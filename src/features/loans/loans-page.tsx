import { Eye, FilePlus2, Flame, Landmark, OctagonAlert, Search, SearchX, TriangleAlert, Wallet } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DataTable } from '@/components/data-display/data-table';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { MonthPicker } from '@/components/ui/month-picker';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useUsuario } from '@/hooks/use-auth';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { PrestamoApiError, prestamosApi, type ListadoCarteraApi, type SenalApi } from '@/services/prestamos-api';
import { VisorContratoPrestamo } from './loan-actions';
import { TarjetaPrestamo, columnasPrestamo, textoBusquedaPrestamo } from './loan-columns';
import { TEXTO_SENAL_PRESTAMO } from './senal';
import { useAccionesPrestamo } from './use-contrato';

type FiltroSenal = 'todos' | SenalApi;
type Alcance = 'CARTERA' | 'TODOS';

const SENALES: SenalApi[] = ['ROJO', 'AMARILLO', 'VERDE', 'NEUTRO', 'NEGRO'];
const PUNTO: Record<SenalApi, string> = { ROJO: 'bg-danger', AMARILLO: 'bg-warning', VERDE: 'bg-success', NEUTRO: 'bg-neutral', NEGRO: 'bg-ink' };

function Indicador({ icono: Icono, etiqueta, valor, pie, tono }: { icono: typeof Landmark; etiqueta: string; valor: string | null; pie: string; tono?: 'alerta' }) {
  return (
    <div className="rounded-card border border-line bg-surface p-4 shadow-card">
      <div className="flex items-center gap-2.5">
        <span aria-hidden className={cn('grid size-8 place-items-center rounded-lg', tono === 'alerta' ? 'bg-danger-soft text-danger-ink' : 'bg-teal-soft text-teal-ink')}><Icono className="size-4" /></span>
        <p className="text-xs font-medium text-ink-muted">{etiqueta}</p>
      </div>
      {valor === null ? <Skeleton className="mt-3 h-7 w-28" /> : <p className="num mt-2.5 text-[1.375rem] font-semibold leading-7 tracking-tight text-ink">{valor}</p>}
      <p className="mt-0.5 truncate text-xs text-ink-muted">{pie || '\u00a0'}</p>
    </div>
  );
}

/**
 * Cartera de préstamos. Vista inicial: la sucursal del asesor, todos sus asesores, el mes en curso y todos los morosos.
 * Nada se esconde sin avisar: arriba siempre se lee qué sucursal y período se ven y cuántos préstamos quedan fuera, y
 * «Todos los préstamos» muestra también pagados, futuros y extrajudiciales. El período filtra VENCIMIENTOS, no la fecha en
 * que se creó el préstamo. Ver otra sucursal es solo consulta: cobrar y registrar vouchers exige ser asesor de esa sucursal.
 */
export default function LoansPage() {
  const navigate = useNavigate();
  const usuario = useUsuario();
  const acciones = useAccionesPrestamo();
  const columnas = useMemo(() => columnasPrestamo(acciones), [acciones.ocupado]); // eslint-disable-line react-hooks/exhaustive-deps
  const [datos, setDatos] = useState<ListadoCarteraApi | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const [q, setQ] = useState('');
  const [solo, setSolo] = useState(false);
  const [senal, setSenal] = useState<FiltroSenal>('todos');
  const [agenciaId, setAgenciaId] = useState<string | undefined>(undefined);
  const [periodo, setPeriodo] = useState<string | undefined>(undefined);
  const [alcance, setAlcance] = useState<Alcance>('CARTERA');

  useEffect(() => {
    let vigente = true;
    setError(null);
    prestamosApi.listar({ agenciaId, periodo, alcance, soloMios: solo })
      .then((l) => { if (vigente) setDatos(l); })
      .catch((e: unknown) => { if (vigente) setError(e instanceof PrestamoApiError ? e.message : 'No se pudo cargar el listado de préstamos.'); });
    return () => { vigente = false; };
  }, [intento, agenciaId, periodo, alcance, solo]);

  const filas = datos?.prestamos ?? [];
  const hayFiltros = !!q || solo || senal !== 'todos' || alcance !== 'CARTERA';
  const filtros = useMemo(() => (senal === 'todos' ? [] : [{ id: 'estado', value: senal }]), [senal]);
  const opciones = useMemo(() => [
    { value: 'todos' as const, label: <>Todos <span className="num text-xs opacity-70">{filas.length}</span></> },
    ...SENALES.map((s) => ({ value: s, label: <>{TEXTO_SENAL_PRESTAMO[s]} <span className="num text-xs opacity-70">{filas.filter((p) => p.senal === s).length}</span></> }))
  ], [filas]);
  const periodoActual = datos?.periodo ?? periodo ?? '';
  const cargando = datos === null && !error;

  const totales = useMemo(() => ({
    deuda: filas.reduce((a, p) => a + p.deudaTotal, 0),
    mora: filas.reduce((a, p) => a + p.moraPendiente, 0),
    atraso: filas.filter((p) => p.senal === 'ROJO').length
  }), [filas]);
  const fuera = datos ? datos.totalSucursal - datos.mostrados : 0;

  return (
    <>
      <PageHeader title="Préstamos" description="Seguimiento de cobranza de tu cartera."
        actions={<Button variant="primary" onClick={() => navigate('/solicitud')}><FilePlus2 className="size-4" />Nueva solicitud</Button>} />

      <section aria-label="Resumen de la cartera" className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador icono={Landmark} etiqueta="Préstamos" valor={cargando ? null : String(filas.length)} pie={datos ? (datos.alcance === 'CARTERA' ? 'En el período y morosos' : 'Todos los registrados') : ''} />
        <Indicador icono={Wallet} etiqueta="Deuda total" valor={cargando ? null : money(totales.deuda)} pie="Cuotas + mora" />
        <Indicador icono={Flame} tono="alerta" etiqueta="Mora pendiente" valor={cargando ? null : money(totales.mora)} pie="Devengada hasta ayer" />
        <Indicador icono={OctagonAlert} tono="alerta" etiqueta="Con atraso" valor={cargando ? null : String(totales.atraso)} pie="Préstamos con cuotas vencidas" />
      </section>

      <div role="search" aria-label="Filtros de la cartera" className="mb-3 flex flex-wrap items-center gap-2.5">
        <div className="min-w-[14rem] flex-1 basis-64">
          <Input type="search" aria-label="Buscar préstamos" placeholder="Buscar por código, cliente o documento" prefix={<Search className="size-4" />} value={q} onChange={(e) => setQ(e.target.value)} className="sm:h-10" />
        </div>
        <div className="w-full sm:w-56">
          <Select id="filtro-sucursal" aria-label="Sucursal" value={datos?.agenciaId ?? ''} loading={cargando} className="sm:h-10"
            onChange={(e) => { setDatos(null); setAgenciaId(e.target.value || undefined); }} placeholder="Todas las sucursales">
            {datos?.agencias.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
          </Select>
        </div>
        <MonthPicker value={periodoActual} hoy={datos?.fechaCorte.slice(0, 7)} disabled={!periodoActual}
          onChange={(p) => { setDatos(null); setPeriodo(p); }} />
        <Segmented<Alcance> aria-label="Qué mostrar" size="sm" value={alcance} onValueChange={(a) => { setDatos(null); setAlcance(a); }}
          options={[{ value: 'CARTERA' as const, label: 'Del período' }, { value: 'TODOS' as const, label: 'Todos' }]} />
        <Switch checked={solo} onChange={(e) => { setDatos(null); setSolo(e.target.checked); }}>Solo mis préstamos</Switch>
      </div>

      {datos && !datos.puedeOperar && (
        <p role="note" className="mb-3 flex items-center gap-2 rounded-control bg-info-soft px-3 py-2 text-sm text-info-ink">
          <Eye className="size-4 shrink-0" aria-hidden />
          {usuario.rol === 'gerencia' ? 'Gerencia consulta la cartera: no registra cobros ni vouchers.' : 'Estás consultando otra sucursal: puedes ver préstamos, contratos y comprobantes, pero no modificarlos.'}
        </p>
      )}

      <div role="radiogroup" aria-label="Filtrar por señal" className="mb-4 flex flex-wrap gap-2">
        {opciones.map((o) => {
          const activo = senal === o.value;
          return (
            <button key={o.value} type="button" role="radio" aria-checked={activo} onClick={() => setSenal(o.value)}
              className={cn('inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-teal/30',
                activo ? 'border-transparent bg-brand text-brand-ink shadow-card' : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink')}>
              {o.value !== 'todos' && <span aria-hidden className={cn('size-2 rounded-full', PUNTO[o.value as SenalApi])} />}
              {o.label}
            </button>
          );
        })}
      </div>

      <Card className="overflow-hidden">
        {error ? (
          <EmptyState icon={TriangleAlert} title="No se pudo cargar el listado" description={error} action={<Button variant="primary" onClick={() => setIntento((n) => n + 1)}>Reintentar</Button>} />
        ) : (
          <DataTable data={filas} columns={columnas} getRowId={(p) => p.id} busqueda={q} filtros={filtros} tamanoPagina={10} cargando={cargando}
            textoBusqueda={textoBusquedaPrestamo}
            ordenInicial={[{ id: 'estado', desc: false }]} alAbrir={(p) => navigate(`/prestamos/${p.id}`)} tarjeta={(p) => <TarjetaPrestamo p={p} acciones={acciones} />}
            etiqueta="Listado de préstamos" unidad="préstamos"
            vacio={hayFiltros
              ? <EmptyState icon={SearchX} title="No hay préstamos con estos filtros" description="Quita algún filtro, cambia la búsqueda o elige «Todos los préstamos»." action={<Button onClick={() => { setQ(''); setSolo(false); setSenal('todos'); setAlcance('TODOS'); }}>Ver todos los préstamos</Button>} />
              : <EmptyState icon={Landmark} title="Sin vencimientos ni morosos en este período" description="Cambia el período o elige «Todos los préstamos» para ver también pagados y futuros." action={<Button onClick={() => setAlcance('TODOS')}>Ver todos los préstamos</Button>} />} />
        )}
      </Card>
      {datos && datos.alcance === 'CARTERA' && fuera > 0 && !error && (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 text-sm text-ink-muted">
          <span className="num">{fuera}</span> {fuera === 1 ? 'préstamo más queda fuera' : 'préstamos más quedan fuera'} del período (pagados, futuros o sin vencimiento este mes).
          <button type="button" onClick={() => { setDatos(null); setAlcance('TODOS'); }} className="font-medium text-teal-ink underline-offset-2 hover:underline">Ver todos</button>
        </p>
      )}
      <VisorContratoPrestamo acciones={acciones} />
    </>
  );
}
