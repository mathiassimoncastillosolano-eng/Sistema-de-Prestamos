package com.nexora.backend.pagos.dominio;

import com.nexora.backend.pagos.dominio.AplicadorPagos.Aplicacion;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/**
 * Boleta o factura de un pago, según las reglas de una casa de préstamos NO supervisada por la SBS:
 * <ul>
 *   <li>Cliente con DNI → BOLETA (serie B001). Cliente con RUC 10 o RUC 20 → FACTURA (serie F001).</li>
 *   <li>Número: serie de 4 caracteres y correlativo de 8 dígitos propio de cada serie (B001-00000001).</li>
 *   <li>Intereses: GRAVADOS con IGV 18 % (Informe SUNAT 000055-2025). El IGV va INCLUIDO en el interés que ya se cobra:
 *       interés S/ 20.00 → valor de venta S/ 16.95 + IGV S/ 3.05. Las cuotas no cambian.</li>
 *   <li>Interés moratorio: INAFECTO, es una indemnización y no retribuye un servicio (RTF 00214-5-2000).</li>
 *   <li>Amortización de capital: INAFECTA, devolver lo prestado no es una venta ni un servicio.</li>
 * </ul>
 */
public final class ComprobanteTributario {

    public static final String BOLETA = "BOLETA";
    public static final String FACTURA = "FACTURA";
    public static final String SERIE_BOLETA = "B001";
    public static final String SERIE_FACTURA = "F001";
    public static final String GRAVADO = "GRAVADO";
    public static final String INAFECTO = "INAFECTO";
    /** IGV 16 % + IPM 2 %. */
    public static final BigDecimal TASA_IGV = new BigDecimal("0.18");

    private ComprobanteTributario() {
    }

    /** Lo aplicado a una cuota, separado en mora, intereses y capital. */
    public record PagoCuota(int cuota, LocalDate vencimiento, BigDecimal aMora, BigDecimal aInteres, BigDecimal aCapital) { }

    /** Línea del detalle. {@code importe} = {@code valorVenta} + {@code igv}. */
    public record Linea(String descripcion, String afectacion, BigDecimal valorVenta, BigDecimal igv, BigDecimal importe) { }

    public record Totales(BigDecimal opGravada, BigDecimal opInafecta, BigDecimal igv, BigDecimal importeTotal) { }

    public record Detalle(List<Linea> lineas, Totales totales) { }

    /** DNI → BOLETA; RUC 10 o RUC 20 → FACTURA. */
    public static String tipoPara(String tipoDocumentoCliente) {
        return tipoDocumentoCliente != null && tipoDocumentoCliente.startsWith("RUC") ? FACTURA : BOLETA;
    }

    public static String seriePara(String tipo) {
        return FACTURA.equals(tipo) ? SERIE_FACTURA : SERIE_BOLETA;
    }

    /** «B001-00000012». */
    public static String numero(String serie, int correlativo) {
        return serie + "-" + String.format("%08d", correlativo);
    }

    /**
     * Reparte lo aplicado a la cuota: primero el interés que le falta, después el capital (el mismo orden con que el
     * listado calcula el capital pendiente).
     */
    public static PagoCuota repartir(Aplicacion a, BigDecimal importeCuota, BigDecimal interesCuota) {
        BigDecimal pagadoAntes = importeCuota.subtract(a.saldoCuotaAntes()).max(BigDecimal.ZERO);
        BigDecimal interesPendiente = interesCuota.subtract(pagadoAntes).max(BigDecimal.ZERO);
        BigDecimal aInteres = a.aCuota().min(interesPendiente).setScale(2, RoundingMode.HALF_UP);
        return new PagoCuota(a.cuotaNumero(), a.vencimiento(), a.aMora(), aInteres, a.aCuota().subtract(aInteres));
    }

    /** Detalle del comprobante: por cada cuota, sus intereses (gravados), su mora y su capital (inafectos). */
    public static Detalle detalle(String codigoPrestamo, List<PagoCuota> pagos) {
        List<Linea> lineas = new ArrayList<>();
        for (PagoCuota p : pagos) {
            if (p.aInteres().signum() > 0) {
                BigDecimal valor = p.aInteres().divide(BigDecimal.ONE.add(TASA_IGV), 2, RoundingMode.HALF_UP);
                lineas.add(new Linea("Intereses de la cuota " + p.cuota() + " del préstamo " + codigoPrestamo, GRAVADO, valor,
                        p.aInteres().subtract(valor), p.aInteres()));
            }
            if (p.aMora().signum() > 0) {
                lineas.add(new Linea("Interés moratorio de la cuota " + p.cuota(), INAFECTO, p.aMora(), Dinero.CERO, p.aMora()));
            }
            if (p.aCapital().signum() > 0) {
                lineas.add(new Linea("Amortización de capital de la cuota " + p.cuota(), INAFECTO, p.aCapital(), Dinero.CERO,
                        p.aCapital()));
            }
        }
        BigDecimal gravada = Dinero.CERO;
        BigDecimal inafecta = Dinero.CERO;
        BigDecimal igv = Dinero.CERO;
        for (Linea l : lineas) {
            if (GRAVADO.equals(l.afectacion())) {
                gravada = gravada.add(l.valorVenta());
            } else {
                inafecta = inafecta.add(l.valorVenta());
            }
            igv = igv.add(l.igv());
        }
        return new Detalle(List.copyOf(lineas), new Totales(gravada, inafecta, igv, gravada.add(inafecta).add(igv)));
    }
}
