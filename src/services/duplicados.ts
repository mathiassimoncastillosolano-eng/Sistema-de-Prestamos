import { fecha } from '@/lib/dates';
import { money } from '@/lib/format';
import type { LecturaVoucherApi } from './pagos-api';

/*
 * Cuándo dos capturas son la misma evidencia. Primer filtro: el archivo, byte a byte (una copia con otro nombre también).
 * Segundo filtro: lo que leyó la IA. El servidor repite ambos controles contra los pagos ya registrados.
 */
export function bytesDe(archivo: File): Promise<Uint8Array> {
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(new Uint8Array(lector.result as ArrayBuffer));
    lector.onerror = () => rechazar(lector.error);
    lector.readAsArrayBuffer(archivo);
  });
}

export const mismosBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

const limpio = (s: string | null) => (s ?? '').replace(/[^0-9a-z]/gi, '').toLowerCase();

/**
 * Datos que coinciden si ambas lecturas son la misma operación, o null si son distintas. Un dato suelto nunca basta: hace
 * falta el mismo monto y, además, el mismo número de operación o el mismo código de seguridad con la misma fecha y hora.
 */
export function coincidencias(a: LecturaVoucherApi, b: LecturaVoucherApi): string[] | null {
  if (!a.esComprobante || !b.esComprobante || a.monto === null || a.monto !== b.monto) return null;
  const numero = !!limpio(a.numeroOperacion) && limpio(a.numeroOperacion) === limpio(b.numeroOperacion);
  const codigo = !!a.codigoSeguridad && a.codigoSeguridad === b.codigoSeguridad;
  const momento = !!a.fecha && !!a.hora && a.fecha === b.fecha && a.hora === b.hora;
  if (!numero && !(codigo && momento)) return null;
  return [`Monto ${money(a.monto)}`,
    ...(numero ? [`N.° de operación ${a.numeroOperacion}`] : []),
    ...(codigo ? [`Código de seguridad ${a.codigoSeguridad}`] : []),
    ...(momento ? [`Fecha y hora ${fecha(a.fecha!)} ${a.hora}`] : [])];
}
