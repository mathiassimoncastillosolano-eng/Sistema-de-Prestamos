import { describe, expect, it } from 'vitest';
import { crearComprobantePdf, leerComprobante, lineasDetalle, nombreArchivoComprobante, type DatosComprobante } from '@/lib/pdf-comprobante';
import { tipoDeComprobante } from '@/lib/tipo-comprobante';

const DATOS: DatosComprobante = {
  numero: 'CP-000007', leyenda: 'Comprobante interno de pago SIMULADO. No es boleta, factura ni documento SUNAT. No se movió dinero real.',
  emisor: { denominacion: 'Préstamos Castillo', ruc: null, domicilio: null },
  cliente: { nombre: 'Rosa Moroso Prueba', tipoDocumento: 'DNI', numeroDocumento: '99999991' },
  prestamo: { codigo: 'PR-1001', fechaPrestamo: '2026-08-20' },
  agencia: 'Sur Prueba', trabajador: 'Valeria Quintana', origen: 'COBRO', fechaEfectiva: '2026-12-08', registradoEn: '2026-12-08T10:15:00-05:00',
  medios: [
    { medio: 'EFECTIVO', importeAplicado: 75, importeEntregado: 100, vuelto: 25, referencia: null },
    { medio: 'YAPE', importeAplicado: 125, importeEntregado: 125, vuelto: 0, referencia: 'SIM-YAPE-AB12CD34' }
  ],
  aplicaciones: [{ cuota: 1, vencimiento: '2026-09-18', moraPendienteAntes: 10, saldoCuotaAntes: 200, aMora: 10, aCuota: 190, moraPendienteDespues: 0, saldoCuotaDespues: 10, pausaMoraHasta: '2026-12-31' }],
  totales: { aplicado: 200, aMora: 10, aCuota: 190, efectivoEntregado: 100, vuelto: 25, deudaAntes: 1826, saldoPendiente: 1626 }
};

describe('Comprobante PDF', () => {
  it('se genera desde el JSON inmutable, con la marca de simulación y el número en el nombre del archivo', async () => {
    const d = leerComprobante(JSON.stringify(DATOS));
    const doc = await crearComprobantePdf(d);
    const bytes = doc.output('arraybuffer');
    expect(bytes.byteLength).toBeGreaterThan(2000);
    expect(nombreArchivoComprobante(d.numero)).toContain('CP-000007');
  });
  it('el mismo JSON produce el mismo número y totales (la reimpresión no cambia datos)', () => {
    const a = leerComprobante(JSON.stringify(DATOS)); const b = leerComprobante(JSON.stringify(DATOS));
    expect(a.numero).toBe(b.numero); expect(a.totales).toEqual(b.totales);
  });
  it('un pago con Yape verificado en NotiPagos no lleva la marca de simulación y lista sus operaciones', async () => {
    const d = leerComprobante(JSON.stringify({
      ...DATOS, origen: 'VOUCHER', simulado: false, leyenda: 'Recibo interno del pago',
      medios: [{ medio: 'YAPE', importeAplicado: 200, importeEntregado: 200, vuelto: 0, referencia: '991', procedencia: 'NOTIPAGOS' }],
      voucher: { operaciones: [{ fechaHora: '2026-12-08T09:58', monto: 250, importeAplicado: 200, numeroOperacion: '12345678', remitente: 'Rosa M.' }], nota: 'Operaciones de Yape verificadas en NotiPagos.' }
    }));
    const texto = (await crearComprobantePdf(d)).output();
    expect(texto).toContain('RECIBO INTERNO DE PAGO');
    expect(texto).not.toContain('OPERACION SIMULADA');
    expect(texto).toMatch(/Yape \\?\(verificado en NotiPagos\\?\)/);
    expect(texto).toContain('VOUCHER: PAGOS VERIFICADOS EN NOTIPAGOS');
    expect(texto).toContain('12345678');
  });
  it('los comprobantes antiguos (sin marca) siguen saliendo como simulados', async () => {
    const texto = (await crearComprobantePdf(leerComprobante(JSON.stringify(DATOS)))).output();
    expect(texto).toContain('OPERACION SIMULADA');
    expect(texto).toMatch(/Yape \\?\(simulado\\?\)/);
  });
  it('una transferencia de Plin verificada en NotiPagos se nombra como tal y muestra el medio del cliente', async () => {
    const d = leerComprobante(JSON.stringify({
      ...DATOS, origen: 'VOUCHER', simulado: false, leyenda: 'Recibo interno del pago',
      medios: [{ medio: 'TRANSFERENCIA', importeAplicado: 20, importeEntregado: 20, vuelto: 0, referencia: '801', procedencia: 'NOTIPAGOS' }],
      voucher: { operaciones: [{ fechaHora: '2026-12-08T09:58', monto: 20, importeAplicado: 20, numeroOperacion: '004577', remitente: 'Juan P.', medio: 'Plin' }], nota: 'Verificado.' }
    }));
    const texto = (await crearComprobantePdf(d)).output();
    expect(texto).toMatch(/Transferencia \\?\(verificada en NotiPagos\\?\)/);
    expect(texto).toContain('Plin');
    expect(texto).not.toContain('OPERACION SIMULADA');
  });
});

describe('Comprobante PDF · comprobantes internos antiguos (CP)', () => {
  it('lleva el recuadro con RUC y número, el detalle, el total en letras y la leyenda de documento interno', async () => {
    const d = leerComprobante(JSON.stringify({ ...DATOS, emisor: { denominacion: 'Préstamos Castillo', ruc: '20123456789', domicilio: 'Av. Ejemplo 123' } }));
    const texto = (await crearComprobantePdf(d)).output();
    expect(texto).toContain('RUC 20123456789');
    expect(texto).toContain('COMPROBANTE DE PAGO');
    expect(texto).toContain('CP-000007');
    expect(texto).toContain('IMPORTE TOTAL');
    expect(texto).toContain('SON: DOSCIENTOS CON 00/100 SOLES');
    expect(texto).toContain('como comprobante de pago SUNAT');
    expect(texto).toContain('FORMA DE PAGO');
  });

  it('sin RUC configurado lo dice en el recuadro en vez de inventarlo', async () => {
    const texto = (await crearComprobantePdf(leerComprobante(JSON.stringify(DATOS)))).output();
    expect(texto).toContain('RUC no registrado');
  });

  it('cada cuota aporta una línea de mora y otra de cuota; un pago incompleto se llama abono', () => {
    expect(lineasDetalle(DATOS)).toEqual([
      { descripcion: 'Mora de la cuota 1 (venció el 18 sep 2026)', importe: 10 },
      { descripcion: 'Abono de la cuota 1 del préstamo PR-1001 (vence el 18 sep 2026)', importe: 190 }
    ]);
    const completa = { ...DATOS, aplicaciones: [{ ...DATOS.aplicaciones[0], aMora: 0, saldoCuotaDespues: 0 }] };
    expect(lineasDetalle(completa)).toEqual([{ descripcion: 'Pago de la cuota 1 del préstamo PR-1001 (vence el 18 sep 2026)', importe: 190 }]);
  });
});

const BOLETA: DatosComprobante = {
  ...DATOS, tipo: 'BOLETA', serie: 'B001', correlativo: 12, numero: 'B001-00000012', simulado: false, leyenda: undefined,
  emisor: { denominacion: 'Préstamos Castillo', ruc: '20612345678', domicilio: 'Av. Arequipa 1234, Lince, Lima' },
  cliente: { nombre: 'Juan Perez Quispe', tipoDocumento: 'DNI', numeroDocumento: '45678912', domicilio: 'Jr. Las Flores 120, Lima' },
  medios: [{ medio: 'EFECTIVO', importeAplicado: 104, importeEntregado: 110, vuelto: 6, referencia: null }],
  detalle: [
    { descripcion: 'Intereses de la cuota 4 del prestamo PR-1001', afectacion: 'GRAVADO', valorVenta: 16.95, igv: 3.05, importe: 20 },
    { descripcion: 'Interes moratorio de la cuota 4', afectacion: 'INAFECTO', valorVenta: 4, igv: 0, importe: 4 },
    { descripcion: 'Amortizacion de capital de la cuota 4', afectacion: 'INAFECTO', valorVenta: 80, igv: 0, importe: 80 }
  ],
  tributos: { opGravada: 16.95, opInafecta: 84, igv: 3.05, tasaIgv: 0.18, importeTotal: 104 }
};

describe('Comprobante PDF · boleta y factura con formato SUNAT', () => {
  it('la boleta lleva RUC del emisor, tipo, serie y número, el resumen tributario y el total en letras, sin leyendas', async () => {
    const texto = (await crearComprobantePdf(leerComprobante(JSON.stringify(BOLETA)))).output();
    expect(texto).toContain('20612345678');
    expect(texto).toContain('BOLETA DE VENTA ELECTR');
    expect(texto).toContain('B001-00000012');
    expect(texto).toContain('Op. Gravada');
    expect(texto).toContain('S/ 16.95');
    expect(texto).toContain('S/ 3.05');
    expect(texto).toContain('S/ 104.00');
    expect(texto).toContain('SON: CIENTO CUATRO CON 00/100 SOLES');
    expect(texto).toContain('45678912');
    expect(texto).not.toContain('SUNAT');
    expect(texto).not.toContain('OPERACION SIMULADA');
    expect(texto).toContain('Forma de pago');
    expect(texto).toContain('IMPORTE TOTAL');
  });

  it('se dibuja solo en negro, sin colores de fondo ni de texto', async () => {
    const texto = (await crearComprobantePdf(leerComprobante(JSON.stringify(BOLETA)))).output();
    // jsPDF escribe cada color RGB como «r g b rg» (relleno y texto) o «r g b RG» (trazo): todos deben ser negro.
    const colores = texto.match(/\d*\.?\d+ \d*\.?\d+ \d*\.?\d+ (?:rg|RG)/g) ?? [];
    expect(colores.filter((c) => !/^0(?:\.0+)? 0(?:\.0+)? 0(?:\.0+)? (?:rg|RG)$/.test(c))).toEqual([]);
  });

  it('la factura lleva la razón social y el RUC del cliente y el valor unitario sin IGV', async () => {
    const factura = { ...BOLETA, tipo: 'FACTURA', serie: 'F001', correlativo: 3, numero: 'F001-00000003',
      cliente: { nombre: 'Comercial Andina S.A.C.', tipoDocumento: 'RUC 20', numeroDocumento: '20456789012', domicilio: 'Av. Brasil 500, Lima' } };
    const texto = (await crearComprobantePdf(leerComprobante(JSON.stringify(factura)))).output();
    expect(texto).toContain('FACTURA ELECTR');
    expect(texto).toContain('F001-00000003');
    expect(texto).toContain('Comercial Andina S.A.C.');
    expect(texto).toContain('20456789012');
    expect(texto).toContain('Valor Unitario');
    expect(texto).toContain('16.95');
  });
});

describe('Tipo de comprobante según su número', () => {
  it('el efectivo con redondeo muestra la columna y la nota; sin redondeo el comprobante no cambia', async () => {
    const conRedondeo = (await crearComprobantePdf(leerComprobante(JSON.stringify({
      ...DATOS, simulado: false,
      medios: [{ medio: 'EFECTIVO', importeAplicado: 12.44, importeEntregado: 20, vuelto: 7.5, redondeo: 0.06, referencia: null, procedencia: 'PRESENCIAL' }]
    })))).output();
    expect(conRedondeo).toContain('Redondeo');
    expect(conRedondeo).toContain('0.06');
    expect(conRedondeo).toContain('7.50');
    const sinRedondeo = (await crearComprobantePdf(leerComprobante(JSON.stringify(DATOS)))).output();
    expect(sinRedondeo).not.toContain('Redondeo');
  });
  it('B001 es boleta, F001 es factura y CP es un comprobante interno antiguo', () => {
    expect(tipoDeComprobante('B001-00000012')).toBe('BOLETA');
    expect(tipoDeComprobante('F001-00000003')).toBe('FACTURA');
    expect(tipoDeComprobante('CP-000007')).toBe('INTERNO');
  });
});
