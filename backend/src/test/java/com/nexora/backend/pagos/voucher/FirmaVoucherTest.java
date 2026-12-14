package com.nexora.backend.pagos.voucher;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import java.time.Clock;
import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class FirmaVoucherTest {

    private final FirmaVoucher firma = new FirmaVoucher(VoucherPrueba.RELOJ, new byte[32]);
    private final long ahora = VoucherPrueba.RELOJ.millis();

    private Sellos.Lectura lectura(long vence) {
        return new Sellos.Lectura(Sellos.LECTURA, vence, UUID.randomUUID(), UUID.randomUUID(), "a".repeat(64),
                VoucherPrueba.yape("15.00", "071", "2026-12-13", "09:58"));
    }

    @Test
    void lo_sellado_se_recupera_intacto() {
        Sellos.Lectura l = lectura(ahora + 60_000);
        Sellos.Lectura abierto = firma.abrir(firma.sellar(l), Sellos.Lectura.class, Sellos.LECTURA);
        assertEquals(l, abierto);
        assertEquals("071", abierto.lectura().codigoSeguridad());
    }

    @Test
    void un_sello_alterado_o_de_otro_paso_no_vale() {
        String sello = firma.sellar(lectura(ahora + 60_000));
        String[] partes = sello.split("\\.");
        // Cambiar un carácter del contenido rompe la firma.
        char c = partes[0].charAt(10);
        String alterado = partes[0].substring(0, 10) + (c == 'A' ? 'B' : 'A') + partes[0].substring(11) + "." + partes[1];
        assertEquals(Codigo.VOUCHER_SELLO_INVALIDO,
                assertThrows(PrestamoException.class, () -> firma.abrir(alterado, Sellos.Lectura.class, Sellos.LECTURA)).getCodigo());
        assertEquals(Codigo.VOUCHER_SELLO_INVALIDO,
                assertThrows(PrestamoException.class, () -> firma.abrir(sello, Sellos.Lectura.class, Sellos.ASOCIACION)).getCodigo());
        for (String raro : new String[] {null, "", "sin-punto", "a.b.c", "abc.%%%"}) {
            assertEquals(Codigo.VOUCHER_SELLO_INVALIDO,
                    assertThrows(PrestamoException.class, () -> firma.abrir(raro, Sellos.Lectura.class, Sellos.LECTURA)).getCodigo());
        }
        // Otro proceso (otra llave) no reconoce el sello.
        FirmaVoucher otra = new FirmaVoucher(VoucherPrueba.RELOJ);
        assertEquals(Codigo.VOUCHER_SELLO_INVALIDO,
                assertThrows(PrestamoException.class, () -> otra.abrir(sello, Sellos.Lectura.class, Sellos.LECTURA)).getCodigo());
    }

    @Test
    void un_sello_vencido_pide_volver_a_empezar() {
        String sello = firma.sellar(lectura(ahora + 60_000));
        FirmaVoucher despues = new FirmaVoucher(Clock.offset(VoucherPrueba.RELOJ, Duration.ofMinutes(1)), new byte[32]);
        assertEquals(Codigo.VOUCHER_VERIFICACION_VENCIDA,
                assertThrows(PrestamoException.class, () -> despues.abrir(sello, Sellos.Lectura.class, Sellos.LECTURA)).getCodigo());
    }
}
