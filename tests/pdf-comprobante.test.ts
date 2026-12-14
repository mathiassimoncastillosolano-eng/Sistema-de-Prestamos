import { describe, expect, it } from 'vitest';
import { crearComprobantePdf, leerComprobante, nombreArchivoComprobante, type DatosComprobante } from '@/lib/pdf-comprobante';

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
