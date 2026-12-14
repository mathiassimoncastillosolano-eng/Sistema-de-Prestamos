/* Pantalla de cobro: efectivo con vuelto, transferencia simulada pendiente que bloquea la confirmación, Yape con QR de
   Mercado Pago y doble clic.
   Usa el servidor falso a nivel de fetch con las rutas de pagos en memoria (no prueba la base real). */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/app/App';
import { ASESORA, DETALLE, crearServidor } from './helpers/fake-server';

const COBRO_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const json = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } });

function montar() {
  window.location.hash = `#/prestamos/${DETALLE.id}/cobro`;
  const srv = crearServidor([ASESORA]);
  const base = srv.handler;
  let componentes: Array<Record<string, unknown>> = [];
  let montoMp = 0;
  const estadoCobro = () => ({
    id: COBRO_ID, prestamoId: DETALLE.id, estado: 'ABIERTO', pagoId: null, componentes,
    totalConfirmado: componentes.filter((c) => c.estado === 'CONFIRMADO').reduce((a, c) => a + (c.importe as number), 0),
    totalEnEspera: componentes.filter((c) => c.estado === 'EN_ESPERA').reduce((a, c) => a + (c.importe as number), 0),
    simulado: true, aviso: 'Simulación: no realiza un cobro real.'
  });
  const cuotas = [
    { numero: 1, fechaVencimiento: '2026-09-18', importeCuota: 600, pagadoCuota: 0, moraPendiente: 9.5, totalPendiente: 609.5, pagada: false },
    { numero: 2, fechaVencimiento: '2026-10-18', importeCuota: 600, pagadoCuota: 0, moraPendiente: 0, totalPendiente: 600, pagada: false }
  ];
  const vista = (importe: number) => ({
    fechaEfectiva: '2026-10-18', primeraCuotaConDeuda: 1, hastaCuota: 2, deudaTotal: 1209.5, deudaHastaCuota: 1209.5, importe, cuotas,
    aplicaciones: importe > 0 ? [{ cuota: 1, mora: Math.min(importe, 9.5), cuotaImporte: Math.max(0, Math.min(importe, 609.5) - 9.5) }] : [],
    totalMora: 9.5, totalCuota: Math.max(0, importe - 9.5), deudaDespues: 1209.5 - importe
  });
  const confirmar = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const ruta = String(entrada);
    const metodo = (init?.method ?? 'GET').toUpperCase();
    const cuerpo = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (ruta.startsWith(`/api/prestamos/${DETALLE.id}/pagos/vista-previa`)) return json(200, vista(Number(new URL(ruta, 'http://x').searchParams.get('importe') ?? 0)));
    if (ruta === `/api/prestamos/${DETALLE.id}/cobros` && metodo === 'POST') return json(200, estadoCobro());
    if (ruta === `/api/cobros/${COBRO_ID}/componentes` && metodo === 'POST') {
      const tarjeta = cuerpo.medio === 'TARJETA';
      componentes = [...componentes, { id: 'k1', medio: cuerpo.medio, importe: cuerpo.importe, referencia: tarjeta ? cuerpo.numeroOperacion : 'SIM-TRF-ABCD1234', estado: 'EN_ESPERA', creadoEn: '2026-10-18T10:00:00-05:00', resueltoEn: null, qrDemostracion: null, procedencia: tarjeta ? 'POS' : 'SIMULADA' }];
      return json(200, estadoCobro());
    }
    if (ruta === `/api/cobros/${COBRO_ID}/componentes/k1/resolver`) {
      componentes = componentes.map((c) => ({ ...c, estado: cuerpo.resultado, resueltoEn: '2026-10-18T10:01:00-05:00' }));
      return json(200, estadoCobro());
    }
    if (ruta === `/api/cobros/${COBRO_ID}/mercadopago` && metodo === 'POST') {
      montoMp = cuerpo.monto;
      return json(200, { url: 'https://www.mercadopago.com.pe/checkout/v1/redirect?pref_id=demo' });
    }
    if (ruta === `/api/cobros/${COBRO_ID}/mercadopago/revisar`) {
      componentes = [{ id: 'mp1', medio: 'MERCADOPAGO', importe: montoMp, referencia: '1319000001', estado: 'CONFIRMADO', creadoEn: '2026-10-18T10:00:00-05:00', resueltoEn: '2026-10-18T10:00:00-05:00', qrDemostracion: null, procedencia: 'MERCADOPAGO' }];
      return json(200, estadoCobro());
    }
    if (ruta === `/api/cobros/${COBRO_ID}/confirmar`) {
      confirmar(cuerpo);
      await new Promise((r) => setTimeout(r, 30));
      return json(200, { pagoId: 'p1', numero: 7, comprobante: 'CP-000007', repetido: false, fechaEfectiva: '2026-10-18', importeAplicado: cuerpo.importe, saldoPendiente: 1209.5 - cuerpo.importe });
    }
    if (ruta.startsWith('/api/prestamos/') && ruta.endsWith('/pagos')) return json(200, []);
    return base(entrada, init);
  }));
  srv.abrirSesion(ASESORA);
  render(<App />);
  return { confirmar };
}

const campo = (n: RegExp | string) => screen.getByLabelText(n);

describe('Cobro · efectivo, transferencia simulada y doble clic', () => {
  beforeEach(() => { window.location.hash = ''; });

  it('efectivo: aplica 75 con 100 recibidos → vuelto 25 que no amortiza; confirmar envía una sola vez aunque se haga doble clic', async () => {
    const { confirmar } = montar();
    const u = userEvent.setup();
    await screen.findByLabelText(/Importe a pagar/);
    await u.clear(campo(/Importe a pagar/));
    await u.type(campo(/Importe a pagar/), '75');
    await u.type(campo('Aplicado a la deuda'), '75');
    await u.type(campo('Dinero recibido del cliente'), '100');
    const resumen = await screen.findByLabelText('Resumen del cobro');
    await waitFor(() => expect(within(resumen).getByText('Vuelto').nextElementSibling).toHaveTextContent('25.00'));
    const boton = within(resumen).getByRole('button', { name: 'Confirmar pago' });
    await waitFor(() => expect(boton).toBeEnabled());
    await u.dblClick(boton);
    await waitFor(() => expect(confirmar).toHaveBeenCalled());
    expect(confirmar).toHaveBeenCalledTimes(1);
    expect(confirmar.mock.calls[0][0]).toMatchObject({ importe: 75, efectivoAplicado: 75, efectivoEntregado: 100 });
    expect(confirmar.mock.calls[0][0].claveIdempotencia).toBeTruthy();
  });

  it('una transferencia en espera NO cuenta como confirmada: bloquea «Confirmar pago» hasta simular la confirmación', async () => {
    const { confirmar } = montar();
    const u = userEvent.setup();
    await screen.findByLabelText(/Importe a pagar/);
    await u.clear(campo(/Importe a pagar/));
    await u.type(campo(/Importe a pagar/), '100');
    await u.click(screen.getByRole('radio', { name: /Transferencia/ }));
    await u.type(campo('Importe'), '100');
    await u.click(screen.getByRole('button', { name: /Agregar transferencia/ }));
    const resumen = await screen.findByLabelText('Resumen del cobro');
    await within(resumen).findByText('Digital en espera');
    expect(within(resumen).getByRole('button', { name: 'Confirmar pago' })).toBeDisabled();
    expect(screen.getAllByText(/no realiza un cobro real/i).length).toBeGreaterThan(0);

    await u.click(screen.getByRole('button', { name: 'Simular confirmación' }));
    await waitFor(() => expect(within(resumen).getByRole('button', { name: 'Confirmar pago' })).toBeEnabled());
    expect(confirmar).not.toHaveBeenCalled(); // confirmar el componente no registra el pago
  });

  it('una transferencia fallida no se aplica y se puede reintentar sin perder lo escrito', async () => {
    montar();
    const u = userEvent.setup();
    await screen.findByLabelText(/Importe a pagar/);
    await u.clear(campo(/Importe a pagar/));
    await u.type(campo(/Importe a pagar/), '100');
    await u.click(screen.getByRole('radio', { name: /Transferencia/ }));
    await u.type(campo('Importe'), '100');
    await u.click(screen.getByRole('button', { name: /Agregar transferencia/ }));
    await u.click(await screen.findByRole('button', { name: 'Simular fallo' }));
    const resumen = await screen.findByLabelText('Resumen del cobro');
    await waitFor(() => expect(within(resumen).getByRole('button', { name: 'Confirmar pago' })).toBeDisabled());
    expect(campo(/Importe a pagar/)).toHaveValue('100.00');
  });
});

describe('Cobro · tarjeta en el POS de la agencia', () => {
  beforeEach(() => { window.location.hash = ''; });

  it('registra el voucher del POS, solo cuenta cuando el asesor lo marca aprobado y luego confirma el pago', async () => {
    const { confirmar } = montar();
    const u = userEvent.setup();
    await screen.findByLabelText(/Importe a pagar/);
    await u.clear(campo(/Importe a pagar/));
    await u.type(campo(/Importe a pagar/), '75');
    await u.click(screen.getByRole('radio', { name: /Tarjeta/ }));
    await u.type(campo('Importe cobrado en el POS'), '75');
    await u.type(campo('N.º de operación del voucher'), '004512');
    await u.click(screen.getByRole('button', { name: /Agregar pago con tarjeta/ }));

    const resumen = await screen.findByLabelText('Resumen del cobro');
    const boton = within(resumen).getByRole('button', { name: 'Confirmar pago' });
    await screen.findByText('004512');
    expect(boton).toBeDisabled(); // en espera: todavía no es dinero recibido

    await u.click(screen.getByRole('button', { name: 'Voucher aprobado' }));
    await waitFor(() => expect(boton).toBeEnabled());
    await u.click(boton);
    await waitFor(() => expect(confirmar).toHaveBeenCalledTimes(1));
    expect(confirmar.mock.calls[0][0]).toMatchObject({ importe: 75, efectivoAplicado: 0 });
  });
});

describe('Cobro · Mercado Pago con QR', () => {
  beforeEach(() => { window.location.hash = ''; });

  it('genera el QR por el monto que falta y, cuando Mercado Pago aprueba, deja confirmar el pago', async () => {
    const { confirmar } = montar();
    const u = userEvent.setup();
    await screen.findByLabelText(/Importe a pagar/);
    await u.clear(campo(/Importe a pagar/));
    await u.type(campo(/Importe a pagar/), '75');
    await u.click(screen.getByRole('radio', { name: /Mercado Pago/ }));
    await u.click(await screen.findByRole('button', { name: /Generar QR de pago/ }));
    expect(await screen.findByText('Esperando el pago…')).toBeInTheDocument();

    await u.click(screen.getByRole('button', { name: /Revisar pago ahora/ }));
    expect(await screen.findByText('1319000001')).toBeInTheDocument();
    const resumen = screen.getByLabelText('Resumen del cobro');
    const boton = within(resumen).getByRole('button', { name: 'Confirmar pago' });
    await waitFor(() => expect(boton).toBeEnabled());
    await u.click(boton);
    await waitFor(() => expect(confirmar).toHaveBeenCalledTimes(1));
    expect(confirmar.mock.calls[0][0]).toMatchObject({ importe: 75, efectivoAplicado: 0 });
  });
});

describe('Cobro · Yape con QR de Mercado Pago', () => {
  beforeEach(() => { window.location.hash = ''; });

  it('el botón Yape genera el QR de Mercado Pago (ya no pide monto y código para NotiPagos)', async () => {
    const { confirmar } = montar();
    const u = userEvent.setup();
    await screen.findByLabelText(/Importe a pagar/);
    await u.clear(campo(/Importe a pagar/));
    await u.type(campo(/Importe a pagar/), '40');
    await u.click(screen.getByRole('radio', { name: /Yape/ }));
    expect(screen.queryByLabelText(/Código de seguridad/)).not.toBeInTheDocument();
    await u.click(await screen.findByRole('button', { name: /Generar QR de pago/ }));
    expect(await screen.findByRole('img', { name: 'Código QR de pago' })).toBeInTheDocument();

    await u.click(screen.getByRole('button', { name: /Revisar pago ahora/ }));
    const resumen = screen.getByLabelText('Resumen del cobro');
    const boton = within(resumen).getByRole('button', { name: 'Confirmar pago' });
    await waitFor(() => expect(boton).toBeEnabled());
    await u.click(boton);
    await waitFor(() => expect(confirmar).toHaveBeenCalledTimes(1));
    expect(confirmar.mock.calls[0][0]).toMatchObject({ importe: 40, efectivoAplicado: 0 });
  });
});
