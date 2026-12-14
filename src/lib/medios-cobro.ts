/*
 * MEDIOS DE COBRO DE LA EMPRESA: a dónde paga el cliente. Mantener en sincronía con el servidor
 * (backend/.../pagos/voucher/CuentasEmpresa.java), que es quien valida que cada pago llegó aquí.
 *
 * Los QR son el contenido exacto de los QR oficiales de Yape y Plin del titular (EMVCo, con su CRC). Se redibujan nítidos
 * desde este texto: no cambiarlo a mano. Si el titular genera un QR nuevo, se reemplaza el texto completo.
 */

export const TITULAR = 'Lucas Leonardo Muñoz Wong';

/** Yape y Plin usan el mismo celular. */
export const CELULAR = '968330483';
export const celularLegible = (c = CELULAR) => `${c.slice(0, 3)} ${c.slice(3, 6)} ${c.slice(6)}`;

/** Cuenta BCP (14 dígitos) para pagos desde el BCP o depósitos en agente o ventanilla. */
export const CUENTA_BCP = '57003703691055';
/** CCI (20 dígitos) para transferencias desde otros bancos. */
export const CCI = '00257010370369105503';

/** «57003703691055» → «570-03703691-0-55» (formato de cuenta de ahorros BCP). */
export const cuentaBcpLegible = (c = CUENTA_BCP) => `${c.slice(0, 3)}-${c.slice(3, 11)}-${c.slice(11, 12)}-${c.slice(12)}`;
/** «00257010370369105503» → «002-570-103703691055-03» (banco, plaza, cuenta, control). */
export const cciLegible = (c = CCI) => `${c.slice(0, 3)}-${c.slice(3, 6)}-${c.slice(6, 18)}-${c.slice(18)}`;

export interface QrBilletera {
  billetera: 'Yape' | 'Plin';
  /** Contenido del QR oficial. */
  contenido: string;
  /** Versión y nivel de corrección del QR oficial: se conservan al redibujarlo. */
  version: number;
  correccion: 'L' | 'M';
  /** Nombre que muestra la app al escanearlo. */
  nombreEnApp: string;
}

export const QR_YAPE: QrBilletera = {
  billetera: 'Yape',
  contenido: '0002010102113932d294169985e35dbbbb945ebf796f2dfc5204561153036045802PE5906YAPERO6004Lima6304D282',
  version: 6,
  correccion: 'M',
  nombreEnApp: 'Lucas Leonardo Munoz Wong'
};

export const QR_PLIN: QrBilletera = {
  billetera: 'Plin',
  contenido: '0002015802PE0102115204482953036045912P2P Transfer6004Lima26560032bddf7bb950084b1998db1eb5cfdf5d960116Plin Network P2P630415F7',
  version: 6,
  correccion: 'L',
  nombreEnApp: 'LUCAS MUÑOZ'
};

/** CRC-16/CCITT-FALSE del estándar EMVCo (campo 63): comprueba que el contenido de un QR no se alteró. */
export function crcEmv(texto: string) {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(texto)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}
