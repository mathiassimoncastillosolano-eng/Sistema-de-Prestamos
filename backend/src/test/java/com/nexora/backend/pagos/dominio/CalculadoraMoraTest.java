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
        // 5 días compuestos: 2,00 + 2,02 + 2,04 + 2,06 + 2,08.
        igual("10.20", CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(), VENCE.plusDays(5)).moraPendiente());
    }

    @Test
    void laMoraEsCompuestaSobreLaCuotaMasLaMoraPendiente() {
        // Cada día: 1 % de (200 + mora acumulada no pagada), redondeado a céntimos.
        List<CalculadoraMora.Devengo> libro = CalculadoraMora.libro(DOSCIENTOS, VENCE, List.of(), VENCE.plusDays(3));
        igual("2.00", libro.get(0).cargo());
        igual("202.00", libro.get(1).base());
        igual("2.02", libro.get(1).cargo());
        igual("204.02", libro.get(2).base());
        igual("2.04", libro.get(2).cargo());
        // 30 días sin pagos: 69,56 (con mora simple serían 60,00).
        igual("69.56", CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(), VENCE.plusDays(30)).moraPendiente());
    }

    @Test
    void ejemploObligatorio_pagoDeCienConLaMoraAcumulada() {
        List<Abono> ninguno = List.of();
        // Mora acumulada S/ 10,20 (5 días compuestos), pago el 7 de octubre de S/ 100.
        LocalDate pago = VENCE.plusDays(6);
        Situacion s = CalculadoraMora.situacion(DOSCIENTOS, VENCE, ninguno, pago.minusDays(1));
        igual("10.20", s.moraPendiente());

        Abono abono = new Abono(pago, d("10.20"), d("89.80"));
        // Tras el pago: saldo 110,20, mora pagada, sin mora pendiente.
        Situacion despues = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(abono), pago);
        igual("110.20", despues.saldoCuota());
        igual("0.00", despues.moraPendiente());
        assertEquals(LocalDate.of(2026, 10, 31), despues.pausaHasta());

        // Resto de octubre: la pausa impide nuevos cargos.
        Situacion finOctubre = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(abono), LocalDate.of(2026, 10, 31));
        igual("0.00", finOctubre.moraPendiente());
        // El mes siguiente se reactiva sobre 110,20 y vuelve a capitalizar: 1,10 + 1,11 + 1,12.
        Situacion tresDiasDeNoviembre = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(abono), LocalDate.of(2026, 11, 3));
        igual("3.33", tresDiasDeNoviembre.moraPendiente());
        assertNull(tresDiasDeNoviembre.pausaHasta());
        List<CalculadoraMora.Devengo> libro = CalculadoraMora.libro(DOSCIENTOS, VENCE, List.of(abono), LocalDate.of(2026, 11, 1));
        assertEquals(0, d("1.10").compareTo(libro.get(libro.size() - 1).cargo()));
    }

    @Test
    void unPagoQueSoloCubreMoraNoPausa() {
        LocalDate pago = VENCE.plusDays(6);
        Abono soloMora = new Abono(pago, d("10.20"), d("0.00"));
        Situacion s = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(soloMora), pago.plusDays(2));
        igual("200.00", s.saldoCuota());
        assertNull(s.pausaHasta());
        // El día del pago la mora vuelve a cero y sigue capitalizando sobre los 200: 2,00 + 2,02 + 2,04.
        igual("6.06", s.moraPendiente());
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
        // Mora compuesta del 2 al 30 de octubre (no pagada); 31 de octubre en pausa (el abono redujo la cuota ese día);
        // el 1 de noviembre se reactiva sobre 150 + la mora pendiente.
        Situacion s = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(finDeMes), LocalDate.of(2026, 11, 1));
        igual("69.06", s.moraPendiente());
    }

    @Test
    void dosAbonosEnElMismoMesMantienenUnaSolaPausaHastaFinDeMes() {
        // 7 de octubre: paga S/ 10,20 de mora y S/ 89,80 de cuota → saldo 110,20 y pausa hasta el 31.
        Abono primero = new Abono(LocalDate.of(2026, 10, 7), d("10.20"), d("89.80"));
        // 20 de octubre: otro abono de S/ 60,20 a la cuota → saldo 50; la pausa sigue terminando el 31.
        Abono segundo = new Abono(LocalDate.of(2026, 10, 20), d("0.00"), d("60.20"));
        List<Abono> abonos = List.of(primero, segundo);

        Situacion trasElSegundo = CalculadoraMora.situacion(DOSCIENTOS, VENCE, abonos, LocalDate.of(2026, 10, 20));
        igual("50.00", trasElSegundo.saldoCuota());
        assertEquals(LocalDate.of(2026, 10, 31), trasElSegundo.pausaHasta());
        igual("0.00", CalculadoraMora.situacion(DOSCIENTOS, VENCE, abonos, LocalDate.of(2026, 10, 31)).moraPendiente());

        // Del 1 al 3 de noviembre se reactiva sobre el saldo de 50 y capitaliza: 0,50 + 0,51 + 0,51.
        igual("1.52", CalculadoraMora.situacion(DOSCIENTOS, VENCE, abonos, LocalDate.of(2026, 11, 3)).moraPendiente());
    }

    @Test
    void unAbonoEnElMesSiguienteAbreOtraPausaHastaElFinDeEseMes() {
        // Octubre: el abono del 7 deja saldo 110,20 y pausa hasta el 31.
        Abono octubre = new Abono(LocalDate.of(2026, 10, 7), d("10.20"), d("89.80"));
        // Del 1 al 9 de noviembre devenga 10,32 (compuesta). El 10 paga esa mora y S/ 60,20 de cuota → saldo 50.
        Abono noviembre = new Abono(LocalDate.of(2026, 11, 10), d("10.32"), d("60.20"));
        List<Abono> abonos = List.of(octubre, noviembre);

        Situacion antesDelSegundo = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(octubre), LocalDate.of(2026, 11, 9));
        igual("10.32", antesDelSegundo.moraPendiente());

        Situacion trasElSegundo = CalculadoraMora.situacion(DOSCIENTOS, VENCE, abonos, LocalDate.of(2026, 11, 10));
        igual("50.00", trasElSegundo.saldoCuota());
        assertEquals(LocalDate.of(2026, 11, 30), trasElSegundo.pausaHasta());
        igual("0.00", CalculadoraMora.situacion(DOSCIENTOS, VENCE, abonos, LocalDate.of(2026, 11, 30)).moraPendiente());

        // Del 1 al 2 de diciembre se reactiva sobre 50: 0,50 + 0,51.
        igual("1.01", CalculadoraMora.situacion(DOSCIENTOS, VENCE, abonos, LocalDate.of(2026, 12, 2)).moraPendiente());
    }

    @Test
    void laPausaDeDiciembreTerminaElTreintaYUnoYEneroVuelveACobrar() {
        LocalDate venceDiciembre = LocalDate.of(2026, 12, 1);
        // Del 2 al 5 de diciembre: 2,00 + 2,02 + 2,04 + 2,06 = 8,12. El 6 paga esa mora y S/ 91,88 de cuota → saldo 108,12.
        Abono abono = new Abono(LocalDate.of(2026, 12, 6), d("8.12"), d("91.88"));

        Situacion trasElAbono = CalculadoraMora.situacion(DOSCIENTOS, venceDiciembre, List.of(abono), LocalDate.of(2026, 12, 6));
        igual("108.12", trasElAbono.saldoCuota());
        assertEquals(LocalDate.of(2026, 12, 31), trasElAbono.pausaHasta());
        igual("0.00", CalculadoraMora.situacion(DOSCIENTOS, venceDiciembre, List.of(abono), LocalDate.of(2026, 12, 31)).moraPendiente());

        // 1 y 2 de enero de 2027: 1,08 + 1,09.
        Situacion enero = CalculadoraMora.situacion(DOSCIENTOS, venceDiciembre, List.of(abono), LocalDate.of(2027, 1, 2));
        igual("2.17", enero.moraPendiente());
        assertNull(enero.pausaHasta());
    }

    @Test
    void laPausaDeFebreroTerminaElVeintiochoEnUnAnioNoBisiesto() {
        LocalDate venceFebrero = LocalDate.of(2027, 2, 1);
        // Del 2 al 9 de febrero: 16,56 (compuesta). El 10 paga esa mora y S/ 83,44 de cuota → saldo 116,56.
        Abono abono = new Abono(LocalDate.of(2027, 2, 10), d("16.56"), d("83.44"));

        Situacion trasElAbono = CalculadoraMora.situacion(DOSCIENTOS, venceFebrero, List.of(abono), LocalDate.of(2027, 2, 10));
        igual("116.56", trasElAbono.saldoCuota());
        assertEquals(LocalDate.of(2027, 2, 28), trasElAbono.pausaHasta());
        igual("0.00", CalculadoraMora.situacion(DOSCIENTOS, venceFebrero, List.of(abono), LocalDate.of(2027, 2, 28)).moraPendiente());

        // 1 de marzo: 1 % de 116,56.
        igual("1.17", CalculadoraMora.situacion(DOSCIENTOS, venceFebrero, List.of(abono), LocalDate.of(2027, 3, 1)).moraPendiente());
    }

    @Test
    void elRedondeoEsHalfUpPorDia() {
        // 1 % de 150,50 = 1,505 → 1,51; al día siguiente 1 % de 152,01 = 1,5201 → 1,52.
        igual("3.03", CalculadoraMora.situacion(new BigDecimal("150.50"), VENCE, List.of(), VENCE.plusDays(2)).moraPendiente());
        // 1 % de 333,33 = 3,3333 → 3,33; al día siguiente 1 % de 336,66 = 3,3666 → 3,37.
        igual("6.70", CalculadoraMora.situacion(new BigDecimal("333.33"), VENCE, List.of(), VENCE.plusDays(2)).moraPendiente());
    }

    @Test
    void elResultadoEsReproducibleYNoDependeDeCuantasVecesSeConsulta() {
        Situacion a = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(), VENCE.plusDays(17));
        Situacion b = CalculadoraMora.situacion(DOSCIENTOS, VENCE, List.of(), VENCE.plusDays(17));
        assertEquals(a, b);
        assertFalse(CalculadoraMora.libro(DOSCIENTOS, VENCE, List.of(), VENCE.plusDays(17)).isEmpty());
    }
}
