/*
 * Pago con voucher: varias capturas de Yape se leen con IA, se verifican en NotiPagos y solo «Asociar pago» registra el pago.
 * El servidor es falso: las respuestas imitan el contrato del backend.
 */
import { render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/app/App';
import { lecturasStore, useLecturas } from '@/services/lecturas-store';
import type { LecturaVoucherApi, VerificacionVoucherApi } from '@/services/pagos-api';
import { ASESORA, DETALLE, crearServidor } from './helpers/fake-server';

const json = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } });
const LECTURA: LecturaVoucherApi = {
  esComprobante: true, tipoDocumento: 'Constancia de Yape', medio: 'Yape', emisorNombre: 'Ana Pérez', emisorCuenta: '*** *** 123', origenEntidad: 'Yape',
  destinatarioNombre: 'Préstamos Castillo', destinatarioCuenta: null, destinoEntidad: 'Yape', numeroOperacion: '00123456', codigoSeguridad: '071',
  monto: 150.5, moneda: 'PEN', fecha: '2026-10-17', hora: '15:30', estadoOperacion: 'Exitoso', concepto: null, comision: null,
  otrosDatos: [], observaciones: ['La hora se ve borrosa.']
};
const sellada = (lectura: LecturaVoucherApi, sello: string, faltantes: string[] = []) => ({ lectura, huella: 'a'.repeat(64), faltantes, sello });
const APLICACION = {
  cuota: 1, vencimiento: '2026-09-10', moraPendienteAntes: 10, saldoCuotaAntes: 140.5, aMora: 10, aCuota: 140.5,
  moraPendienteDespues: 0, saldoCuotaDespues: 0, pausaMoraHasta: null
};
const VERIFICADA: VerificacionVoucherApi = {
  lista: true,
  operaciones: [
    { indice: 0, estado: 'VERIFICADA', mensaje: 'Operación confirmada en NotiPagos.', medio: 'Yape', monto: 50, codigoSeguridad: '222', numeroOperacion: null, fechaHora: '2026-10-17T16:00', remitente: 'Ana P.', importeAplicado: 0.5 },
    { indice: 1, estado: 'VERIFICADA', mensaje: 'Operación confirmada en NotiPagos.', medio: 'Yape', monto: 150.5, codigoSeguridad: '071', numeroOperacion: null, fechaHora: '2026-10-17T15:30', remitente: 'Ana P.', importeAplicado: 150 }
  ],
  resumen: {
    fechaEfectiva: '2026-10-17', totalAbonado: 200.5, deudaAntes: 150.5, importeAplicado: 150.5, excedente: 50, deudaDespues: 0,
    totalMora: 10, totalCuota: 140.5, cuotasCubiertas: 1.5, cuotasSaldadas: 1, aplicaciones: [APLICACION]
  },
  sello: 'SELLO-ASOCIACION'
};
const ASOCIADO = {
  pago: { pagoId: 'pago-1', numero: 45, comprobante: 'CP-000045', repetido: false, fechaEfectiva: '2026-10-17', importeAplicado: 150.5, saldoPendiente: 0 },
  totalAbonado: 200.5, excedente: 50, operaciones: 2
};
const BASE = `/api/prestamos/${DETALLE.id}/vouchers`;

interface Respuestas {
  lectura?: (n: number) => Response;
  verificacion?: () => Response;
  asociacion?: () => Response;
}

function montar(r: Respuestas = {}) {
  window.location.hash = `#/prestamos/${DETALLE.id}/voucher`;
  const srv = crearServidor([ASESORA]);
  const base = srv.handler;
  const escrituras: { ruta: string; cuerpo: unknown }[] = [];
  let lecturas = 0;
  vi.stubGlobal('fetch', vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const ruta = String(entrada);
    if ((init?.method ?? 'GET').toUpperCase() !== 'GET') {
      escrituras.push({ ruta, cuerpo: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    }
    if (ruta === `${BASE}/lectura`) {
      lecturas += 1;
      return r.lectura ? r.lectura(lecturas) : json(200, sellada({ ...LECTURA, monto: 149.5 + lecturas }, `SELLO-${lecturas}`));
    }
    if (ruta === `${BASE}/verificacion`) return r.verificacion ? r.verificacion() : json(200, VERIFICADA);
    if (ruta === `${BASE}/asociacion`) return r.asociacion ? r.asociacion() : json(201, ASOCIADO);
    return base(entrada, init);
  }));
  srv.abrirSesion(ASESORA);
  render(<App />);
  return { escrituras };
}

const png = (nombre: string, contenido = nombre) => new File([new Uint8Array([137, 80, 78, 71]), contenido], nombre, { type: 'image/png' });
async function adjuntar(u: ReturnType<typeof userEvent.setup>, ...nombres: string[]) {
  const entrada = await screen.findByLabelText('Capturas de pago');
  await u.upload(entrada, (nombres.length ? nombres : ['yape.png']).map((n) => png(n)));
}
const botonVerificar = () => screen.findByRole('button', { name: 'Verificar pagos' });

describe('Pago con voucher', () => {
  beforeEach(() => { lecturasStore.usarSesion(null); });

  it('lee varias capturas a la vez, muestra el código de seguridad y leer no registra nada', async () => {
    const { escrituras } = montar();
    const u = userEvent.setup();
    await adjuntar(u, 'uno.png', 'dos.png');
    expect(await screen.findByRole('article', { name: 'Datos del voucher' })).toBeInTheDocument();
    expect(screen.getByText('Código 071')).toBeInTheDocument();
    for (const texto of ['Ana Pérez', '00123456', 'La hora se ve borrosa.']) expect(screen.getByText(texto)).toBeInTheDocument();
    expect(await screen.findByText('2 capturas leídas')).toBeInTheDocument();
    expect(await botonVerificar()).toBeEnabled();
    expect(screen.queryByRole('button', { name: /asociar pago/i })).not.toBeInTheDocument();
    expect(escrituras.map((e) => e.ruta)).toEqual([`${BASE}/lectura`, `${BASE}/lectura`]);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('Ana Pérez');
  });

  it('una captura que no se podrá verificar lo explica y no deja verificar', async () => {
    montar({ lectura: () => json(200, sellada({ ...LECTURA, codigoSeguridad: null }, 'S', ['No se pudo leer el código de seguridad (3 dígitos).'])) });
    const u = userEvent.setup();
    await adjuntar(u);
    const alerta = await screen.findByRole('alert', { name: 'No se podrá verificar' });
    expect(within(alerta).getByText('No se pudo leer el código de seguridad (3 dígitos).')).toBeInTheDocument();
    expect(await botonVerificar()).toBeDisabled();
    expect(screen.getByText('Quita las capturas que no se podrán verificar.')).toBeInTheDocument();
  });

  it('verifica en NotiPagos, muestra deuda, cuotas cubiertas y excedente, y solo «Asociar pago» registra', async () => {
    const { escrituras } = montar();
    const u = userEvent.setup();
    await adjuntar(u, 'uno.png', 'dos.png');
    await screen.findByText('2 capturas leídas');
    await u.click(await botonVerificar());

    expect(await screen.findByText('2 pagos verificados')).toBeInTheDocument();
    const verificacion = escrituras.find((e) => e.ruta === `${BASE}/verificacion`);
    expect((verificacion?.cuerpo as { sellos: string[] }).sellos.sort()).toEqual(['SELLO-1', 'SELLO-2']);
    expect(screen.getByText('Cubre 1.5 cuotas')).toBeInTheDocument();
    expect(screen.getByText('1 cuota queda pagada por completo.')).toBeInTheDocument();
    expect(screen.getByText(/superan la deuda: no se aplican y se devuelven al cliente/)).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Aplicación del abono por cuota' })).toBeInTheDocument();
    expect(escrituras.some((e) => e.ruta === `${BASE}/asociacion`)).toBe(false);

    await u.click(screen.getByRole('button', { name: 'Asociar pago' }));
    const dialogo = await screen.findByRole('dialog', { name: '¿Asociar este pago al préstamo?' });
    expect(within(dialogo).getByText('A devolver al cliente')).toBeInTheDocument();
    await u.click(within(dialogo).getByRole('button', { name: 'Sí, asociar pago' }));

    const exito = await screen.findByRole('region', { name: 'Pago asociado' });
    expect(within(exito).getByText('CP-000045')).toBeInTheDocument();
    expect(within(exito).getByText(/Devuelve al cliente/)).toBeInTheDocument();
    const asociacion = escrituras.filter((e) => e.ruta === `${BASE}/asociacion`);
    expect(asociacion).toHaveLength(1);
    const cuerpo = asociacion[0]!.cuerpo as { sello: string; claveIdempotencia: string };
    expect(cuerpo.sello).toBe('SELLO-ASOCIACION');
    expect(cuerpo.claveIdempotencia.length).toBeGreaterThanOrEqual(8);
    expect(screen.getByRole('button', { name: 'Descargar comprobante PDF' })).toBeInTheDocument();
  });

  it('si alguna captura no se verifica, explica por qué, no deja asociar y permite quitarla', async () => {
    montar({
      verificacion: () => json(200, {
        lista: false,
        operaciones: [
          { indice: 0, estado: 'NO_ENCONTRADA', mensaje: 'NotiPagos no registra esta operación.', medio: 'Yape', monto: 150.5, codigoSeguridad: '071', numeroOperacion: null, fechaHora: '2026-10-17T15:30', remitente: null, importeAplicado: null },
          { indice: 1, estado: 'VERIFICADA', mensaje: 'Operación confirmada en NotiPagos.', medio: 'Yape', monto: 150.5, codigoSeguridad: '071', numeroOperacion: null, fechaHora: '2026-10-17T15:30', remitente: 'Ana P.', importeAplicado: 150.5 }
        ],
        resumen: { ...VERIFICADA.resumen!, totalAbonado: 150.5, excedente: 0, cuotasCubiertas: 1 },
        sello: null
      })
    });
    const u = userEvent.setup();
    await adjuntar(u, 'uno.png', 'dos.png');
    await screen.findByText('2 capturas leídas');
    await u.click(await botonVerificar());

    expect(await screen.findByText('1 de 2 capturas por revisar')).toBeInTheDocument();
    expect(screen.getByText('NotiPagos no registra esta operación.')).toBeInTheDocument();
    expect(screen.getByText('No encontrada')).toBeInTheDocument();
    expect(screen.getByText('Cubre 1 cuota')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Asociar pago' })).not.toBeInTheDocument();

    await u.click(screen.getByRole('button', { name: 'Quitar captura' }));
    expect(await screen.findByText('1 captura leída')).toBeInTheDocument();
    expect(await botonVerificar()).toBeEnabled();
  });

  it('lee y verifica capturas de Plin o de apps de bancos, que no tienen código de seguridad', async () => {
    const PLIN: LecturaVoucherApi = { ...LECTURA, tipoDocumento: 'Constancia de Plin', medio: 'Plin', origenEntidad: 'Interbank', codigoSeguridad: null, numeroOperacion: '0045-77' };
    const { escrituras } = montar({
      lectura: () => json(200, sellada(PLIN, 'SELLO-PLIN')),
      verificacion: () => json(200, {
        lista: false,
        operaciones: [{ indice: 0, estado: 'AMBIGUA', mensaje: 'NotiPagos tiene varios pagos de S/ 150.50 a esa hora y la captura no permite saber cuál es.', medio: 'Plin', monto: 150.5, codigoSeguridad: null, numeroOperacion: '0045-77', fechaHora: '2026-10-17T15:30', remitente: null, importeAplicado: null }],
        resumen: null, sello: null
      })
    });
    const u = userEvent.setup();
    await adjuntar(u, 'plin.png');
    expect(await screen.findByText('Op. 0045-77')).toBeInTheDocument();
    expect(screen.queryByText(/Código de seguridad/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert', { name: 'No se podrá verificar' })).not.toBeInTheDocument();
    await u.click(await botonVerificar());
    expect((escrituras.find((e) => e.ruta === `${BASE}/verificacion`)?.cuerpo as { sellos: string[] }).sellos).toEqual(['SELLO-PLIN']);
    expect(await screen.findByText('Varias coincidencias')).toBeInTheDocument();
    expect(screen.getByText(/op\. 0045-77/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Asociar pago' })).not.toBeInTheDocument();
  });

  it('muestra el motivo cuando NotiPagos no está configurado', async () => {
    montar({ verificacion: () => json(503, { codigo: 'NOTIPAGOS_NO_CONFIGURADO', mensaje: 'La verificación con NotiPagos no está configurada en el servidor. Avisa al administrador.' }) });
    const u = userEvent.setup();
    await adjuntar(u);
    await u.click(await botonVerificar());
    expect(await screen.findByText(/no está configurada en el servidor/)).toBeInTheDocument();
  });

  it('si la verificación venció al asociar, vuelve a las capturas para verificar otra vez', async () => {
    montar({ asociacion: () => json(409, { codigo: 'VOUCHER_VERIFICACION_VENCIDA', mensaje: 'La deuda del préstamo cambió desde la verificación. Verifica otra vez.' }) });
    const u = userEvent.setup();
    await adjuntar(u, 'uno.png', 'dos.png');
    await screen.findByText('2 capturas leídas');
    await u.click(await botonVerificar());
    await u.click(await screen.findByRole('button', { name: 'Asociar pago' }));
    await u.click(await screen.findByRole('button', { name: 'Sí, asociar pago' }));
    expect(await screen.findByText(/La deuda del préstamo cambió/)).toBeInTheDocument();
    expect(await botonVerificar()).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Pago asociado' })).not.toBeInTheDocument();
  });

  it('conserva las capturas al salir de la pantalla y permite quitar una', async () => {
    montar();
    const u = userEvent.setup();
    await adjuntar(u, 'primero.png', 'segundo.png');
    await screen.findByRole('article', { name: 'Datos del voucher' });
    window.location.hash = '#/prestamos';
    await screen.findAllByText(/PR-/);
    window.location.hash = `#/prestamos/${DETALLE.id}/voucher`;
    expect(await screen.findByRole('button', { name: 'Quitar primero.png' })).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Quitar segundo.png' }));
    expect(screen.queryByRole('button', { name: 'Quitar segundo.png' })).not.toBeInTheDocument();
  });

  it('si la lectura falla explica el motivo y deja reintentar', async () => {
    montar({ lectura: (n) => (n === 1 ? json(503, { codigo: 'LECTURA_NO_CONFIGURADA', mensaje: 'La lectura con IA no está configurada.' }) : json(200, sellada(LECTURA, 'S'))) });
    const u = userEvent.setup();
    await adjuntar(u);
    expect(await screen.findByText('La lectura con IA no está configurada.')).toBeInTheDocument();
    expect(await botonVerificar()).toBeDisabled();
    await u.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Ana Pérez')).toBeInTheDocument();
  });

  it('avisa cuando el archivo no es un comprobante', async () => {
    montar({ lectura: () => json(200, sellada({ ...LECTURA, esComprobante: false, observaciones: ['Es una foto de un paisaje.'] }, 'S', ['La imagen no parece una constancia de pago.'])) });
    const u = userEvent.setup();
    await adjuntar(u);
    expect(await screen.findByText('No parece un comprobante de pago')).toBeInTheDocument();
    expect(await botonVerificar()).toBeDisabled();
  });

  it('formato no admitido: se explica y no se envía nada', async () => {
    const { escrituras } = montar();
    const u = userEvent.setup({ applyAccept: false });
    const entrada = await screen.findByLabelText('Capturas de pago');
    await u.upload(entrada, new File(['x'], 'nota.txt', { type: 'text/plain' }));
    expect(await screen.findByText(/nota\.txt: formato no admitido/)).toBeInTheDocument();
    await waitFor(() => expect(escrituras).toEqual([]));
  });

  it('bloquea al instante una copia del mismo archivo aunque cambie de nombre', async () => {
    const { escrituras } = montar();
    const u = userEvent.setup();
    const entrada = await screen.findByLabelText('Capturas de pago');
    await u.upload(entrada, [png('yape.png', 'mismo'), png('yape - copia.png', 'mismo')]);
    const aviso = await screen.findByRole('dialog', { name: 'No se puede subir: es la misma evidencia' });
    expect(within(aviso).getByText(/Es el mismo archivo que «yape.png»/)).toBeInTheDocument();
    await u.click(within(aviso).getByRole('button', { name: 'Entendido' }));
    expect(screen.queryByRole('button', { name: 'Quitar yape - copia.png' })).not.toBeInTheDocument();
    expect(escrituras).toHaveLength(1);
  });

  it('cancela otra foto del mismo Yape comparando los datos leídos', async () => {
    montar({ lectura: (n) => json(200, sellada(LECTURA, `SELLO-${n}`)) });
    const u = userEvent.setup();
    await adjuntar(u, 'foto.png', 'otra-foto.png');
    const aviso = await screen.findByRole('dialog', { name: 'No se puede subir: es la misma evidencia' });
    expect(within(aviso).getByText(/es la misma operación/)).toBeInTheDocument();
    expect(within(aviso).getByText('N.° de operación 00123456')).toBeInTheDocument();
    await u.click(within(aviso).getByRole('button', { name: 'Entendido' }));
    expect(await screen.findByText('1 captura leída')).toBeInTheDocument();
  });

  it('rechaza una captura que ya respalda un pago registrado', async () => {
    montar({ lectura: () => json(409, { codigo: 'VOUCHER_DUPLICADO', mensaje: 'Esta captura ya respalda el pago CP-000045.' }) });
    const u = userEvent.setup();
    await adjuntar(u);
    expect(await screen.findByText('Esta captura ya respalda el pago CP-000045.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Quitar yape.png' })).not.toBeInTheDocument();
  });

  it('muestra la pantalla de proceso al verificar y al asociar, y la retira al terminar', async () => {
    montar();
    const u = userEvent.setup();
    await adjuntar(u, 'uno.png', 'dos.png');
    await screen.findByText('2 capturas leídas');
    await u.click(await botonVerificar());
    expect(await screen.findByRole('dialog', { name: 'Verificando los pagos' })).toBeInTheDocument();
    await u.click(await screen.findByRole('button', { name: 'Asociar pago' }, { timeout: 3000 }));
    expect(screen.queryByRole('dialog', { name: 'Verificando los pagos' })).not.toBeInTheDocument();
    await u.click(await screen.findByRole('button', { name: 'Sí, asociar pago' }));
    expect(await screen.findByRole('dialog', { name: 'Asociando el pago' })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Pago asociado' }, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Asociando el pago' })).not.toBeInTheDocument();
  });

  it('una transferencia a la cuenta BCP se valida con la constancia y otro destinatario se rechaza', async () => {
    const TRANSFERENCIA: LecturaVoucherApi = {
      ...LECTURA, tipoDocumento: 'Constancia de transferencia', medio: 'Transferencia interbancaria', origenEntidad: 'BBVA', codigoSeguridad: null,
      destinatarioNombre: 'Lucas Leonardo Munoz Wong', destinatarioCuenta: '002-570-103703691055-03', destinoEntidad: 'BCP',
      numeroOperacion: '00000004000000000', destinoTipo: 'CUENTA'
    };
    montar({
      lectura: (n) => json(200, sellada({ ...TRANSFERENCIA, numeroOperacion: `0000000400000000${n}` }, `S-T${n}`)),
      verificacion: () => json(200, {
        ...VERIFICADA, lista: false, sello: null,
        operaciones: [
          { ...VERIFICADA.operaciones[1], indice: 0, medio: 'BBVA', verificacion: 'CONSTANCIA', codigoSeguridad: null, numeroOperacion: '00000004000000000',
            mensaje: 'Constancia validada: el pago fue a la cuenta de la empresa y la operación no se usó antes.' },
          { ...VERIFICADA.operaciones[0], indice: 1, estado: 'DESTINO_INCORRECTO', verificacion: null, importeAplicado: null,
            mensaje: 'La cuenta de destino (191-12345678-0-12) no es la cuenta BCP ni la CCI de la empresa.' }
        ]
      })
    });
    const u = userEvent.setup();
    await adjuntar(u, 'bbva.png', 'otra.png');
    expect(await screen.findAllByText(/se valida con la constancia/)).not.toHaveLength(0);
    expect(screen.queryByText(/Código/)).not.toBeInTheDocument();
    await screen.findByText('2 capturas leídas');
    await u.click(await botonVerificar());
    expect(await screen.findByText('Constancia bancaria')).toBeInTheDocument();
    expect(screen.getByText('Otro destinatario')).toBeInTheDocument();
    expect(screen.getByText(/no es la cuenta BCP ni la CCI de la empresa/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Asociar pago' })).not.toBeInTheDocument();
  });

  it('permite tomar una foto del voucher impreso con la cámara', async () => {
    montar();
    const camara = await screen.findByLabelText('Foto del voucher');
    expect(camara).toHaveAttribute('capture', 'environment');
    expect(camara).toHaveAttribute('accept', 'image/*');
    await userEvent.setup().upload(camara, png('foto.png'));
    expect(await screen.findByRole('article', { name: 'Datos del voucher' })).toBeInTheDocument();
  });

  it('las capturas se borran al cambiar de sesión', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));
    lecturasStore.usarSesion('a');
    const id = lecturasStore.leer(DETALLE.id, png('v.png'));
    lecturasStore.usarSesion('b');
    const { result } = renderHook(() => useLecturas());
    expect(result.current.find((l) => l.id === id)).toBeUndefined();
  });
});
