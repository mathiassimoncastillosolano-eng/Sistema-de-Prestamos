package com.nexora.backend.pagos.dominio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.nexora.backend.pagos.dominio.CalculadoraMora.Abono;
import com.nexora.backend.pagos.dominio.CalculadoraMora.Situacion;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;

class CalculadoraMoraTest {

    private static final LocalDate VENCE = LocalDate.of(2026, 10, 1);
    private static final BigDecimal DOSCIENTOS = new BigDecimal("200.00");

    private static BigDecimal d(String v) {
        return new BigDecimal(v);
    }

    private static void igual(String esperado, BigDecimal real) {
        assertEquals(0, d(esperado).compareTo(real), "esperado " + esperado + " y fue " + real);
    }

    @Test
    void sinVencerNoHayMoraNiElDiaDelVencimiento() {
        Situacion antes = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(), VENCE.minusDays(5));
        Situacion eseDia = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(), VENCE);
        igual("0.00", antes.moraPendiente());
        igual("0.00", eseDia.moraPendiente());
    }

    @Test
    void laMoraEmpiezaDespuesDelVencimientoYSeDevengaAlCierreDelDia() {
        // Cierra el 2 de octubre: 1 día de mora = 1 % de 200.
        igual("2.00", CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(), VENCE.plusDays(1)).moraPendiente());
        igual("10.00", CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(), VENCE.plusDays(5)).moraPendiente());
    }

    @Test
    void laMoraNoTieneInteresSobreInteres() {
        // 30 días sin pagos: siempre 1 % de 200 por día, nunca sobre la mora acumulada.
        igual("60.00", CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(), VENCE.plusDays(30)).moraPendiente());
    }

    @Test
    void ejemploObligatorio_pagoDeCienConDiezDeMora() {
        List<Abono> ninguno = List.of();
        // Mora acumulada S/ 10 (5 días), pago el 7 de octubre de S/ 100.
        LocalDate pago = VENCE.plusDays(6);
        Situacion s = CalculadoraMora.situacion(DOSCIENTOS, VENCE, ninguno, pago.minusDays(1));
        igual("10.00", s.moraPendiente());

        Abono abono = new Abono(pago, d("10.00"), d("90.00"));
        // Tras el pago: saldo 110, mora pagada, sin mora pendiente.
        Situacion despues = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(abono), pago);
        igual("110.00", despues.saldoCuota());
        igual("0.00", despues.moraPendiente());
        assertEquals(LocalDate.of(2026, 10, 31), despues.pausaHasta());

        // Resto de octubre: la pausa impide nuevos cargos.
        Situacion finOctubre = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(abono), LocalDate.of(2026, 10, 31));
        igual("0.00", finOctubre.moraPendiente());
        // El mes siguiente se reactiva: 1,10 diarios sobre 110.
        Situacion tresDiasDeNoviembre = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(abono), LocalDate.of(2026, 11, 3));
        igual("3.30", tresDiasDeNoviembre.moraPendiente());
        assertNull(tresDiasDeNoviembre.pausaHasta());
        List<CalculadoraMora.Devengo> libro = CalculadoraMora.libro(DOSCIENTOS, VENCE, List.of(abono), LocalDate.of(2026, 11, 1));
        assertEquals(0, d("1.10").compareTo(libro.get(libro.size() - 1).cargo()));
    }

    @Test
    void unPagoQueSoloCubreMoraNoPausa() {
        LocalDate pago = VENCE.plusDays(6);
        Abono soloMora = new Abono(pago, d("10.00"), d("0.00"));
        Situacion s = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(soloMora), pago.plusDays(2));
        igual("200.00", s.saldoCuota());
        assertNull(s.pausaHasta());
        // El día del pago y los siguientes siguen devengando sobre los 200: 3 días × 2,00.
        igual("6.00", s.moraPendiente());
    }

    @Test
    void pagarCuotaYMoraCompletasLaDejaSaldadaYSinMasMora() {
        LocalDate pago = VENCE.plusDays(3);
        Abono total = new Abono(pago, d("6.00"), d("200.00"));
        Situacion s = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(total), pago.plusDays(40));
        assertTrue(s.saldada());
        igual("0.00", s.moraPendiente());
        assertNull(s.pausaHasta());
    }

    @Test
    void pagarCompletoElDiaDelVencimientoNoGeneraMoraAunqueSeRegistreDespues() {
        // Caso del voucher: la agencia no atendió el día del vencimiento; el cliente pagó ese día y presenta el voucher al siguiente.
        Abono efectivoElDiaDelVencimiento = new Abono(VENCE, d("0.00"), DOSCIENTOS);
        Situacion alDiaSiguiente = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(efectivoElDiaDelVencimiento), VENCE.plusDays(1));
        igual("0.00", alDiaSiguiente.moraPendiente());
        igual("0.00", alDiaSiguiente.saldoCuota());
        // Aunque pasen meses: nada se atribuye.
        igual("0.00", CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(efectivoElDiaDelVencimiento), VENCE.plusMonths(6)).moraPendiente());
    }

    @Test
    void pagarCompletoAlDiaSiguienteTampocoGeneraMoraPorqueElDiaDelPagoNoDevengaSobreLoAbonado() {
        Abono a = new Abono(VENCE.plusDays(1), d("0.00"), DOSCIENTOS);
        igual("0.00", CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(a), VENCE.plusDays(30)).moraPendiente());
    }

    @Test
    void laPausaTerminaElUltimoDiaDeMesYSePuedeAbonarElUltimoDia() {
        Abono finDeMes = new Abono(LocalDate.of(2026, 10, 31), d("0.00"), d("50.00")); // vence antes: 1 oct, mora hasta el 30
        // Mora del 2 al 30 de octubre = 29 días × 2,00 = 58,00 (no pagada).
        Situacion s = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(finDeMes), LocalDate.of(2026, 11, 1));
        // 31 de octubre pausado (el abono redujo la cuota ese día); 1 de noviembre se reactiva sobre 150: 1,50.
        igual("59.50", s.moraPendiente());
    }

    @Test
    void elRedondeoEsHalfUpPorDia() {
        // 1 % de 150,50 = 1,505 → 1,51 por día.
        igual("3.02", CalculadoraMora.situacion(new BigDecimal("150.50"), VENCE, List.of(), VENCE.plusDays(2)).moraPendiente());
        // 1 % de 333,33 = 3,3333 → 3,33.
        igual("6.66", CalculadoraMora.situacion(new BigDecimal("333.33"), VENCE, List.of(), VENCE.plusDays(2)).moraPendiente());
    }

    @Test
    void elResultadoEsReproducibleYNoDependeDeCuantasVecesSeConsulta() {
        Situacion a = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(), VENCE.plusDays(17));
        Situacion b = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(), VENCE.plusDays(17));
        assertEquals(a, b);
        assertFalse(CalculadoraMora.libro(DOSCIENTOS, VENCE, List.of(), VENCE.plusDays(17)).isEmpty());
    }
}
