/* =========================================================
   COMPROBANTE DE PAGO. El PDF se dibuja SIEMPRE desde el JSON inmutable que guardó el servidor al confirmar el pago:
   reimprimir conserva número y datos originales. No envía nada.
   - Boleta (B001) o factura (F001): se dibuja con el formato SUNAT en pdf-comprobante-sunat.ts.
   - Comprobante interno antiguo (CP-000007): se dibuja aquí, con su leyenda original.
   ========================================================= */
import { BRAND } from './config';
import { fecha } from './dates';
import { money } from './format';
import { montoEnLetras } from './numero-letras';

export const MARGEN = 15;
export const TINTA: [number, number, number] = [26, 32, 44];
export const APAGADO: [number, number, number] = [92, 102, 118];
export const LINEA: [number, number, number] = [214, 219, 227];
export const MARCA: [number, number, number] = [18, 54, 90];
export const FONDO: [number, number, number] = [236, 241, 245];
const ALERTA: [number, number, number] = [143, 91, 10];

/** Los PDF usan fuentes estándar (WinAnsi): se sustituyen los pocos caracteres fuera de Latin-1. */
export const seguro = (t: string) => t.replace(/[‐-―−]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/ /g, ' ');

/** `redondeo`: en efectivo, lo cobrado de más para no dar céntimos sueltos (12.44 se cobra 12.50); solo en comprobantes nuevos. */
export interface Medio { medio: string; importeAplicado: number; importeEntregado: number; vuelto: number; referencia: string | null; procedencia?: string | null; redondeo?: number }
/**
 * Pago de un voucher. `fechaHora`: «2026-12-13T09:58» (Lima). `medio`: app o banco con que pagó (comprobantes nuevos).
 * `verificacion`: NOTIPAGOS (Yape o Plin) o CONSTANCIA (transferencia o depósito a la cuenta BCP); sin ella, NotiPagos.
 */
export interface OperacionVoucher {
  fechaHora: string; monto: number; importeAplicado: number; numeroOperacion: string | null; remitente: string | null; medio?: string | null;
  verificacion?: 'NOTIPAGOS' | 'CONSTANCIA' | null;
}
/** Línea de una boleta o factura: los intereses van GRAVADOS (IGV incluido); la mora y el capital, INAFECTOS. */
export interface LineaTributaria { descripcion: string; afectacion: 'GRAVADO' | 'INAFECTO'; valorVenta: number; igv: number; importe: number }
export interface Tributos { opGravada: number; opInafecta: number; igv: number; tasaIgv: number; importeTotal: number }
/** Voucher simulado de los comprobantes antiguos: datos declarados por el asesor. */
interface VoucherDeclarado { archivo: string; titularOrigen: string; destinatario: string; fechaHoraOperacion: string | null; numeroOperacion: string; nota: string }
interface Aplicacion {
  cuota: number; vencimiento: string; moraPendienteAntes: number; saldoCuotaAntes: number; aMora: number; aCuota: number;
  moraPendienteDespues: number; saldoCuotaDespues: number; pausaMoraHasta: string | null;
}
export interface DatosComprobante {
  /** BOLETA o FACTURA en los nuevos; COMPROBANTE_DE_PAGO(_SIMULADO) en los antiguos. */
  tipo?: string; serie?: string; correlativo?: number;
  /** Solo en los comprobantes internos antiguos. */
  leyenda?: string;
  numero: string; simulado?: boolean; emisor: { denominacion: string; ruc: string | null; domicilio: string | null };
  cliente: { nombre: string; tipoDocumento: string; numeroDocumento: string; domicilio?: string | null };
  prestamo: { codigo: string; fechaPrestamo: string };
  agencia: string; trabajador: string; origen: string; fechaEfectiva: string; registradoEn: string;
  medios: Medio[]; aplicaciones: Aplicacion[];
  totales: { aplicado: number; aMora: number; aCuota: number; efectivoEntregado: number; vuelto: number; deudaAntes: number; saldoPendiente: number; redondeo?: number };
  voucher?: VoucherDeclarado | { operaciones: OperacionVoucher[]; nota: string };
  /** Solo en boletas y facturas. */
  detalle?: LineaTributaria[]; tributos?: Tributos;
}

export const leerComprobante = (json: string): DatosComprobante => JSON.parse(json) as DatosComprobante;
export const nombreArchivoComprobante = (numero: string) => `${BRAND.archivo}-comprobante-${numero}.pdf`;
/** ¿Boleta o factura con formato SUNAT? (los antiguos CP-000007 no lo son). */
export const esBoletaOFactura = (d: DatosComprobante) => d.tipo === 'BOLETA' || d.tipo === 'FACTURA';

const NOMBRE_MEDIO: Record<string, string> = { EFECTIVO: 'Efectivo', YAPE: 'Yape (simulado)', TRANSFERENCIA: 'Transferencia (simulada)', TARJETA: 'Tarjeta (POS)', MERCADOPAGO: 'Mercado Pago' };
const VERIFICADO: Record<string, string> = { YAPE: 'Yape (verificado en NotiPagos)', TRANSFERENCIA: 'Transferencia (verificada en NotiPagos)' };
export const nombreMedio = (m: Medio) => (m.procedencia === 'CONSTANCIA' && 'Transferencia (constancia bancaria validada)')
  || (m.procedencia === 'NOTIPAGOS' && VERIFICADO[m.medio]) || NOMBRE_MEDIO[m.medio] || m.medio;
/** «2026-12-08T02:10:00-05:00» → «08 dic 2026 · 02:10». */
export const fechaHora = (v: string) => `${fecha(v.slice(0, 10))} · ${v.slice(11, 16)} (Lima)`;

/** Una línea del detalle: lo que se pagó, como en una boleta (cantidad, descripción e importe). */
interface LineaDetalle { descripcion: string; importe: number }

/** Cada cuota aporta hasta dos líneas: su mora y su importe contractual (la mora siempre se cubre primero). */
export function lineasDetalle(d: DatosComprobante): LineaDetalle[] {
  return d.aplicaciones.flatMap((a) => [
    ...(a.aMora > 0 ? [{ descripcion: `Mora de la cuota ${a.cuota} (venció el ${fecha(a.vencimiento)})`, importe: a.aMora }] : []),
    ...(a.aCuota > 0 ? [{ descripcion: `${a.saldoCuotaDespues === 0 ? 'Pago' : 'Abono'} de la cuota ${a.cuota} del préstamo ${d.prestamo.codigo} (vence el ${fecha(a.vencimiento)})`, importe: a.aCuota }] : [])
  ]);
}

/** Boleta o factura con formato SUNAT; los comprobantes internos antiguos conservan su propio formato. */
export async function crearComprobantePdf(d: DatosComprobante) {
  if (esBoletaOFactura(d)) {
    const { crearBoletaOFacturaPdf } = await import('./pdf-comprobante-sunat');
    return crearBoletaOFacturaPdf(d);
  }
  return crearComprobanteInternoPdf(d);
}

/** Comprobante interno antiguo (CP-000007): recuadro con el número, detalle, total en letras y su leyenda original. */
async function crearComprobanteInternoPdf(d: DatosComprobante) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const ancho = doc.internal.pageSize.getWidth();
  const util = ancho - MARGEN * 2;
  const finTabla = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const estiloTabla = {
    styles: { font: 'helvetica', fontSize: 8.5, textColor: TINTA, cellPadding: 1.8, lineColor: LINEA, lineWidth: { bottom: 0.2 } },
    headStyles: { fillColor: FONDO, textColor: APAGADO, fontStyle: 'bold' as const, fontSize: 8 }
  };

  const seccion = (titulo: string, y: number) => {
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(...MARCA).text(seguro(titulo.toUpperCase()), MARGEN, y);
    doc.setDrawColor(...LINEA).setLineWidth(0.25).line(MARGEN, y + 1.6, ancho - MARGEN, y + 1.6);
    return y + 6;
  };

  // 1. Emisor a la izquierda y recuadro del documento a la derecha (RUC, tipo y número), como en una boleta.
  const anchoRecuadro = 68;
  const xRecuadro = ancho - MARGEN - anchoRecuadro;
  doc.setFont('helvetica', 'bold').setFontSize(14).setTextColor(...MARCA).text(seguro(d.emisor.denominacion || BRAND.nombre), MARGEN, 18);
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...APAGADO);
  const datosEmisor = [d.emisor.domicilio ?? BRAND.descriptor, `Agencia ${d.agencia}`];
  doc.text(datosEmisor.map((l) => doc.splitTextToSize(seguro(l), xRecuadro - MARGEN - 6) as string[]).flat(), MARGEN, 24);

  doc.setDrawColor(...MARCA).setLineWidth(0.6).roundedRect(xRecuadro, 10, anchoRecuadro, 26, 2, 2, 'S');
  const centro = xRecuadro + anchoRecuadro / 2;
  doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...TINTA).text(seguro(d.emisor.ruc ? `RUC ${d.emisor.ruc}` : 'RUC no registrado'), centro, 17, { align: 'center' });
  doc.setFillColor(...MARCA).rect(xRecuadro, 20, anchoRecuadro, 7.5, 'F');
  doc.setFontSize(9.5).setTextColor(255, 255, 255).text('COMPROBANTE DE PAGO', centro, 25.2, { align: 'center' });
  doc.setFontSize(12).setTextColor(...TINTA).text(seguro(d.numero), centro, 33, { align: 'center' });

  // 2. Banda de aviso: es un documento interno; si alguno de sus medios fue simulado, también se dice.
  const simulado = d.simulado !== false;
  doc.setFillColor(...(simulado ? [251, 240, 217] as [number, number, number] : FONDO)).roundedRect(MARGEN, 40, util, 11, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...(simulado ? ALERTA : MARCA))
    .text(simulado ? 'OPERACION SIMULADA - NO SE MOVIO DINERO REAL' : 'RECIBO INTERNO DE PAGO', MARGEN + 3, 45);
  doc.setFont('helvetica', 'normal').setFontSize(7.5)
    .text('Documento interno. No es boleta, factura ni comprobante electrónico: no válido como comprobante de pago SUNAT.', MARGEN + 3, 49);

  // 3. Datos del adquirente y de la operación, en un recuadro de dos columnas.
  let y = 55;
  const filas: [string, string][][] = [
    [['Señor(es)', d.cliente.nombre], ['Fecha de emisión', fechaHora(d.registradoEn)]],
    [[d.cliente.tipoDocumento, d.cliente.numeroDocumento], ['Fecha de pago', fecha(d.fechaEfectiva)]],
    [['Préstamo', `${d.prestamo.codigo} (desde ${fecha(d.prestamo.fechaPrestamo)})`], ['Moneda', 'SOLES']],
    [['Atendido por', d.trabajador], ['Origen', d.origen === 'VOUCHER' ? 'Pago con voucher' : 'Cobro en ventanilla']]
  ];
  const altoFila = 5.6;
  doc.setDrawColor(...LINEA).setLineWidth(0.3).roundedRect(MARGEN, y, util, filas.length * altoFila + 3, 1.5, 1.5, 'S');
  filas.forEach((fila, i) => {
    const yy = y + 5 + i * altoFila;
    fila.forEach(([k, v], j) => {
      const x = MARGEN + 3 + j * (util / 2);
      doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(...APAGADO).text(seguro(`${k}:`), x, yy);
      doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...TINTA)
        .text(doc.splitTextToSize(seguro(v || '-'), util / 2 - 38)[0] as string, x + 32, yy);
    });
  });
  y += filas.length * altoFila + 9;

  // 4. Detalle: cantidad, descripción e importe de cada concepto pagado.
  const detalle = lineasDetalle(d);
  autoTable(doc, {
    startY: y, margin: { left: MARGEN, right: MARGEN, bottom: 30 }, tableWidth: util, theme: 'plain', rowPageBreak: 'avoid', ...estiloTabla,
    head: [['Cant.', 'Unidad', 'Descripción', 'P. unitario', 'Importe']],
    body: detalle.map((l) => ['1', 'SERV.', l.descripcion, money(l.importe), money(l.importe)].map(seguro)),
    columnStyles: { 0: { cellWidth: 12, halign: 'center' }, 1: { cellWidth: 16 }, 3: { cellWidth: 26, halign: 'right' }, 4: { cellWidth: 26, halign: 'right' } },
    didParseCell: (c) => { if (c.section === 'head' && c.column.index >= 3) c.cell.styles.halign = 'right'; if (c.section === 'head' && c.column.index === 0) c.cell.styles.halign = 'center'; }
  });
  y = finTabla() + 3;

  // 5. Totales a la derecha y el importe en letras, como en una boleta.
  const xEtiqueta = ancho - MARGEN - 70;
  const total = (k: string, v: number, fuerte = false) => {
    doc.setFont('helvetica', fuerte ? 'bold' : 'normal').setFontSize(fuerte ? 10.5 : 8.5).setTextColor(...(fuerte ? TINTA : APAGADO)).text(seguro(k), xEtiqueta, y);
    doc.setTextColor(...TINTA).text(seguro(money(v)), ancho - MARGEN - 1.8, y, { align: 'right' });
    y += fuerte ? 6 : 4.6;
  };
  total('Mora', d.totales.aMora);
  total('Cuotas', d.totales.aCuota);
  doc.setDrawColor(...LINEA).setLineWidth(0.25).line(xEtiqueta, y - 2.6, ancho - MARGEN, y - 2.6);
  y += 1.4;
  total('IMPORTE TOTAL', d.totales.aplicado, true);
  doc.setFillColor(...FONDO).roundedRect(MARGEN, y - 2, util, 8, 1.2, 1.2, 'F');
  doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(...TINTA)
    .text(seguro(`SON: ${montoEnLetras(d.totales.aplicado)}`), MARGEN + 3, y + 3.2, { maxWidth: util - 6 });
  y += 13;

  const pausas = d.aplicaciones.filter((a) => a.pausaMoraHasta);
  if (pausas.length) {
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...APAGADO);
    const t = seguro(`Mora en pausa por abono a la cuota: ${pausas.map((a) => `cuota ${a.cuota} hasta el ${fecha(a.pausaMoraHasta as string)}`).join('; ')}. Se reactiva el 1 del mes siguiente.`);
    const lineas = doc.splitTextToSize(t, util) as string[];
    doc.text(lineas, MARGEN, y);
    y += lineas.length * 3.6 + 3;
  }

  // 6. Forma de pago y situación del préstamo después del pago.
  if (y > 225) { doc.addPage(); y = 20; }
  y = seccion('Forma de pago', y);
  // El redondeo solo aparece si lo hubo: los comprobantes anteriores se ven igual que antes.
  const conRedondeo = d.medios.some((m) => (m.redondeo ?? 0) > 0);
  autoTable(doc, {
    startY: y, margin: { left: MARGEN, right: MARGEN, bottom: 30 }, tableWidth: util, theme: 'plain', ...estiloTabla,
    head: [['Medio', simulado ? 'Referencia simulada' : 'Referencia', 'Aplicado', ...(conRedondeo ? ['Redondeo'] : []), 'Entregado', 'Vuelto']],
    body: d.medios.map((m) => [nombreMedio(m), m.referencia ?? '-', money(m.importeAplicado), ...(conRedondeo ? [money(m.redondeo ?? 0)] : []),
      money(m.importeEntregado), money(m.vuelto)].map(seguro)),
    didParseCell: (c) => { if (c.column.index >= 2) c.cell.styles.halign = 'right'; }
  });
  y = finTabla() + 5;
  if (conRedondeo) {
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...APAGADO)
      .text(seguro('Redondeo: el efectivo se cobra con un decimal (no hay monedas de 1 ni 5 céntimos). No se aplica a la deuda ni es vuelto.'), MARGEN, y);
    y += 4.5;
  }
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...APAGADO)
    .text(seguro(`Deuda antes del pago: ${money(d.totales.deudaAntes)}   ·   Saldo pendiente del préstamo: ${money(d.totales.saldoPendiente)}`), MARGEN, y);
  y += 8;

  // 7. Voucher: operaciones verificadas en NotiPagos (o datos declarados en los comprobantes antiguos).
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
    y = finTabla() + 4;
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...APAGADO).text(seguro(d.voucher.nota), MARGEN, y, { maxWidth: util });
  } else if (d.voucher) {
    if (y > 245) { doc.addPage(); y = 20; }
    y = seccion('Voucher (datos declarados por el asesor)', y);
    const v = d.voucher;
    doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...TINTA);
    [`Archivo: ${v.archivo}`, `N.º de operación: ${v.numeroOperacion}`, `Titular de origen: ${v.titularOrigen}`, `Destinatario: ${v.destinatario}`]
      .forEach((l, i) => doc.text(seguro(l), MARGEN, y + i * 4.6));
    doc.setFontSize(7.5).setTextColor(...APAGADO).text(seguro(v.nota), MARGEN, y + 20, { maxWidth: util });
  }

  // Pie en todas las hojas: número, leyenda guardada y paginación.
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    const alto = doc.internal.pageSize.getHeight();
    doc.setDrawColor(...LINEA).setLineWidth(0.2).line(MARGEN, alto - 14, ancho - MARGEN, alto - 14);
    doc.setFont('helvetica', 'normal').setFontSize(7).setTextColor(...APAGADO);
    doc.text(seguro(d.leyenda ? `${d.numero} · ${d.leyenda}` : d.numero), MARGEN, alto - 10, { maxWidth: util - 18 });
    doc.text(`Pagina ${i} de ${n}`, ancho - MARGEN, alto - 10, { align: 'right' });
  }
  return doc;
}

export async function descargarComprobantePdf(d: DatosComprobante) {
  const doc = await crearComprobantePdf(d);
  doc.save(nombreArchivoComprobante(d.numero));
}
