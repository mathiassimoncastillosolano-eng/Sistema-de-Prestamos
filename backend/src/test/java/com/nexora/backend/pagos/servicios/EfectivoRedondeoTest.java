package com.nexora.backend.pagos.servicios;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.nexora.backend.pagos.dominio.Dinero;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

/** Efectivo con un decimal: se cobra hacia arriba a S/ 0.10 y la diferencia queda como redondeo a favor de la empresa. */
class EfectivoRedondeoTest {

    private static BigDecimal d(String v) {
        return new BigDecimal(v);
    }

    @Test
    void redondea_hacia_arriba_a_diez_centimos() {
        assertEquals(d("12.50"), Dinero.techoDecimo(d("12.44")));
        assertEquals(d("12.50"), Dinero.techoDecimo(d("12.41")));
        assertEquals(d("12.50"), Dinero.techoDecimo(d("12.50")));
        assertEquals(d("0.10"), Dinero.techoDecimo(d("0.01")));
        assertTrue(Dinero.esDecimo(d("1.20")));
        assertTrue(Dinero.esDecimo(d("10")));
        assertFalse(Dinero.esDecimo(d("1.19")));
    }

    @Test
    void una_deuda_de_12_44_se_cobra_12_50_y_los_6_centimos_son_redondeo_no_vuelto() {
        PagoServicio.Medio m = CobroServicio.medioEfectivo(d("12.44"), d("20.00"), Dinero.CERO, d("12.44"));
        assertEquals(d("12.44"), m.aplicado());
        assertEquals(d("0.06"), m.redondeo());
        assertEquals(d("20.00"), m.entregado());
        assertEquals(d("7.50"), m.vuelto());
    }

    @Test
    void sin_dinero_recibido_indicado_se_asume_lo_cobrado_redondeado() {
        PagoServicio.Medio m = CobroServicio.medioEfectivo(d("12.44"), null, Dinero.CERO, d("12.44"));
        assertEquals(d("12.50"), m.entregado());
        assertEquals(d("0.00"), m.vuelto());
    }

    @Test
    void el_efectivo_que_completa_un_pago_digital_tambien_se_redondea() {
        // Importe 17.16: 8.00 digital y 9.16 en efectivo → se cobran 9.20.
        PagoServicio.Medio m = CobroServicio.medioEfectivo(d("9.16"), d("10.00"), d("8.00"), d("17.16"));
        assertEquals(d("0.04"), m.redondeo());
        assertEquals(d("0.80"), m.vuelto());
    }

    @Test
    void un_monto_multiplo_de_diez_centimos_no_tiene_redondeo() {
        PagoServicio.Medio m = CobroServicio.medioEfectivo(d("8.00"), d("10.00"), Dinero.CERO, d("17.16"));
        assertEquals(d("0.00"), m.redondeo());
        assertEquals(d("2.00"), m.vuelto());
    }

    @Test
    void un_abono_parcial_con_centimos_se_rechaza() {
        // 8.05 en efectivo no completa el importe de 17.16: solo se aceptan múltiplos de S/ 0.10.
        PrestamoException e = assertThrows(PrestamoException.class,
                () -> CobroServicio.medioEfectivo(d("8.05"), d("10.00"), Dinero.CERO, d("17.16")));
        assertEquals(Codigo.PAGO_IMPORTE_INVALIDO, e.getCodigo());
    }

    @Test
    void lo_recibido_va_con_un_decimal_y_alcanza_para_lo_cobrado() {
        PrestamoException centimos = assertThrows(PrestamoException.class,
                () -> CobroServicio.medioEfectivo(d("12.44"), d("12.45"), Dinero.CERO, d("12.44")));
        assertEquals(Codigo.PAGO_IMPORTE_INVALIDO, centimos.getCodigo());
        PrestamoException insuficiente = assertThrows(PrestamoException.class,
                () -> CobroServicio.medioEfectivo(d("12.44"), d("12.40"), Dinero.CERO, d("12.44")));
        assertEquals(Codigo.PAGO_EFECTIVO_INSUFICIENTE, insuficiente.getCodigo());
    }
}
