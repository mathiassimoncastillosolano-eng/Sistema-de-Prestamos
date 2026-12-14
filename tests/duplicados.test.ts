import { describe, expect, it } from 'vitest';
import { bytesDe, coincidencias, mismosBytes } from '@/services/duplicados';
import type { LecturaVoucherApi } from '@/services/pagos-api';

const BASE = { esComprobante: true, monto: 50, numeroOperacion: '00123456', codigoSeguridad: '071', fecha: '2026-10-17', hora: '15:30' } as LecturaVoucherApi;

describe('archivos repetidos', () => {
  it('una copia con otro nombre tiene los mismos bytes', async () => {
    const [a, b, c] = await Promise.all([
      bytesDe(new File(['yape'], 'a.png')), bytesDe(new File(['yape'], 'copia.png')), bytesDe(new File(['otro'], 'a.png'))
    ]);
    expect(mismosBytes(a, b)).toBe(true);
    expect(mismosBytes(a, c)).toBe(false);
  });
});

describe('datos repetidos', () => {
  it('mismo monto y número de operación es la misma evidencia', () => {
    expect(coincidencias(BASE, { ...BASE, codigoSeguridad: null, hora: null, numeroOperacion: '0012 3456' })).not.toBeNull();
  });
  it('sin número, bastan el mismo monto, código, fecha y hora', () => {
    expect(coincidencias({ ...BASE, numeroOperacion: null }, { ...BASE, numeroOperacion: null })).toHaveLength(3);
  });
  it('un solo dato igual no basta', () => {
    expect(coincidencias(BASE, { ...BASE, monto: 60 })).toBeNull();
    expect(coincidencias(BASE, { ...BASE, numeroOperacion: '999', hora: '15:31' })).toBeNull();
    expect(coincidencias(BASE, { ...BASE, numeroOperacion: '999', codigoSeguridad: '555' })).toBeNull();
  });
});
