/* Voucher: subir un archivo muestra los datos que leyó la IA, sin registrar pagos ni guardar nada en el navegador. */
import { render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/app/App';
import { lecturasStore, useLecturas } from '@/services/lecturas-store';
import { ASESORA, DETALLE, crearServidor } from './helpers/fake-server';

const json = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } });
const LECTURA = {
  esComprobante: true, tipoDocumento: 'Constancia de Yape', medio: 'Yape', emisorNombre: 'Ana Pérez', emisorCuenta: '*** *** 123', origenEntidad: 'Yape',
  destinatarioNombre: 'Préstamos Castillo', destinatarioCuenta: null, destinoEntidad: 'BCP', numeroOperacion: '00123456', monto: 150.5, moneda: 'PEN',
  fecha: '2026-10-17', hora: '15:30', estadoOperacion: 'Exitoso', concepto: null, comision: null,
  otrosDatos: [{ etiqueta: 'Código de seguridad', valor: '987' }], observaciones: ['La hora se ve borrosa.']
};
const RUTA = `/api/prestamos/${DETALLE.id}/vouchers/lectura`;

function montar(respuesta: () => Response = () => json(200, LECTURA)) {
  window.location.hash = `#/prestamos/${DETALLE.id}/voucher`;
  const srv = crearServidor([ASESORA]);
  const base = srv.handler;
  const escrituras: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const ruta = String(entrada);
    if ((init?.method ?? 'GET').toUpperCase() !== 'GET') escrituras.push(ruta);
    if (ruta === RUTA) return respuesta();
    return base(entrada, init);
  }));
  srv.abrirSesion(ASESORA);
  render(<App />);
  return { escrituras };
}

async function adjuntar(u: ReturnType<typeof userEvent.setup>, nombre = 'voucher.png') {
  const entrada = await screen.findByLabelText('Archivo del voucher');
  await u.upload(entrada, new File([new Uint8Array([137, 80, 78, 71])], nombre, { type: 'image/png' }));
}

describe('Lectura de voucher', () => {
  beforeEach(() => { lecturasStore.usarSesion(null); });

  it('muestra los datos leídos y lo único que envía es el archivo a leer', async () => {
    const { escrituras } = montar();
    const u = userEvent.setup();
    await adjuntar(u);
    expect(await screen.findByRole('article', { name: 'Datos del voucher' })).toBeInTheDocument();
    for (const texto of ['Ana Pérez', 'Préstamos Castillo', '00123456', '987', 'La hora se ve borrosa.']) expect(screen.getByText(texto)).toBeInTheDocument();
    expect(screen.getAllByText('No figura').length).toBe(3);
    expect(screen.queryByRole('button', { name: /confirmar/i })).not.toBeInTheDocument();
    expect(escrituras).toEqual([RUTA]);
    expect(JSON.stringify({ ...localStorage })).not.toContain('Ana Pérez');
  });

  it('indica cuántos datos se encontraron y permite ampliar el original', async () => {
    montar();
    const u = userEvent.setup();
    await adjuntar(u);
    expect(await screen.findByText('11 de 14 datos encontrados')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Ampliar el voucher' }));
    expect(await screen.findByRole('dialog', { name: 'Voucher original' })).toBeInTheDocument();
  });

  it('conserva la lista al salir de la pantalla y permite quitar una lectura', async () => {
    montar();
    const u = userEvent.setup();
    await adjuntar(u, 'primero.png');
    await screen.findByRole('article', { name: 'Datos del voucher' });
    await adjuntar(u, 'segundo.png');
    window.location.hash = '#/prestamos';
    await screen.findAllByText(/PR-/);
    window.location.hash = `#/prestamos/${DETALLE.id}/voucher`;
    expect(await screen.findByRole('button', { name: 'Quitar primero.png' })).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Quitar segundo.png' }));
    expect(screen.queryByRole('button', { name: 'Quitar segundo.png' })).not.toBeInTheDocument();
  });

  it('si la lectura falla explica el motivo y deja reintentar', async () => {
    let fallos = 1;
    montar(() => (fallos-- > 0 ? json(503, { codigo: 'LECTURA_NO_CONFIGURADA', mensaje: 'La lectura con IA no está configurada.' }) : json(200, LECTURA)));
    const u = userEvent.setup();
    await adjuntar(u);
    expect(await screen.findByText('La lectura con IA no está configurada.')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Ana Pérez')).toBeInTheDocument();
  });

  it('avisa cuando el archivo no es un comprobante', async () => {
    montar(() => json(200, { ...LECTURA, esComprobante: false, observaciones: ['Es una foto de un paisaje.'] }));
    const u = userEvent.setup();
    await adjuntar(u);
    expect(await screen.findByText('No parece un comprobante de pago')).toBeInTheDocument();
  });

  it('formato no admitido: se explica y no se envía nada', async () => {
    const { escrituras } = montar();
    const u = userEvent.setup({ applyAccept: false });
    const entrada = await screen.findByLabelText('Archivo del voucher');
    await u.upload(entrada, new File(['x'], 'nota.txt', { type: 'text/plain' }));
    expect(await screen.findByText(/Formato no admitido/)).toBeInTheDocument();
    expect(escrituras).toEqual([]);
  });

  it('las lecturas se borran al cambiar de sesión', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));
    lecturasStore.usarSesion('a');
    const id = lecturasStore.leer(DETALLE.id, new File(['x'], 'v.png', { type: 'image/png' }));
    lecturasStore.usarSesion('b');
    const { result } = renderHook(() => useLecturas());
    expect(result.current.find((l) => l.id === id)).toBeUndefined();
  });
});
