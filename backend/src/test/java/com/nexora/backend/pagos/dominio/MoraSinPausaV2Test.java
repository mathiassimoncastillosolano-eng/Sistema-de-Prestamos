package com.nexora.backend.pagos.dominio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import com.nexora.backend.pagos.dominio.AplicadorPagos.CuotaConAbonos;
import com.nexora.backend.pagos.dominio.CalculadoraMora.Abono;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;

/** Política SIN_PAUSA_V2: un abono parcial no pausa el devengo; la política histórica V1 se conserva intacta. */
class MoraSinPausaV2Test {

    private static final LocalDate VENCE = LocalDate.of(2026, 11, 10);
    private static final BigDecimal CUOTA = new BigDecimal("150.00");

    private static BigDecimal d(String v) { return new BigDecimal(v); }

    @Test
    void abonoParcialSinMoraPrevia_dejaSaldo120_ySiguienteDiaDevenga1_20() {
        var cuota = new CuotaConAbonos(1, VENCE, CUOTA, List.of());
        var r = AplicadorPagos.aplicar(List.of(cuota), d("30.00"), VENCE, 1, false);
        assertEquals(d("120.00"), r.aplicaciones().get(0).saldoCuotaDespues());
        assertNull(r.aplicaciones().get(0).suspendidaHasta());
        Abono abono = new Abono(VENCE, d("0.00"), d("30.00"), false);
        var s = CalculadoraMora.situacion(CUOTA, VENCE, List.of(abono), VENCE.plusDays(1));
        assertEquals(d("1.20"), s.moraDevengada());
        assertNull(s.pausaHasta());
    }

    @Test
    void politicaHistoricaV1SigueSiendoPausaMensual() {
        Abono v1 = new Abono(VENCE, d("0.00"), d("30.00")); // constructor histórico: pausa
        assertEquals(d("0.00"), CalculadoraMora.situacion(CUOTA, VENCE, List.of(v1), VENCE.plusDays(1)).moraDevengada());
    }

    @Test
    void conMoraPrevia_distribuyePrimeroMoraYDespuesCuota_yLaBaseBajaDesdeLaFechaEfectiva() {
        var cuota = new CuotaConAbonos(1, VENCE, CUOTA, List.of());
        LocalDate pago = VENCE.plusDays(11); // 10 días de mora compuesta ya devengados sobre 150: 15,70
        var a = AplicadorPagos.aplicar(List.of(cuota), d("30.00"), pago, 1, false).aplicaciones().get(0);
        assertEquals(d("15.70"), a.moraPendienteAntes());
        assertEquals(d("15.70"), a.aMora());
        assertEquals(d("14.30"), a.aCuota());
        assertEquals(d("135.70"), a.saldoCuotaDespues()); // no siempre "120": primero se paga mora
        Abono abono = new Abono(pago, a.aMora(), a.aCuota(), false);
        // Desde el día del pago: 1 % de 135,70 (la mora pagada ya no genera mora) = 1,36; al día siguiente 1 % de 137,06 = 1,37.
        assertEquals(d("17.06"), CalculadoraMora.situacion(CUOTA, VENCE, List.of(abono), pago).moraDevengada());
        assertEquals(d("18.43"), CalculadoraMora.situacion(CUOTA, VENCE, List.of(abono), pago.plusDays(1)).moraDevengada());
    }

    @Test
    void historiaMixta_unAbonoV1ConservaSuPausa_yUnoV2NoPausa() {
        Abono historico = new Abono(VENCE.plusDays(1), d("0.00"), d("10.00")); // V1: pausa hasta fin de mes (30 nov)
        Abono nuevo = new Abono(VENCE.plusDays(5), d("0.00"), d("10.00"), false);
        var s = CalculadoraMora.situacion(CUOTA, VENCE, List.of(historico, nuevo), VENCE.plusDays(6));
        assertEquals(d("0.00"), s.moraDevengada()); // la pausa V1 sigue vigente: no se recalcula la historia
    }
}
