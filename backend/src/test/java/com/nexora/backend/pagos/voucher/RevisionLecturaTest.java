package com.nexora.backend.pagos.voucher;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.nexora.backend.pagos.lectura.LecturaVoucher;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import org.junit.jupiter.api.Test;

class RevisionLecturaTest {

    @Test
    void un_yape_completo_se_puede_verificar() {
        LecturaVoucher l = VoucherPrueba.yape("15.5", "071", "2026-12-13", "09:58");
        assertTrue(RevisionLectura.faltantes(l).isEmpty());
        assertEquals(new BigDecimal("15.50"), RevisionLectura.monto(l));
        assertEquals("071", RevisionLectura.codigo(l));
        assertEquals(LocalDateTime.of(2026, 12, 13, 9, 58), RevisionLectura.fechaHora(l));
    }

    @Test
    void lo_que_falta_se_explica() {
        assertEquals(List.of("No se pudo leer el código de seguridad (3 dígitos)."),
                RevisionLectura.faltantes(VoucherPrueba.yape("15.00", null, "2026-12-13", "09:58")));
        assertEquals(List.of("No se pudo leer el código de seguridad (3 dígitos)."),
                RevisionLectura.faltantes(VoucherPrueba.yape("15.00", "71", "2026-12-13", "09:58")));
        assertEquals(List.of("No se pudo leer el monto."),
                RevisionLectura.faltantes(VoucherPrueba.yape("15.001", "071", "2026-12-13", "09:58")));
        assertEquals(List.of("No se pudo leer el monto."), RevisionLectura.faltantes(VoucherPrueba.yape("0", "071", "2026-12-13", "09:58")));
        assertEquals(List.of("No se pudo leer la fecha y la hora de la operación."),
                RevisionLectura.faltantes(VoucherPrueba.yape("15.00", "071", "2026-12-13", "9:58 pm")));
        assertNull(RevisionLectura.fechaHora(VoucherPrueba.yape("15.00", "071", "13/12/2026", "09:58")));
    }

    @Test
    void cualquier_constancia_de_pago_en_soles_sirve_y_solo_el_yape_exige_codigo() {
        LecturaVoucher plin = VoucherPrueba.otroMedio("Plin", "Juan Perez", "0045 1234", "10", "2026-12-13", "09:58");
        assertTrue(RevisionLectura.faltantes(plin).isEmpty(), "Plin no tiene código de seguridad");
        assertEquals("Plin", RevisionLectura.medio(plin));
        assertEquals("00451234", RevisionLectura.numeroOperacion(plin));
        LecturaVoucher banco = VoucherPrueba.otroMedio("Interbank", null, null, "10", "2026-12-13", "09:58");
        assertTrue(RevisionLectura.faltantes(banco).isEmpty());
        assertEquals("Interbank", RevisionLectura.medio(banco));
        LecturaVoucher dolares = new LecturaVoucher(true, "Constancia", "Plin", null, null, "BBVA", null, null, null, null, null,
                new BigDecimal("10"), "USD", "2026-12-13", "09:58", null, null, null, List.of(), List.of());
        assertEquals(List.of("El pago debe ser en soles."), RevisionLectura.faltantes(dolares));
        assertEquals(List.of("No se pudo leer el código de seguridad (3 dígitos)."),
                RevisionLectura.faltantes(VoucherPrueba.yape("15.00", null, "2026-12-13", "09:58")), "un Yape sí exige el código");
        LecturaVoucher noEs = new LecturaVoucher(false, null, null, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, List.of(), List.of("Es una foto de un gato."));
        assertEquals(List.of("La imagen no parece una constancia de pago."), RevisionLectura.faltantes(noEs));
        assertEquals(List.of("La imagen no parece una constancia de pago."), RevisionLectura.faltantes(null));
    }
}
