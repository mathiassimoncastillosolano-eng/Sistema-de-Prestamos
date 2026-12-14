package com.nexora.backend.prestamos.dominio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.nexora.backend.pagos.dominio.CalculadoraMora.Abono;
import com.nexora.backend.prestamos.dominio.EvaluadorCartera.CuotaGuardada;
import com.nexora.backend.prestamos.dominio.EvaluadorCartera.Evaluacion;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Señales de color (semana de lunes a domingo), abonos parciales y préstamos pasados, actuales y futuros. */
class SenalesYAbonosCarteraTest {

    /** Miércoles; su semana va del lunes 7 al domingo 13 de diciembre de 2026. */
    private static final LocalDate HOY = LocalDate.of(2026, 12, 9);

    private static BigDecimal d(String v) {
        return new BigDecimal(v);
    }

    private static CuotaGuardada cuota(int n, LocalDate vence, String estado) {
        return new CuotaGuardada(n, vence, d("90.00"), d("10.00"), d("100.00"), d("500.00"), estado);
    }

    private static List<CuotaGuardada> cronograma(LocalDate fecha, int plazo) {
        Cronograma c = CalculadoraCronograma.calcular(new BigDecimal("6000.00"), plazo, ReglasPrestamo.TEA, fecha);
        List<CuotaGuardada> r = new ArrayList<>();
        for (Cronograma.Cuota q : c.cuotas()) {
            r.add(new CuotaGuardada(q.numero(), q.fechaVencimiento(), q.capital(), q.interes(), q.importeCuota(), q.saldo(), "PENDIENTE"));
        }
        return r;
    }

    @Test
    void senalDeCuota() {
        assertEquals("ROJO", EvaluadorCartera.senalDeCuotaAbierta(HOY.minusDays(1), HOY));
        assertEquals("AMARILLO", EvaluadorCartera.senalDeCuotaAbierta(HOY, HOY));
        assertEquals("VERDE", EvaluadorCartera.senalDeCuotaAbierta(HOY.plusDays(1), HOY));
        assertEquals("VERDE", EvaluadorCartera.senalDeCuotaAbierta(LocalDate.of(2026, 12, 13), HOY));   // domingo: aún esta semana
        assertEquals("NEUTRO", EvaluadorCartera.senalDeCuotaAbierta(LocalDate.of(2026, 12, 14), HOY));  // lunes siguiente
    }

    @Test
    void laSemanaVaDeLunesADomingoTambienCuandoHoyEsDomingoOLunes() {
        LocalDate domingo = LocalDate.of(2026, 12, 13);
        assertEquals("AMARILLO", EvaluadorCartera.senalDeCuotaAbierta(domingo, domingo));
        assertEquals("NEUTRO", EvaluadorCartera.senalDeCuotaAbierta(domingo.plusDays(1), domingo));
        LocalDate lunes = LocalDate.of(2026, 12, 7);
        assertEquals(LocalDate.of(2026, 12, 13), EvaluadorCartera.domingoDeLaSemana(lunes));
        assertEquals("VERDE", EvaluadorCartera.senalDeCuotaAbierta(LocalDate.of(2026, 12, 13), lunes));
    }

    @Test
    void laSemanaQueCruzaDeAnioSigueSiendoUnaSolaSemana() {
        // Miércoles 30 de diciembre de 2026: su semana va del lunes 28 de diciembre al domingo 3 de enero de 2027.
        LocalDate miercoles30 = LocalDate.of(2026, 12, 30);
        assertEquals(LocalDate.of(2027, 1, 3), EvaluadorCartera.domingoDeLaSemana(miercoles30));
        assertEquals("ROJO", EvaluadorCartera.senalDeCuotaAbierta(LocalDate.of(2026, 12, 29), miercoles30));
        assertEquals("AMARILLO", EvaluadorCartera.senalDeCuotaAbierta(miercoles30, miercoles30));
        assertEquals("VERDE", EvaluadorCartera.senalDeCuotaAbierta(LocalDate.of(2027, 1, 2), miercoles30));   // viernes de enero
        assertEquals("VERDE", EvaluadorCartera.senalDeCuotaAbierta(LocalDate.of(2027, 1, 3), miercoles30));   // domingo de enero
        assertEquals("NEUTRO", EvaluadorCartera.senalDeCuotaAbierta(LocalDate.of(2027, 1, 4), miercoles30));  // lunes siguiente

        // Desde el lunes 28 y desde el domingo 3 la semana es la misma.
        assertEquals(LocalDate.of(2027, 1, 3), EvaluadorCartera.domingoDeLaSemana(LocalDate.of(2026, 12, 28)));
        LocalDate domingo3 = LocalDate.of(2027, 1, 3);
        assertEquals("AMARILLO", EvaluadorCartera.senalDeCuotaAbierta(domingo3, domingo3));
        assertEquals("ROJO", EvaluadorCartera.senalDeCuotaAbierta(LocalDate.of(2026, 12, 31), domingo3));
        assertEquals("NEUTRO", EvaluadorCartera.senalDeCuotaAbierta(LocalDate.of(2027, 1, 4), domingo3));
    }

    @Test
    void laSemanaQueCruzaDeMesSigueSiendoUnaSolaSemana() {
        // Miércoles 30 de setiembre de 2026: su semana va del lunes 28 de setiembre al domingo 4 de octubre.
        LocalDate miercoles30 = LocalDate.of(2026, 9, 30);
        assertEquals(LocalDate.of(2026, 10, 4), EvaluadorCartera.domingoDeLaSemana(miercoles30));
        assertEquals("VERDE", EvaluadorCartera.senalDeCuotaAbierta(LocalDate.of(2026, 10, 1), miercoles30));
        assertEquals("VERDE", EvaluadorCartera.senalDeCuotaAbierta(LocalDate.of(2026, 10, 4), miercoles30));
        assertEquals("NEUTRO", EvaluadorCartera.senalDeCuotaAbierta(LocalDate.of(2026, 10, 5), miercoles30));
    }

    @Test
    void elPrestamoConCuotaDeEneroEnLaSemanaEsVerdeYPasaANegroAlPagarla() {
        // Cuota de diciembre ya pagada y la de enero vence el viernes 2, dentro de la semana del miércoles 30.
        LocalDate miercoles30 = LocalDate.of(2026, 12, 30);
        List<CuotaGuardada> q = List.of(
                cuota(1, LocalDate.of(2026, 12, 2), "PAGADA"),
                cuota(2, LocalDate.of(2027, 1, 2), "PENDIENTE"),
                cuota(3, LocalDate.of(2027, 2, 2), "PENDIENTE"));
        Evaluacion antes = EvaluadorCartera.evaluar("Vigente", q, miercoles30);
        assertEquals("VERDE", antes.senal());
        assertEquals("VERDE", antes.cuotas().get(1).senal());

        // Paga por adelantado la cuota de enero el mismo 30 de diciembre.
        Map<Integer, List<Abono>> adelantado = Map.of(2, List.of(new Abono(miercoles30, d("0.00"), d("100.00"))));
        Evaluacion despues = EvaluadorCartera.evaluar("Vigente", q, adelantado, miercoles30);
        assertEquals("NEGRO", despues.senal());
        assertEquals("NEGRO", despues.cuotas().get(1).senal());
        assertEquals("Vigente", despues.estado()); // aún le queda la cuota de febrero
    }

    @Test
    void unaCuotaVencidaDeDiciembreSigueRojaEnEneroAunqueOtraVenzaEsaSemana() {
        // Viernes 1 de enero de 2027: la cuota del 31 de diciembre quedó sin pagar y otra vence el domingo 3.
        LocalDate viernes1 = LocalDate.of(2027, 1, 1);
        List<CuotaGuardada> q = List.of(
                cuota(1, LocalDate.of(2026, 12, 31), "PENDIENTE"),
                cuota(2, LocalDate.of(2027, 1, 3), "PENDIENTE"));
        Evaluacion e = EvaluadorCartera.evaluar("Vigente", q, viernes1);
        assertEquals("ROJO", e.senal());
        assertEquals("En mora", e.estado());
        assertEquals("ROJO", e.cuotas().get(0).senal());
        assertEquals("VERDE", e.cuotas().get(1).senal());
    }

    @Test
    void cuotaPagadaEsNegraYUnAbonoParcialNoLaVuelveNegra() {
        List<CuotaGuardada> q = List.of(cuota(1, HOY.minusDays(5), "PENDIENTE"), cuota(2, HOY.plusDays(25), "PENDIENTE"));
        Map<Integer, List<Abono>> parcial = Map.of(1, List.of(new Abono(HOY.minusDays(2), d("0.00"), d("40.00"))));
        Evaluacion e = EvaluadorCartera.evaluar("Vigente", q, parcial, HOY);
        assertEquals("ROJO", e.cuotas().get(0).senal());
        assertEquals("VENCIDA", e.cuotas().get(0).estado());
        assertEquals(0, d("60.00").compareTo(e.cuotas().get(0).importePendiente()));

        Map<Integer, List<Abono>> completo = Map.of(1, List.of(new Abono(HOY.minusDays(4), d("0.00"), d("100.00"))));
        Evaluacion pagada = EvaluadorCartera.evaluar("Vigente", q, completo, HOY);
        assertEquals("NEGRO", pagada.cuotas().get(0).senal());
        assertEquals("PAGADA", pagada.cuotas().get(0).estado());
    }

    @Test
    void elPrestamoQueEraAmarilloOVerdePasaANegroAlPagarLaCuotaDelMes() {
        List<CuotaGuardada> venceHoy = List.of(cuota(1, HOY, "PENDIENTE"), cuota(2, HOY.plusDays(30), "PENDIENTE"));
        assertEquals("AMARILLO", EvaluadorCartera.evaluar("Vigente", venceHoy, HOY).senal());
        Map<Integer, List<Abono>> pagoHoy = Map.of(1, List.of(new Abono(HOY, d("0.00"), d("100.00"), false)));
        Evaluacion pagado = EvaluadorCartera.evaluar("Vigente", venceHoy, pagoHoy, HOY);
        assertEquals("NEGRO", pagado.senal());
        assertEquals("Vigente", pagado.estado()); // sigue vigente: solo pagó la cuota del mes

        List<CuotaGuardada> semana = List.of(cuota(1, HOY.plusDays(2), "PENDIENTE"), cuota(2, HOY.plusDays(32), "PENDIENTE"));
        assertEquals("VERDE", EvaluadorCartera.evaluar("Vigente", semana, HOY).senal());
        Map<Integer, List<Abono>> adelantado = Map.of(1, List.of(new Abono(HOY, d("0.00"), d("100.00"), false)));
        assertEquals("NEGRO", EvaluadorCartera.evaluar("Vigente", semana, adelantado, HOY).senal());

        // Un abono parcial no basta: sigue amarillo.
        Map<Integer, List<Abono>> parcial = Map.of(1, List.of(new Abono(HOY, d("0.00"), d("40.00"), false)));
        assertEquals("AMARILLO", EvaluadorCartera.evaluar("Vigente", venceHoy, parcial, HOY).senal());
        // Si la cuota pagada es de otro mes, no hay nada que mostrar en negro este mes.
        List<CuotaGuardada> mesPasado = List.of(cuota(1, HOY.minusDays(20), "PAGADA"), cuota(2, HOY.plusDays(25), "PENDIENTE"));
        assertEquals("NEUTRO", EvaluadorCartera.evaluar("Vigente", mesPasado, HOY).senal());
    }

    @Test
    void prioridadDelPrestamo() {
        // Todo pagado → negro.
        List<CuotaGuardada> todas = List.of(cuota(1, HOY.minusDays(5), "PAGADA"), cuota(2, HOY.plusDays(1), "PAGADA"));
        assertEquals("NEGRO", EvaluadorCartera.evaluar("Vigente", todas, HOY).senal());
        // Rojo gana a amarillo y verde.
        List<CuotaGuardada> mezcla = List.of(cuota(1, HOY.minusDays(1), "PENDIENTE"), cuota(2, HOY, "PENDIENTE"), cuota(3, HOY.plusDays(2), "PENDIENTE"));
        assertEquals("ROJO", EvaluadorCartera.evaluar("Vigente", mezcla, HOY).senal());
        // Sin atrasos y con una que vence hoy → amarillo (aunque otra venza esta semana).
        List<CuotaGuardada> hoyYSemana = List.of(cuota(1, HOY, "PENDIENTE"), cuota(2, HOY.plusDays(2), "PENDIENTE"));
        assertEquals("AMARILLO", EvaluadorCartera.evaluar("Vigente", hoyYSemana, HOY).senal());
        // Solo esta semana → verde.
        assertEquals("VERDE", EvaluadorCartera.evaluar("Vigente", List.of(cuota(1, HOY.plusDays(3), "PENDIENTE")), HOY).senal());
        // Resto → neutro.
        assertEquals("NEUTRO", EvaluadorCartera.evaluar("Vigente", List.of(cuota(1, HOY.plusDays(20), "PENDIENTE")), HOY).senal());
    }

    @Test
    void prestamoRegistradoHaceCuatroMesesTieneCuotasVencidasYMora() {
        LocalDate fecha = HOY.minusMonths(4);
        Evaluacion e = EvaluadorCartera.evaluar("Vigente", cronograma(fecha, 12), HOY);
        // Cuota k vence fecha + 30k − 1 días: con 4 meses (≈ 122 días) vencieron las cuotas 1 a 4.
        assertEquals(4, e.cuotasVencidas());
        assertEquals("En mora", e.estado());
        assertEquals("ROJO", e.senal());
        assertTrue(e.moraPendiente().signum() > 0);
        assertEquals(LocalDate.of(2026, 8, 9).plusDays(29), e.proximoVencimiento());
        // El estado del cliente también se vuelve MOROSO.
        assertEquals("MOROSO", EstadoCliente.de(List.of(e), HOY));
    }

    @Test
    void prestamoFuturoNoGeneraMoraNiVencidas() {
        Evaluacion e = EvaluadorCartera.evaluar("Vigente", cronograma(HOY.plusDays(10), 12), HOY);
        assertEquals(0, e.cuotasVencidas());
        assertEquals("Vigente", e.estado());
        assertEquals(0, BigDecimal.ZERO.compareTo(e.moraPendiente()));
        assertEquals("NEUTRO", e.senal());
    }

    @Test
    void unAbonoParcialReduceElCapitalPendienteCubriendoPrimeroElInteres() {
        List<CuotaGuardada> q = List.of(cuota(1, HOY.plusDays(20), "PENDIENTE"));
        Map<Integer, List<Abono>> abonos = Map.of(1, List.of(new Abono(HOY, d("0.00"), d("30.00")))); // 10 interés + 20 capital
        Evaluacion e = EvaluadorCartera.evaluar("Vigente", q, abonos, HOY);
        assertEquals(0, d("70.00").compareTo(e.cuotas().get(0).importePendiente()));
        assertEquals(0, d("70.00").compareTo(e.cuotas().get(0).capitalPendiente()));
    }

    @Test
    void cuotaSaldadaSeTomaComoPagadaAunqueLaBdAunDigaPendiente() {
        List<CuotaGuardada> q = List.of(cuota(1, HOY.minusDays(3), "PENDIENTE"));
        Map<Integer, List<Abono>> abonos = Map.of(1, List.of(new Abono(HOY.minusDays(3), d("0.00"), d("100.00"))));
        Evaluacion e = EvaluadorCartera.evaluar("Vigente", q, abonos, HOY);
        assertEquals("Cancelado", e.estado());
        assertEquals(0, e.cuotasVencidas());
    }
}
