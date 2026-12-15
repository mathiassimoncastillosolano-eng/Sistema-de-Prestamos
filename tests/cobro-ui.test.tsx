/* Pantalla de cobro: efectivo con vuelto, selector sin Mercado Pago ni Transferencia, tarjeta del POS pendiente o
   rechazada, Yape con QR de Mercado Pago y doble clic.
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
    { numero: 1, vencimiento: '2026-09-18', fechaVencimiento: '2026-09-18', importeCuota: 600, pagadoCuota: 0, moraPendiente: 9.5, totalPendiente: 609.5, pagada: false,
      moraDevengada: 174, moraPagada: 164.5,
      tramosMora: [{ desde: '2026-09-19', hasta: '2026-10-17', dias: 29, baseInicial: 600, primerCargo: 6, mora: 174, pausado: false }] },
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

describe('Cobro · efectivo, medios y doble clic', () => {
  beforeEach(() => { window.location.hash = ''; });

  it('efectivo: aplica 75 con 100 recibidos → vuelto 25 que no amortiza; confirmar envía una sola vez aunque se haga doble clic', async () => {
    const { confirmar } = montar();
    const u = userEvent.setup();
    await screen.findByLabelText(/Importe a pagar/);
    await u.clear(campo(/Importe a pagar/));
    await u.type(campo(/Importe a pagar/), '75');
    await u.type(campo('Efectivo a cobrar'), '75');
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

  it('efectivo con un decimal: una deuda de 12.44 se cobra 12.50 y los 0.06 quedan como redondeo, sin regalar céntimos', async () => {
    const { confirmar } = montar();
    const u = userEvent.setup();
    await screen.findByLabelText(/Importe a pagar/);
    await u.clear(campo(/Importe a pagar/));
    await u.type(campo(/Importe a pagar/), '12.44');
    // El campo de efectivo no admite céntimos: «12.44» queda en 12.4.
    await u.type(campo('Efectivo a cobrar'), '12.44');
    expect(campo('Efectivo a cobrar')).toHaveValue('12.4');
    const resumen = await screen.findByLabelText('Resumen del cobro');
    await waitFor(() => expect(within(resumen).getByText('Diferencia pendiente').nextElementSibling).toHaveTextContent('0.04'));
    expect(screen.getByRole('button', { name: /Completar con efectivo \(S\/\s0\.10\)/ })).toBeInTheDocument();

    await u.click(screen.getByRole('button', { name: /Completar con efectivo/ }));
    await waitFor(() => expect(within(resumen).getByText('Redondeo').nextElementSibling).toHaveTextContent('0.06'));
    expect(within(resumen).getByText('Efectivo aplicado').nextElementSibling).toHaveTextContent('12.44');
    expect(screen.getByText(/Se aplican S\/\s12\.44 a la deuda y S\/\s0\.06 quedan como redondeo/)).toBeInTheDocument();

    await u.clear(campo('Dinero recibido del cliente'));
    await u.type(campo('Dinero recibido del cliente'), '20');
    await waitFor(() => expect(within(resumen).getByText('Vuelto').nextElementSibling).toHaveTextContent('7.50'));
    const boton = within(resumen).getByRole('button', { name: 'Confirmar pago' });
    await waitFor(() => expect(boton).toBeEnabled());
    await u.click(boton);
    await waitFor(() => expect(confirmar).toHaveBeenCalled());
    expect(confirmar.mock.calls[0][0]).toMatchObject({ importe: 12.44, efectivoAplicado: 12.44, efectivoEntregado: 20 });
  });

  it('lo recibido no puede ser menor que lo que se cobra redondeado', async () => {
    montar();
    const u = userEvent.setup();
    await screen.findByLabelText(/Importe a pagar/);
    await u.clear(campo(/Importe a pagar/));
    await u.type(campo(/Importe a pagar/), '12.44');
    await u.click(await screen.findByRole('button', { name: /Completar con efectivo \(S\/\s12\.50\)/ }));
    await u.clear(campo('Dinero recibido del cliente'));
    await u.type(campo('Dinero recibido del cliente'), '12.4');
    expect(await screen.findByText('Lo recibido no puede ser menor que lo que se cobra.')).toBeInTheDocument();
    expect(within(screen.getByLabelText('Resumen del cobro')).getByRole('button', { name: 'Confirmar pago' })).toBeDisabled();
  });

  it('el selector ofrece solo Pago Efectivo y Pago Digital, sin avisos de simulación', async () => {
    montar();
    await screen.findByLabelText(/Importe a pagar/);
    const medios = screen.getByRole('radiogroup', { name: 'Medio de pago' });
    expect(within(medios).getAllByRole('radio').map((r) => r.textContent)).toEqual([
      expect.stringContaining('Pago Efectivo'), expect.stringContaining('Pago Digital')
    ]);
    expect(within(medios).queryByRole('radio', { name: /^(Tarjeta|Yape|Transferencia)/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Simulaci[oó]n/i)).not.toBeInTheDocument();
  });
});

describe('Cobro · Pago Digital con QR de Mercado Pago', () => {
  beforeEach(() => { window.location.hash = ''; });

  it('Pago Digital genera el QR de Mercado Pago y el pago aprobado permite confirmar', async () => {
    const { confirmar } = montar();
    const u = userEvent.setup();
    await screen.findByLabelText(/Importe a pagar/);
    await u.clear(campo(/Importe a pagar/));
    await u.type(campo(/Importe a pagar/), '40');
    await u.click(screen.getByRole('radio', { name: /Pago Digital/ }));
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

describe('Cobro · de dónde sale la mora', () => {
  beforeEach(() => { window.location.hash = ''; });

  it('explica la mora de la cuota vencida: venció, hoy, días cobrados, tramos y lo ya pagado', async () => {
    montar();
    const seccion = await screen.findByRole('region', { name: 'Mora de la cuota 1' });
    expect(screen.getByRole('button', { name: /¿De dónde sale la mora\?/ })).toHaveAttribute('aria-expanded', 'true');
    expect(within(seccion).getByText('30 días de atraso')).toBeInTheDocument();
    const fechas = within(seccion).getByLabelText('Fechas de la mora');
    expect(fechas).toHaveTextContent(/Venció.*18 sept? 2026/i);
    expect(fechas).toHaveTextContent(/Hoy.*18 oct 2026/i);
    expect(fechas).toHaveTextContent(/Días con mora.*29/);
    const fila = within(within(seccion).getByRole('table', { name: 'Cálculo de la mora por tramos' })).getAllByRole('row')[1];
    expect(fila).toHaveTextContent('29');
    expect(fila).toHaveTextContent(/174\.00/);
    expect(within(seccion).getByText('Ya pagada en abonos anteriores')).toBeInTheDocument();
    expect(screen.getByText(/mora compuesta/)).toBeInTheDocument();
    expect(within(seccion).getByRole('columnheader', { name: 'Base al inicio' })).toBeInTheDocument();
    expect(within(seccion).getByText('Mora a cobrar hoy', { selector: 'dt' })).toBeInTheDocument();
  });

  it('se puede cerrar y volver a abrir sin perder el cálculo', async () => {
    montar();
    const u = userEvent.setup();
    const boton = await screen.findByRole('button', { name: /¿De dónde sale la mora\?/ });
    await u.click(boton);
    expect(screen.queryByRole('region', { name: 'Mora de la cuota 1' })).not.toBeInTheDocument();
    await u.click(boton);
    expect(screen.getByRole('region', { name: 'Mora de la cuota 1' })).toBeInTheDocument();
  });
});
