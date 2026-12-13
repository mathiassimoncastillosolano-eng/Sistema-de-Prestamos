/* Bloqueo extrajudicial en las pantallas de pago. El servidor es la autoridad: si responde CLIENTE_EXTRAJUDICIAL se muestra
   el aviso formal (nunca un error genérico con «Reintentar»), y en el cobro solo puede registrarse el dinero digital que ya
   estaba confirmado antes del bloqueo. Usa el servidor falso a nivel de fetch (no prueba la base real). */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import App from '@/app/App';
import { ASESORA, DETALLE, crearServidor } from './helpers/fake-server';

const COBRO_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const json = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } });
const RECHAZO_EXTRAJUDICIAL = { codigo: 'CLIENTE_EXTRAJUDICIAL', mensaje: 'El cliente está en cobranza extrajudicial.' };
const DETALLE_EXTRAJUDICIAL = { ...DETALLE, estadoCliente: 'EXTRAJUDICIAL', situacionJudicial: 'EXTRAJUDICIAL', extrajudicialDesde: '2026-09-30' };

const cobroConConfirmado = {
  id: COBRO_ID, prestamoId: DETALLE.id, estado: 'ABIERTO', pagoId: null,
  componentes: [{ id: 'k1', medio: 'TRANSFERENCIA', importe: 80, referencia: 'SIM-TRF-ABCD1234', estado: 'CONFIRMADO', creadoEn: '2026-10-18T10:00:00-05:00', resueltoEn: '2026-10-18T10:01:00-05:00', qrDemostracion: null, procedencia: 'SIMULADA', evidencia: null }],
  totalConfirmado: 80, totalEnEspera: 0, simulado: true, aviso: 'Simulación', procedenciaGeneral: 'SIMULADA', modoVerificacion: 'SIMULADO'
};

interface Escenario {
  /** Lo que devuelve GET del préstamo: el estado guardado puede estar atrasado respecto del servidor. */
  detalle: typeof DETALLE | typeof DETALLE_EXTRAJUDICIAL;
  /** Respuesta de POST /cobros: el cobro recuperado o el rechazo extrajudicial. */
  abrirCobro: () => Response;
  ruta: 'cobro' | 'voucher';
}

function montar({ detalle, abrirCobro, ruta }: Escenario) {
  window.location.hash = `#/prestamos/${DETALLE.id}/${ruta}`;
  const srv = crearServidor([ASESORA]);
  const base = srv.handler;
  const confirmar = vi.fn();
  const subirVoucher = vi.fn();
  const verificarYape = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = String(entrada);
    const metodo = (init?.method ?? 'GET').toUpperCase();
    if (url === `/api/prestamos/${DETALLE.id}` && metodo === 'GET') return json(200, detalle);
    if (url === `/api/prestamos/${DETALLE.id}/cobros` && metodo === 'POST') return abrirCobro();
    if (url === `/api/cobros/${COBRO_ID}/confirmar`) {
      const cuerpo = JSON.parse(String(init?.body));
      confirmar(cuerpo);
      return json(200, { pagoId: 'p1', numero: 9, comprobante: 'CP-000009', repetido: false, fechaEfectiva: '2026-10-18', importeAplicado: cuerpo.importe, saldoPendiente: 1129.5 });
    }
    if (url === `/api/prestamos/${DETALLE.id}/vouchers/lectura` && metodo === 'POST') { subirVoucher(); return json(409, RECHAZO_EXTRAJUDICIAL); }
    if (url.includes('/pagos/vista-previa')) return json(200, { fechaEfectiva: '2026-10-18', primeraCuotaConDeuda: 1, hastaCuota: 1, deudaTotal: 1209.5, deudaHastaCuota: 609.5, importe: 0, cuotas: [], aplicaciones: [], totalMora: 0, totalCuota: 0, deudaDespues: 1209.5 });
    if (url === `/api/prestamos/${DETALLE.id}/yape`) return json(200, { modo: 'SIMULADO', motivo: '', receptor: 'Receptor de demostración', titularConfigurado: null, qrReal: false, qrTexto: 'SIMULACION-NO-COBRA|X', puedeVerificar: true, aviso: 'QR de demostración: NO recibe dinero.' });
    if (url === `/api/cobros/${COBRO_ID}/yape/verificar`) { verificarYape(); return json(409, RECHAZO_EXTRAJUDICIAL); }
    if (url.startsWith('/api/prestamos/') && url.endsWith('/pagos')) return json(200, []);
    return base(entrada, init);
  }));
  srv.abrirSesion(ASESORA);
  render(<App />);
  return { confirmar, subirVoucher, verificarYape };
}

const cobroSinConfirmar = { ...cobroConConfirmado, componentes: [], totalConfirmado: 0 };

const avisoExtrajudicial = () => screen.findByRole('alert', { name: 'Cliente extrajudicial' });

describe('Cobro · cliente extrajudicial', () => {
  it('sin dinero confirmado: muestra el aviso y no ofrece registrar nada', async () => {
    montar({ detalle: DETALLE_EXTRAJUDICIAL, abrirCobro: () => json(409, RECHAZO_EXTRAJUDICIAL), ruta: 'cobro' });

    expect(await avisoExtrajudicial()).toHaveTextContent(/Pasó a cobranza extrajudicial el 30 sep\.? 2026/i);
    expect(screen.queryByRole('button', { name: /Registrar lo ya confirmado/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Importe a pagar/)).not.toBeInTheDocument();
  });

  it('con dinero ya confirmado: registra solo ese importe, sin efectivo y cancelando lo que esté en espera', async () => {
    const { confirmar } = montar({ detalle: DETALLE_EXTRAJUDICIAL, abrirCobro: () => json(200, cobroConConfirmado), ruta: 'cobro' });
    const u = userEvent.setup();

    expect(await avisoExtrajudicial()).toBeInTheDocument();
    const panel = await screen.findByRole('region', { name: 'Dinero ya confirmado' });
    await u.click(within(panel).getByRole('button', { name: /Registrar lo ya confirmado/ }));

    await waitFor(() => expect(confirmar).toHaveBeenCalledTimes(1));
    expect(confirmar.mock.calls[0][0]).toMatchObject({ importe: 80, efectivoAplicado: 0, efectivoEntregado: 0, descartarPendientes: true });
    expect(await screen.findByRole('heading', { name: 'Cobro registrado' })).toBeInTheDocument();
  });

  it('si el servidor ya lo considera extrajudicial aunque el préstamo diga otra cosa, muestra el aviso y no un error genérico', async () => {
    montar({ detalle: DETALLE, abrirCobro: () => json(409, RECHAZO_EXTRAJUDICIAL), ruta: 'cobro' });

    expect(await avisoExtrajudicial()).toBeInTheDocument();
    expect(screen.queryByText('No se pudo preparar el cobro')).not.toBeInTheDocument();
  });
});

describe('Yape · cliente extrajudicial', () => {
  it('si al verificar el servidor recalcula que ya es extrajudicial, la pantalla muestra el aviso y no un error del Yape', async () => {
    // El cobro se abrió cuando aún era moroso; al verificar, el servidor ya lo considera extrajudicial.
    let aperturas = 0;
    const { verificarYape } = montar({
      detalle: DETALLE, ruta: 'cobro',
      abrirCobro: () => (++aperturas === 1 ? json(200, cobroSinConfirmar) : json(409, RECHAZO_EXTRAJUDICIAL))
    });
    const u = userEvent.setup();

    await screen.findByLabelText(/Importe a pagar/);
    await u.click(screen.getByRole('radio', { name: /Yape/ }));
    await u.type(await screen.findByLabelText(/Monto transferido/), '50');
    await u.type(screen.getByLabelText(/Código de seguridad de 3 dígitos/), '071');
    await u.click(screen.getByRole('button', { name: /Verificar Yape/ }));

    await waitFor(() => expect(verificarYape).toHaveBeenCalledTimes(1));
    expect(await avisoExtrajudicial()).toBeInTheDocument();
    expect(screen.queryByLabelText(/Importe a pagar/)).not.toBeInTheDocument();
  });
});

describe('Voucher · cliente extrajudicial', () => {
  it('si el servidor rechaza el archivo por extrajudicial, muestra el aviso en lugar de un error del archivo', async () => {
    const { subirVoucher } = montar({ detalle: DETALLE, abrirCobro: () => json(409, RECHAZO_EXTRAJUDICIAL), ruta: 'voucher' });
    const u = userEvent.setup();

    const entrada = await screen.findByLabelText('Archivo del voucher');
    await u.upload(entrada, new File([new Uint8Array([137, 80, 78, 71])], 'voucher.png', { type: 'image/png' }));

    await waitFor(() => expect(subirVoucher).toHaveBeenCalledTimes(1));
    expect(await avisoExtrajudicial()).toBeInTheDocument();
  });
});
