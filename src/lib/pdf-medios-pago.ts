/* =========================================================
   MEDIOS DE PAGO PARA EL CLIENTE. PDF que el asesor descarga y envía: Yape y Plin con sus QR (redibujados como vectores,
   nítidos a cualquier tamaño), la cuenta BCP y el CCI. Si se genera desde un préstamo, lleva el nombre del cliente, el
   código del préstamo y lo que toca pagar. No envía nada: solo descarga el archivo.
   ========================================================= */
import qrcode from 'qrcode-generator';
import { BRAND } from './config';
import { fecha, hoySistema } from './dates';
import { money } from './format';
import {
  CCI, CELULAR, CUENTA_BCP, QR_PLIN, QR_YAPE, TITULAR, cciLegible, celularLegible, cuentaBcpLegible, type QrBilletera
} from './medios-cobro';

type Rgb = [number, number, number];
const TINTA: Rgb = [17, 27, 43];
const APAGADO: Rgb = [92, 102, 118];
const LINEA: Rgb = [222, 228, 236];
const MARCA: Rgb = [18, 54, 90];
const NOCHE: Rgb = [11, 24, 48];
const TURQUESA: Rgb = [47, 224, 200];
const SUAVE: Rgb = [244, 247, 250];
const ALERTA: Rgb = [143, 91, 10];
const ALERTA_FONDO: Rgb = [253, 244, 225];
const YAPE: Rgb = [116, 34, 132];
const PLIN: Rgb = [0, 170, 190];
const BCP: Rgb = [0, 45, 114];
const BCP_NARANJA: Rgb = [255, 120, 0];

/** Lo que toca pagar en el préstamo (opcional). */
export interface CobroDelPrestamo {
  cliente: string;
  prestamo: string;
  /** Próxima cuota por pagar: vencimiento (yyyy-MM-dd) e importe pendiente (cuota + mora). */
  proxima?: { numero: number; vencimiento: string; importe: number } | null;
  /** Lo vencido a hoy (cuotas vencidas + mora). */
  vencido?: number;
  asesor?: string;
}

export const nombreArchivoMediosPago = (prestamo?: string) => `${BRAND.archivo}-medios-de-pago${prestamo ? `-${prestamo}` : ''}.pdf`;

/** Matriz de módulos del QR con la misma versión y corrección que el oficial (así se lee igual en cualquier app). */
export function modulosQr(q: QrBilletera): boolean[][] {
  const qr = qrcode(q.version as TypeNumber, q.correccion);
  qr.addData(q.contenido, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
}

type TypeNumber = Parameters<typeof qrcode>[0];

export async function crearMediosPagoPdf(cobro?: CobroDelPrestamo, hoy = hoySistema()) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 16;
  const util = W - M * 2;

  const texto = (t: string, x: number, y: number, o: { size: number; color: Rgb; bold?: boolean; align?: 'left' | 'center' | 'right'; espacio?: number }) => {
    doc.setFont('helvetica', o.bold ? 'bold' : 'normal').setFontSize(o.size).setTextColor(...o.color);
    doc.text(t, x, y, { align: o.align ?? 'left', charSpace: o.espacio ?? 0 });
  };
  const etiqueta = (t: string, x: number, y: number, color: Rgb, align: 'left' | 'right' = 'left') =>
    // jsPDF no descuenta el espaciado entre letras al alinear a la derecha: ahí va sin él.
    texto(t.toUpperCase(), x, y, { size: 7, color, bold: true, espacio: align === 'right' ? 0 : 0.45, align });

  // ---------- Encabezado ----------
  doc.setFillColor(...NOCHE).rect(0, 0, W, 46, 'F');
  doc.setFillColor(...MARCA).circle(W - 18, -8, 40, 'F');
  doc.setFillColor(...TURQUESA).rect(0, 46, W, 1.2, 'F');
  texto(BRAND.nombre.toUpperCase(), M, 13.5, { size: 8, color: TURQUESA, bold: true, espacio: 0.9 });
  texto('Medios de pago', M, 26, { size: 25, color: [255, 255, 255], bold: true });
  texto('Paga tu cuota desde Yape, Plin o cualquier banco.', M, 33.5, { size: 10.5, color: [201, 214, 230] });
  texto(`Titular: ${TITULAR}`, M, 39.5, { size: 9, color: [201, 214, 230] });

  // ---------- Tarjeta del cliente ----------
  let y = 54;
  if (cobro) {
    const alto = cobro.vencido && cobro.vencido > 0 ? 34 : 27;
    doc.setFillColor(...SUAVE).setDrawColor(...LINEA).setLineWidth(0.3).roundedRect(M, y, util, alto, 3, 3, 'FD');
    etiqueta('Cliente', M + 6, y + 8, APAGADO);
    texto(doc.splitTextToSize(cobro.cliente, util * 0.5)[0] as string, M + 6, y + 15, { size: 13, color: TINTA, bold: true });
    texto(`Préstamo ${cobro.prestamo}`, M + 6, y + 21.5, { size: 9, color: APAGADO });
    const xd = W - M - 6;
    if (cobro.proxima) {
      etiqueta(`Cuota ${cobro.proxima.numero} · vence ${fecha(cobro.proxima.vencimiento)}`, xd, y + 8, APAGADO, 'right');
      texto(money(cobro.proxima.importe), xd, y + 18, { size: 20, color: MARCA, bold: true, align: 'right' });
    } else {
      texto('Sin cuotas por pagar', xd, y + 15, { size: 11, color: APAGADO, bold: true, align: 'right' });
    }
    if (cobro.vencido && cobro.vencido > 0) {
      doc.setFillColor(...ALERTA_FONDO).roundedRect(M + 6, y + 25, util - 12, 6.5, 1.5, 1.5, 'F');
      texto(`Monto vencido a hoy: ${money(cobro.vencido)} (incluye mora). Ponte al día cuanto antes.`, M + 9, y + 29.3, { size: 8.5, color: ALERTA, bold: true });
    }
    y += alto + 7;
  }

  // ---------- Billeteras ----------
  texto('Yape y Plin', M, y, { size: 13, color: TINTA, bold: true });
  texto(`Escanea el QR o envía al celular ${celularLegible()}.`, M, y + 5.5, { size: 9, color: APAGADO });
  y += 9;
  const gap = 6;
  const ancho = (util - gap) / 2;
  const altoTarjeta = 82;
  const tarjeta = (q: QrBilletera, x: number, color: Rgb, ayuda: string) => {
    doc.setFillColor(255, 255, 255).setDrawColor(...LINEA).setLineWidth(0.35).roundedRect(x, y, ancho, altoTarjeta, 3.5, 3.5, 'FD');
    doc.setFillColor(...color).roundedRect(x, y, ancho, 12, 3.5, 3.5, 'F').rect(x, y + 6, ancho, 6, 'F');
    texto(q.billetera.toUpperCase(), x + 6, y + 8.2, { size: 12, color: [255, 255, 255], bold: true, espacio: 1.2 });
    texto(q.billetera === 'Yape' ? 'QR de Yape' : 'QR de Plin', x + ancho - 6, y + 8, { size: 8, color: [255, 255, 255], align: 'right' });
    // QR negro sobre blanco, dibujado módulo a módulo (vectorial).
    const mods = modulosQr(q);
    const n = mods.length;
    const lado = 46;
    const celda = lado / n;
    const qx = x + (ancho - lado) / 2;
    const qy = y + 16;
    doc.setFillColor(0, 0, 0);
    mods.forEach((fila, r) => {
      let c = 0;
      while (c < n) {
        if (!fila[c]) { c++; continue; }
        let fin = c;
        while (fin + 1 < n && fila[fin + 1]) fin++;
        // Se solapan 0,02 mm para que no queden rayas finas entre módulos al ampliar.
        doc.rect(qx + c * celda, qy + r * celda, (fin - c + 1) * celda + 0.02, celda + 0.02, 'F');
        c = fin + 1;
      }
    });
    texto(celularLegible(CELULAR), x + ancho / 2, qy + lado + 7.5, { size: 15, color: TINTA, bold: true, align: 'center' });
    texto(`Aparece como «${q.nombreEnApp}»`, x + ancho / 2, qy + lado + 12.5, { size: 8, color: APAGADO, align: 'center' });
    texto(ayuda, x + ancho / 2, qy + lado + 16.5, { size: 7.5, color: APAGADO, align: 'center' });
  };
  tarjeta(QR_YAPE, M, YAPE, 'Escanéalo con Yape.');
  tarjeta(QR_PLIN, M + ancho + gap, PLIN, 'Escanéalo con Plin o la app de tu banco.');
  y += altoTarjeta + 8;

  // ---------- Banco ----------
  texto('Transferencias y depósitos', M, y, { size: 13, color: TINTA, bold: true });
  texto('Desde cualquier banco, en agente o en ventanilla.', M, y + 5.5, { size: 9, color: APAGADO });
  y += 9;
  const altoBanco = 36;
  doc.setFillColor(255, 255, 255).setDrawColor(...LINEA).setLineWidth(0.35).roundedRect(M, y, util, altoBanco, 3.5, 3.5, 'FD');
  doc.setFillColor(...BCP).roundedRect(M, y, 30, altoBanco, 3.5, 3.5, 'F').rect(M + 24, y, 6, altoBanco, 'F');
  texto('BCP', M + 15, y + altoBanco / 2 + 2, { size: 16, color: [255, 255, 255], bold: true, align: 'center', espacio: 0.6 });
  doc.setFillColor(...BCP_NARANJA).rect(M + 9, y + altoBanco / 2 + 5, 12, 0.9, 'F');
  const col = (titulo: string, ayuda: string, valor: string, x: number) => {
    etiqueta(titulo, x, y + 9, APAGADO);
    texto(valor, x, y + 17, { size: 14, color: TINTA, bold: true });
    texto(ayuda, x, y + 22.5, { size: 8, color: APAGADO });
  };
  const x1 = M + 38;
  const x2 = M + 38 + (util - 38) / 2;
  col('Cuenta BCP', 'Desde el BCP, agente o ventanilla', cuentaBcpLegible(CUENTA_BCP), x1);
  col('CCI · otros bancos', 'Desde BBVA, Interbank, Scotiabank y otros', cciLegible(CCI), x2);
  doc.setDrawColor(...LINEA).setLineWidth(0.3).line(x1, y + 26.5, W - M - 6, y + 26.5);
  texto(`Titular: ${TITULAR}`, x1, y + 32, { size: 9, color: TINTA, bold: true });
  y += altoBanco + 7;

  // ---------- Pasos ----------
  const pasos = [
    ['Paga', 'Elige un medio y paga el monto de tu cuota.'],
    ['Envía', 'Manda a tu asesor la captura o la foto del voucher.'],
    ['Listo', 'Tu asesor lo verifica y te entrega tu comprobante.']
  ];
  const anchoPaso = (util - 8) / 3;
  pasos.forEach(([t, d], i) => {
    const x = M + i * (anchoPaso + 4);
    doc.setFillColor(...SUAVE).roundedRect(x, y, anchoPaso, 19, 2.5, 2.5, 'F');
    doc.setFillColor(...MARCA).circle(x + 7, y + 6.5, 3.2, 'F');
    texto(String(i + 1), x + 7, y + 7.8, { size: 9, color: [255, 255, 255], bold: true, align: 'center' });
    texto(t, x + 12.5, y + 7.8, { size: 10, color: TINTA, bold: true });
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...APAGADO);
    doc.text(doc.splitTextToSize(d, anchoPaso - 9) as string[], x + 4.5, y + 13);
  });
  y += 24;

  // ---------- Aviso ----------
  doc.setFillColor(...ALERTA_FONDO).roundedRect(M, y, util, 13, 2.5, 2.5, 'F');
  texto('Antes de confirmar, revisa que el destinatario sea ' + TITULAR + '.', M + 5, y + 5.6, { size: 8.5, color: ALERTA, bold: true });
  texto('No pagues a otros números o cuentas. Conserva tu captura con el número de operación.', M + 5, y + 10, { size: 8, color: ALERTA });

  // ---------- Pie ----------
  doc.setDrawColor(...LINEA).setLineWidth(0.3).line(M, H - 11, W - M, H - 11);
  texto(`${BRAND.nombre} · ${BRAND.descriptor}`, M, H - 6.5, { size: 7.5, color: APAGADO });
  texto([cobro?.asesor ? `Asesor: ${cobro.asesor}` : '', `Emitido el ${fecha(hoy)}`].filter(Boolean).join(' · '), W - M, H - 6.5, { size: 7.5, color: APAGADO, align: 'right' });

  doc.setProperties({ title: 'Medios de pago', subject: `Medios de pago · ${BRAND.nombre}`, creator: BRAND.nombre });
  return doc;
}

export async function descargarMediosPagoPdf(cobro?: CobroDelPrestamo) {
  const doc = await crearMediosPagoPdf(cobro);
  doc.save(nombreArchivoMediosPago(cobro?.prestamo));
}
