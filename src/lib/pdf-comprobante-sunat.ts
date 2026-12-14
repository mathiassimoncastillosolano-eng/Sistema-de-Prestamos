/* =========================================================
   BOLETA DE VENTA ELECTRÓNICA (cliente con DNI) o FACTURA ELECTRÓNICA (cliente con RUC), con el formato de SUNAT:
   emisor y recuadro con RUC, tipo y número (B001-00000012); datos del adquirente; detalle con unidad ZZ (servicio);
   operación gravada, inafecta, IGV e importe total; importe en letras; forma de pago y observaciones.
   Los importes vienen del JSON que guardó el servidor: aquí no se recalcula nada.
   ========================================================= */
import { BRAND } from './config';
import { money } from './format';
import { montoEnLetras } from './numero-letras';
import { APAGADO, FONDO, LINEA, MARCA, MARGEN, TINTA, fechaHora, nombreMedio, seguro, type DatosComprobante, type OperacionVoucher } from './pdf-comprobante';

const TITULO = { BOLETA: 'BOLETA DE VENTA ELECTRÓNICA', FACTURA: 'FACTURA ELECTRÓNICA' } as const;
/** Código de unidad de medida de SUNAT para servicios. */
const UNIDAD_SERVICIO = 'ZZ';

/** «2026-12-10T10:15:00-05:00» → «10/12/2026». */
const fechaSunat = (v: string) => `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}`;
const importe = (n: number) => money(n).replace('S/ ', '');

export async function crearBoletaOFacturaPdf(d: DatosComprobante) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const ancho = doc.internal.pageSize.getWidth();
  const util = ancho - MARGEN * 2;
  const finTabla = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const factura = d.tipo === 'FACTURA';
  const detalle = d.detalle ?? [];
  const tributos = d.tributos ?? { opGravada: 0, opInafecta: d.totales.aplicado, igv: 0, tasaIgv: 0.18, importeTotal: d.totales.aplicado };
  const estiloTabla = {
    styles: { font: 'helvetica', fontSize: 8.5, textColor: TINTA, cellPadding: 1.8, lineColor: LINEA, lineWidth: { bottom: 0.2 } },
    headStyles: { fillColor: MARCA, textColor: [255, 255, 255] as [number, number, number], fontStyle: 'bold' as const, fontSize: 8 }
  };
  const titulo = (texto: string, y: number) => {
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(...MARCA).text(seguro(texto.toUpperCase()), MARGEN, y);
    return y + 2.5;
  };

  // 1. Emisor (izquierda) y recuadro con RUC, tipo de comprobante y número (derecha).
  const anchoRecuadro = 74;
  const xRecuadro = ancho - MARGEN - anchoRecuadro;
  const anchoEmisor = xRecuadro - MARGEN - 6;
  doc.setFont('helvetica', 'bold').setFontSize(15).setTextColor(...MARCA).text(seguro(d.emisor.denominacion || BRAND.nombre), MARGEN, 18);
  doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...APAGADO);
  const lineasEmisor = [d.emisor.domicilio, `Agencia ${d.agencia}`].filter(Boolean)
    .flatMap((l) => doc.splitTextToSize(seguro(l as string), anchoEmisor) as string[]);
  doc.text(lineasEmisor, MARGEN, 24);

  doc.setDrawColor(...MARCA).setLineWidth(0.7).roundedRect(xRecuadro, 10, anchoRecuadro, 28, 2, 2, 'S');
  const centro = xRecuadro + anchoRecuadro / 2;
  doc.setFont('helvetica', 'bold').setFontSize(11).setTextColor(...TINTA).text(seguro(`R.U.C. N° ${d.emisor.ruc ?? ''}`), centro, 18, { align: 'center' });
  doc.setFillColor(...MARCA).rect(xRecuadro, 21.5, anchoRecuadro, 8, 'F');
  doc.setFontSize(10).setTextColor(255, 255, 255).text(seguro(TITULO[factura ? 'FACTURA' : 'BOLETA']), centro, 26.8, { align: 'center' });
  doc.setFontSize(12.5).setTextColor(...TINTA).text(seguro(d.numero), centro, 35, { align: 'center' });

  // 2. Adquirente y datos de emisión.
  let y = 44;
  const izquierda: [string, string][] = factura
    ? [['Razón social', d.cliente.nombre], ['RUC', d.cliente.numeroDocumento], ['Dirección fiscal', d.cliente.domicilio ?? '-']]
    : [['Señor(es)', d.cliente.nombre], [d.cliente.tipoDocumento, d.cliente.numeroDocumento], ...(d.cliente.domicilio ? [['Dirección', d.cliente.domicilio] as [string, string]] : [])];
  const derecha: [string, string][] = [
    ['Fecha de emisión', fechaSunat(d.registradoEn)], ['Hora de emisión', d.registradoEn.slice(11, 16)],
    ['Tipo de moneda', 'SOLES'], ['Forma de pago', 'Contado']
  ];
  const filas = Math.max(izquierda.length, derecha.length);
  const altoFila = 5.4;
  doc.setDrawColor(...LINEA).setLineWidth(0.3).roundedRect(MARGEN, y, util, filas * altoFila + 3.5, 1.5, 1.5, 'S');
  const columna = (pares: [string, string][], x: number, anchoValor: number, desplazamiento: number) => pares.forEach(([k, v], i) => {
    const yy = y + 5.2 + i * altoFila;
    doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(...APAGADO).text(seguro(`${k}:`), x, yy);
    doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...TINTA)
      .text((doc.splitTextToSize(seguro(v || '-'), anchoValor) as string[])[0], x + desplazamiento, yy);
  });
  columna(izquierda, MARGEN + 3, util * 0.6 - 34, 29);
  columna(derecha, MARGEN + util * 0.62, util * 0.38 - 33, 29);
  y += filas * altoFila + 8;

  // 3. Detalle. En la boleta el precio incluye IGV; en la factura se muestra el valor de venta sin IGV.
  autoTable(doc, {
    startY: y, margin: { left: MARGEN, right: MARGEN, bottom: 25 }, tableWidth: util, theme: 'plain', rowPageBreak: 'avoid', ...estiloTabla,
    head: [factura
      ? ['Cant.', 'U.M.', 'Descripción', 'Afectación', 'Valor unit.', 'Valor venta']
      : ['Cant.', 'U.M.', 'Descripción', 'Precio unit.', 'Importe']],
    body: detalle.map((l) => (factura
      ? ['1.00', UNIDAD_SERVICIO, l.descripcion, l.afectacion === 'GRAVADO' ? 'Gravado' : 'Inafecto', importe(l.valorVenta), importe(l.valorVenta)]
      : ['1.00', UNIDAD_SERVICIO, l.descripcion, importe(l.importe), importe(l.importe)]).map(seguro)),
    columnStyles: factura
      ? { 0: { cellWidth: 13, halign: 'center' }, 1: { cellWidth: 11, halign: 'center' }, 3: { cellWidth: 20 }, 4: { cellWidth: 22, halign: 'right' }, 5: { cellWidth: 22, halign: 'right' } }
      : { 0: { cellWidth: 13, halign: 'center' }, 1: { cellWidth: 11, halign: 'center' }, 3: { cellWidth: 24, halign: 'right' }, 4: { cellWidth: 24, halign: 'right' } },
    didParseCell: (c) => {
      if (c.section !== 'head') return;
      if (c.column.index <= 1) c.cell.styles.halign = 'center';
      if (c.column.index >= (factura ? 4 : 3)) c.cell.styles.halign = 'right';
    }
  });
  y = finTabla() + 4;

  // 4. Importe en letras (izquierda) y resumen tributario (derecha).
  const anchoTotales = 74;
  const xTotales = ancho - MARGEN - anchoTotales;
  const totales: [string, number, boolean][] = [
    ['Op. gravada', tributos.opGravada, false], ['Op. exonerada', 0, false], ['Op. inafecta', tributos.opInafecta, false],
    [`IGV (${Math.round(tributos.tasaIgv * 100)}%)`, tributos.igv, false], ['Importe total', tributos.importeTotal, true]
  ];
  const yTotales = y;
  totales.forEach(([k, v, fuerte], i) => {
    const yy = yTotales + 4.5 + i * 5.4;
    if (fuerte) doc.setFillColor(...FONDO).rect(xTotales, yy - 4, anchoTotales, 6, 'F');
    doc.setFont('helvetica', fuerte ? 'bold' : 'normal').setFontSize(fuerte ? 9.5 : 8.5).setTextColor(...(fuerte ? TINTA : APAGADO)).text(seguro(k), xTotales + 2, yy);
    doc.setTextColor(...TINTA).text(seguro(`S/ ${importe(v)}`), ancho - MARGEN - 2, yy, { align: 'right' });
  });
  doc.setDrawColor(...LINEA).setLineWidth(0.3).rect(xTotales, yTotales, anchoTotales, totales.length * 5.4 + 1.6, 'S');

  doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(...TINTA);
  const letras = doc.splitTextToSize(seguro(`SON: ${montoEnLetras(tributos.importeTotal)}`), xTotales - MARGEN - 6) as string[];
  doc.text(letras, MARGEN, yTotales + 4.5);
  y = yTotales + totales.length * 5.4 + 9;

  // 5. Medios de pago.
  if (y > 230) { doc.addPage(); y = 20; }
  y = titulo('Medios de pago', y);
  autoTable(doc, {
    startY: y, margin: { left: MARGEN, right: MARGEN, bottom: 25 }, tableWidth: util, theme: 'plain', ...estiloTabla,
    headStyles: { fillColor: FONDO, textColor: APAGADO, fontStyle: 'bold', fontSize: 8 },
    head: [['Medio', 'N.º de operación', 'Aplicado', 'Recibido', 'Vuelto']],
    body: d.medios.map((m) => [nombreMedio(m), m.referencia ?? '-', importe(m.importeAplicado), importe(m.importeEntregado), importe(m.vuelto)].map(seguro)),
    columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
    didParseCell: (c) => { if (c.section === 'head' && c.column.index >= 2) c.cell.styles.halign = 'right'; }
  });
  y = finTabla() + 6;

  // 6. Voucher: operaciones verificadas en NotiPagos (Yape, Plin) o con la constancia bancaria (transferencias, depósitos).
  if (d.voucher && 'operaciones' in d.voucher) {
    if (y > 235) { doc.addPage(); y = 20; }
    const conConstancia = d.voucher.operaciones.some((o) => o.verificacion === 'CONSTANCIA');
    y = titulo(conConstancia ? 'Pagos verificados' : 'Pagos verificados en NotiPagos', y);
    const verificadoCon = (o: OperacionVoucher) => (o.verificacion === 'CONSTANCIA' ? 'Constancia' : 'NotiPagos');
    autoTable(doc, {
      startY: y, margin: { left: MARGEN, right: MARGEN, bottom: 25 }, tableWidth: util, theme: 'plain', rowPageBreak: 'avoid', ...estiloTabla,
      headStyles: { fillColor: FONDO, textColor: APAGADO, fontStyle: 'bold', fontSize: 8 },
      head: [conConstancia
        ? ['Fecha y hora', 'Medio', 'Verificado con', 'N.º de operación', 'Remitente', 'Monto', 'Aplicado']
        : ['Fecha y hora', 'Medio', 'N.º de operación', 'Remitente', 'Monto', 'Aplicado']],
      body: d.voucher.operaciones.map((o) => [fechaHora(`${o.fechaHora}:00-05:00`).replace(' (Lima)', ''), o.medio ?? 'Yape',
        ...(conConstancia ? [verificadoCon(o)] : []), o.numeroOperacion ?? '-', o.remitente ?? '-', importe(o.monto), importe(o.importeAplicado)].map(seguro)),
      didParseCell: (c) => { if (c.column.index >= (conConstancia ? 5 : 4)) c.cell.styles.halign = 'right'; }
    });
    y = finTabla() + 6;
  }

  // 7. Observaciones: préstamo, cuotas pagadas y saldo.
  if (y > 250) { doc.addPage(); y = 20; }
  y = titulo('Observaciones', y) + 2.5;
  const cuotas = d.aplicaciones.map((a) => a.cuota);
  const observaciones = [
    `Préstamo ${d.prestamo.codigo} · ${cuotas.length === 1 ? `cuota ${cuotas[0]}` : `cuotas ${cuotas.join(', ')}`} · fecha de pago ${fechaSunat(d.fechaEfectiva)}.`,
    `Saldo pendiente del préstamo después de este pago: S/ ${importe(d.totales.saldoPendiente)}.`,
    `Atendido por ${d.trabajador} · ${d.origen === 'VOUCHER' ? 'pago con voucher' : 'cobro en ventanilla'}.`
  ];
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...TINTA);
  observaciones.forEach((l) => { doc.text(doc.splitTextToSize(seguro(l), util) as string[], MARGEN, y); y += 4.6; });

  // Pie: número y paginación en todas las hojas.
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    const alto = doc.internal.pageSize.getHeight();
    doc.setDrawColor(...LINEA).setLineWidth(0.2).line(MARGEN, alto - 14, ancho - MARGEN, alto - 14);
    doc.setFont('helvetica', 'normal').setFontSize(7).setTextColor(...APAGADO);
    doc.text(seguro(`${TITULO[factura ? 'FACTURA' : 'BOLETA']} ${d.numero}`), MARGEN, alto - 10);
    doc.text(`Página ${i} de ${n}`, ancho - MARGEN, alto - 10, { align: 'right' });
  }
  return doc;
}
