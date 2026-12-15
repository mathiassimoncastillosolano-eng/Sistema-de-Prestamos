import { Building2, CalendarCheck, CalendarClock, CircleCheck, Clock, Eye, FilePlus2, FilterX, Landmark, Layers, OctagonAlert, Scale, Search, SearchX, TriangleAlert, type LucideIcon } from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { DataTable } from '@/components/data-display/data-table';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { MonthPicker, nombreMes } from '@/components/ui/month-picker';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useUsuario } from '@/hooks/use-auth';
import { cn } from '@/lib/utils';
import { marcarExtrajudiciales } from './extrajudicial';
import { Revela } from '@/components/ui/revela';
import { VisorContratoPrestamo } from './loan-actions';
import { TarjetaPrestamo, columnasPrestamo, textoBusquedaPrestamo } from './loan-columns';
import { TEXTO_SENAL_PRESTAMO } from './senal';
import { useAccionesPrestamo } from './use-contrato';
import { PrestamoApiError, prestamosApi, type EstadoPrestamoApi, type ListadoCarteraApi, type SenalApi } from '@/services/prestamos-api';

type FiltroSenal = 'todos' | SenalApi | 'EXTRAJUDICIAL';
type Alcance = 'CARTERA' | 'TODOS';

const SENALES: SenalApi[] = ['ROJO', 'AMARILLO', 'VERDE', 'NEUTRO', 'NEGRO'];
const TODAS = 'todas';

/* Cada filtro usa el mismo icono que su etiqueta en la tabla: el color nunca va solo. */
const CHIP: Record<FiltroSenal, { icono: LucideIcon; icon: string; activo: string }> = {
  todos: { icono: Layers, icon: 'text-teal-ink', activo: 'border-brand bg-brand text-brand-ink' },
  ROJO: { icono: OctagonAlert, icon: 'text-danger-ink', activo: 'border-danger bg-danger-soft text-danger-ink' },
  AMARILLO: { icono: Clock, icon: 'text-warning-ink', activo: 'border-warning bg-warning-soft text-warning-ink' },
  VERDE: { icono: CalendarClock, icon: 'text-success-ink', activo: 'border-success bg-success-soft text-success-ink' },
  NEUTRO: { icono: CalendarCheck, icon: 'text-neutral-ink', activo: 'border-neutral bg-neutral-soft text-neutral-ink' },
  NEGRO: { icono: CircleCheck, icon: 'text-black dark:text-white', activo: 'border-black bg-black text-white dark:border-white/40' },
  EXTRAJUDICIAL: { icono: Scale, icon: 'text-ink', activo: 'border-ink bg-ink text-canvas' }
};

function Campo({ titulo, children, className }: { titulo: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <p aria-hidden className="mb-1.5 text-[0.6875rem] font-semibold uppercase tracking-[0.1em] text-ink-muted">{titulo}</p>
      {children}
    </div>
  );
}

/**
 * Cartera de préstamos. Vista inicial: la sucursal del asesor, todos sus asesores, las cuotas sin pagar del mes en curso y
 * todos los morosos (si ya pagó la cuota del mes, el préstamo no aparece hasta que se busca).
 * Nada se esconde sin avisar: arriba siempre se lee qué sucursal y período se ven y cuántos préstamos quedan fuera, y
 * «Todos los préstamos» muestra también pagados, futuros y extrajudiciales. El período filtra VENCIMIENTOS, no la fecha en
 * que se creó el préstamo. Ver otra sucursal es solo consulta: cobrar y registrar vouchers exige ser asesor de esa sucursal.
 * Al escribir en el buscador se busca en todo: todas las agencias, pagados y extrajudiciales incluidos.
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
  /* Al entrar no se marca ningún chip: la vista inicial no muestra todos los préstamos (solo el período y los morosos). */
  const [senalElegida, setSenalElegida] = useState(false);
  const [agenciaId, setAgenciaId] = useState<string | undefined>(undefined);
  const [periodo, setPeriodo] = useState<string | undefined>(undefined);
  const [alcance, setAlcance] = useState<Alcance>('CARTERA');
  /* Estado del préstamo calculado por el servidor (Vigente / En mora / Cancelado). '' = sin filtrar. No es la señal de color. */
  const [estado, setEstado] = useState<EstadoPrestamoApi | ''>('');
  /* Agencia que había antes de pasar a «Todos» (que cambia a todas las agencias): se recupera al volver a «Del período». */
  const [agenciaPrevia, setAgenciaPrevia] = useState<{ id: string | undefined } | null>(null);
  const buscando = q.trim() !== '';

  useEffect(() => {
    let vigente = true;
    setError(null);
    const filtro = { periodo, alcance, soloMios: solo, estado: estado || undefined };
    let pedido;
    if (buscando) pedido = prestamosApi.listarTodasLasAgencias({ alcance: 'TODOS', soloMios: solo, estado: estado || undefined });
    else if (agenciaId === TODAS) pedido = prestamosApi.listarTodasLasAgencias(filtro);
    else pedido = prestamosApi.listar({ ...filtro, agenciaId });
    pedido
      .then((l) => { if (vigente) setDatos(l); })
      .catch((e: unknown) => { if (vigente) setError(e instanceof PrestamoApiError ? e.message : 'No se pudo cargar el listado de préstamos.'); });
    return () => { vigente = false; };
  }, [intento, agenciaId, periodo, alcance, solo, buscando, estado]);

  /* Los extrajudiciales tienen su propio estado: no cuentan en los indicadores ni en los demás filtros. */
  const todas = useMemo(() => marcarExtrajudiciales(datos?.prestamos ?? [], datos?.fechaCorte), [datos]);
  const extrajudiciales = useMemo(() => todas.filter((p) => p.situacionJudicial === 'EXTRAJUDICIAL'), [todas]);
  /* Si el usuario busca, los extrajudiciales salen junto con el resto para que los encuentre. */
  const filas = useMemo(() => (buscando ? todas : todas.filter((p) => p.situacionJudicial !== 'EXTRAJUDICIAL')), [todas, buscando]);
  /*
   * «Todos» es la vista inicial (regla del criterio 1): cuotas del período por cobrar y morosos. Los chips de color cuentan
   * y muestran TODOS los préstamos activos que cumplen su condición, aunque no estén en la vista inicial
   * (p. ej. «Pagado»: ya pagó la cuota del mes; «Al día»: su próxima cuota vence más adelante).
   */
  const vistaInicial = useMemo(() => filas.filter((p) => p.enVistaInicial !== false), [filas]);
  const conSenal = useCallback((s: SenalApi) => filas.filter((p) => p.senal === s), [filas]);
  const visibles = senal === 'EXTRAJUDICIAL' ? extrajudiciales : senal === 'todos' ? vistaInicial : conSenal(senal);
  const verJudicial = senal === 'EXTRAJUDICIAL';
  const hayFiltros = !!q || solo || senal !== 'todos' || alcance !== 'CARTERA' || estado !== '';
  const opciones = useMemo(() => [
    { value: 'todos' as const, label: <>Todos <span className="num text-xs opacity-70">{vistaInicial.length}</span></> },
    ...SENALES.map((s) => ({ value: s, label: <>{TEXTO_SENAL_PRESTAMO[s]} <span className="num text-xs opacity-70">{conSenal(s).length}</span></> })),
    { value: 'EXTRAJUDICIAL' as const, label: <>Extrajudicial <span className="num text-xs opacity-70">{extrajudiciales.length}</span></> }
  ], [vistaInicial, conSenal, extrajudiciales]);
  const periodoActual = datos?.periodo ?? periodo ?? '';
  const cargando = datos === null && !error;

  /** «Todos» no filtra por período: muestra todas las agencias y deja el período sin elegir para no confundir. */
  const cambiarAlcance = (a: Alcance, periodoNuevo?: string) => {
    setDatos(null);
    if (a === 'TODOS') {
      if (alcance !== 'TODOS') setAgenciaPrevia({ id: agenciaId });
      setAgenciaId(TODAS);
    } else {
      if (agenciaPrevia) setAgenciaId(agenciaPrevia.id);
      setAgenciaPrevia(null);
      if (periodoNuevo) setPeriodo(periodoNuevo);
    }
    setAlcance(a);
  };

  const fuera = datos ? datos.totalSucursal - datos.mostrados : 0;
  const todasLasAgencias = !!datos && datos.agenciaId === null;
  const hayCambios = !!q || solo || senal !== 'todos' || alcance !== 'CARTERA' || agenciaId !== undefined || periodo !== undefined || estado !== '';
  const limpiar = () => {
    if (buscando || solo || alcance !== 'CARTERA' || agenciaId !== undefined || periodo !== undefined || estado !== '') setDatos(null);
    setQ(''); setSolo(false); setSenal('todos'); setSenalElegida(false); setAlcance('CARTERA'); setAgenciaId(undefined); setPeriodo(undefined); setAgenciaPrevia(null); setEstado('');
  };

  return (
    <>
      <Revela i={0}><PageHeader title="Préstamos" description="Seguimiento de cobranza de tu cartera."
        actions={<Button variant="primary" onClick={() => navigate('/solicitud')}><FilePlus2 className="size-4" />Nueva solicitud</Button>} /></Revela>

      <Revela i={1}>
      <div role="search" aria-label="Filtros de la cartera" className="mb-4 overflow-hidden rounded-panel border border-line bg-surface shadow-card">
        <div aria-hidden className="h-1 bg-gradient-to-r from-brand via-teal to-teal/20" />
        <div className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-[14rem] flex-1 [&_input]:h-12 [&_input]:text-base">
              <Input type="search" aria-label="Buscar préstamos" placeholder="Buscar por código, cliente o documento" prefix={<Search className="size-5 text-teal-ink" />} value={q}
                onChange={(e) => { if ((e.target.value.trim() !== '') !== buscando) setDatos(null); setQ(e.target.value); }} />
            </div>
            {hayCambios && (
              <Button variant="ghost" onClick={limpiar} className="animate-pop"><FilterX className="size-4" aria-hidden />Limpiar filtros</Button>
            )}
          </div>

          <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1.1fr)_minmax(0,1fr)_auto_auto]">
            <Campo titulo="Agencia">
              <div className="relative [&_button]:h-11 [&_button]:pl-10 sm:[&_button]:h-11">
                <Building2 aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 z-10 size-4 -translate-y-1/2 text-teal-ink" />
                <Select id="filtro-sucursal" aria-label="Sucursal" value={agenciaId === TODAS || todasLasAgencias ? TODAS : datos?.agenciaId ?? ''} loading={cargando}
                  onChange={(e) => { setDatos(null); setAgenciaPrevia(null); setAgenciaId(e.target.value); }} placeholder="Cargando agencias…">
                  <option value={TODAS}>Todas las agencias</option>
                  {datos?.agencias.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
                </Select>
              </div>
            </Campo>
            <Campo titulo="Período de vencimiento">
              <MonthPicker className="h-11 w-full" value={alcance === 'TODOS' ? '' : periodoActual} hoy={datos?.fechaCorte.slice(0, 7)}
                disabled={alcance === 'CARTERA' && !periodoActual} placeholder="Seleccionar período"
                onChange={(p) => { if (alcance === 'TODOS') cambiarAlcance('CARTERA', p); else { setDatos(null); setPeriodo(p); } }} />
            </Campo>
            <Campo titulo="Estado del préstamo">
              <div className="[&_button]:h-11">
                <Select id="filtro-estado" aria-label="Estado del préstamo" value={estado}
                  onChange={(e) => { setDatos(null); setEstado(e.target.value as EstadoPrestamoApi | ''); }}>
                  <option value="">Todos los estados</option>
                  <option value="Vigente">Vigente</option>
                  <option value="En mora">En mora</option>
                  <option value="Cancelado">Cancelado</option>
                </Select>
              </div>
            </Campo>
            <Campo titulo="Mostrar">
              <Segmented<Alcance> aria-label="Qué mostrar" fill className="xl:w-56" value={alcance} onValueChange={(a) => cambiarAlcance(a)}
                options={[{ value: 'CARTERA' as const, label: 'Del período' }, { value: 'TODOS' as const, label: 'Todos' }]} />
            </Campo>
            <Campo titulo="Asesor">
              <Switch className="h-11 w-full" checked={solo} onChange={(e) => { setDatos(null); setSolo(e.target.checked); }}>Solo mis préstamos</Switch>
            </Campo>
          </div>
        </div>

        <div className="border-t border-line bg-surface-2/50 px-4 py-3 sm:px-5">
          <div role="radiogroup" aria-label="Filtrar por señal" className="flex flex-wrap gap-2">
            {opciones.map((o) => {
              const activo = senal === o.value && (o.value !== 'todos' || senalElegida);
              const { icono: Icono, icon, activo: tono } = CHIP[o.value];
              return (
                <motion.button key={o.value} type="button" role="radio" aria-checked={activo} onClick={() => { setSenal(o.value); setSenalElegida(true); }}
                  whileHover={{ y: -2 }} whileTap={{ scale: 0.96 }}
                  className={cn('inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-teal/30',
                    activo ? cn(tono, 'font-semibold shadow-pop') : 'border-line bg-surface text-ink-muted shadow-card hover:border-line-strong hover:text-ink')}>
                  <Icono aria-hidden className={cn('size-4', !activo && icon)} />
                  {o.label}
                </motion.button>
              );
            })}
          </div>
        </div>
      </div>
      </Revela>

      <Revela i={2}>
      <p aria-live="polite" className="mb-3 min-h-5 text-sm text-ink-muted">
        {datos && <><b className="num font-semibold text-ink">{visibles.length}</b> en {todasLasAgencias ? 'todas las agencias' : datos.agenciaNombre} · {buscando ? 'búsqueda en todos los préstamos (pagados y extrajudiciales incluidos)' : datos.alcance === 'CARTERA' ? (estado === 'Cancelado' ? <>cancelados en {nombreMes(datos.periodo)}</> : <>vencimientos de {nombreMes(datos.periodo)} y morosos</>) : 'todos los préstamos'}</>}
      </p>

      {datos && (todasLasAgencias || !datos.puedeOperar) && (
        <p role="note" className="mb-3 flex items-center gap-2 rounded-control bg-info-soft px-3 py-2 text-sm text-info-ink">
          <Eye className="size-4 shrink-0" aria-hidden />
          {usuario.rol === 'gerencia' ? 'Gerencia consulta la cartera: no registra cobros ni vouchers.'
            : todasLasAgencias ? 'Estás viendo todas las agencias: solo puedes cobrar y registrar vouchers en la tuya.'
              : 'Estás consultando otra sucursal: puedes ver préstamos, contratos y comprobantes, pero no modificarlos.'}
        </p>
      )}

      {verJudicial && (
        <p role="note" className="mb-3 flex items-center gap-2 rounded-control border border-line-strong bg-surface px-3 py-2 text-sm text-ink">
          <Scale className="size-4 shrink-0" aria-hidden />Clientes con más de 12 meses de impago: solo consulta. No admiten cobros, vouchers ni nuevos préstamos.
        </p>
      )}

      <Card className="overflow-hidden">
        {error ? (
          <EmptyState icon={TriangleAlert} title="No se pudo cargar el listado" description={error} action={<Button variant="primary" onClick={() => setIntento((n) => n + 1)}>Reintentar</Button>} />
        ) : (
          <DataTable data={visibles} columns={columnas} getRowId={(p) => p.id} busqueda={q} tamanoPagina={10} cargando={cargando}
            textoBusqueda={textoBusquedaPrestamo}
            ordenInicial={[{ id: 'estado', desc: false }]} alAbrir={(p) => navigate(`/prestamos/${p.id}`)} tarjeta={(p) => <TarjetaPrestamo p={p} acciones={acciones} />}
            tablaDesde="(min-width: 1240px)" claseTarjetas="md:grid md:grid-cols-2 md:divide-y-0 md:gap-px md:bg-line"
            etiqueta="Listado de préstamos" unidad="préstamos"
            vacio={hayFiltros
              ? <EmptyState icon={SearchX} title="No hay préstamos con estos filtros" description="Quita algún filtro, cambia la búsqueda o elige «Todos los préstamos»." action={<Button onClick={() => { setQ(''); setSolo(false); setSenal('todos'); cambiarAlcance('TODOS'); }}>Ver todos los préstamos</Button>} />
              : <EmptyState icon={Landmark} title="Sin vencimientos ni morosos en este período" description="Cambia el período o elige «Todos los préstamos» para ver también pagados y futuros." action={<Button onClick={() => cambiarAlcance('TODOS')}>Ver todos los préstamos</Button>} />} />
        )}
      </Card>
      {datos && datos.alcance === 'CARTERA' && fuera > 0 && !error && (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 text-sm text-ink-muted">
          <span className="num">{fuera}</span> {fuera === 1 ? 'préstamo más queda fuera' : 'préstamos más quedan fuera'} del período (pagados, futuros o sin vencimiento este mes).
          <button type="button" onClick={() => cambiarAlcance('TODOS')} className="font-medium text-teal-ink underline-offset-2 hover:underline">Ver todos</button>
        </p>
      )}
      {!verJudicial && !buscando && extrajudiciales.length > 0 && !error && (
        <p className="mt-2 flex flex-wrap items-center gap-x-2 text-sm text-ink-muted">
          <Scale className="size-3.5" aria-hidden /><span className="num">{extrajudiciales.length}</span> {extrajudiciales.length === 1 ? 'préstamo extrajudicial se muestra aparte.' : 'préstamos extrajudiciales se muestran aparte.'}
          <button type="button" onClick={() => setSenal('EXTRAJUDICIAL')} className="font-medium text-teal-ink underline-offset-2 hover:underline">Ver extrajudiciales</button>
        </p>
      )}
      </Revela>
      <VisorContratoPrestamo acciones={acciones} />
    </>
  );
}