package com.nexora.backend.pagos.dominio;

import com.nexora.backend.pagos.dominio.CalculadoraMora.Abono;
import com.nexora.backend.pagos.dominio.CalculadoraMora.Situacion;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/**
 * Reparte un importe entre las cuotas de un préstamo. Lógica pura.
 *
 * <p>Reglas: de la cuota más antigua con deuda hacia adelante (nunca se salta una cuota con deuda: coherente con el
 * trigger tg_cuotas_orden de la base). En cada cuota primero se cubre la MORA devengada al cierre del día anterior a la
 * fecha efectiva y después el importe contractual. El importe no puede exceder la deuda de las cuotas hasta
 * {@code hastaCuota}.
 */
public final class AplicadorPagos {

    private AplicadorPagos() {
    }

    /** Una cuota con sus abonos ya confirmados. */
    public record CuotaConAbonos(int numero, LocalDate vencimiento, BigDecimal importeCuota, List<Abono> abonos) { }

    /** Aplicación de un pago a una cuota (fotografía antes/después). */
    public record Aplicacion(
            int cuotaNumero,
            LocalDate vencimiento,
            BigDecimal moraPendienteAntes,
            BigDecimal saldoCuotaAntes,
            BigDecimal aMora,
            BigDecimal aCuota,
            BigDecimal moraPendienteDespues,
            BigDecimal saldoCuotaDespues,
            /** Último día sin nuevos cargos de mora (fin del mes de la fecha efectiva), o null si no corresponde. */
            LocalDate suspendidaHasta) {

        public BigDecimal total() {
            return aMora.add(aCuota);
        }

        public boolean cuotaSaldada() {
            return saldoCuotaDespues.signum() == 0 && moraPendienteDespues.signum() == 0;
        }
    }

    public record Resultado(List<Aplicacion> aplicaciones, BigDecimal totalMora, BigDecimal totalCuota,
                            BigDecimal deudaTotalAntes, BigDecimal deudaTotalDespues) {
        public BigDecimal totalAplicado() {
            return totalMora.add(totalCuota);
        }
    }

    /** Deuda (mora + cuota) de una cuota con la fecha efectiva dada. */
    public static BigDecimal deudaDeCuota(CuotaConAbonos c, LocalDate fechaEfectiva) {
        return CalculadoraMora.situacion(c.importeCuota(), c.vencimiento(), c.abonos(), fechaEfectiva.minusDays(1))
                .totalPendiente();
    }

    /** Deuda total de las cuotas hasta {@code hastaCuota} (inclusive) con la fecha efectiva dada. */
    public static BigDecimal deudaHasta(List<CuotaConAbonos> cuotas, int hastaCuota, LocalDate fechaEfectiva) {
        BigDecimal total = Dinero.CERO;
        for (CuotaConAbonos c : cuotas) {
            if (c.numero() <= hastaCuota) {
                total = total.add(deudaDeCuota(c, fechaEfectiva));
            }
        }
        return total.setScale(2);
    }

    /** Primera cuota con deuda (mora o saldo) o -1 si todo está pagado. */
    public static int primeraConDeuda(List<CuotaConAbonos> cuotas, LocalDate fechaEfectiva) {
        for (CuotaConAbonos c : cuotas) {
            if (deudaDeCuota(c, fechaEfectiva).signum() > 0) {
                return c.numero();
            }
        }
        return -1;
    }

    /**
     * @param cuotas ordenadas por número
     * @throws IllegalArgumentException con un mensaje apto para mostrar al usuario
     */
    public static Resultado aplicar(List<CuotaConAbonos> cuotas, BigDecimal importe, LocalDate fechaEfectiva, int hastaCuota) {
        return aplicar(cuotas, importe, fechaEfectiva, hastaCuota, true);
    }

    /**
     * @param pausaMensual {@code true} = política vigente V1 (marca {@code suspendidaHasta}); {@code false} = política desactivada
     *                     V2 (un abono parcial no pausa la mora: {@code suspendidaHasta} queda nulo).
     */
    public static Resultado aplicar(List<CuotaConAbonos> cuotas, BigDecimal importe, LocalDate fechaEfectiva, int hastaCuota,
                                    boolean pausaMensual) {
        if (importe == null || importe.signum() <= 0) {
            throw new IllegalArgumentException("El importe a abonar debe ser mayor que cero.");
        }
        if (!Dinero.esMonetario(importe)) {
            throw new IllegalArgumentException("El importe admite como máximo 2 decimales.");
        }
        BigDecimal restante = Dinero.normalizar(importe);
        BigDecimal deudaHasta = deudaHasta(cuotas, hastaCuota, fechaEfectiva);
        if (deudaHasta.signum() == 0) {
            throw new IllegalArgumentException("Las cuotas seleccionadas no tienen deuda.");
        }
        if (restante.compareTo(deudaHasta) > 0) {
            throw new IllegalArgumentException("El importe supera la deuda de las cuotas seleccionadas (S/ "
                    + deudaHasta.toPlainString() + ").");
        }
        BigDecimal deudaTotal = deudaHasta(cuotas, Integer.MAX_VALUE, fechaEfectiva);

        List<Aplicacion> aplicaciones = new ArrayList<>();
        BigDecimal totalMora = Dinero.CERO;
        BigDecimal totalCuota = Dinero.CERO;
        for (CuotaConAbonos c : cuotas) {
            if (restante.signum() == 0 || c.numero() > hastaCuota) {
                break;
            }
            Situacion s = CalculadoraMora.situacion(c.importeCuota(), c.vencimiento(), c.abonos(), fechaEfectiva.minusDays(1));
            if (s.totalPendiente().signum() == 0) {
                continue;
            }
            BigDecimal aMora = Dinero.min(restante, s.moraPendiente());
            restante = restante.subtract(aMora);
            BigDecimal aCuota = Dinero.min(restante, s.saldoCuota());
            restante = restante.subtract(aCuota);
            BigDecimal saldoDespues = s.saldoCuota().subtract(aCuota);
            LocalDate pausa = (pausaMensual && aCuota.signum() > 0 && saldoDespues.signum() > 0)
                    ? CalculadoraMora.finDeMes(fechaEfectiva) : null;
            aplicaciones.add(new Aplicacion(c.numero(), c.vencimiento(), s.moraPendiente(), s.saldoCuota(), aMora, aCuota,
                    s.moraPendiente().subtract(aMora), saldoDespues, pausa));
            totalMora = totalMora.add(aMora);
            totalCuota = totalCuota.add(aCuota);
        }
        return new Resultado(List.copyOf(aplicaciones), totalMora, totalCuota, deudaTotal, deudaTotal.subtract(totalMora.add(totalCuota)));
    }
}
