import { describe, expect, it } from 'vitest';
import { CCI, CUENTA_BCP, QR_PLIN, QR_YAPE, cciLegible, celularLegible, crcEmv, cuentaBcpLegible } from '@/lib/medios-cobro';
import { crearMediosPagoPdf, modulosQr, nombreArchivoMediosPago } from '@/lib/pdf-medios-pago';

describe('Medios de cobro de la empresa', () => {
  it('los QR de Yape y Plin conservan su CRC EMVCo (el contenido no se alteró al copiarlo)', () => {
    for (const q of [QR_YAPE, QR_PLIN]) {
      expect(q.contenido.slice(-8, -4)).toBe('6304');
      expect(crcEmv(q.contenido.slice(0, -4))).toBe(q.contenido.slice(-4));
    }
  });
  it('se redibujan con la misma versión del QR oficial (41 × 41 módulos) y sus tres localizadores', () => {
    for (const q of [QR_YAPE, QR_PLIN]) {
      const m = modulosQr(q);
      expect(m).toHaveLength(41);
      for (const [r, c] of [[0, 0], [0, 34], [34, 0]]) {
        expect(m[r][c] && m[r][c + 6] && m[r + 6][c] && m[r + 3][c + 3]).toBe(true);
        expect(m[r + 1][c + 1]).toBe(false);
      }
    }
  });
  it('cuenta, CCI y celular se muestran en el formato de cada banco', () => {
    expect(cuentaBcpLegible()).toBe('570-03703691-0-55');
    expect(cciLegible()).toBe('002-570-103703691055-03');
    expect(cuentaBcpLegible().replace(/-/g, '')).toBe(CUENTA_BCP);
    expect(cciLegible().replace(/-/g, '')).toBe(CCI);
    expect(celularLegible()).toBe('968 330 483');
  });
});

describe('PDF de medios de pago', () => {
  it('lleva Yape, Plin, la cuenta BCP, el CCI y el titular', async () => {
    const texto = (await crearMediosPagoPdf(undefined, '2026-12-14')).output();
    for (const t of ['YAPE', 'PLIN', '968 330 483', '570-03703691-0-55', '002-570-103703691055-03', 'Lucas Leonardo Mu', 'Emitido el 14 dic 2026']) {
      expect(texto).toContain(t);
    }
    expect(texto).not.toContain('Cliente'.toUpperCase());
  });
  it('desde un préstamo se personaliza con el cliente, la cuota que toca y lo vencido', async () => {
    const doc = await crearMediosPagoPdf({
      cliente: 'Rosa Moroso Prueba', prestamo: 'PR-1001', asesor: 'Valeria Quintana',
      proxima: { numero: 4, vencimiento: '2026-12-18', importe: 210.5 }, vencido: 420.75
    }, '2026-12-14');
    const texto = doc.output();
    for (const t of ['Rosa Moroso Prueba', 'PR-1001', 'CUOTA 4', '210.50', '420.75', 'Asesor: Valeria Quintana']) expect(texto).toContain(t);
    expect(doc.getNumberOfPages()).toBe(1);
    expect(nombreArchivoMediosPago('PR-1001')).toBe('Prestamos-Castillo-medios-de-pago-PR-1001.pdf');
  });
});

describe('Datos del préstamo para el PDF', () => {
  it('toma la primera cuota no pagada y suma lo vencido (cuota + mora)', async () => {
    const { cobroDe } = await import('@/features/pagos/boton-medios-pago');
    const cuota = (numero: number, estado: 'PAGADA' | 'VENCIDA' | 'PENDIENTE', totalPendiente: number) =>
      ({ numero, estado, totalPendiente, fechaVencimiento: `2026-${String(8 + numero).padStart(2, '0')}-18` });
    const p = {
      clienteNombre: 'Rosa Moroso Prueba', numero: 1001, asesorNombre: 'Valeria Quintana',
      cuotas: [cuota(1, 'PAGADA', 0), cuota(2, 'VENCIDA', 215.3), cuota(3, 'VENCIDA', 205.45), cuota(4, 'PENDIENTE', 200)]
    } as unknown as Parameters<typeof cobroDe>[0];
    expect(cobroDe(p)).toEqual({
      cliente: 'Rosa Moroso Prueba', prestamo: 'PR-1001', asesor: 'Valeria Quintana',
      proxima: { numero: 2, vencimiento: '2026-10-18', importe: 215.3 }, vencido: 420.75
    });
  });
});
