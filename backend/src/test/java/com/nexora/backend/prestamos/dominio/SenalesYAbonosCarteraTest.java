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
