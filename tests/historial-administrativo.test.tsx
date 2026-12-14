/* Pruebas del historial administrativo del detalle del préstamo. Se prueba el componente aislado: comprueba lo que la
   pantalla hace con los eventos del contrato de la API (incluido el campo `pago`), NO el backend ni la base de datos. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { HistorialAdministrativo } from '@/features/loans/historial-administrativo';
import { money } from '@/lib/format';
import type { EventoHistorialApi } from '@/services/prestamos-api';

/** Simula pantalla de escritorio; restaura matchMedia aunque la prueba falle (try/finally). */
function conEscritorio(fn: () => void) {
  const original = window.matchMedia;
  window.matchMedia = ((q: string) => ({ matches: true, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
  try { fn(); } finally { window.matchMedia = original; }
}

/** money() separa «S/» y el número con un espacio de no separación; Testing Library lo normaliza a un espacio normal. */
const sol = (n: number) => money(n).replace(/\u00A0/g, ' ');

const PAGO_MIXTO: EventoHistorialApi = {
  fechaHora: '2026-12-13 19:33', tipo: 'Pago registrado', usuario: 'Asesor Chimbote',
  descripcion: 'CP-000007 · S/ 200.00 (mora S/ 6.00, cuota S/ 194.00) · Efectivo + Yape',
  pago: { comprobante: 'CP-000007', importe: 200, mora: 6, cuota: 194, medios: ['EFECTIVO', 'YAPE'] }
};
const ALTA: EventoHistorialApi = {
  fechaHora: '2026-12-13 19:27', tipo: 'Préstamo registrado', usuario: 'Asesor Chimbote',
  descripcion: 'PR-1042 por S/ 100.00 a CLIENTE DE PRUEBA · fecha del préstamo 2026-12-13', pago: null
};

describe('Historial administrativo', () => {
  it('en escritorio es una tabla con comprobante, importe, desglose y medio de pago con su nombre', () => { conEscritorio(() => {
    render(<HistorialAdministrativo eventos={[PAGO_MIXTO, ALTA]} />);
    const tabla = screen.getByRole('table', { name: 'Historial administrativo' });
    for (const col of ['Fecha', 'Evento', 'Detalle', 'Medio de pago', 'Registrado por']) {
      expect(within(tabla).getByRole('columnheader', { name: col })).toBeInTheDocument();
    }
    const filas = within(tabla).getAllByRole('row');
    expect(filas).toHaveLength(3); // encabezado + 2 eventos
    const pago = within(filas[1]);
    expect(pago.getByText('Pago registrado')).toBeInTheDocument();
    expect(pago.getByText(`CP-000007 · ${sol(200)}`)).toBeInTheDocument();
    expect(pago.getByText(`mora ${sol(6)} · cuota ${sol(194)}`)).toBeInTheDocument();
    expect(pago.getByText('Efectivo')).toBeInTheDocument();
    expect(pago.getByText('Yape')).toBeInTheDocument();
    const alta = within(filas[2]);
    expect(alta.getByText('Préstamo registrado')).toBeInTheDocument();
    expect(alta.getByText(ALTA.descripcion)).toBeInTheDocument();
    expect(alta.getByText('Sin medio de pago')).toBeInTheDocument();
  }); });

  it('en móvil se presenta como lista de tarjetas con el mismo contenido', () => {
    render(<HistorialAdministrativo eventos={[PAGO_MIXTO, ALTA]} />);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    const lista = screen.getByRole('list', { name: 'Historial administrativo' });
    const items = within(lista).getAllByRole('listitem', { name: '' }).filter((li) => li.parentElement === lista);
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText(`CP-000007 · ${sol(200)}`)).toBeInTheDocument();
    expect(within(items[0]).getByText('Efectivo')).toBeInTheDocument();
    expect(within(items[0]).getByText('Yape')).toBeInTheDocument();
    expect(within(items[1]).getByText('Préstamo registrado')).toBeInTheDocument();
  });

  it('sin eventos avisa; con más de 6 ofrece «Ver todos» y «Ver menos»', async () => {
    const { rerender } = render(<HistorialAdministrativo eventos={[]} />);
    expect(screen.getByText('Sin movimientos administrativos registrados.')).toBeInTheDocument();

    const muchos = Array.from({ length: 9 }, (_, i): EventoHistorialApi => ({ ...ALTA, fechaHora: `2026-12-${String(10 + i).padStart(2, '0')} 10:00`, descripcion: `Evento ${i + 1}` }));
    rerender(<HistorialAdministrativo eventos={muchos} />);
    const lista = screen.getByRole('list', { name: 'Historial administrativo' });
    expect(lista.children).toHaveLength(6);
    const boton = screen.getByRole('button', { name: 'Ver todos los eventos (3 más)' });
    expect(boton).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(boton);
    expect(lista.children).toHaveLength(9);
    const menos = screen.getByRole('button', { name: 'Ver menos' });
    expect(menos).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(menos);
    expect(lista.children).toHaveLength(6);
  });
});