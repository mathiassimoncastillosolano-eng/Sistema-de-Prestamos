import { describe, expect, it } from 'vitest';
import { cobroEnEfectivo, esDecimo, techoDecimo } from '@/lib/efectivo';

describe('Efectivo con un decimal', () => {
  it('redondea hacia arriba a S/ 0.10: la empresa nunca regala un céntimo', () => {
    expect(techoDecimo(12.44)).toBe(12.5);
    expect(techoDecimo(12.41)).toBe(12.5);
    expect(techoDecimo(12.5)).toBe(12.5);
    expect(techoDecimo(9.16)).toBe(9.2);
    expect(techoDecimo(0.01)).toBe(0.1);
    expect(techoDecimo(17.1)).toBe(17.1);
    expect(techoDecimo(0.1 + 0.2)).toBe(0.3); // sin errores de coma flotante
  });
  it('separa lo cobrado del redondeo', () => {
    expect(cobroEnEfectivo(12.44)).toEqual({ cobrado: 12.5, redondeo: 0.06 });
    expect(cobroEnEfectivo(9.16)).toEqual({ cobrado: 9.2, redondeo: 0.04 });
    expect(cobroEnEfectivo(8)).toEqual({ cobrado: 8, redondeo: 0 });
  });
  it('reconoce los múltiplos de S/ 0.10', () => {
    expect(esDecimo(1.2)).toBe(true);
    expect(esDecimo(10)).toBe(true);
    expect(esDecimo(1.19)).toBe(false);
    expect(esDecimo(0.3)).toBe(true);
  });
});
