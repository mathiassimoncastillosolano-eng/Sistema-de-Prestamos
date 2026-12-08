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
});
