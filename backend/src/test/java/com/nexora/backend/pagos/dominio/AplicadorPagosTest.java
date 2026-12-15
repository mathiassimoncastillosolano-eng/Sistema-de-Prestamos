package com.nexora.backend.pagos.dominio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.nexora.backend.pagos.dominio.AplicadorPagos.Aplicacion;
import com.nexora.backend.pagos.dominio.AplicadorPagos.CuotaConAbonos;
import com.nexora.backend.pagos.dominio.AplicadorPagos.Resultado;
import com.nexora.backend.pagos.dominio.CalculadoraMora.Abono;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

class AplicadorPagosTest {

    private static BigDecimal d(String v) {
        return new BigDecimal(v);
    }

    private static void igual(String esperado, BigDecimal real) {
        assertEquals(0, d(esperado).compareTo(real), "esperado " + esperado + " y fue " + real);
    }

    /** 3 cuotas de S/ 200 que vencen el 1/10, 31/10 y 30/11 del 2026. */
    private static List<CuotaConAbonos> tresCuotas(List<Abono>... abonos) {
        LocalDate[] vence = { LocalDate.of(2026, 10, 1), LocalDate.of(2026, 10, 31), LocalDate.of(2026, 11, 30) };
        List<CuotaConAbonos> r = new ArrayList<>();
        for (int i = 0; i < 3; i++) {
            r.add(new CuotaConAbonos(i + 1, vence[i], d("200.00"), i < abonos.length ? abonos[i] : List.of()));
        }
        return r;
    }

    @Test
    void ejemploDelEnunciadoCuotaDeCientoCincuentaConEfectivoYYapeSumanCientoCincuenta() {
        CuotaConAbonos c = new CuotaConAbonos(1, LocalDate.of(2026, 12, 20), d("150.00"), List.of());
        Resultado r = AplicadorPagos.aplicar(List.of(c), d("150.00"), LocalDate.of(2026, 12, 10), 1);
        assertEquals(1, r.aplicaciones().size());
        igual("150.00", r.totalAplicado());
        igual("0.00", r.deudaTotalDespues());
        assertTrue(r.aplicaciones().get(0).cuotaSaldada());
    }

    @Test
    void abonoParcialDeSetentaYCincoDejaElRestoPendiente() {
        CuotaConAbonos c = new CuotaConAbonos(1, LocalDate.of(2026, 12, 20), d("150.00"), List.of());
        Resultado r = AplicadorPagos.aplicar(List.of(c), d("75.00"), LocalDate.of(2026, 12, 10), 1);
        igual("75.00", r.deudaTotalDespues());
        Aplicacion a = r.aplicaciones().get(0);
        igual("75.00", a.saldoCuotaDespues());
        assertEquals(LocalDate.of(2026, 12, 31), a.suspendidaHasta());
    }

    @Test
    void laMoraSeCubrePrimeroYLuegoLaCuota() {
        LocalDate pago = LocalDate.of(2026, 10, 7); // mora compuesta de 5 días: 2,00 + 2,02 + 2,04 + 2,06 + 2,08 = 10,20
        Resultado r = AplicadorPagos.aplicar(tresCuotas(), d("100.00"), pago, 1);
        Aplicacion a = r.aplicaciones().get(0);
        igual("10.20", a.aMora());
        igual("89.80", a.aCuota());
        igual("110.20", a.saldoCuotaDespues());
        assertEquals(LocalDate.of(2026, 10, 31), a.suspendidaHasta());
        igual("10.20", r.totalMora());
        igual("89.80", r.totalCuota());
    }

    @Test
    void pagoSoloDeMoraNoPausaNiReduceLaCuota() {
        // Mora compuesta del 2, 3 y 4 de octubre: 2,00 + 2,02 + 2,04 = 6,06.
        Resultado r = AplicadorPagos.aplicar(tresCuotas(), d("6.06"), LocalDate.of(2026, 10, 5), 1);
        Aplicacion a = r.aplicaciones().get(0);
        igual("6.06", a.aMora());
        igual("0.00", a.aCuota());
        assertNull(a.suspendidaHasta());
        igual("200.00", a.saldoCuotaDespues());
    }

    @Test
    void unPagoSeReparteEntreVariasCuotasVencidasCadaUnaMoraPrimero() {
        // Hoy 15/11/2026, corte 14/11: cuota 1 (venció 1/10) → 44 días de mora compuesta = 109,87; cuota 2 (31/10) → 14 días = 29,89.
        LocalDate hoy = LocalDate.of(2026, 11, 15);
        List<CuotaConAbonos> cuotas = tresCuotas();
        BigDecimal deuda1 = AplicadorPagos.deudaDeCuota(cuotas.get(0), hoy);
        BigDecimal deuda2 = AplicadorPagos.deudaDeCuota(cuotas.get(1), hoy);
        igual("309.87", deuda1);
        igual("229.89", deuda2);

        // Alcanza para la cuota 1 completa (309,87) y 100 de la cuota 2 (29,89 de mora y 70,11 de cuota).
        Resultado r = AplicadorPagos.aplicar(cuotas, d("409.87"), hoy, 2);
        assertEquals(2, r.aplicaciones().size());
        Aplicacion a1 = r.aplicaciones().get(0);
        Aplicacion a2 = r.aplicaciones().get(1);
        igual("109.87", a1.aMora());
        igual("200.00", a1.aCuota());
        assertTrue(a1.cuotaSaldada());
        assertNull(a1.suspendidaHasta());
        igual("29.89", a2.aMora());
        igual("70.11", a2.aCuota());
        igual("129.89", a2.saldoCuotaDespues());
        assertEquals(LocalDate.of(2026, 11, 30), a2.suspendidaHasta());
        // La cuota 3 no se tocó y la pausa de la 2 no afecta a otras cuotas.
        igual("200.00", r.deudaTotalDespues().subtract(a2.saldoCuotaDespues()));
    }

    @Test
    void nuncaSeSaltaUnaCuotaConDeuda() {
        // Se intenta pagar hasta la cuota 2, pero el importe solo alcanza para parte de la 1: la 2 no recibe nada.
        Resultado r = AplicadorPagos.aplicar(tresCuotas(), d("50.00"), LocalDate.of(2026, 10, 1), 2);
        assertEquals(1, r.aplicaciones().size());
        assertEquals(1, r.aplicaciones().get(0).cuotaNumero());
    }

    @Test
    void noSePuedePagarMasQueLaDeudaSeleccionada() {
        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> AplicadorPagos.aplicar(tresCuotas(), d("400.01"), LocalDate.of(2026, 10, 1), 2));
        assertTrue(e.getMessage().contains("supera la deuda"));
    }

    @Test
    void validaElImporte() {
        assertThrows(IllegalArgumentException.class, () -> AplicadorPagos.aplicar(tresCuotas(), d("0"), LocalDate.of(2026, 10, 1), 1));
        assertThrows(IllegalArgumentException.class, () -> AplicadorPagos.aplicar(tresCuotas(), d("10.005"), LocalDate.of(2026, 10, 1), 1));
        assertThrows(IllegalArgumentException.class, () -> AplicadorPagos.aplicar(tresCuotas(), null, LocalDate.of(2026, 10, 1), 1));
    }

    @Test
    void despuesDeUnPagoLaSiguienteAplicacionPartedelSaldoReducido() {
        // 1.er pago el 7/10: 10,20 a mora y 89,80 a cuota (saldo 110,20, pausa hasta 31/10). 2.º pago el 5/11 de S/ 50.
        Abono primero = new Abono(LocalDate.of(2026, 10, 7), d("10.20"), d("89.80"));
        List<CuotaConAbonos> cuotas = tresCuotas(List.of(primero));
        // Corte 4/11: noviembre 1..4 sobre 110,20, compuesta → 1,10 + 1,11 + 1,12 + 1,14 = 4,47 de mora.
        Resultado r = AplicadorPagos.aplicar(cuotas, d("50.00"), LocalDate.of(2026, 11, 5), 1);
        Aplicacion a = r.aplicaciones().get(0);
        igual("4.47", a.moraPendienteAntes());
        igual("4.47", a.aMora());
        igual("45.53", a.aCuota());
        igual("64.67", a.saldoCuotaDespues());
        assertEquals(LocalDate.of(2026, 11, 30), a.suspendidaHasta());
    }

    @Test
    void unaCuotaFuturaNoTieneMora() {
        Resultado r = AplicadorPagos.aplicar(tresCuotas(), d("200.00"), LocalDate.of(2026, 10, 1), 1);
        igual("0.00", r.totalMora());
        // Ya está pagada: el primer pendiente pasa a la cuota 2.
        List<CuotaConAbonos> cuotas = tresCuotas(List.of(new Abono(LocalDate.of(2026, 10, 1), d("0.00"), d("200.00"))));
        assertEquals(2, AplicadorPagos.primeraConDeuda(cuotas, LocalDate.of(2026, 10, 1)));
    }
}
