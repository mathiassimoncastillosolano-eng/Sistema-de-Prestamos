package com.nexora.backend.pagos.dominio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.nexora.backend.pagos.dominio.AplicadorPagos.Aplicacion;
import com.nexora.backend.pagos.dominio.ComprobantePago.Emisor;
import com.nexora.backend.pagos.dominio.ComprobantePago.Entrada;
import com.nexora.backend.pagos.dominio.ComprobantePago.Medio;
import com.nexora.backend.pagos.dominio.ComprobantePago.OperacionVoucher;
import com.nexora.backend.pagos.dominio.ComprobantePago.VoucherDatos;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;

class ComprobantePagoTest {

    private static final Aplicacion APLICACION = new Aplicacion(1, LocalDate.of(2026, 10, 1), new BigDecimal("10.00"),
            new BigDecimal("200.00"), new BigDecimal("10.00"), new BigDecimal("90.00"), new BigDecimal("0.00"),
            new BigDecimal("110.00"), LocalDate.of(2026, 10, 31));

    private static Entrada entrada(String origen, List<Medio> medios, VoucherDatos voucher) {
        return new Entrada(7, new Emisor("Préstamos Castillo", null, null), "Juan \"JC\" Castillo", "DNI", "12345678", 1001,
                LocalDate.of(2026, 8, 1), "Sur", "Valeria Quintana", origen, LocalDate.of(2026, 10, 7), "2026-12-08T02:10:00-05:00",
                medios, List.of(APLICACION), new BigDecimal("100.00"), new BigDecimal("10.00"), new BigDecimal("90.00"),
                new BigDecimal("50.00"), new BigDecimal("10.00"), new BigDecimal("310.00"), new BigDecimal("210.00"), voucher);
    }

    @Test
    void jsonDeterministaYConMediosSimuladosEsSimulado() {
        Entrada e = entrada("COBRO", List.of(
                new Medio("EFECTIVO", new BigDecimal("40.00"), new BigDecimal("50.00"), new BigDecimal("10.00"), null, "PRESENCIAL"),
                new Medio("TRANSFERENCIA", new BigDecimal("60.00"), new BigDecimal("60.00"), new BigDecimal("0.00"), "SIM-TRF-AB12CD", "SIMULADA")),
                null);
        String json = ComprobantePago.aJson(e);
        assertEquals(json, ComprobantePago.aJson(e));
        assertTrue(json.contains("\"numero\":\"CP-000007\""));
        assertTrue(json.contains("\"tipo\":\"COMPROBANTE_DE_PAGO_SIMULADO\""));
        assertTrue(json.contains("\"simulado\":true"));
        assertTrue(json.contains("OPERACIÓN SIMULADA"));
        assertTrue(json.contains("Juan \\\"JC\\\" Castillo"));
        assertTrue(json.contains("\"vuelto\":10.00"));
        assertTrue(json.contains("\"referencia\":null"));
        assertFalse(json.contains("\"voucher\""));
        assertEquals(64, ComprobantePago.huella(json).length());
    }

    @Test
    void elRedondeoDelEfectivoSeMuestraEnElMedioYEnLosTotales() {
        String json = ComprobantePago.aJson(entrada("COBRO", List.of(
                new Medio("EFECTIVO", new BigDecimal("12.44"), new BigDecimal("20.00"), new BigDecimal("7.50"), null, "PRESENCIAL",
                        new BigDecimal("0.06"))), null));
        assertTrue(json.contains("\"redondeo\":0.06"), json);
        assertTrue(json.contains("\"vuelto\":7.50"), json);
        String sinRedondeo = ComprobantePago.aJson(entrada("COBRO", List.of(
                new Medio("EFECTIVO", new BigDecimal("40.00"), new BigDecimal("50.00"), new BigDecimal("10.00"), null, "PRESENCIAL")), null));
        assertFalse(sinRedondeo.contains("redondeo"), "los comprobantes sin redondeo no cambian");
    }

    @Test
    void elCodigoEsSerieYCorrelativoYLosAntiguosConservanSuNumeroCp() {
        assertEquals("B001-00000012", ComprobantePago.codigo(7, "B001", 12));
        assertEquals("F001-00000003", ComprobantePago.codigo(7, "F001", 3));
        assertEquals("CP-000007", ComprobantePago.codigo(7, null, null));
    }

    @Test
    void unVoucherVerificadoEnNotipagosNoEsSimuladoYListaSusOperaciones() {
        VoucherDatos v = new VoucherDatos(List.of(
                new OperacionVoucher("2026-10-07T09:15", new BigDecimal("60.00"), new BigDecimal("60.00"), "12345678", "Maria L. Q.", "Yape"),
                new OperacionVoucher("2026-10-07T10:02", new BigDecimal("50.00"), new BigDecimal("40.00"), null, "Maria L. Q.", "Plin")));
        String json = ComprobantePago.aJson(entrada("VOUCHER", List.of(
                new Medio("YAPE", new BigDecimal("60.00"), new BigDecimal("60.00"), BigDecimal.ZERO.setScale(2), "991", "NOTIPAGOS"),
                new Medio("YAPE", new BigDecimal("40.00"), new BigDecimal("40.00"), BigDecimal.ZERO.setScale(2), "992", "NOTIPAGOS")), v));
        assertTrue(json.contains("\"tipo\":\"COMPROBANTE_DE_PAGO\""));
        assertTrue(json.startsWith("{\"tipo\":\"COMPROBANTE_DE_PAGO\",\"plantilla\""));
        assertTrue(json.contains("\"simulado\":false"));
        assertFalse(json.contains("OPERACIÓN SIMULADA"));
        assertTrue(json.contains("\"procedencia\":\"NOTIPAGOS\""));
        assertTrue(json.contains("\"fechaHora\":\"2026-10-07T09:15\""));
        assertTrue(json.contains("\"importeAplicado\":40.00"));
        assertTrue(json.contains("verificadas en NotiPagos"));
    }
}
