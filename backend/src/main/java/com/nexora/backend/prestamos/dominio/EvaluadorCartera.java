package com.nexora.backend.prestamos.dominio;

import java.math.BigDecimal;
import com.nexora.backend.pagos.dominio.CalculadoraMora;
import com.nexora.backend.pagos.dominio.CalculadoraMora.Abono;
import com.nexora.backend.pagos.dominio.CalculadoraMora.Situacion;
import com.nexora.backend.pagos.dominio.Dinero;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * ÚNICA fuente de los estados de cuota y de préstamo, de los saldos pendientes y de las señales de color.
 * Lógica pura (sin Spring ni BD): el listado, el detalle y el resumen por cliente la usan, así que no pueden discrepar.
 *
 * <p>Esquema real: {@code cuotas.estado} ∈ {PENDIENTE, PAGADA, VENCIDA} y {@code prestamos.estado} ∈ {Vigente, En mora, Cancelado}.
 * Los pagos viven en {@code pago_aplicaciones}; de ellos (y del cronograma) se deriva TODO lo demás:
 *
 * <ul>
 *   <li>Cuota PAGADA: figura así en la BD, o sus abonos cubren por completo cuota y mora.</li>
 *   <li>Cuota VENCIDA: no pagada y con vencimiento anterior a la fecha de negocio (America/Lima). Un abono parcial NO la
 *       vuelve pagada: sigue vencida mientras deba dinero.</li>
 *   <li>Cuota PENDIENTE: no pagada y con vencimiento hoy o futuro.</li>
 *   <li>Préstamo Cancelado: figura así en la BD o todas sus cuotas están PAGADA.</li>
 *   <li>Préstamo En mora: no cancelado y con al menos una cuota VENCIDA. En otro caso, Vigente.</li>
 *   <li>Mora: ver {@link CalculadoraMora}. Se devenga al cierre de cada día, por eso aquí se calcula al cierre de AYER.</li>
 * </ul>
 * El estado se DERIVA al leer; consultar una pantalla no escribe nada en la base.
 *
 * <h3>Señales de color (semana de lunes a domingo con la fecha de America/Lima)</h3>
 * Cuota: NEGRO pagada por completo · ROJO vencida con saldo · AMARILLO vence hoy · VERDE vence en la semana actual
 * (sin ser vencida ni vencer hoy) · NEUTRO los demás.
 * Préstamo, por prioridad: NEGRO totalmente pagado · ROJO alguna cuota vencida con saldo · AMARILLO sin atrasos y con
 * una cuota que vence hoy · VERDE sin anteriores y con vencimiento esta semana · NEGRO si no queda nada de lo anterior
 * y ya pagó la cuota de este mes (el amarillo o verde pasa a negro al pagarse) · NEUTRO el resto.
 */
public final class EvaluadorCartera {

    public static final String CUOTA_PENDIENTE = "PENDIENTE";
    public static final String CUOTA_PAGADA = "PAGADA";
    public static final String CUOTA_VENCIDA = "VENCIDA";

    public static final String PRESTAMO_VIGENTE = "Vigente";
    public static final String PRESTAMO_EN_MORA = "En mora";
    public static final String PRESTAMO_CANCELADO = "Cancelado";

    public static final String SENAL_NEGRO = "NEGRO";
    public static final String SENAL_ROJO = "ROJO";
    public static final String SENAL_AMARILLO = "AMARILLO";
    public static final String SENAL_VERDE = "VERDE";
    public static final String SENAL_NEUTRO = "NEUTRO";

    private static final BigDecimal CERO = new BigDecimal("0.00");

    private EvaluadorCartera() {
    }

    /** Cuota tal como está guardada. */
    public record CuotaGuardada(
            int numero,
            LocalDate fechaVencimiento,
            BigDecimal capital,
            BigDecimal interes,
            BigDecimal importeCuota,
            BigDecimal saldo,
            String estadoGuardado) { }

    /** Cuota con su estado efectivo, lo que queda por pagar de ella y su mora. */
    public record CuotaEvaluada(
            int numero,
            LocalDate fechaVencimiento,
            BigDecimal capital,
            BigDecimal interes,
            BigDecimal importeCuota,
            BigDecimal saldo,
            String estado,
            /** Parte contractual (capital + interés) que aún se debe. */
            BigDecimal importePendiente,
            long diasAtraso,
            BigDecimal pagadoCuota,
            BigDecimal moraDevengada,
            BigDecimal moraPagada,
            BigDecimal moraPendiente,
            /** Capital que aún se debe de esta cuota (un abono cubre primero el interés, luego el capital). */
            BigDecimal capitalPendiente,
            /** Último día sin nuevos cargos de mora si el abono redujo la cuota, o null. */
            LocalDate pausaMoraHasta,
            String senal) {

        public BigDecimal totalPendiente() {
            return importePendiente.add(moraPendiente);
        }
    }

    public record Evaluacion(
            String estado,
            BigDecimal totalContractual,
            BigDecimal capitalPendiente,
            BigDecimal totalPendiente,
            LocalDate proximoVencimiento,
            int cuotasVencidas,
            List<CuotaEvaluada> cuotas,
            BigDecimal moraPendiente,
            String senal) {

        /** Evaluación sin mora (la mayoría de las pruebas y de los cálculos de límite). */
        public Evaluacion(String estado, BigDecimal totalContractual, BigDecimal capitalPendiente, BigDecimal totalPendiente,
                          LocalDate proximoVencimiento, int cuotasVencidas, List<CuotaEvaluada> cuotas) {
            this(estado, totalContractual, capitalPendiente, totalPendiente, proximoVencimiento, cuotasVencidas, cuotas,
                    CERO, SENAL_NEUTRO);
        }

        /** Deuda total hoy: cuotas + mora ya devengada. */
        public BigDecimal deudaTotal() {
            return totalPendiente.add(moraPendiente);
        }
    }

    public static String estadoCuota(String estadoGuardado, LocalDate vencimiento, LocalDate hoy) {
        if (CUOTA_PAGADA.equals(estadoGuardado)) {
            return CUOTA_PAGADA;
        }
        return vencimiento.isBefore(hoy) ? CUOTA_VENCIDA : CUOTA_PENDIENTE;
    }

    /** Domingo de la semana (lunes a domingo) que contiene {@code hoy}. */
    public static LocalDate domingoDeLaSemana(LocalDate hoy) {
        return hoy.with(TemporalAdjusters.nextOrSame(DayOfWeek.SUNDAY));
    }

    /** Señal de una cuota NO pagada por completo según su vencimiento. */
    public static String senalDeCuotaAbierta(LocalDate vencimiento, LocalDate hoy) {
        if (vencimiento.isBefore(hoy)) {
            return SENAL_ROJO;
        }
        if (vencimiento.isEqual(hoy)) {
            return SENAL_AMARILLO;
        }
        return vencimiento.isAfter(domingoDeLaSemana(hoy)) ? SENAL_NEUTRO : SENAL_VERDE;
    }

    public static Evaluacion evaluar(String estadoPrestamoGuardado, List<CuotaGuardada> guardadas, LocalDate hoy) {
        return evaluar(estadoPrestamoGuardado, guardadas, Map.of(), hoy);
    }

    /**
     * @param abonos abonos confirmados por número de cuota (puede estar vacío o no tener la cuota)
     */
    public static Evaluacion evaluar(String estadoPrestamoGuardado, List<CuotaGuardada> guardadas,
                                     Map<Integer, List<Abono>> abonos, LocalDate hoy) {
        List<CuotaEvaluada> cuotas = new ArrayList<>(guardadas.size());
        BigDecimal total = CERO;
        BigDecimal capitalAbierto = CERO;
        BigDecimal importeAbierto = CERO;
        BigDecimal moraTotal = CERO;
        LocalDate proximo = null;
        int vencidas = 0;
        int pagadas = 0;
        boolean venceHoy = false;
        boolean venceEstaSemana = false;
        boolean pagoLaDelMes = false;

        for (CuotaGuardada g : guardadas) {
            List<Abono> suyos = abonos.getOrDefault(g.numero(), List.of());
            Situacion s = CalculadoraMora.situacion(g.importeCuota(), g.fechaVencimiento(), suyos, hoy.minusDays(1));
            boolean pagada = CUOTA_PAGADA.equals(g.estadoGuardado()) || (!suyos.isEmpty() && s.saldada());
            String estado = pagada ? CUOTA_PAGADA : estadoCuota(g.estadoGuardado(), g.fechaVencimiento(), hoy);
            boolean vencida = CUOTA_VENCIDA.equals(estado);
            long atraso = vencida ? ChronoUnit.DAYS.between(g.fechaVencimiento(), hoy) : 0L;

            BigDecimal importePendiente = pagada ? CERO : s.saldoCuota();
            BigDecimal moraPend = pagada ? CERO : s.moraPendiente();
            BigDecimal capitalPend = pagada ? CERO
                    : g.capital().subtract(Dinero.max(CERO, s.pagadoCuota().subtract(g.interes())));
            String senal = pagada ? SENAL_NEGRO : senalDeCuotaAbierta(g.fechaVencimiento(), hoy);
            cuotas.add(new CuotaEvaluada(g.numero(), g.fechaVencimiento(), g.capital(), g.interes(),
                    g.importeCuota(), g.saldo(), estado, importePendiente, atraso, s.pagadoCuota(), s.moraDevengada(),
                    s.moraPagada(), moraPend, capitalPend, pagada ? null : s.pausaHasta(), senal));

            total = total.add(g.importeCuota());
            if (pagada) {
                pagadas++;
                if (YearMonth.from(g.fechaVencimiento()).equals(YearMonth.from(hoy))) {
                    pagoLaDelMes = true;
                }
            } else {
                capitalAbierto = capitalAbierto.add(capitalPend);
                importeAbierto = importeAbierto.add(importePendiente);
                moraTotal = moraTotal.add(moraPend);
                if (proximo == null) {
                    proximo = g.fechaVencimiento();
                }
                if (vencida) {
                    vencidas++;
                } else if (SENAL_AMARILLO.equals(senal)) {
                    venceHoy = true;
                } else if (SENAL_VERDE.equals(senal)) {
                    venceEstaSemana = true;
                }
            }
        }

        boolean cancelado = PRESTAMO_CANCELADO.equals(estadoPrestamoGuardado)
                || (!guardadas.isEmpty() && pagadas == guardadas.size());
        if (cancelado) {
            return new Evaluacion(PRESTAMO_CANCELADO, total, CERO, CERO, null, 0, List.copyOf(cuotas), CERO, SENAL_NEGRO);
        }
        String estado = vencidas > 0 ? PRESTAMO_EN_MORA : PRESTAMO_VIGENTE;
        String senal;
        if (vencidas > 0) {
            senal = SENAL_ROJO;
        } else if (venceHoy) {
            senal = SENAL_AMARILLO;
        } else if (venceEstaSemana) {
            senal = SENAL_VERDE;
        } else if (pagoLaDelMes) {
            senal = SENAL_NEGRO;
        } else {
            senal = SENAL_NEUTRO;
        }
        return new Evaluacion(estado, total, capitalAbierto, importeAbierto, proximo, vencidas, List.copyOf(cuotas), moraTotal, senal);
    }
}
