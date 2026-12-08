import { ChevronLeft, ChevronRight, Eye, FilePlus2, Landmark, Search, SearchX, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DataTable } from '@/components/data-display/data-table';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { Select } from '@/components/ui/select';
import { useUsuario } from '@/hooks/use-auth';
import { fecha } from '@/lib/dates';
import { PrestamoApiError, prestamosApi, type ListadoCarteraApi, type SenalApi } from '@/services/prestamos-api';
import { VisorContratoPrestamo } from './loan-actions';
import { TarjetaPrestamo, columnasPrestamo, textoBusquedaPrestamo } from './loan-columns';
import { TEXTO_SENAL_PRESTAMO } from './senal';
import { useAccionesPrestamo } from './use-contrato';

type FiltroSenal = 'todos' | SenalApi;
type Alcance = 'CARTERA' | 'TODOS';

const SENALES: SenalApi[] = ['ROJO', 'AMARILLO', 'VERDE', 'NEUTRO', 'NEGRO'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const nombrePeriodo = (p: string) => `${MESES[Number(p.slice(5, 7)) - 1] ?? ''} ${p.slice(0, 4)}`;
const moverPeriodo = (p: string, n: number) => {
  const d = new Date(Number(p.slice(0, 4)), Number(p.slice(5, 7)) - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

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
    { value: 'todos' as const, label: <>Todos <span className="num ml-1 text-xs opacity-70">{filas.length}</span></> },
    ...SENALES.map((s) => ({ value: s, label: <>{TEXTO_SENAL_PRESTAMO[s]} <span className="num ml-1 text-xs opacity-70">{filas.filter((p) => p.senal === s).length}</span></> }))
  ], [filas]);
  const periodoActual = datos?.periodo ?? periodo ?? '';
  const cargando = datos === null && !error;

  return (
    <>
      <PageHeader title="Préstamos" description="Cartera por sucursal y período de vencimiento. Cada préstamo muestra su señal de cobranza con texto, no solo con color."
        actions={<Button variant="primary" onClick={() => navigate('/solicitud')}><FilePlus2 className="size-4" />Nueva solicitud</Button>} />

      <Card className="mb-4 p-4" aria-label="Filtros de la cartera">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_auto]">
          <div>
            <label htmlFor="filtro-sucursal" className="mb-1.5 block text-xs font-medium text-ink-muted">Sucursal</label>
            <Select id="filtro-sucursal" value={datos?.agenciaId ?? ''} loading={cargando} onChange={(e) => { setDatos(null); setAgenciaId(e.target.value || undefined); }} placeholder="Todas las sucursales">
              {datos?.agencias.map((a) => <option key={a.id} value={a.id}>{a.nombre}{a.propia ? ' (la tuya)' : ''}</option>)}
            </Select>
          </div>
          <div>
            <span id="etq-periodo" className="mb-1.5 block text-xs font-medium text-ink-muted">Período de vencimientos</span>
            <div role="group" aria-labelledby="etq-periodo" className="flex items-center gap-1.5">
              <Button size="sm" aria-label="Mes anterior" disabled={!periodoActual} onClick={() => { setDatos(null); setPeriodo(moverPeriodo(periodoActual, -1)); }}><ChevronLeft className="size-4" /></Button>
              <DatePicker className="min-w-0 flex-1" aria-label="Elegir el mes del período" value={periodoActual ? `${periodoActual}-01` : ''} hoy={datos?.fechaCorte}
                onChange={(v) => { if (v) { setDatos(null); setPeriodo(v.slice(0, 7)); } }} placeholder={periodoActual ? nombrePeriodo(periodoActual) : 'Elegir mes'} />
              <Button size="sm" aria-label="Mes siguiente" disabled={!periodoActual} onClick={() => { setDatos(null); setPeriodo(moverPeriodo(periodoActual, 1)); }}><ChevronRight className="size-4" /></Button>
            </div>
            <p className="mt-1 text-xs text-ink-muted">{periodoActual ? <>Período visible: <b className="font-medium capitalize text-ink">{nombrePeriodo(periodoActual)}</b></> : ' '}</p>
          </div>
          <div className="flex flex-col justify-between gap-3">
            <div>
              <span aria-hidden className="mb-1.5 block text-xs font-medium text-ink-muted">Qué mostrar</span>
              <Segmented<Alcance> aria-label="Qué mostrar" size="sm" value={alcance} onValueChange={(a) => { setDatos(null); setAlcance(a); }}
                options={[{ value: 'CARTERA' as const, label: 'Cartera del período' }, { value: 'TODOS' as const, label: 'Todos los préstamos' }]} />
            </div>
            <Checkbox checked={solo} onChange={(e) => { setDatos(null); setSolo(e.target.checked); }}>Solo mis préstamos</Checkbox>
          </div>
        </div>

        <p role="status" aria-live="polite" className="mt-4 border-t border-line pt-3 text-sm text-ink-muted">
          {datos ? (
            <>
              <b className="font-semibold text-ink">{datos.agenciaNombre ?? 'Todas las sucursales'}</b>
              {' · '}{solo ? 'solo tus préstamos' : 'todos los asesores'}
              {' · '}<span className="num font-medium text-ink">{datos.mostrados} de {datos.totalSucursal}</span> préstamos
              {datos.alcance === 'CARTERA'
                ? <> (vencimientos de <span className="capitalize">{nombrePeriodo(datos.periodo)}</span> y todos los morosos; {datos.totalSucursal - datos.mostrados} quedan fuera: pagados, futuros o sin vencimiento en el período)</>
                : <> (sin exclusiones: incluye pagados, futuros y extrajudiciales)</>}
              {'. '}Corte de hoy: <span className="num">{fecha(datos.fechaCorte)}</span>, semana del <span className="num">{fecha(datos.semanaDesde)}</span> al <span className="num">{fecha(datos.semanaHasta)}</span>.
            </>
          ) : 'Cargando cartera…'}
        </p>
        {datos && !datos.puedeOperar && (
          <p className="mt-2 flex items-center gap-2 rounded-control bg-info-soft px-3 py-2 text-sm text-info-ink">
            <Eye className="size-4 shrink-0" aria-hidden />
            {usuario.rol === 'gerencia' ? 'Gerencia consulta la cartera: no registra cobros ni vouchers.' : 'Estás consultando otra sucursal: puedes ver préstamos, contratos y comprobantes, pero no modificarlos.'}
          </p>
        )}
      </Card>

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="w-full lg:max-w-sm"><Input type="search" aria-label="Buscar préstamos" placeholder="Buscar por código, cliente o documento" prefix={<Search className="size-4" />} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      <div className="mb-4">
        <Segmented aria-label="Filtrar por señal" size="sm" value={senal} onValueChange={setSenal} options={opciones} className="sm:w-full" />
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
      <VisorContratoPrestamo acciones={acciones} />
    </>
  );
}
