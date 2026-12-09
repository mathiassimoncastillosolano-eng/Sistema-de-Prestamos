/* Cobro con Yape verificado y abonos parciales. Servidor falso a nivel de fetch (no prueba la base real ni al proveedor). */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/app/App';
import { ASESORA, DETALLE, crearServidor } from './helpers/fake-server';

const COBRO_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const json = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } });

function montar(respuestasVerificar: Array<{ resultado: string; monto?: number; mensaje?: string }>) {
  window.location.hash = `#/prestamos/${DETALLE.id}/cobro`;
  const srv = crearServidor([ASESORA]);
  const base = srv.handler;
  let componentes: Array<Record<string, unknown>> = [];
  const estadoCobro = () => ({
    id: COBRO_ID, prestamoId: DETALLE.id, estado: 'ABIERTO', pagoId: null, componentes,
    totalConfirmado: componentes.filter((c) => c.estado === 'CONFIRMADO').reduce((a, c) => a + (c.importe as number), 0),
    totalEnEspera: 0, simulado: true, aviso: 'Simulación', procedenciaGeneral: 'SIMULADA', modoVerificacion: 'SIMULADO'
  });
  const cuotas = [1, 2, 3].map((n) => ({ numero: n, vencimiento: `2026-0${8 + n}-18`, importeCuota: 150, saldoCuota: 150, moraPendiente: 0, totalPendiente: 150, pagada: false, pausaMoraHasta: null }));
  const vista = (importe: number) => ({
    fechaEfectiva: '2026-10-18', primeraCuotaConDeuda: 1, hastaCuota: 1, deudaTotal: 450, deudaHastaCuota: 450, importe, cuotas,
    aplicaciones: importe > 0 ? [{ cuota: 1, vencimiento: '2026-09-18', moraPendienteAntes: 0, saldoCuotaAntes: 150, aMora: 0, aCuota: importe, moraPendienteDespues: 0, saldoCuotaDespues: 150 - importe, pausaMoraHasta: null }] : [],
    totalMora: 0, totalCuota: importe, deudaDespues: 150 - importe
  });
  const verificar = vi.fn();
  const confirmar = vi.fn();
  const cola = [...respuestasVerificar];
  vi.stubGlobal('fetch', vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const ruta = String(entrada);
    const metodo = (init?.method ?? 'GET').toUpperCase();
    const cuerpo = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (ruta.startsWith(`/api/prestamos/${DETALLE.id}/pagos/vista-previa`)) return json(200, vista(Number(new URL(ruta, 'http://x').searchParams.get('importe') ?? 0)));
    if (ruta === `/api/prestamos/${DETALLE.id}/cobros` && metodo === 'POST') return json(200, estadoCobro());
    if (ruta === `/api/prestamos/${DETALLE.id}/yape`) return json(200, { modo: 'SIMULADO', motivo: '', receptor: 'Receptor de demostración', titularConfigurado: null, qrReal: false, qrTexto: 'SIMULACION-NO-COBRA|X', puedeVerificar: true, aviso: 'QR de demostración: NO recibe dinero.' });
    if (ruta === `/api/cobros/${COBRO_ID}/yape/verificar`) {
      verificar(cuerpo);
      const r = cola.shift() ?? { resultado: 'NO_ENCONTRADO' };
      if (r.resultado === 'VERIFICADO') {
        componentes = [...componentes, { id: `y${componentes.length + 1}`, medio: 'YAPE', importe: cuerpo.monto, referencia: `SIM-PAGO-${componentes.length + 1}`, estado: 'CONFIRMADO', creadoEn: '2026-10-18T10:00:00-05:00', resueltoEn: '2026-10-18T10:00:01-05:00', qrDemostracion: null, procedencia: 'SIMULADA',
          evidencia: { modo: 'SIMULADO', remitente: 'Maria L. Q.', receptor: 'Demo', fechaNotif: '2026-10-18T09:58:00-05:00', recibidoProveedor: null, registradoLocal: '2026-10-18T10:00:00-05:00', estado: 'RESERVADA' } }];
      }
      return json(200, { resultado: r.resultado, codigo: r.resultado, mensaje: r.mensaje ?? (r.resultado === 'VERIFICADO' ? 'Verificado, pendiente de aplicar.' : 'Pago aún no encontrado. Puede deberse a retraso.'), esperaSegundos: null, cobro: estadoCobro() });
    }
    if (ruta === `/api/cobros/${COBRO_ID}/confirmar`) {
      confirmar(cuerpo);
      return json(200, { pagoId: 'p1', numero: 7, comprobante: 'CP-000007', repetido: false, fechaEfectiva: '2026-10-18', importeAplicado: cuerpo.importe, saldoPendiente: 150 - cuerpo.importe });
    }
    if (ruta.startsWith('/api/prestamos/') && ruta.endsWith('/pagos')) return json(200, []);
    return base(entrada, init);
  }));
  srv.abrirSesion(ASESORA);
  render(<App />);
  return { verificar, confirmar };
}

async function verificarYape(u: ReturnType<typeof userEvent.setup>, monto: string, codigo: string) {
  await u.type(screen.getByLabelText(/Monto transferido/), monto);
  await u.type(screen.getByLabelText(/Código de seguridad de 3 dígitos/), codigo);
  await u.click(screen.getByRole('button', { name: /Verificar Yape|Consultar nuevamente/ }));
}

describe('Cobro · Yape verificado y abono parcial', () => {
  beforeEach(() => { window.location.hash = ''; });

  it('verifica con el monto realmente transferido y conserva el cero inicial del código; no aplica nada todavía', async () => {
    const { verificar, confirmar } = montar([{ resultado: 'VERIFICADO' }]);
    const u = userEvent.setup();
    await screen.findByLabelText(/Importe a pagar/);
    await u.click(screen.getByRole('radio', { name: /Yape/ }));
    await verificarYape(u, '15', '071');
    await waitFor(() => expect(verificar).toHaveBeenCalledWith({ monto: 15, codigo: '071' }));
    expect(await screen.findAllByText(/Verificado, pendiente de aplicar/)).not.toHaveLength(0);
    expect(confirmar).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Agregar otro Yape' })).toBeInTheDocument();
  });

  it('un segundo Yape no sobrescribe al primero (S/ 15 + S/ 135 con códigos distintos)', async () => {
    const { verificar } = montar([{ resultado: 'VERIFICADO' }, { resultado: 'VERIFICADO' }]);
    const u = userEvent.setup();
    await screen.findByLabelText(/Importe a pagar/);
    await u.click(screen.getByRole('radio', { name: /Yape/ }));
    await verificarYape(u, '15', '482');
    await u.click(await screen.findByRole('button', { name: 'Agregar otro Yape' }));
    await verificarYape(u, '135', '071');
    const lista = await screen.findByRole('list', { name: 'Yapes verificados' });
    await waitFor(() => expect(within(lista).getAllByRole('listitem')).toHaveLength(2));
    expect(verificar).toHaveBeenNthCalledWith(1, { monto: 15, codigo: '482' });
    expect(verificar).toHaveBeenNthCalledWith(2, { monto: 135, codigo: '071' });
    const resumen = screen.getByLabelText('Resumen del cobro');
    expect(within(resumen).getByText('Digital confirmado').nextElementSibling).toHaveTextContent('150.00');
  });

  it('no encontrado no acusa fraude y permite consultar nuevamente', async () => {
    montar([{ resultado: 'NO_ENCONTRADO' }]);
    const u = userEvent.setup();
    await screen.findByLabelText(/Importe a pagar/);
    await u.click(screen.getByRole('radio', { name: /Yape/ }));
    await verificarYape(u, '15', '482');
    expect(await screen.findByText(/Pago aún no encontrado/)).toBeInTheDocument();
    expect(screen.queryByText(/falso|fraude/i)).toBeNull();
    expect(screen.getByRole('button', { name: 'Consultar nuevamente' })).toBeEnabled();
  });

  it('«Registrar abono recibido»: registra solo lo recibido (S/ 30 de una cuota de S/ 150) sin exigir completar la cuota', async () => {
    const { confirmar } = montar([{ resultado: 'VERIFICADO' }]);
    const u = userEvent.setup();
    await screen.findByLabelText(/Importe a pagar/);
    await u.clear(screen.getByLabelText(/Importe a pagar/));
    await u.type(screen.getByLabelText(/Importe a pagar/), '150');
    await u.click(screen.getByRole('radio', { name: /Yape/ }));
    await verificarYape(u, '30', '905');
    const resumen = await screen.findByLabelText('Resumen del cobro');
    await waitFor(() => expect(within(resumen).getByRole('button', { name: 'Confirmar pago' })).toBeDisabled()); // faltan 120 para el objetivo
    await u.click(within(resumen).getByRole('button', { name: /Registrar abono recibido/ }));
    expect(await screen.findByText(/La deuda restante sigue exigible/)).toBeInTheDocument();
    const boton = within(resumen).getByRole('button', { name: 'Confirmar pago' });
    await waitFor(() => expect(boton).toBeEnabled());
    await u.click(boton);
    await waitFor(() => expect(confirmar).toHaveBeenCalledTimes(1));
    expect(confirmar.mock.calls[0][0]).toMatchObject({ importe: 30, efectivoAplicado: 0, descartarPendientes: true });
  });

  it('por defecto cobra 1 cuota; elegir «2 cuotas» o escribir un importe indica cuántas cuotas abarca', async () => {
    montar([]);
    const u = userEvent.setup();
    const importe = await screen.findByLabelText(/Importe a pagar/);
    await waitFor(() => expect(importe).toHaveValue('150.00'));
    expect(screen.getByRole('button', { name: '1 cuota' })).toHaveAttribute('aria-pressed', 'true');
    await u.click(screen.getByRole('button', { name: '2 cuotas' }));
    await waitFor(() => expect(importe).toHaveValue('300.00'));
    expect(screen.getByText(/Cuotas 1 a 2/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Una cuota más' }));
    await waitFor(() => expect(importe).toHaveValue('450.00'));
    await u.clear(importe);
    await u.type(importe, '400');
    expect(await screen.findByText('Cubre 2 cuotas completas y parte de la cuota 3.')).toBeInTheDocument();
    await u.clear(importe);
    await u.type(importe, '100');
    expect(await screen.findByText(/Abono parcial de la cuota 1: queda S\/ 50\.00 pendiente/)).toBeInTheDocument();
  });

  it('lo aplicado en efectivo nunca supera el importe a pagar', async () => {
    montar([]);
    const u = userEvent.setup();
    const importe = await screen.findByLabelText(/Importe a pagar/);
    await u.clear(importe);
    await u.type(importe, '120');
    await u.type(screen.getByLabelText('Aplicado a la deuda'), '500');
    await u.tab();
    expect(screen.getByLabelText('Aplicado a la deuda')).toHaveValue('120.00');
  });

  it('el QR de pago se abre en un modal y no ocupa la pantalla de cobro', async () => {
    montar([]);
    const u = userEvent.setup();
    await screen.findByLabelText(/Importe a pagar/);
    await u.click(screen.getByRole('radio', { name: /Yape/ }));
    expect(screen.queryByRole('img', { name: /Código QR de Yape/ })).toBeNull();
    await u.click(await screen.findByRole('button', { name: /Visualizar QR de pago/ }));
    expect(await screen.findByRole('img', { name: /Código QR de Yape/ })).toBeInTheDocument();
  });
});
