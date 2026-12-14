import {
  flexRender, getCoreRowModel, getFilteredRowModel, getPaginationRowModel, getSortedRowModel, useReactTable,
  type ColumnDef, type ColumnFiltersState, type SortingState
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Revela, useCascadaEntrada } from '@/components/ui/revela';
import { Skeleton } from '@/components/ui/skeleton';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn, normalizar } from '@/lib/utils';

/* Referencias estables: un `[]` nuevo en cada render haría que TanStack recalcule el estado y reinicie la paginación en bucle. */
const SIN_FILTROS: ColumnFiltersState = [];
const SIN_ORDEN: SortingState = [];

interface Props<T> {
  data: T[];
  columns: ColumnDef<T>[];
  getRowId: (fila: T) => string;
  /** Texto en el que busca el filtro global (sin tildes). */
  textoBusqueda: (fila: T) => string;
  busqueda?: string;
  filtros?: ColumnFiltersState;
  ordenInicial?: SortingState;
  tamanoPagina?: number;
  cargando?: boolean;
  vacio: ReactNode;
  /** Presentación alternativa en pantallas pequeñas. */
  tarjeta: (fila: T) => ReactNode;
  /**
   * Media query desde la que se dibuja la tabla; por debajo, las tarjetas. Por defecto 768 px. Una tabla con muchas columnas
   * pide más ancho para que no aparezca scroll horizontal.
   */
  tablaDesde?: string;
  /** Clases de la lista de tarjetas (por ejemplo, una cuadrícula de dos columnas en tablet). */
  claseTarjetas?: string;
  alAbrir?: (fila: T) => void;
  etiqueta: string;
  /** Nombre en plural para el pie ("clientes"). */
  unidad: string;
}

/** Tabla profesional: ordenación, filtros, paginación, skeletons, estados vacíos y tarjetas en móvil. */
export function DataTable<T>({ data, columns, getRowId, textoBusqueda, busqueda = '', filtros = SIN_FILTROS, ordenInicial = SIN_ORDEN, tamanoPagina = 8, cargando, vacio, tarjeta, tablaDesde = '(min-width: 768px)', claseTarjetas, alAbrir, etiqueta, unidad }: Props<T>) {
  const [orden, setOrden] = useState<SortingState>(ordenInicial);
  const escritorio = useMediaQuery(tablaDesde);
  // Las filas llegan una a una al abrir el módulo y al reemplazar al esqueleto; buscar, ordenar o paginar es instantáneo.
  const cascada = useCascadaEntrada(cargando);

  const table = useReactTable({
    data, columns, getRowId,
    state: { sorting: orden, globalFilter: busqueda, columnFilters: filtros },
    onSortingChange: setOrden,
    globalFilterFn: (row, _id, valor: string) => normalizar(textoBusqueda(row.original)).includes(normalizar(valor)),
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), getFilteredRowModel: getFilteredRowModel(), getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: tamanoPagina } },
    autoResetPageIndex: true
  });

  // Al cambiar filtros o búsqueda se vuelve a la primera página.
  const { setPageIndex } = table;
  const claveFiltros = JSON.stringify(filtros) + busqueda;
  useEffect(() => { setPageIndex(0); }, [claveFiltros, setPageIndex]);

  const filas = table.getRowModel().rows;
  const total = table.getFilteredRowModel().rows.length;
  const { pageIndex, pageSize } = table.getState().pagination;
  const desde = total ? pageIndex * pageSize + 1 : 0;
  const hasta = Math.min(total, (pageIndex + 1) * pageSize);

  if (cargando) {
    return (
      <div role="status" aria-busy="true" aria-live="polite" aria-label={`Cargando ${unidad}`}>
        <span className="sr-only">Cargando {unidad}…</span>
        <div aria-hidden className="flex items-center gap-4 border-b border-line bg-surface-2/70 px-5 py-3">
          <Skeleton className="h-3.5 w-24" /><Skeleton className="hidden h-3.5 w-20 sm:block" /><Skeleton className="hidden h-3.5 w-20 md:block" /><Skeleton className="ml-auto h-3.5 w-16" />
        </div>
        <div className="divide-y divide-line">
          {Array.from({ length: 7 }, (_, i) => (
            <Revela key={i} i={i * 0.6} aria-hidden className="flex items-center gap-4 px-5 py-3.5">
              <Skeleton className="size-9 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-2"><Skeleton className={i % 3 === 0 ? 'h-4 w-2/5' : i % 3 === 1 ? 'h-4 w-1/3' : 'h-4 w-1/2'} /><Skeleton className="h-3 w-1/4" /></div>
              <Skeleton className="hidden h-4 w-20 sm:block" /><Skeleton className="hidden h-4 w-24 md:block" /><Skeleton className="h-6 w-20 rounded-full" />
            </Revela>
          ))}
        </div>
      </div>
    );
  }
  if (!total) return <div className={cascada.clase}>{vacio}</div>;

  return (
    <div>
      {escritorio ? (
        <div className="relative overflow-x-auto">
          <table className="w-full border-collapse text-sm" aria-label={etiqueta}>
            <thead className="bg-surface-2/70 text-left">
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id}>
                  {hg.headers.map((h) => {
                    const sentido = h.column.getIsSorted();
                    const meta = h.column.columnDef.meta;
                    const derecha = meta?.derecha;
                    return (
                      <th key={h.id} scope="col" title={meta?.descripcion} aria-sort={sentido === 'asc' ? 'ascending' : sentido === 'desc' ? 'descending' : h.column.getCanSort() ? 'none' : undefined} className={cn('whitespace-nowrap border-b border-line px-3 py-2.5 text-xs font-medium text-ink-muted first:pl-4 last:pr-4', derecha && 'text-right', meta?.className)}>
                        {h.column.getCanSort() ? (
                          <button type="button" onClick={h.column.getToggleSortingHandler()} className={cn('-mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 transition-colors hover:text-ink', sentido && 'text-ink')}>
                            {flexRender(h.column.columnDef.header, h.getContext())}
                            {sentido === 'asc' ? <ArrowUp className="size-3.5" aria-hidden /> : sentido === 'desc' ? <ArrowDown className="size-3.5" aria-hidden /> : <ArrowUpDown className="size-3.5 opacity-50" aria-hidden />}
                          </button>
                        ) : flexRender(h.column.columnDef.header, h.getContext())}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {filas.map((row, i) => (
                <tr key={row.id} style={cascada.retraso(i)} onClick={alAbrir ? () => alAbrir(row.original) : undefined}
                  tabIndex={alAbrir ? 0 : undefined}
                  onKeyDown={alAbrir ? (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); alAbrir(row.original); } } : undefined}
                  className={cn('border-b border-line last:border-0 transition-colors', cascada.clase, alAbrir && 'cursor-pointer hover:bg-surface-2/60 focus-visible:bg-surface-2/60 focus-visible:outline-offset-[-2px]')}>
                  {row.getVisibleCells().map((cell) => {
                    const meta = cell.column.columnDef.meta;
                    return <td key={cell.id} className={cn('px-3 py-3 align-middle first:pl-4 last:pr-4', meta?.derecha && 'num whitespace-nowrap text-right', meta?.className)}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className={cn('divide-y divide-line', claseTarjetas)} aria-label={etiqueta}>
          {filas.map((row, i) => <li key={row.id} className={cascada.clase} style={cascada.retraso(i)}>{tarjeta(row.original)}</li>)}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
        <p className="num text-[0.8125rem] text-ink-muted" aria-live="polite">{desde}–{hasta} de {total} {unidad}</p>
        {table.getPageCount() > 1 && (
          <div className="flex items-center gap-1.5">
            <Button variant="secondary" size="sm" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()} aria-label="Página anterior"><ChevronLeft className="size-4" />Anterior</Button>
            <span className="num px-1.5 text-[0.8125rem] text-ink-muted">{pageIndex + 1} / {table.getPageCount()}</span>
            <Button variant="secondary" size="sm" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()} aria-label="Página siguiente">Siguiente<ChevronRight className="size-4" /></Button>
          </div>
        )}
      </div>
    </div>
  );
}
