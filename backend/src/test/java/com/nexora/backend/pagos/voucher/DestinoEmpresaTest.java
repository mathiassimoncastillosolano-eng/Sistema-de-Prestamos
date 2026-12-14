package com.nexora.backend.pagos.voucher;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.nexora.backend.pagos.lectura.LecturaVoucher;
import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;

/** ¿El pago fue a la empresa? Cuentas y celulares enmascarados, nombres abreviados y la vía de verificación. */
class DestinoEmpresaTest {

    private static LecturaVoucher destino(String nombre, String cuenta, String entidad, String tipo) {
        return new LecturaVoucher(true, "Constancia", null, "Ana Torres", null, "BBVA", nombre, cuenta, entidad, "1", null,
                new BigDecimal("1.00"), "PEN", "2026-12-12", "14:22", null, null, null, List.of(), List.of(), tipo);
    }

    private static LecturaVoucher cuenta(String cuenta, String beneficiario) {
        return destino(beneficiario, cuenta, "BCP", "CUENTA");
    }

    private static LecturaVoucher billetera(String nombre, String celular) {
        return destino(nombre, celular, "Yape", "BILLETERA");
    }

    @Test
    void la_via_la_indica_la_ia_y_si_no_se_deduce_del_destino() {
        assertEquals(DestinoEmpresa.Via.CONSTANCIA, DestinoEmpresa.via(destino(null, null, null, "CUENTA")));
        assertEquals(DestinoEmpresa.Via.NOTIPAGOS, DestinoEmpresa.via(destino(null, null, null, "BILLETERA")));
        assertEquals(DestinoEmpresa.Via.NOTIPAGOS, DestinoEmpresa.via(destino("Mathias S Castillo S.", "*** **7 042", "Yape", null)),
                "BCP → Yape: el destino es una billetera");
        assertEquals(DestinoEmpresa.Via.NOTIPAGOS, DestinoEmpresa.via(destino(null, "968330483", "Plin", null)));
        assertEquals(DestinoEmpresa.Via.CONSTANCIA, DestinoEmpresa.via(destino(null, "002-570-103703691055-03", null, null)),
                "una CCI de 20 dígitos es una cuenta");
        assertEquals(DestinoEmpresa.Via.CONSTANCIA, DestinoEmpresa.via(destino(null, "****1055", "Banco de Crédito del Perú", null)));
        assertEquals(DestinoEmpresa.Via.NOTIPAGOS, DestinoEmpresa.via(destino(null, null, null, null)), "ante la duda, NotiPagos");
    }

    @Test
    void la_cuenta_bcp_o_la_cci_se_reconocen_completas_con_separadores_o_con_digitos_ocultos() {
        for (String c : List.of("002-570-103703691055-03", "00257010370369105503", "570-03703691-0-55", "57003703691055",
                "****1055", "•••• 1055", "002-570-*********055-03", "570-0370****", "XXXXXXXXXX1055")) {
            assertNull(DestinoEmpresa.rechazoCuenta(cuenta(c, null)), c);
            assertTrue(DestinoEmpresa.cuentaLegible(cuenta(c, null)), c);
        }
        assertEquals("CCI 00257010370369105503", DestinoEmpresa.cuentaCoincidente(cuenta("002-570-103703691055-03", null)));
        assertEquals("BCP 57003703691055", DestinoEmpresa.cuentaCoincidente(cuenta("****1055", null)));
    }

    @Test
    void otra_cuenta_o_pocos_digitos_no_bastan() {
        for (String c : List.of("****1056", "002-570-103703691099-03", "191-12345678-0-55", "00257010370369105503999")) {
            assertTrue(DestinoEmpresa.rechazoCuenta(cuenta(c, null)).contains("no es la cuenta BCP ni la CCI"), c);
        }
        assertFalse(DestinoEmpresa.cuentaLegible(cuenta("****55", null)), "menos de 4 dígitos visibles");
        assertFalse(DestinoEmpresa.cuentaLegible(cuenta(null, null)));
    }

    @Test
    void el_beneficiario_si_se_ve_debe_ser_el_titular_aunque_venga_abreviado_o_con_el_banco() {
        String cci = "002-570-103703691055-03";
        for (String b : List.of("Lucas Leonardo Munoz Wong - Banco de Crédito del Perú", "LUCAS LEONARDO MUÑOZ WONG", "Lucas L. Muñoz W.",
                "L. Lucas Muñoz", "Lucas Mu*** Wo***", "LUCAS MUÑOZ")) {
            assertNull(DestinoEmpresa.rechazoCuenta(cuenta(cci, b)), b);
        }
        assertTrue(DestinoEmpresa.rechazoCuenta(cuenta(cci, "Mathias Castillo Solano")).contains("no es el titular"));
        assertTrue(DestinoEmpresa.rechazoCuenta(cuenta(cci, "Lucas Perez")).contains("no es el titular"));
        assertTrue(DestinoEmpresa.rechazoCuenta(cuenta(cci, "Lucas M. Muñoz W.")).contains("no es el titular"),
                "el titular no tiene otro nombre con M");
    }

    @Test
    void un_pago_a_yape_o_plin_se_rechaza_solo_si_se_ve_que_fue_a_otra_persona() {
        assertNull(DestinoEmpresa.rechazoBilletera(billetera("Lucas L. Muñoz W.", "*** *** 483")));
        assertNull(DestinoEmpresa.rechazoBilletera(billetera("LUCAS MUÑOZ", "+51 968 330 483")));
        assertNull(DestinoEmpresa.rechazoBilletera(billetera(null, null)), "si no se ve el destino, decide NotiPagos");
        assertTrue(DestinoEmpresa.rechazoBilletera(billetera("Mathias S Castillo S.", "*** **7 042")).contains("otra persona"));
        assertTrue(DestinoEmpresa.rechazoBilletera(billetera("Lucas Munoz", "*** **7 042")).contains("otro celular"));
        assertTrue(DestinoEmpresa.rechazoBilletera(billetera(null, "987654321")).contains("otro celular"));
    }
}
