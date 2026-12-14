package com.nexora.backend.pagos.dominio;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.nexora.backend.pagos.dominio.AplicadorPagos.Aplicacion;
import com.nexora.backend.pagos.dominio.ComprobanteTributario.Detalle;
import com.nexora.backend.pagos.dominio.ComprobanteTributario.Linea;
import com.nexora.backend.pagos.dominio.ComprobanteTributario.PagoCuota;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;

class ComprobanteTributarioTest {

    private static final LocalDate VENCE = LocalDate.of(2026, 12, 5);
    private static final BigDecimal CUOTA = new BigDecimal("100.00");
    private static final BigDecimal INTERES = new BigDecimal("20.00");

    private static BigDecimal d(String v) {
        return new BigDecimal(v);
    }

    private static void igual(String esperado, BigDecimal real) {
        assertEquals(0, d(esperado).compareTo(real), "esperado " + esperado + " y fue " + real);
    }

    /** Aplicación a la cuota 4: saldo antes, mora y cuota abonadas. */
    private static Aplicacion aplicacion(String saldoAntes, String aMora, String aCuota) {
        BigDecimal despues = d(saldoAntes).subtract(d(aCuota));
        return new Aplicacion(4, VENCE, d(aMora), d(saldoAntes), d(aMora), d(aCuota), Dinero.CERO, despues, null);
    }

    @Test
    void elDniEmiteBoletaYElRucEmiteFactura() {
        assertEquals("BOLETA", ComprobanteTributario.tipoPara("DNI"));
        assertEquals("FACTURA", ComprobanteTributario.tipoPara("RUC 10"));
        assertEquals("FACTURA", ComprobanteTributario.tipoPara("RUC 20"));
        assertEquals("B001", ComprobanteTributario.seriePara("BOLETA"));
        assertEquals("F001", ComprobanteTributario.seriePara("FACTURA"));
    }

    @Test
    void elNumeroEsSerieYCorrelativoDeOchoDigitos() {
        assertEquals("B001-00000012", ComprobanteTributario.numero("B001", 12));
        assertEquals("F001-00000001", ComprobanteTributario.numero("F001", 1));
    }

    @Test
    void cuotaCompletaConMoraSeparaInteresGravadoMoraYCapitalInafectos() {
        // Juan paga la cuota 4 (S/ 80 de capital + S/ 20 de interés) con S/ 4 de mora.
        PagoCuota p = ComprobanteTributario.repartir(aplicacion("100.00", "4.00", "100.00"), CUOTA, INTERES);
        igual("20.00", p.aInteres());
        igual("80.00", p.aCapital());

        Detalle d = ComprobanteTributario.detalle("PR-1001", List.of(p));
        assertEquals(3, d.lineas().size());
        Linea interes = d.lineas().get(0);
        assertEquals("Intereses de la cuota 4 del préstamo PR-1001", interes.descripcion());
        assertEquals("GRAVADO", interes.afectacion());
        igual("16.95", interes.valorVenta()); // 20 / 1.18
        igual("3.05", interes.igv());
        assertEquals("INAFECTO", d.lineas().get(1).afectacion());
        igual("4.00", d.lineas().get(1).importe());
        assertEquals("Amortización de capital de la cuota 4", d.lineas().get(2).descripcion());

        igual("16.95", d.totales().opGravada());
        igual("84.00", d.totales().opInafecta());
        igual("3.05", d.totales().igv());
        igual("104.00", d.totales().importeTotal()); // coincide con lo que pagó el cliente
    }

    @Test
    void unAbonoParcialCubrePrimeroElInteresYLuegoElCapital() {
        PagoCuota primero = ComprobanteTributario.repartir(aplicacion("100.00", "0.00", "15.00"), CUOTA, INTERES);
        igual("15.00", primero.aInteres());
        igual("0.00", primero.aCapital());

        // Ya pagó 15: le faltan 5 de interés; el resto va a capital.
        PagoCuota segundo = ComprobanteTributario.repartir(aplicacion("85.00", "0.00", "30.00"), CUOTA, INTERES);
        igual("5.00", segundo.aInteres());
        igual("25.00", segundo.aCapital());
    }

    @Test
    void elTotalSiempreEsLaSumaDeLasLineasAunqueElIgvRedondee() {
        Detalle d = ComprobanteTributario.detalle("PR-1001", List.of(
                ComprobanteTributario.repartir(aplicacion("100.00", "0.00", "15.00"), CUOTA, INTERES)));
        igual("12.71", d.totales().opGravada()); // 15 / 1.18 = 12.711…
        igual("2.29", d.totales().igv());
        igual("15.00", d.totales().importeTotal());
    }
}
