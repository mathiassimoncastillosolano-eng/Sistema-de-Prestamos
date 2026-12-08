package com.nexora.backend.pagos.dominio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.nexora.backend.pagos.dominio.AplicadorPagos.Aplicacion;
import com.nexora.backend.pagos.dominio.ComprobantePago.Emisor;
import com.nexora.backend.pagos.dominio.ComprobantePago.Entrada;
import com.nexora.backend.pagos.dominio.ComprobantePago.Medio;
import com.nexora.backend.pagos.dominio.ValidadorVoucher.Datos;
import com.nexora.backend.pagos.dominio.ValidadorVoucher.Esperado;
import com.nexora.backend.pagos.dominio.ValidadorVoucher.Problema;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class ValidadorVoucherYComprobanteTest {

    private static final LocalDate HOY = LocalDate.of(2026, 12, 8);
    private static final Esperado ESPERADO = new Esperado("Castillo Pérez, Juan Carlos", null, "Sur", LocalDate.of(2026, 8, 1), HOY);

    private static Datos ok() {
        return new Datos("JUAN CARLOS CASTILLO PEREZ", "Préstamos Castillo - Sur", LocalDateTime.of(2026, 12, 7, 10, 30),
                LocalDate.of(2026, 12, 7), new BigDecimal("150.00"), "PEN", "OP-123456", "YAPE");
    }

    private static List<String> campos(Datos d) {
        return ValidadorVoucher.validar(d, ESPERADO).stream().map(Problema::campo).toList();
    }

    @Test
    void datosCoherentesNoTienenProblemas() {
        assertTrue(campos(ok()).isEmpty());
    }

    @Test
    void elTitularTieneQueSerElClienteSinImportarOrdenNiTildes() {
        Datos otro = new Datos("María Gómez", ok().destinatario(), ok().fechaHoraOperacion(), ok().fechaEfectiva(), ok().monto(), "PEN", "OP-1", "YAPE");
        assertTrue(campos(otro).contains("titularOrigen"));
    }

    @Test
    void elDestinatarioTieneQueSerLaAgenciaDelPrestamo() {
        Datos otra = new Datos(ok().titularOrigen(), "Préstamos Castillo - Norte", ok().fechaHoraOperacion(), ok().fechaEfectiva(), ok().monto(), "PEN", "OP-1", "YAPE");
        assertTrue(campos(otra).contains("destinatario"));
        // «Sur» no debe aceptarse dentro de otra palabra.
        Datos engano = new Datos(ok().titularOrigen(), "Insurgentes", ok().fechaHoraOperacion(), ok().fechaEfectiva(), ok().monto(), "PEN", "OP-1", "YAPE");
        assertTrue(campos(engano).contains("destinatario"));
    }

    @Test
    void camposIncompletosSeReportanTodosJuntos() {
        Datos vacio = new Datos(null, " ", null, null, null, null, null, null);
        List<String> c = campos(vacio);
        for (String esperado : List.of("titularOrigen", "destinatario", "fechaHoraOperacion", "fechaEfectiva", "monto", "moneda", "numeroOperacion", "medioPago")) {
            assertTrue(c.contains(esperado), "falta " + esperado);
        }
    }

    @Test
    void fechasInconsistentes() {
        Datos futura = new Datos(ok().titularOrigen(), ok().destinatario(), ok().fechaHoraOperacion(), HOY.plusDays(1), ok().monto(), "PEN", "OP-1", "YAPE");
        assertTrue(campos(futura).contains("fechaEfectiva"));
        Datos anteriorAlPrestamo = new Datos(ok().titularOrigen(), ok().destinatario(), LocalDateTime.of(2026, 7, 1, 9, 0), LocalDate.of(2026, 7, 1), ok().monto(), "PEN", "OP-1", "YAPE");
        assertTrue(campos(anteriorAlPrestamo).contains("fechaEfectiva"));
        Datos antesDeLaOperacion = new Datos(ok().titularOrigen(), ok().destinatario(), LocalDateTime.of(2026, 12, 7, 10, 0), LocalDate.of(2026, 12, 6), ok().monto(), "PEN", "OP-1", "YAPE");
        assertTrue(campos(antesDeLaOperacion).contains("fechaEfectiva"));
    }

    @Test
    void monedaMontoYMedio() {
        assertTrue(campos(new Datos(ok().titularOrigen(), ok().destinatario(), ok().fechaHoraOperacion(), ok().fechaEfectiva(), new BigDecimal("10.005"), "PEN", "OP-1", "YAPE")).contains("monto"));
        assertTrue(campos(new Datos(ok().titularOrigen(), ok().destinatario(), ok().fechaHoraOperacion(), ok().fechaEfectiva(), new BigDecimal("10"), "USD", "OP-1", "YAPE")).contains("moneda"));
        assertTrue(campos(new Datos(ok().titularOrigen(), ok().destinatario(), ok().fechaHoraOperacion(), ok().fechaEfectiva(), new BigDecimal("10"), "PEN", "OP-1", "EFECTIVO")).contains("medioPago"));
    }

    @Test
    void textoNombres() {
        assertTrue(TextoNombres.mismoNombre("Pérez Castillo, Juan", "JUAN CASTILLO PEREZ"));
        assertFalse(TextoNombres.mismoNombre("Juan Castillo", "Juan Castillo Perez"));
        assertTrue(TextoNombres.contieneTodas("Juan Carlos Castillo Pérez (Yape)", "castillo juan"));
    }

    @Test
    void jsonDeterministaYComprobanteConservaDatos() {
        Aplicacion a = new Aplicacion(1, LocalDate.of(2026, 10, 1), new BigDecimal("10.00"), new BigDecimal("200.00"),
                new BigDecimal("10.00"), new BigDecimal("90.00"), new BigDecimal("0.00"), new BigDecimal("110.00"), LocalDate.of(2026, 10, 31));
        Entrada e = new Entrada(7, new Emisor("Préstamos Castillo", null, null), "Juan \"JC\" Castillo", "DNI", "12345678", 1001,
                LocalDate.of(2026, 8, 1), "Sur", "Valeria Quintana", "COBRO", LocalDate.of(2026, 10, 7), "2026-12-08T02:10:00-05:00",
                List.of(new Medio("EFECTIVO", new BigDecimal("40.00"), new BigDecimal("50.00"), new BigDecimal("10.00"), null),
                        new Medio("YAPE", new BigDecimal("60.00"), new BigDecimal("60.00"), new BigDecimal("0.00"), "SIM-YAPE-AB12CD")),
                List.of(a), new BigDecimal("100.00"), new BigDecimal("10.00"), new BigDecimal("90.00"), new BigDecimal("50.00"),
                new BigDecimal("10.00"), new BigDecimal("310.00"), new BigDecimal("210.00"), null);
        String json = ComprobantePago.aJson(e);
        assertEquals(json, ComprobantePago.aJson(e));
        assertTrue(json.contains("\"numero\":\"CP-000007\""));
        assertTrue(json.contains("\"simulado\":true"));
        assertTrue(json.contains("Juan \\\"JC\\\" Castillo"));
        assertTrue(json.contains("\"vuelto\":10.00"));
        assertTrue(json.contains("\"referencia\":null"));
        assertEquals(64, ComprobantePago.huella(json).length());
        assertEquals(Map.of("a", 1).size(), 1);
    }
}
