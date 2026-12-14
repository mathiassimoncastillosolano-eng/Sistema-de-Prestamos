package com.nexora.backend.pagos.voucher;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class NombresCompatiblesTest {

    @Test
    void el_remitente_abreviado_o_enmascarado_coincide_con_el_nombre_completo() {
        assertTrue(NombresCompatibles.coinciden("María López Quispe", "Maria L. Q."));
        assertTrue(NombresCompatibles.coinciden("JUAN PEREZ", "Juan P***"));
        assertTrue(NombresCompatibles.coinciden("Juan Pérez Rojas", "juan perez"));
        assertTrue(NombresCompatibles.coinciden("Juan P*", "Juan Perez"), "la captura también puede venir enmascarada");
    }

    @Test
    void otro_nombre_o_solo_iniciales_no_bastan() {
        assertFalse(NombresCompatibles.coinciden("Juan Perez", "Carlos M."));
        assertFalse(NombresCompatibles.coinciden("Juan Perez", "J. P."), "dos iniciales no identifican a nadie");
        assertFalse(NombresCompatibles.coinciden("Juan", "Juan Perez"), "el remitente tiene una palabra que la captura no muestra");
        assertFalse(NombresCompatibles.coinciden(null, "Juan P."));
    }

    @Test
    void solo_se_compara_cuando_ambos_nombres_se_conocen() {
        assertTrue(NombresCompatibles.ambosConocidos("Juan", "J."));
        assertFalse(NombresCompatibles.ambosConocidos("  ", "Juan"));
        assertFalse(NombresCompatibles.ambosConocidos("Juan", null));
    }
}
