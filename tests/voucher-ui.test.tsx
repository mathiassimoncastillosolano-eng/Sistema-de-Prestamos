/* Voucher: adjuntar y «leer» (simulado) NO registra el pago; solo «Confirmar pago» lo hace; un servidor que rechaza por
   datos inconsistentes deja los datos escritos y marca el campo. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import App from '@/app/App';
import { ASESORA, DETALLE, crearServidor } from './helpers/fake-server';

const json = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } });
const LECTURA = { titularOrigen: 'Cliente de prueba', destinatario: 'Sur Prueba', fechaHoraOperacion: '2026-10-17T15:30', monto: 100, moneda: 'PEN', numeroOperacion: 'OP123456', medioPago: 'YAPE' };

function montar(rechazar: boolean) {
  window.location.hash = `#/prestamos/${DETALLE.id}/voucher`;
  const srv = crearServidor([ASESORA]);
  const base = srv.handler;
  const confirmar = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const ruta = String(entrada);
    const metodo = (init?.method ?? 'GET').toUpperCase();
    if (ruta.includes('/pagos/vista-previa')) return json(200, { fechaEfectiva: '2026-10-17', primeraCuotaConDeuda: 1, hastaCuota: 2, deudaTotal: 1209.5, deudaHastaCuota: 1209.5, importe: 100, cuotas: [], aplicaciones: [], totalMora: 0, totalCuota: 100, deudaDespues: 1109.5 });
    if (ruta === `/api/prestamos/${DETALLE.id}/vouchers` && metodo === 'POST') {
      return json(200, { id: 'v1', prestamoId: DETALLE.id, archivoNombre: 'voucher.png', contentType: 'image/png', tamanoBytes: 10, subidoEn: '2026-10-18T10:00:00-05:00', estado: 'SUBIDO', pagoId: null, extraccion: JSON.stringify(LECTURA), datosConfirmados: null, simulado: true });
    }
    if (ruta === '/api/vouchers/v1/confirmar') {
      confirmar(init?.body ? JSON.parse(String(init.body)) : null);
      if (rechazar) return json(422, { codigo: 'VOUCHER_DATOS_INCONSISTENTES', mensaje: 'El voucher no coincide con el cliente o la agencia.', detalle: { titularOrigen: 'El titular no coincide con el cliente.' } });
      return json(200, { pagoId: 'p1', numero: 8, comprobante: 'CP-000008', repetido: false, fechaEfectiva: '2026-10-17', importeAplicado: 100, saldoPendiente: 1109.5 });
    }
    if (ruta === '/api/vouchers/v1/descartar') return json(200, {});
    if (ruta.startsWith('/api/prestamos/') && ruta.endsWith('/pagos')) return json(200, []);
    return base(entrada, init);
  }));
  srv.abrirSesion(ASESORA);
  render(<App />);
  return { confirmar };
}

async function adjuntar(u: ReturnType<typeof userEvent.setup>) {
  const entrada = await screen.findByLabelText('Archivo del voucher');
  await u.upload(entrada, new File([new Uint8Array([137, 80, 78, 71])], 'voucher.png', { type: 'image/png' }));
}

describe('Voucher simulado', () => {
  it('adjuntar y leer NO registra el pago; «Confirmar pago» sí, con la fecha efectiva declarada', async () => {
    const { confirmar } = montar(false);
    const u = userEvent.setup();
    await adjuntar(u);
    expect(await screen.findByText('Transacción realizada', undefined, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText('Cliente de prueba')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(confirmar).not.toHaveBeenCalled();
    expect(screen.getAllByText(/simulad/i).length).toBeGreaterThan(0);

    await u.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    await waitFor(() => expect(confirmar).toHaveBeenCalledTimes(1));
    expect(confirmar.mock.calls[0][0]).toMatchObject({ titularOrigen: 'Cliente de prueba', numeroOperacion: 'OP123456', monto: 100, medioPago: 'YAPE', fechaEfectiva: '2026-10-17' });
    expect(confirmar.mock.calls[0][0].claveIdempotencia).toBeTruthy();
  });

  it('formato no admitido: se explica y no se sube nada', async () => {
    montar(false);
    const u = userEvent.setup({ applyAccept: false });
    const entrada = await screen.findByLabelText('Archivo del voucher');
    await u.upload(entrada, new File(['x'], 'nota.txt', { type: 'text/plain' }));
    expect(await screen.findByText(/Formato no admitido/)).toBeInTheDocument();
  });

  it('si el servidor rechaza por datos inconsistentes, marca el campo y conserva lo escrito', async () => {
    const { confirmar } = montar(true);
    const u = userEvent.setup();
    await adjuntar(u);
    await u.click(await screen.findByRole('button', { name: 'Continuar' }, { timeout: 4000 }));
    await u.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    await waitFor(() => expect(confirmar).toHaveBeenCalled());
    expect(await screen.findByText('El titular no coincide con el cliente.')).toBeInTheDocument();
    expect(screen.getByLabelText('Titular de origen')).toHaveValue('Cliente de prueba');
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeEnabled(); // sigue en revisión: nada se registró
  });

  it('un voucher sin transacción que lo respalde no permite pagar', async () => {
    const { confirmar } = montar(false);
    const u = userEvent.setup();
    const entrada = await screen.findByLabelText('Archivo del voucher');
    await u.upload(entrada, new File([new Uint8Array([137, 80, 78, 71])], 'voucher-falso.png', { type: 'image/png' }));
    expect(await screen.findByText('Transacción no encontrada', undefined, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar pago' })).not.toBeInTheDocument();
    expect(confirmar).not.toHaveBeenCalled();
  });
});
