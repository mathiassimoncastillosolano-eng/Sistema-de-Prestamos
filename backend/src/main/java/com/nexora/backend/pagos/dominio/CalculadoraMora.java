package com.nexora.backend.pagos.dominio;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Mora de UNA cuota. Lógica pura, determinista y sin base de datos: el resultado depende solo de la cuota (vencimiento e
 * importe), de los abonos confirmados (con su fecha EFECTIVA) y del día de corte. Reproducible siempre; no hay "acumulado
 * que se va sumando" al consultar pantallas.
 *
 * <h3>Política (confirmada para las pruebas; ámbito académico y simulado, NO validada para cobros reales)</h3>
 * <ul>
 *   <li>Mora COMPUESTA del 1 % diario sobre el importe PENDIENTE de la cuota (capital + interés contractual) MÁS la mora
 *       ya generada y aún no pagada. Ejemplo: cuota de S/ 200 → día 1: 2,00; día 2: 1 % de 202,00 = 2,02; día 3: 2,04…
 *       La mora que un abono ya pagó deja de generar mora.</li>
 *   <li>Empieza DESPUÉS del vencimiento: el primer día con cargo es vencimiento + 1.</li>
 *   <li>El cargo de un día se devenga al CIERRE de ese día sobre el saldo con el que cierra (ya descontados los abonos
 *       de ese mismo día). Por eso el día del pago no genera un cargo nuevo sobre el importe abonado, y una cuota pagada
 *       completa el día en que vence (o antes) no genera mora alguna.</li>
 *   <li><b>Política SIN_PAUSA_V2 (desactivada; solo rige si se activa en politicas_mora):</b> un abono parcial NO pausa el devengo. Reduce la base de la cuota
 *       desde su fecha efectiva (criterio de cierre de día) y el saldo vencido restante (más la mora pendiente) sigue
 *       devengando el 1 % diario.</li>
 *   <li>Política PAUSA_MENSUAL_V1 (la vigente):
 *       un abono prioriza la mora acumulada y luego reduce la cuota. Si REDUCE la cuota (aCuota &gt; 0), pausa los nuevos
 *       cargos de esa cuota desde la fecha efectiva hasta el último día de ese mes calendario (inclusive). La pausa no
 *       borra la mora ya devengada. El primer día del mes siguiente se reactiva sobre el saldo pendiente más la mora
 *       pendiente.</li>
 *   <li>Un abono que solo cubre mora NO reduce la cuota y por tanto NO pausa.</li>
 *   <li>La pausa afecta solo a la cuota cuyo saldo se redujo.</li>
 *   <li>Si la cuota queda en cero deja de generar mora.</li>
 *   <li>Cargo diario = 1 % de (saldo + mora pendiente), redondeado a 2 decimales HALF_UP (ver {@link Dinero}); ese cargo
 *       redondeado entra en la base del día siguiente.</li>
 * </ul>
 *
 * <p>{@code corte} es el ÚLTIMO día cerrado que se incluye (inclusive). La mora "al día de hoy" se calcula con
 * corte = hoy − 1, porque el cargo de hoy aún no se devengó; un pago con fecha efectiva D cubre la mora con corte = D − 1.
 */
public final class CalculadoraMora {

    /** 1 % diario. */
    public static final BigDecimal TASA_DIARIA = new BigDecimal("0.01");

    private CalculadoraMora() {
    }

    /**
     * Un abono confirmado sobre la cuota. {@code aMora + aCuota} es lo que se aplicó a ESTA cuota.
     *
     * <p>{@code pausaMensual} identifica la política con la que se registró: {@code true} = política vigente
     * PAUSA_MENSUAL_V1 (un abono que reduce la cuota pausa el devengo hasta fin de mes); {@code false} = política desactivada
     * SIN_PAUSA_V2 (el abono reduce la base desde su fecha efectiva y el saldo restante sigue devengando). Los abonos
     * históricos conservan su política: no se recalcula retroactivamente.
     */
    public record Abono(LocalDate fechaEfectiva, BigDecimal aMora, BigDecimal aCuota, boolean pausaMensual) {
        /** Constructor histórico (política V1 con pausa mensual). */
        public Abono(LocalDate fechaEfectiva, BigDecimal aMora, BigDecimal aCuota) {
            this(fechaEfectiva, aMora, aCuota, true);
        }
    }

    /**
     * Un día del libro de mora (para explicarla y para pruebas). {@code saldoCuota} y {@code moraPendiente} son los del
     * cierre del día, antes de su cargo; el cargo es el 1 % de su suma ({@link #base()}).
     */
    public record Devengo(LocalDate fecha, BigDecimal saldoCuota, BigDecimal moraPendiente, BigDecimal cargo, boolean pausado) {

        /** Sobre qué se cobra el 1 % ese día: saldo de la cuota + mora aún no pagada. */
        public BigDecimal base() {
            return saldoCuota.add(moraPendiente);
        }
    }

    /** Situación de una cuota al corte. */
    public record Situacion(
            BigDecimal importeCuota,
            BigDecimal pagadoCuota,
            BigDecimal saldoCuota,
            BigDecimal moraDevengada,
            BigDecimal moraPagada,
            BigDecimal moraPendiente,
            /** Último día (inclusive) de la pausa que sigue vigente tras el corte, o null. */
            LocalDate pausaHasta) {

        public BigDecimal totalPendiente() {
            return saldoCuota.add(moraPendiente);
        }

        public boolean saldada() {
            return saldoCuota.signum() == 0 && moraPendiente.signum() == 0;
        }
    }

    public static LocalDate finDeMes(LocalDate fecha) {
        return YearMonth.from(fecha).atEndOfMonth();
    }

    /** ¿El abono redujo el saldo de la cuota? Solo entonces pausa. */
    static boolean reduceCuota(Abono a) {
        return a.pausaMensual() && a.aCuota().signum() > 0;
    }

    /**
     * Libro diario de mora desde vencimiento + 1 hasta el corte inclusive. Vacío si el corte no pasa del vencimiento.
     * Mora COMPUESTA: cada día cobra el 1 % del saldo de la cuota MÁS la mora generada y aún no pagada (los abonos de ese
     * mismo día ya descontados). El cargo se redondea a céntimos y entra así en la base del día siguiente.
     */
    public static List<Devengo> libro(BigDecimal importeCuota, LocalDate vencimiento, List<Abono> abonos, LocalDate corte) {
        List<Abono> ordenados = new ArrayList<>(abonos);
        ordenados.sort(Comparator.comparing(Abono::fechaEfectiva));
        List<Devengo> dias = new ArrayList<>();
        BigDecimal devengada = Dinero.CERO;
        for (LocalDate dia = vencimiento.plusDays(1); !dia.isAfter(corte); dia = dia.plusDays(1)) {
            BigDecimal saldo = importeCuota;
            BigDecimal moraPagada = Dinero.CERO;
            boolean pausado = false;
            for (Abono a : ordenados) {
                if (a.fechaEfectiva().isAfter(dia)) {
                    break;
                }
                saldo = saldo.subtract(a.aCuota());
                moraPagada = moraPagada.add(a.aMora());
                if (reduceCuota(a) && !dia.isAfter(finDeMes(a.fechaEfectiva()))) {
                    pausado = true;
                }
            }
            BigDecimal saldoCuota = saldo.max(BigDecimal.ZERO).setScale(2);
            BigDecimal moraPendiente = Dinero.max(devengada.subtract(moraPagada), Dinero.CERO).setScale(2);
            BigDecimal cargo = (saldoCuota.signum() > 0 && !pausado)
                    ? Dinero.redondear(saldoCuota.add(moraPendiente).multiply(TASA_DIARIA)) : Dinero.CERO;
            devengada = devengada.add(cargo);
            dias.add(new Devengo(dia, saldoCuota, moraPendiente, cargo, pausado));
        }
        return dias;
    }

    public static Situacion situacion(BigDecimal importeCuota, LocalDate vencimiento, List<Abono> abonos, LocalDate corte) {
        BigDecimal pagadoCuota = Dinero.CERO;
        BigDecimal moraPagada = Dinero.CERO;
        for (Abono a : abonos) {
            pagadoCuota = pagadoCuota.add(a.aCuota());
            moraPagada = moraPagada.add(a.aMora());
        }
        BigDecimal devengada = Dinero.CERO;
        for (Devengo d : libro(importeCuota, vencimiento, abonos, corte)) {
            devengada = devengada.add(d.cargo());
        }
        BigDecimal saldo = importeCuota.subtract(pagadoCuota);
        BigDecimal pendiente = Dinero.max(devengada.subtract(moraPagada), Dinero.CERO);

        LocalDate pausa = null;
        if (saldo.signum() > 0) {
            for (Abono a : abonos) {
                if (reduceCuota(a)) {
                    LocalDate fin = finDeMes(a.fechaEfectiva());
                    if (pausa == null || fin.isAfter(pausa)) {
                        pausa = fin;
                    }
                }
            }
            if (pausa != null && pausa.isBefore(corte.plusDays(1))) {
                pausa = null; // ya terminó antes del próximo día de devengo
            }
        }
        return new Situacion(importeCuota.setScale(2), pagadoCuota.setScale(2), saldo.setScale(2),
                devengada.setScale(2), moraPagada.setScale(2), pendiente.setScale(2), pausa);
    }
}
