import { describe, expect, it } from 'vitest';
import { marcarExtrajudiciales, venceHaceUnAnio } from '@/features/loans/extrajudicial';

describe('Extrajudicial · 12 meses desde la primera cuota impaga', () => {
  it('cambia justo al cumplirse el año', () => {
    expect(venceHaceUnAnio('2025-12-13', '2026-12-12')).toBe(false);
    expect(venceHaceUnAnio('2025-12-12', '2026-12-12')).toBe(true);
    expect(venceHaceUnAnio('2024-02-29', '2025-02-28')).toBe(true);
    expect(venceHaceUnAnio(null, '2026-12-12')).toBe(false);
  });

  it('es un estado del cliente: marca todos sus préstamos y no toca los de otros', () => {
    const fila = (clienteId: string, proximoVencimiento: string, cuotasVencidas: number) =>
      ({ clienteId, proximoVencimiento, cuotasVencidas, situacionJudicial: 'SIN_PROCESO' as 'EXTRAJUDICIAL' | 'SIN_PROCESO' });
    const r = marcarExtrajudiciales([fila('a', '2021-01-08', 4), fila('a', '2027-01-01', 0), fila('b', '2026-11-24', 1)], '2026-12-12');
    expect(r.map((p) => p.situacionJudicial)).toEqual(['EXTRAJUDICIAL', 'EXTRAJUDICIAL', 'SIN_PROCESO']);
  });
});
