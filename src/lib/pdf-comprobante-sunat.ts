/* =========================================================
   BOLETA DE VENTA ELECTRÓNICA (cliente con DNI) o FACTURA ELECTRÓNICA (cliente con RUC), con la estructura de la
   representación impresa de SUNAT: en negro sobre blanco, con recuadros simples y sin colores ni adornos.
   1. Emisor a la izquierda; recuadro con tipo de comprobante, RUC y número a la derecha.
   2. Datos del adquirente: fecha de emisión, señor(es), documento, dirección, moneda, forma de pago y observación.
   3. Detalle: cantidad, unidad de medida, descripción, valor unitario e importe.
   4. Monto en letras y totales por tipo de operación (gravada, exonerada, inafecta), IGV e IMPORTE TOTAL.
   Los importes vienen del JSON que guardó el servidor: aquí no se recalcula nada.
   ========================================================= */
import { BRAND } from './config';
import { money } from './format';
import { montoEnLetras } from './numero-letras';
import { MARGEN, nombreMedio, seguro, type DatosComprobante } from './pdf-comprobante';

const NEGRO: [number, number, number] = [0, 0, 0];
const TITULO = { BOLETA: 'BOLETA DE VENTA ELECTRÓNICA', FACTURA: 'FACTURA ELECTRÓNICA' } as const;
/** Unidad de medida de SUNAT para servicios (catálogo 03): «ZZ». */
const UNIDAD_SERVICIO = 'ZZ';

/** «2026-12-10T10:15:00-05:00» → «10/12/2026». */
const fechaSunat = (v: string) => `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}`;
/** 104 → «104.00» (sin símbolo, como en el detalle). */
const importe = (n: number) => money(n).replace('S/ ', '');

export async function crearBoletaOFacturaPdf(d: DatosComprobante) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const ancho = doc.internal.pageSize.getWidth();
  const util = ancho - MARGEN * 2;
  const finTabla = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const factura = d.tipo === 'FACTURA';
  const titulo = TITULO[factura ? 'FACTURA' : 'BOLETA'];
  const detalle = d.detalle ?? [];
  const tributos = d.tributos ?? { opGravada: 0, opInafecta: d.totales.aplicado, igv: 0, tasaIgv: 0.18, importeTotal: d.totales.aplicado };
  doc.setTextColor(...NEGRO).setDrawColor(...NEGRO);

  // 1. Emisor (izquierda) y recuadro del comprobante (derecha).
  const anchoRecuadro = 70;
  const xRecuadro = ancho - MARGEN - anchoRecuadro;
  doc.setFont('helvetica', 'bold').setFontSize(12).text(seguro((d.emisor.denominacion || BRAND.nombre).toUpperCase()), MARGEN, 17);
  doc.setFont('helvetica', 'normal').setFontSize(8.5);
  const lineasEmisor = [d.emisor.domicilio, `Agencia: ${d.agencia}`].filter(Boolean)
    .flatMap((l) => doc.splitTextToSize(seguro(l as string), xRecuadro - MARGEN - 6) as string[]);
  doc.text(lineasEmisor, MARGEN, 22.5);

  doc.setLineWidth(0.4).rect(xRecuadro, 10, anchoRecuadro, 24);
  const centro = xRecuadro + anchoRecuadro / 2;
  doc.setFont('helvetica', 'bold').setFontSize(10.5).text(seguro(titulo), centro, 17, { align: 'center' });
  doc.setFont('helvetica', 'normal').setFontSize(10).text(seguro(`RUC: ${d.emisor.ruc ?? ''}`), centro, 23, { align: 'center' });
  doc.setFont('helvetica', 'bold').setFontSize(11).text(seguro(d.numero), centro, 29.5, { align: 'center' });

  // 2. Datos del adquirente y de la operación.
  const cuotas = d.aplicaciones.map((a) => a.cuota);
  const datos: [string, string][] = [
    ['Fecha de Emisión', fechaSunat(d.registradoEn)],
    ['Señor(es)', d.cliente.nombre],
    [factura ? 'RUC' : d.cliente.tipoDocumento, d.cliente.numeroDocumento],
    ...(d.cliente.domicilio ? [['Dirección del Cliente', d.cliente.domicilio] as [string, string]] : []),
    ['Tipo de Moneda', 'SOLES'],
    ['Forma de pago', 'Contado'],
    ['Observación', `Préstamo ${d.prestamo.codigo} - ${cuotas.length === 1 ? `cuota ${cuotas[0]}` : `cuotas ${cuotas.join(', ')}`}`]
  ];
  let y = 42;
  datos.forEach(([k, v]) => {
    doc.setFont('helvetica', 'bold').setFontSize(8.5).text(seguro(k), MARGEN, y);
    doc.text(':', MARGEN + 38, y);
    doc.setFont('helvetica', 'normal').text((doc.splitTextToSize(seguro(v || '-'), util - 42) as string[])[0], MARGEN + 41, y);
    y += 4.8;
  });
  y += 2;

  // 3. Detalle.
  autoTable(doc, {
    startY: y, margin: { left: MARGEN, right: MARGEN, bottom: 20 }, tableWidth: util, theme: 'grid', rowPageBreak: 'avoid',
    head: [['Cantidad', 'Unidad Medida', 'Descripción', 'Valor Unitario', 'Importe']],
    body: detalle.map((l) => ['1.00', UNIDAD_SERVICIO, l.descripcion, importe(l.valorVenta), importe(l.valorVenta)].map(seguro)),
    styles: { font: 'helvetica', fontSize: 8.5, textColor: NEGRO, lineColor: NEGRO, lineWidth: 0.2, cellPadding: 1.6, fillColor: false },
    headStyles: { fontStyle: 'bold', fillColor: false, textColor: NEGRO, halign: 'center' },
    columnStyles: { 0: { cellWidth: 18, halign: 'center' }, 1: { cellWidth: 22, halign: 'center' }, 3: { cellWidth: 26, halign: 'right' }, 4: { cellWidth: 26, halign: 'right' } }
  });
  y = finTabla() + 4;

  // 4. Monto en letras (izquierda) y totales (derecha).
  const anchoTotales = 72;
  const xTotales = ancho - MARGEN - anchoTotales;
  autoTable(doc, {
    startY: y, margin: { left: xTotales, right: MARGEN }, tableWidth: anchoTotales, theme: 'grid',
    body: [
      ['Op. Gravada', `S/ ${importe(tributos.opGravada)}`],
      ['Op. Exonerada', `S/ ${importe(0)}`],
      ['Op. Inafecta', `S/ ${importe(tributos.opInafecta)}`],
      [`IGV (${Math.round(tributos.tasaIgv * 100)}%)`, `S/ ${importe(tributos.igv)}`],
      ['IMPORTE TOTAL', `S/ ${importe(tributos.importeTotal)}`]
    ].map((f) => f.map(seguro)),
    styles: { font: 'helvetica', fontSize: 8.5, textColor: NEGRO, lineColor: NEGRO, lineWidth: 0.2, cellPadding: 1.4, fillColor: false },
    columnStyles: { 1: { halign: 'right' } },
    didParseCell: (c) => { if (c.row.index === 4) c.cell.styles.fontStyle = 'bold'; }
  });
  doc.setFont('helvetica', 'bold').setFontSize(8.5)
    .text(doc.splitTextToSize(seguro(`SON: ${montoEnLetras(tributos.importeTotal)}`), xTotales - MARGEN - 6) as string[], MARGEN, y + 4);
  y = finTabla() + 7;

  // 5. Información adicional: medios con que pagó, operaciones verificadas, saldo del préstamo y quién atendió.
  const medios = d.medios.map((m) => `${nombreMedio(m)} S/ ${importe(m.importeAplicado)}${m.referencia ? ` (op. ${m.referencia})` : ''}`
    + (m.vuelto > 0 ? `, recibido S/ ${importe(m.importeEntregado)}, vuelto S/ ${importe(m.vuelto)}` : ''));
  const operaciones = d.voucher && 'operaciones' in d.voucher
    ? d.voucher.operaciones.map((o) => `${o.medio ?? 'Yape'} ${o.fechaHora.replace('T', ' ')} - op. ${o.numeroOperacion ?? '-'} - S/ ${importe(o.monto)}`
      + ` (${o.verificacion === 'CONSTANCIA' ? 'constancia bancaria' : 'NotiPagos'})`)
    : [];
  const adicional = [
    `Medio de pago: ${medios.join('; ')}.`,
    ...(operaciones.length ? [`Pagos verificados: ${operaciones.join('; ')}.`] : []),
    `Saldo pendiente del préstamo: S/ ${importe(d.totales.saldoPendiente)}.`,
    `Atendido por: ${d.trabajador}.`
  ];
  if (y > 255) { doc.addPage(); y = 20; }
  doc.setFont('helvetica', 'bold').setFontSize(8.5).text('Información adicional', MARGEN, y);
  y += 4.6;
  doc.setFont('helvetica', 'normal').setFontSize(8);
  adicional.forEach((l) => {
    const lineas = doc.splitTextToSize(seguro(l), util) as string[];
    doc.text(lineas, MARGEN, y);
    y += lineas.length * 4;
  });

  const n = doc.getNumberOfPages();
  if (n > 1) {
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setFont('helvetica', 'normal').setFontSize(7.5).text(`Página ${i} de ${n}`, ancho - MARGEN, doc.internal.pageSize.getHeight() - 10, { align: 'right' });
    }
  }
  return doc;
}
