package com.nexora.backend.pagos.dominio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.nexora.backend.pagos.dominio.CalculadoraMora.Abono;
import com.nexora.backend.pagos.dominio.DesgloseMora.Tramo;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;

class DesgloseMoraTest {

    private static BigDecimal d(String v) {
        return new BigDecimal(v);
    }

    private static void igual(String esperado, BigDecimal real) {
        assertEquals(0, d(esperado).compareTo(real), "esperado " + esperado + " y fue " + real);
    }

    private static BigDecimal suma(List<Tramo> tramos) {
        return tramos.stream().map(Tramo::mora).reduce(Dinero.CERO, BigDecimal::add);
    }

    @Test
    void cuotaDeCienQueVenceElCincoYSeConsultaElDiezEsUnSoloTramoDeCuatroDias() {
        // Se paga el 10: el corte es el 9 (el día del pago no genera mora). Compuesta: 1,00 + 1,01 + 1,02 + 1,03.
        List<Tramo> tramos = DesgloseMora.tramos(d("100.00"), LocalDate.of(2026, 12, 5), List.of(), LocalDate.of(2026, 12, 9));

        assertEquals(1, tramos.size());
        Tramo t = tramos.get(0);
        assertEquals(LocalDate.of(2026, 12, 6), t.desde());
        assertEquals(LocalDate.of(2026, 12, 9), t.hasta());
        assertEquals(4, t.dias());
        igual("100.00", t.baseInicial());
        igual("1.00", t.primerCargo());
        igual("4.06", t.mora());
        assertFalse(t.pausado());
    }

    @Test
    void sinVencerNoHayTramos() {
        LocalDate vence = LocalDate.of(2026, 12, 5);
        assertTrue(DesgloseMora.tramos(d("100.00"), vence, List.of(), vence).isEmpty());
        assertTrue(DesgloseMora.tramos(d("100.00"), vence, List.of(), vence.minusDays(3)).isEmpty());
    }

    @Test
    void unAbonoQueReduceLaCuotaSeparaElAtrasoLaPausaYLaReactivacion() {
        // Ejemplo obligatorio: cuota de 200 que vence el 1-oct; el 7-oct abona 10,20 de mora y 89,80 de cuota.
        LocalDate vence = LocalDate.of(2026, 10, 1);
        List<Abono> abonos = List.of(new Abono(LocalDate.of(2026, 10, 7), d("10.20"), d("89.80")));

        List<Tramo> tramos = DesgloseMora.tramos(d("200.00"), vence, abonos, LocalDate.of(2026, 11, 3));

        assertEquals(3, tramos.size());
        Tramo atraso = tramos.get(0);
        assertEquals(LocalDate.of(2026, 10, 2), atraso.desde());
        assertEquals(5, atraso.dias());
        igual("200.00", atraso.baseInicial());
        igual("10.20", atraso.mora());

        Tramo pausa = tramos.get(1);
        assertTrue(pausa.pausado());
        assertEquals(LocalDate.of(2026, 10, 7), pausa.desde());
        assertEquals(LocalDate.of(2026, 10, 31), pausa.hasta());
        igual("110.20", pausa.baseInicial());
        igual("0.00", pausa.mora());

        Tramo reactivada = tramos.get(2);
        assertEquals(LocalDate.of(2026, 11, 1), reactivada.desde());
        assertEquals(3, reactivada.dias());
        igual("110.20", reactivada.baseInicial());
        igual("1.10", reactivada.primerCargo());
        igual("3.33", reactivada.mora()); // 1,10 + 1,11 + 1,12
    }

    @Test
    void unAbonoQueSoloPagaMoraAbreUnTramoNuevoAunqueNoPause() {
        // El 7-oct paga solo la mora (10,20): no pausa, pero la base vuelve a 200 y empieza otro tramo.
        LocalDate vence = LocalDate.of(2026, 10, 1);
        List<Abono> abonos = List.of(new Abono(LocalDate.of(2026, 10, 7), d("10.20"), d("0.00")));

        List<Tramo> tramos = DesgloseMora.tramos(d("200.00"), vence, abonos, LocalDate.of(2026, 10, 9));

        assertEquals(2, tramos.size());
        igual("10.20", tramos.get(0).mora());
        assertEquals(LocalDate.of(2026, 10, 7), tramos.get(1).desde());
        igual("200.00", tramos.get(1).baseInicial());
        igual("6.06", tramos.get(1).mora()); // 2,00 + 2,02 + 2,04
        assertFalse(tramos.get(1).pausado());
    }

    @Test
    void laSumaDeLosTramosEsLaMoraDevengadaDeLaCalculadora() {
        LocalDate vence = LocalDate.of(2026, 10, 1);
        List<Abono> abonos = List.of(
                new Abono(LocalDate.of(2026, 10, 7), d("10.20"), d("89.80")),
                new Abono(LocalDate.of(2026, 11, 10), d("10.32"), d("60.20")));
        LocalDate corte = LocalDate.of(2026, 12, 15);

        igual(CalculadoraMora.situacion(d("200.00"), vence, abonos, corte).moraDevengada().toPlainString(),
                suma(DesgloseMora.tramos(d("200.00"), vence, abonos, corte)));
    }
}
