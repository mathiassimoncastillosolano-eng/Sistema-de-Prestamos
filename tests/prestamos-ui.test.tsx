/* Pruebas de la interfaz remasterizada de Préstamos y Cuotas. Usan el servidor FALSO a nivel de fetch (tests/helpers/fake-server.ts):
   comprueban lo que hace el frontend con las respuestas del contrato, NO la fórmula ni la base de datos reales
   (eso lo cubren las pruebas del backend). */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import App from '@/app/App';
import { datosPdfRegistrado, datosPdfSimulacion } from '@/features/loans/pdf-datos';
import { nombreArchivoPdf } from '@/lib/pdf';
import { ASESORA, DETALLE, armarSimulacion, crearServidor } from './helpers/fake-server';

function montar(hash: string) {
  window.location.hash = hash;
  const srv = crearServidor([ASESORA]);
  srv.instalar();
  srv.abrirSesion(ASESORA);
  render(<App />);
  return srv;
}

/** Simula una pantalla de escritorio para que las listas se pinten como tabla y no como tarjetas. */
function conEscritorio<T>(fn: () => Promise<T>) {
  const original = window.matchMedia;
  window.matchMedia = ((q: string) => ({ matches: true, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
  return fn().finally(() => { window.matchMedia = original; });
}

async function irACondiciones(u: ReturnType<typeof userEvent.setup>) {
  const grupo = await screen.findByRole('group', { name: 'Clientes' });
  await u.click(within(grupo).getAllByRole('button')[0]);
  await u.click(screen.getByRole('button', { name: 'Continuar' }));
  await screen.findByRole('heading', { name: 'Condiciones del préstamo' });
  await screen.findAllByText('Fecha del préstamo'); // condiciones cargadas
}

describe('Registrar préstamo · condiciones', () => {
  it('arranca con monto 0.00, plazo 0, sin errores ni simulación, con fechas profesionales', async () => {
    const srv = montar('#/solicitud');
    const u = userEvent.setup();
    await irACondiciones(u);

    expect(screen.getByLabelText(/Monto solicitado/)).toHaveValue('0.00');
    expect(screen.getByLabelText(/Plazo/)).toHaveValue('0');
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    expect(screen.getByText('Hoy · Lima, Perú')).toBeInTheDocument();
    expect(screen.getByText('Primera cuota')).toBeInTheDocument();
    expect(screen.queryByText(/Un mes después/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ver cronograma de cuotas/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeDisabled();
    expect(srv.llamadas.some((l) => l.ruta === '/api/prestamos/simulacion')).toBe(false);
  });

  it('con datos válidos pide la simulación al servidor, habilita el cronograma y permite descargar el PDF sin código', async () => {
    await conEscritorio(async () => {
      const srv = montar('#/solicitud');
      const u = userEvent.setup();
      await irACondiciones(u);
      await u.type(screen.getByLabelText(/Monto solicitado/), '1000');
      await u.type(screen.getByLabelText(/Plazo/), '2');

      const boton = screen.getByRole('button', { name: /Ver cronograma de cuotas/ });
      await waitFor(() => expect(boton).toBeEnabled(), { timeout: 4000 });
      const pedido = srv.llamadas.filter((l) => l.ruta === '/api/prestamos/simulacion').at(-1);
      expect(pedido?.cuerpo).toEqual({ capital: 1000, plazoMeses: 2, fechaPrestamo: '2026-10-18' });

      await u.click(boton);
      const dialogo = await screen.findByRole('dialog');
      expect(within(dialogo).getAllByText(/Simulación previa al registro/)).toHaveLength(1); // aviso único y discreto
      expect(within(dialogo).queryByText(/Simulación no registrada/)).not.toBeInTheDocument();
      expect(within(dialogo).queryByText(/PR-\d+/)).not.toBeInTheDocument();
      // el mismo cliente elegido en el paso 1, con su documento
      expect(within(dialogo).getByText('Cliente de prueba')).toBeInTheDocument();
      expect(within(dialogo).getByText(/DNI 99999991/)).toBeInTheDocument();
      expect(within(dialogo).getByText('Mostrando cuotas 1–2 de 2')).toBeInTheDocument();
      const tabla = within(dialogo).getByRole('table', { name: 'Cronograma de cuotas simulado' });
      expect(within(tabla).getAllByRole('columnheader').map((h) => h.textContent?.trim())).toEqual(['N.º', 'Vence', 'Capital', 'Interés', 'Cuota', 'Saldo cap.']);
      expect(within(dialogo).getByRole('button', { name: 'Descargar cronograma PDF' })).toBeEnabled();
    });
  });

  it('si se vacía el monto vuelve a bloquear el cronograma y limpia el resultado', async () => {
    montar('#/solicitud');
    const u = userEvent.setup();
    await irACondiciones(u);
    const monto = screen.getByLabelText(/Monto solicitado/);
    await u.type(monto, '1000');
    await u.type(screen.getByLabelText(/Plazo/), '2');
    await waitFor(() => expect(screen.getByRole('button', { name: /Ver cronograma de cuotas/ })).toBeEnabled(), { timeout: 4000 });

    await u.clear(monto);
    await waitFor(() => expect(screen.getByRole('button', { name: /Ver cronograma de cuotas/ })).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeDisabled();
  });
});

describe('Registrar préstamo · confirmación', () => {
  async function hastaConfirmacion(srv: ReturnType<typeof montar>) {
    const u = userEvent.setup();
    await irACondiciones(u);
    await u.type(screen.getByLabelText(/Monto solicitado/), '1000');
    await u.type(screen.getByLabelText(/Plazo/), '2');
    const continuar = screen.getByRole('button', { name: 'Continuar' });
    await waitFor(() => expect(continuar).toBeEnabled(), { timeout: 4000 });
    await u.click(continuar);
    await screen.findByRole('heading', { name: 'Revisión y confirmación' });
    expect(srv).toBeDefined();
    return u;
  }

  it('repite el cronograma completo, registra con lo revisado y redirige al detalle real', async () => {
    const srv = montar('#/solicitud');
    const u = await hastaConfirmacion(srv);
    // bloques: cliente, condiciones, resumen financiero, detalle de cuotas y acciones
    expect(screen.getByRole('region', { name: 'Cliente seleccionado' })).toHaveTextContent('Cliente de prueba');
    const condiciones = screen.getByRole('region', { name: 'Condiciones del préstamo' });
    for (const t of ['Capital solicitado', 'Plazo', 'Tasa aplicada', 'Moneda', 'Frecuencia de cuotas', 'Asesor responsable', 'Fecha del préstamo', 'Primera fecha de vencimiento']) {
      expect(within(condiciones).getByText(t)).toBeInTheDocument();
    }
    const resumen = screen.getByLabelText('Resumen financiero');
    for (const t of ['Cuota mensual', 'Intereses totales', 'Total contractual', 'Número de cuotas']) expect(within(resumen).getByText(t)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Detalle de cuotas' })).toBeInTheDocument();
    expect(screen.queryByText(/Simulación previa al registro/)).not.toBeInTheDocument(); // el aviso no se repite aquí
    expect(screen.getByRole('button', { name: 'Descargar cronograma PDF' })).toBeInTheDocument();

    await u.click(screen.getByRole('button', { name: /Registrar préstamo/ }));
    await u.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Registrar' }));

    await waitFor(() => expect(window.location.hash).toBe(`#/prestamos/${DETALLE.id}`));
    const envios = srv.llamadas.filter((l) => l.ruta === '/api/prestamos' && l.metodo === 'POST');
    expect(envios).toHaveLength(1); // sin doble envío
    const sim = armarSimulacion(1000, 2);
    expect(envios[0]?.cuerpo).toMatchObject({ capital: 1000, plazoMeses: 2, fechaPrestamo: sim.fechaDesembolso, totalContractualEsperado: sim.totalContractual });
  });

  it('si el servidor responde CONDICIONES_DESACTUALIZADAS lo explica, recalcula y no navega', async () => {
    const srv = montar('#/solicitud');
    const u = await hastaConfirmacion(srv);
    srv.desactualizarCondiciones(true);
    await u.click(screen.getByRole('button', { name: /Registrar préstamo/ }));
    await u.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Registrar' }));

    const alerta = await screen.findByRole('alert');
    expect(within(alerta).getByText('Las condiciones cambiaron')).toBeInTheDocument();
    expect(window.location.hash).toBe('#/solicitud');
    await waitFor(() => expect(srv.llamadas.filter((l) => l.ruta === '/api/prestamos/simulacion').length).toBeGreaterThan(1));
  });
});

describe('Listado de préstamos', () => {
  it('usa datos reales, ofrece las señales con texto y contador, filas clicables y sin icono de ojo', async () => {
    await conEscritorio(async () => {
      montar('#/prestamos');
      const u = userEvent.setup();
      const tabla = await screen.findByRole('table', { name: 'Listado de préstamos' });
      expect(within(tabla).getByText('PR-1001')).toBeInTheDocument();
      expect(within(tabla).getByText('PR-1002')).toBeInTheDocument();

      const estados = within(screen.getByRole('radiogroup', { name: 'Filtrar por señal' })).getAllByRole('radio').map((r) => r.textContent?.replace(/\s+/g, ' ').trim());
      expect(estados[0]).toBe('Todos 2'); // cada señal lleva TEXTO y contador, nunca solo color
      expect(estados).toContain('Con atraso 1');
      expect(screen.queryByRole('radio', { name: /Rechazado|Aprobado|En evaluación/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Ver detalle del préstamo/ })).not.toBeInTheDocument();

      await u.click(screen.getByRole('radio', { name: /Con atraso/ }));
      await waitFor(() => expect(within(screen.getByRole('table', { name: 'Listado de préstamos' })).queryByText('PR-1002')).not.toBeInTheDocument());
    });
  });

  it('cada chip cuenta y muestra todo lo que cumple su condición, sin cambiar lo que se ve al entrar', async () => {
    await conEscritorio(async () => {
      montar('#/prestamos');
      const u = userEvent.setup();
      const tabla = await screen.findByRole('table', { name: 'Listado de préstamos' });
      // Al entrar: solo la regla del período (PR-1004 ya pagó su cuota del mes y no se ve).
      expect(within(tabla).queryByText('PR-1004')).not.toBeInTheDocument();
      const chips = within(screen.getByRole('radiogroup', { name: 'Filtrar por señal' })).getAllByRole('radio').map((r) => r.textContent?.replace(/\s+/g, ' ').trim());
      expect(chips[0]).toBe('Todos 2');
      expect(chips).toContain('Pagado 1');

      await u.click(screen.getByRole('radio', { name: /Pagado/ }));
      const conPagado = screen.getByRole('table', { name: 'Listado de préstamos' });
      await waitFor(() => expect(within(conPagado).getByText('PR-1004')).toBeInTheDocument());
      expect(within(conPagado).queryByText('PR-1001')).not.toBeInTheDocument();
      expect(screen.getByText(/^1$/, { selector: 'b' })).toBeInTheDocument();

      // Volver a «Todos» regresa a la vista inicial.
      await u.click(within(screen.getByRole('radiogroup', { name: 'Filtrar por señal' })).getByRole('radio', { name: /^Todos/ }));
      await waitFor(() => expect(within(screen.getByRole('table', { name: 'Listado de préstamos' })).queryByText('PR-1004')).not.toBeInTheDocument());
    });
  });

  it('busca por código, cliente o documento y abre el detalle con clic o con teclado', async () => {
    await conEscritorio(async () => {
      montar('#/prestamos');
      const u = userEvent.setup();
      await screen.findByRole('table', { name: 'Listado de préstamos' });

      await u.type(screen.getByRole('searchbox', { name: 'Buscar préstamos' }), '88888882');
      await waitFor(() => expect(within(screen.getByRole('table', { name: 'Listado de préstamos' })).queryByText('PR-1001')).not.toBeInTheDocument());
      const fila = within(screen.getByRole('table', { name: 'Listado de préstamos' })).getAllByRole('row')[1] as HTMLElement;
      fila.focus();
      await u.keyboard('{Enter}');
      await waitFor(() => expect(window.location.hash).toBe('#/prestamos/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'));
    });
  });

  it('un préstamo vigente que ya pagó la cuota del mes se ve en negro, sin decir que está pagado del todo', async () => {
    const { SenalBadge, textoSenalPrestamo } = await import('@/features/loans/senal');
    render(<><SenalBadge senal="NEGRO" texto={textoSenalPrestamo('NEGRO', 'Vigente')} /><SenalBadge senal="NEGRO" texto={textoSenalPrestamo('NEGRO', 'Cancelado')} /></>);
    expect(screen.getByText('Cuota pagada').closest('[data-senal]')).toHaveAttribute('data-senal', 'NEGRO');
    expect(screen.getByText('Pagado')).toBeInTheDocument();
    // Negro de verdad (no el color de texto del tema, que en claro es azul marino).
    expect(screen.getByText('Pagado').closest('[data-senal]')).toHaveClass('bg-black', 'text-white');
    expect(screen.getByText('Pagado').closest('[data-senal]')).not.toHaveClass('bg-ink');
  });

  it('los pagados de otra sucursal no se ven al inicio, pero el buscador sí los encuentra', async () => {
    await conEscritorio(async () => {
      montar('#/prestamos');
      const u = userEvent.setup();
      const tabla = await screen.findByRole('table', { name: 'Listado de préstamos' });
      expect(within(tabla).queryByText('PR-1003')).not.toBeInTheDocument();

      await u.type(screen.getByRole('searchbox', { name: 'Buscar préstamos' }), 'Norte Pagado');
      const encontrada = await screen.findByText('PR-1003');
      expect(within(screen.getByRole('table', { name: 'Listado de préstamos' })).getByText('Cliente Norte Pagado')).toBeInTheDocument();
      expect(encontrada).toBeInTheDocument();
      expect(screen.getByText(/búsqueda en todos los préstamos/)).toBeInTheDocument();

      await u.clear(screen.getByRole('searchbox', { name: 'Buscar préstamos' }));
      await waitFor(() => expect(screen.queryByText('PR-1003')).not.toBeInTheDocument());
    });
  });

  it('no muestra indicadores (KPI) y ofrece «Todas las agencias»', async () => {
    montar('#/prestamos');
    const u = userEvent.setup();
    const sucursal = await screen.findByRole('combobox', { name: 'Sucursal' });
    expect(screen.queryByRole('region', { name: 'Resumen de la cartera' })).not.toBeInTheDocument();
    await u.click(sucursal);
    expect(await screen.findByRole('option', { name: 'Todas las agencias' })).toBeInTheDocument();
  });

  it('el selector «Estado del préstamo» envía `estado` al servidor, filtra la lista y se quita con «Limpiar filtros»', async () => {
    await conEscritorio(async () => {
      const srv = montar('#/prestamos');
      const u = userEvent.setup();
      const tabla = () => within(screen.getByRole('table', { name: 'Listado de préstamos' }));
      await screen.findByRole('table', { name: 'Listado de préstamos' });
      expect(tabla().getByText('PR-1001')).toBeInTheDocument();
      expect(tabla().getByText('PR-1002')).toBeInTheDocument();
      expect(srv.llamadas.some((l) => l.ruta.includes('estado='))).toBe(false);

      await u.click(screen.getByRole('combobox', { name: 'Estado del préstamo' }));
      await u.click(await screen.findByRole('option', { name: 'En mora' }));

      await waitFor(() => expect(srv.llamadas.some((l) => l.ruta.includes('estado=En+mora'))).toBe(true));
      await waitFor(() => expect(tabla().queryByText('PR-1002')).not.toBeInTheDocument());
      expect(tabla().getByText('PR-1001')).toBeInTheDocument();

      await u.click(screen.getByRole('button', { name: /Limpiar filtros/ }));
      await waitFor(() => expect(tabla().getByText('PR-1002')).toBeInTheDocument());
      const ultima = srv.llamadas.filter((l) => l.ruta.startsWith('/api/prestamos')).at(-1);
      expect(ultima?.ruta).not.toContain('estado=');
    });
  });

  it('con «Cancelado» en el período, el resumen dice «cancelados en» el mes (el servidor filtra por mes de cancelación)', async () => {
    await conEscritorio(async () => {
      const srv = montar('#/prestamos');
      const u = userEvent.setup();
      await screen.findByRole('table', { name: 'Listado de préstamos' });
      await u.click(screen.getByRole('combobox', { name: 'Estado del préstamo' }));
      await u.click(await screen.findByRole('option', { name: 'Cancelado' }));
      await waitFor(() => expect(srv.llamadas.some((l) => l.ruta.includes('estado=Cancelado'))).toBe(true));
      expect(await screen.findByText(/cancelados en octubre/)).toBeInTheDocument();
    });
  });

  it('con «Todas las agencias» el estado se envía a cada sucursal', async () => {
    await conEscritorio(async () => {
      const srv = montar('#/prestamos');
      const u = userEvent.setup();
      await screen.findByRole('table', { name: 'Listado de préstamos' });

      await u.click(screen.getByRole('combobox', { name: 'Sucursal' }));
      await u.click(await screen.findByRole('option', { name: 'Todas las agencias' }));
      await u.click(screen.getByRole('combobox', { name: 'Estado del préstamo' }));
      await u.click(await screen.findByRole('option', { name: 'Cancelado' }));

      await waitFor(() => {
        const pedidas = srv.llamadas.filter((l) => l.ruta.includes('estado=Cancelado')).map((l) => l.ruta);
        expect(pedidas.some((r) => r.includes('agenciaId=a2'))).toBe(true); // la otra sucursal también recibe el estado
        expect(pedidas.length).toBeGreaterThanOrEqual(2);
      });
    });
  });

  it('«Solo mis préstamos» se apoya en el dato real `propio`', async () => {
    await conEscritorio(async () => {
      montar('#/prestamos');
      const u = userEvent.setup();
      await screen.findByRole('table', { name: 'Listado de préstamos' });
      await u.click(screen.getByRole('checkbox', { name: 'Solo mis préstamos' }));
      await waitFor(() => expect(within(screen.getByRole('table', { name: 'Listado de préstamos' })).queryByText('PR-1002')).not.toBeInTheDocument());
      expect(within(screen.getByRole('table', { name: 'Listado de préstamos' })).getByText('PR-1001')).toBeInTheDocument();
    });
  });
});

describe('Detalle del préstamo y cuotas', () => {
  it('muestra cabecera, las cinco tarjetas, condiciones, historial real y el cronograma con estados', async () => {
    await conEscritorio(async () => {
      montar(`#/prestamos/${DETALLE.id}`);
      expect(await screen.findByText('PR-1001')).toBeInTheDocument();
      expect(screen.getByText(/Sur Prueba · Asesor Valeria Quintana/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Descargar cronograma PDF/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Ver contrato/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Descargar contrato PDF/ })).toBeInTheDocument();
      expect(await screen.findByRole('button', { name: /Medios de pago PDF/ })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Mensaje para el cliente/ })).not.toBeInTheDocument();
      for (const k of ['Capital original', 'Intereses pactados', 'Importe contractual total', 'Capital pendiente', 'Mora pendiente', 'Deuda total']) {
        expect(screen.getByText(k)).toBeInTheDocument();
      }
      expect(screen.getByText('Alta de préstamo')).toBeInTheDocument();

      const tabla = screen.getByRole('table', { name: 'Cronograma de cuotas' });
      expect(within(tabla).getAllByRole('columnheader').map((h) => h.textContent?.trim())).toContain('Estado');
      expect(within(tabla).getByText('Vencida')).toBeInTheDocument();
      expect(within(tabla).getByText('Al día')).toBeInTheDocument();
      expect(within(tabla).queryByRole('button', { name: /Ver detalle de la cuota/ })).not.toBeInTheDocument(); // sin botón-ojo: la fila es el control
    });
  });

  it('abrir una cuota (clic en la fila) muestra datos reales con su mora y lo pagado', async () => {
    await conEscritorio(async () => {
      montar(`#/prestamos/${DETALLE.id}`);
      const u = userEvent.setup();
      await u.click(await screen.findByRole('row', { name: 'Ver detalle de la cuota 1' }));
      const dialogo = await screen.findByRole('dialog');
      expect(within(dialogo).getByText('Vencida')).toBeInTheDocument();
      expect(within(dialogo).getByText('Días de atraso')).toBeInTheDocument();
      expect(within(dialogo).getByText('Mora pendiente')).toBeInTheDocument();
      expect(within(dialogo).getByText('Pagado a la cuota')).toBeInTheDocument();
    });
  });

  it('un préstamo inexistente muestra «no encontrado» y no datos de demostración', async () => {
    montar('#/prestamos/00000000-0000-4000-8000-000000000000');
    expect(await screen.findByText('Préstamo no encontrado')).toBeInTheDocument();
  });
});

describe('Datos del PDF', () => {
  it('la simulación no lleva código de préstamo y el registrado sí (PR-{número})', () => {
    const simulacion = datosPdfSimulacion(armarSimulacion(1000, 2), { cliente: { nombre: 'X', tipoDocumento: 'DNI', numeroDocumento: '1' } });
    expect(simulacion.tipo).toBe('simulacion');
    expect(simulacion.codigo).toBeUndefined();
    expect(nombreArchivoPdf(simulacion)).toBe('Prestamos-Castillo-simulacion-cronograma.pdf');

    const registrado = datosPdfRegistrado(DETALLE as never);
    expect(registrado.tipo).toBe('registrado');
    expect(registrado.codigo).toBe('PR-1001');
    expect(registrado.totalContractual).toBe(DETALLE.totalContractual);
    expect(nombreArchivoPdf(registrado)).toBe('Prestamos-Castillo-PR-1001-cronograma.pdf');
  });
});

describe('Cliente durante el proceso', () => {
  it('se identifica en condiciones y confirmación, y al cambiar de cliente no queda el anterior', async () => {
    window.location.hash = '#/solicitud';
    const srv = crearServidor([ASESORA]);
    srv.instalar();
    srv.abrirSesion(ASESORA);
    srv.agregarCliente({ id: '33333333-3333-4333-8333-333333333333', numero: 7, numeroDocumento: '77777777', nombre: 'Segundo Cliente Prueba' });
    render(<App />);
    const u = userEvent.setup();

    await u.click(await screen.findByRole('button', { name: /Cliente de prueba/ }));
    await u.click(screen.getByRole('button', { name: 'Continuar' }));
    await screen.findByRole('heading', { name: 'Condiciones del préstamo' });
    const tarjeta = screen.getByRole('region', { name: 'Cliente seleccionado' });
    expect(tarjeta).toHaveTextContent('Cliente de prueba');
    expect(tarjeta).toHaveTextContent('DNI 99999991');
    expect(tarjeta).toHaveTextContent('999999999'); // celular real del cliente

    await u.click(screen.getByRole('button', { name: 'Atrás' }));
    await screen.findByRole('heading', { name: 'Selecciona al cliente' });
    await u.click(screen.getByRole('button', { name: /Segundo Cliente Prueba/ }));
    await u.click(screen.getByRole('button', { name: 'Continuar' }));
    await screen.findByRole('heading', { name: 'Condiciones del préstamo' });
    const nueva = screen.getByRole('region', { name: 'Cliente seleccionado' });
    expect(nueva).toHaveTextContent('Segundo Cliente Prueba');
    expect(nueva).toHaveTextContent('DNI 77777777');
    expect(screen.queryByText('Cliente de prueba')).not.toBeInTheDocument();
  });
});

describe('Paginación del cronograma', () => {
  it('con 60 cuotas: 1–10, 11–20…, tamaños 10/20/30, numeración original y totales completos', async () => {
    await conEscritorio(async () => {
      montar('#/solicitud');
      const u = userEvent.setup();
      await irACondiciones(u);
      await u.type(screen.getByLabelText(/Monto solicitado/), '6000');
      await u.type(screen.getByLabelText(/Plazo/), '60');
      await waitFor(() => expect(screen.getByRole('button', { name: /Ver cronograma de cuotas/ })).toBeEnabled(), { timeout: 4000 });
      await u.click(screen.getByRole('button', { name: /Ver cronograma de cuotas/ }));
      const dialogo = await screen.findByRole('dialog');

      const numeros = () => within(within(dialogo).getByRole('table', { name: 'Cronograma de cuotas simulado' })).getAllByRole('row').slice(1, -1).map((r) => within(r).getAllByRole('cell')[0]?.textContent);
      expect(within(dialogo).getByText('Mostrando cuotas 1–10 de 60')).toBeInTheDocument();
      expect(numeros()).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
      expect(within(dialogo).getByRole('button', { name: 'Página anterior' })).toBeDisabled();

      await u.click(within(dialogo).getByRole('button', { name: 'Página siguiente' }));
      expect(within(dialogo).getByText('Mostrando cuotas 11–20 de 60')).toBeInTheDocument();
      expect(numeros()[0]).toBe('11'); // la numeración no se reinicia

      await u.click(within(dialogo).getByRole('button', { name: 'Página 6' }));
      expect(within(dialogo).getByText('Mostrando cuotas 51–60 de 60')).toBeInTheDocument();
      expect(within(dialogo).getByRole('button', { name: 'Página siguiente' })).toBeDisabled();
      expect(within(dialogo).getByText('Totales')).toBeInTheDocument(); // los totales siguen siendo los del cronograma completo

      await u.click(within(dialogo).getByRole('combobox', { name: 'Filas por página' }));
      await u.click(within(await screen.findByRole('listbox')).getByRole('option', { name: '30' }));
      expect(within(dialogo).getByText('Mostrando cuotas 1–30 de 60')).toBeInTheDocument(); // vuelve a la primera página
      expect(numeros()).toHaveLength(30);
    });
  });

  it('el detalle de un préstamo registrado también se pagina y conserva el clic en la fila', async () => {
    await conEscritorio(async () => {
      montar(`#/prestamos/${DETALLE.id}`);
      const tabla = await screen.findByRole('table', { name: 'Cronograma de cuotas' });
      expect(screen.getByText('Mostrando cuotas 1–2 de 2')).toBeInTheDocument();
      expect(within(tabla).getAllByRole('row', { name: /Ver detalle de la cuota/ })).toHaveLength(2);
    });
  });
});
