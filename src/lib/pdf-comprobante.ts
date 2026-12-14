/* =========================================================
   COMPROBANTE DE PAGO. El PDF se dibuja SIEMPRE desde el JSON inmutable que guardó el servidor al confirmar el pago:
   reimprimir conserva número y datos originales. Es simulado si alguno de sus medios lo es (los comprobantes antiguos no
   traen la marca y se tratan como simulados). No es boleta, factura ni comprobante electrónico (SUNAT). No envía nada.
   ========================================================= */
import { BRAND } from './config';
import { fecha } from './dates';
import { money } from './format';

const MARGEN = 15;
const TINTA: [number, number, number] = [26, 32, 44];
const APAGADO: [number, number, number] = [92, 102, 118];
const LINEA: [number, number, number] = [214, 219, 227];
const MARCA: [number, number, number] = [18, 54, 90];
const FONDO: [number, number, number] = [236, 241, 245];
const ALERTA: [number, number, number] = [143, 91, 10];

const seguro = (t: string) => t.replace(/[‐-―−]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/ /g, ' ');

interface Medio { medio: string; importeAplicado: number; importeEntregado: number; vuelto: number; referencia: string | null; procedencia?: string | null }
/**
 * Pago de un voucher. `fechaHora`: «2026-12-13T09:58» (Lima). `medio`: app o banco con que pagó (comprobantes nuevos).
 * `verificacion`: NOTIPAGOS (Yape o Plin) o CONSTANCIA (transferencia o depósito a la cuenta BCP); sin ella, NotiPagos.
 */
interface OperacionVoucher {
  fechaHora: string; monto: number; importeAplicado: number; numeroOperacion: string | null; remitente: string | null; medio?: string | null;
  verificacion?: 'NOTIPAGOS' | 'CONSTANCIA' | null;
}
/** Voucher simulado de los comprobantes antiguos: datos declarados por el asesor. */
interface VoucherDeclarado { archivo: string; titularOrigen: string; destinatario: string; fechaHoraOperacion: string | null; numeroOperacion: string; nota: string }
interface Aplicacion {
  cuota: number; vencimiento: string; moraPendienteAntes: number; saldoCuotaAntes: number; aMora: number; aCuota: number;
  moraPendienteDespues: number; saldoCuotaDespues: number; pausaMoraHasta: string | null;
}
export interface DatosComprobante {
  numero: string; leyenda: string; simulado?: boolean; emisor: { denominacion: string; ruc: string | null; domicilio: string | null };
  cliente: { nombre: string; tipoDocumento: string; numeroDocumento: string };
  prestamo: { codigo: string; fechaPrestamo: string };
  agencia: string; trabajador: string; origen: string; fechaEfectiva: string; registradoEn: string;
  medios: Medio[]; aplicaciones: Aplicacion[];
  totales: { aplicado: number; aMora: number; aCuota: number; efectivoEntregado: number; vuelto: number; deudaAntes: number; saldoPendiente: number };
  voucher?: VoucherDeclarado | { operaciones: OperacionVoucher[]; nota: string };
}

export const leerComprobante = (json: string): DatosComprobante => JSON.parse(json) as DatosComprobante;
export const nombreArchivoComprobante = (numero: string) => `${BRAND.archivo}-comprobante-${numero}.pdf`;

const NOMBRE_MEDIO: Record<string, string> = { EFECTIVO: 'Efectivo', YAPE: 'Yape (simulado)', TRANSFERENCIA: 'Transferencia (simulada)', TARJETA: 'Tarjeta (POS)', MERCADOPAGO: 'Mercado Pago' };
const VERIFICADO: Record<string, string> = { YAPE: 'Yape (verificado en NotiPagos)', TRANSFERENCIA: 'Transferencia (verificada en NotiPagos)' };
const nombreMedio = (m: Medio) => (m.procedencia === 'CONSTANCIA' && 'Transferencia (constancia bancaria validada)')
  || (m.procedencia === 'NOTIPAGOS' && VERIFICADO[m.medio]) || NOMBRE_MEDIO[m.medio] || m.medio;
/** «2026-12-08T02:10:00-05:00» → «08 dic 2026 · 02:10». */
const fechaHora = (v: string) => `${fecha(v.slice(0, 10))} · ${v.slice(11, 16)} (Lima)`;

export async function crearComprobantePdf(d: DatosComprobante) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const ancho = doc.internal.pageSize.getWidth();
  const util = ancho - MARGEN * 2;

  const seccion = (titulo: string, y: number) => {
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(...MARCA).text(seguro(titulo.toUpperCase()), MARGEN, y);
    doc.setDrawColor(...LINEA).setLineWidth(0.25).line(MARGEN, y + 1.6, ancho - MARGEN, y + 1.6);
    return y + 6;
  };
  const cuadricula = (pares: [string, string][], y: number, cols: number) => {
    const w = util / cols;
    let yy = y;
    for (let i = 0; i < pares.length; i += cols) {
      let alto = 0;
      pares.slice(i, i + cols).forEach(([k, v], j) => {
        const x = MARGEN + w * j;
        doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...APAGADO).text(seguro(k), x, yy);
        doc.setFont('helvetica', 'bold').setFontSize(9.5).setTextColor(...TINTA);
        const lineas = doc.splitTextToSize(seguro(v || '-'), w - 4) as string[];
        doc.text(lineas, x, yy + 4.3);
        alto = Math.max(alto, 4.3 + lineas.length * 4.2);
      });
      yy += alto + 2.6;
    }
    return yy;
  };

  // Encabezado del emisor + marca de operación simulada (visible en toda la primera hoja).
  doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(...MARCA).text(seguro(d.emisor.denominacion || BRAND.nombre), MARGEN, 16);
  doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...APAGADO);
  doc.text(seguro([d.emisor.ruc ? `RUC ${d.emisor.ruc}` : '', d.emisor.domicilio ?? ''].filter(Boolean).join(' · ') || BRAND.descriptor), MARGEN, 20);
  doc.setFont('helvetica', 'bold').setFontSize(11).setTextColor(...TINTA).text(seguro(d.numero), ancho - MARGEN, 16, { align: 'right' });
  doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...APAGADO).text('Comprobante interno de pago', ancho - MARGEN, 20, { align: 'right' });
  doc.setDrawColor(...MARCA).setLineWidth(0.6).line(MARGEN, 24, ancho - MARGEN, 24);

  if (d.simulado !== false) {
    doc.setFillColor(251, 240, 217).roundedRect(MARGEN, 27, util, 11, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...ALERTA).text('OPERACION SIMULADA - NO SE MOVIO DINERO REAL', MARGEN + 3, 32);
    doc.setFont('helvetica', 'normal').setFontSize(7.5).text('Documento de practica. No es boleta, factura ni comprobante electronico (SUNAT).', MARGEN + 3, 36);
  } else {
    doc.setFillColor(...FONDO).roundedRect(MARGEN, 27, util, 11, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...MARCA).text('RECIBO INTERNO DE PAGO', MARGEN + 3, 32);
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...APAGADO).text('No es boleta, factura ni comprobante electronico (SUNAT).', MARGEN + 3, 36);
  }

  doc.setFont('helvetica', 'bold').setFontSize(16).setTextColor(...TINTA).text('Comprobante de pago', MARGEN, 48);
  let y = 56;

  y = seccion('Cliente y préstamo', y);
  y = cuadricula([
    ['Cliente', d.cliente.nombre], ['Documento', `${d.cliente.tipoDocumento} ${d.cliente.numeroDocumento}`],
    ['Préstamo', d.prestamo.codigo], ['Fecha del préstamo', fecha(d.prestamo.fechaPrestamo)],
    ['Agencia', d.agencia], ['Trabajador que registra', d.trabajador]
  ], y, 2) + 1;

  y = seccion('Fechas del pago', y);
  y = cuadricula([
    ['Fecha efectiva del pago', fecha(d.fechaEfectiva)], ['Registrado en el sistema', fechaHora(d.registradoEn)],
    ['Origen', d.origen === 'VOUCHER' ? 'Pago con voucher' : 'Cobro en ventanilla']
  ], y, 3) + 1;

  y = seccion('Medios de pago', y);
  autoTable(doc, {
    startY: y, margin: { left: MARGEN, right: MARGEN }, tableWidth: util, theme: 'plain',
    head: [['Medio', d.simulado === false ? 'Referencia' : 'Referencia simulada', 'Aplicado', 'Entregado', 'Vuelto']],
    body: d.medios.map((m) => [nombreMedio(m), m.referencia ?? '-', money(m.importeAplicado), money(m.importeEntregado), money(m.vuelto)].map(seguro)),
    styles: { font: 'helvetica', fontSize: 8.5, textColor: TINTA, cellPadding: 1.8, lineColor: LINEA, lineWidth: { bottom: 0.2 } },
    headStyles: { fillColor: FONDO, textColor: APAGADO, fontStyle: 'bold', fontSize: 8 },
    columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
    didParseCell: (c) => { if (c.section === 'head' && c.column.index >= 2) c.cell.styles.halign = 'right'; }
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7;

  y = seccion('Aplicación por cuota (mora primero, luego la cuota)', y);
  autoTable(doc, {
    startY: y, margin: { left: MARGEN, right: MARGEN, bottom: 30 }, tableWidth: util, theme: 'plain', rowPageBreak: 'avoid',
    head: [['Cuota', 'Vence', 'A mora', 'A la cuota', 'Mora pend.', 'Saldo cuota']],
    body: d.aplicaciones.map((a) => [String(a.cuota), fecha(a.vencimiento), money(a.aMora), money(a.aCuota), money(a.moraPendienteDespues), money(a.saldoCuotaDespues)].map(seguro)),
    foot: [['Total', '', money(d.totales.aMora), money(d.totales.aCuota), '', ''].map(seguro)],
    styles: { font: 'helvetica', fontSize: 8.5, textColor: TINTA, cellPadding: 1.8, lineColor: LINEA, lineWidth: { bottom: 0.2 } },
    headStyles: { fillColor: FONDO, textColor: APAGADO, fontStyle: 'bold', fontSize: 8 },
    footStyles: { fillColor: FONDO, textColor: TINTA, fontStyle: 'bold' },
    didParseCell: (c) => { if (c.column.index >= 2) c.cell.styles.halign = 'right'; }
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
  const pausas = d.aplicaciones.filter((a) => a.pausaMoraHasta);
  if (pausas.length) {
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...APAGADO);
    const t = seguro(`Mora en pausa por abono a la cuota: ${pausas.map((a) => `cuota ${a.cuota} hasta el ${fecha(a.pausaMoraHasta as string)}`).join('; ')}. Se reactiva el 1 del mes siguiente.`);
    const lineas = doc.splitTextToSize(t, util) as string[];
    doc.text(lineas, MARGEN, y + 1);
    y += lineas.length * 3.6 + 3;
  }

  if (y > 235) { doc.addPage(); y = 20; }
  y = seccion('Totales', y);
  doc.setFillColor(...FONDO).roundedRect(MARGEN, y - 1, util, 17, 1.5, 1.5, 'F');
  const tiles: [string, string][] = [
    ['Total aplicado a la deuda', money(d.totales.aplicado)], ['Efectivo entregado', money(d.totales.efectivoEntregado)],
    ['Vuelto', money(d.totales.vuelto)], ['Saldo pendiente del préstamo', money(d.totales.saldoPendiente)]
  ];
  const cw = util / tiles.length;
  tiles.forEach(([k, v], i) => {
    const cx = MARGEN + cw * i + 3;
    doc.setFont('helvetica', 'normal').setFontSize(7).setTextColor(...APAGADO).text(seguro(k), cx, y + 4);
    doc.setFont('helvetica', 'bold').setFontSize(11).setTextColor(...TINTA).text(seguro(v), cx, y + 11);
  });
  y += 22;

  if (d.voucher && 'operaciones' in d.voucher) {
    if (y > 235) { doc.addPage(); y = 20; }
    const conConstancia = d.voucher.operaciones.some((o) => o.verificacion === 'CONSTANCIA');
    y = seccion(conConstancia ? 'Voucher: pagos verificados' : 'Voucher: pagos verificados en NotiPagos', y);
    const verificadoCon = (o: OperacionVoucher) => (o.verificacion === 'CONSTANCIA' ? 'Constancia' : 'NotiPagos');
    autoTable(doc, {
      startY: y, margin: { left: MARGEN, right: MARGEN, bottom: 30 }, tableWidth: util, theme: 'plain', rowPageBreak: 'avoid',
      head: [conConstancia
        ? ['Fecha y hora (Lima)', 'Medio', 'Verificado con', 'N.º de operación', 'Remitente', 'Monto', 'Aplicado']
        : ['Fecha y hora (Lima)', 'Medio', 'N.º de operación', 'Remitente', 'Monto', 'Aplicado']],
      body: d.voucher.operaciones.map((o) => [fechaHora(`${o.fechaHora}:00-05:00`).replace(' (Lima)', ''), o.medio ?? 'Yape',
        ...(conConstancia ? [verificadoCon(o)] : []), o.numeroOperacion ?? '-', o.remitente ?? '-', money(o.monto), money(o.importeAplicado)].map(seguro)),
      styles: { font: 'helvetica', fontSize: 8.5, textColor: TINTA, cellPadding: 1.8, lineColor: LINEA, lineWidth: { bottom: 0.2 } },
      headStyles: { fillColor: FONDO, textColor: APAGADO, fontStyle: 'bold', fontSize: 8 },
      didParseCell: (c) => { if (c.column.index >= (conConstancia ? 5 : 4)) c.cell.styles.halign = 'right'; }
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...APAGADO).text(seguro(d.voucher.nota), MARGEN, y, { maxWidth: util });
  } else if (d.voucher) {
    if (y > 245) { doc.addPage(); y = 20; }
    y = seccion('Voucher (datos declarados por el asesor)', y);
    y = cuadricula([
      ['Archivo', d.voucher.archivo], ['N.º de operación', d.voucher.numeroOperacion],
      ['Titular de origen', d.voucher.titularOrigen], ['Destinatario', d.voucher.destinatario]
    ], y, 2);
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...APAGADO).text(seguro(d.voucher.nota), MARGEN, y);
  }

  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    const alto = doc.internal.pageSize.getHeight();
    doc.setDrawColor(...LINEA).setLineWidth(0.2).line(MARGEN, alto - 14, ancho - MARGEN, alto - 14);
    doc.setFont('helvetica', 'normal').setFontSize(7).setTextColor(...APAGADO);
    doc.text(seguro(`${d.numero} · ${d.leyenda}`), MARGEN, alto - 10, { maxWidth: util - 18 });
    doc.text(`Pagina ${i} de ${n}`, ancho - MARGEN, alto - 10, { align: 'right' });
  }
  return doc;
}

export async function descargarComprobantePdf(d: DatosComprobante) {
  const doc = await crearComprobantePdf(d);
  doc.save(nombreArchivoComprobante(d.numero));
}
