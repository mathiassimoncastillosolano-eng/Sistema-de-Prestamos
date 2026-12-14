/* Tipo de comprobante a partir de su número: B001-00000012 es boleta, F001-00000003 es factura y CP-000007 es un
   comprobante interno antiguo (anterior a las boletas y facturas). */

export type TipoComprobante = 'BOLETA' | 'FACTURA' | 'INTERNO';

export const tipoDeComprobante = (numero: string): TipoComprobante =>
  /^B[A-Z0-9]{3}-\d{8}$/.test(numero) ? 'BOLETA' : /^F[A-Z0-9]{3}-\d{8}$/.test(numero) ? 'FACTURA' : 'INTERNO';

/** «Boleta de venta electrónica», «Factura electrónica» o «Comprobante de pago». */
export const NOMBRE_COMPROBANTE: Record<TipoComprobante, string> = {
  BOLETA: 'Boleta de venta electrónica', FACTURA: 'Factura electrónica', INTERNO: 'Comprobante de pago'
};

/** Para los botones: «Descargar boleta PDF». */
export const NOMBRE_CORTO: Record<TipoComprobante, string> = { BOLETA: 'boleta', FACTURA: 'factura', INTERNO: 'comprobante' };
