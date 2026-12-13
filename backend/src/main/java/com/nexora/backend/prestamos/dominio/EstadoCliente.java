package com.nexora.backend.prestamos.dominio;

import com.nexora.backend.prestamos.dominio.EvaluadorCartera.CuotaEvaluada;
import com.nexora.backend.prestamos.dominio.EvaluadorCartera.Evaluacion;
import java.time.LocalDate;
import java.util.List;

/**
 * ÚNICA regla del estado del cliente ({@code clientes.estado}). Lógica pura (sin Spring ni BD), a partir de TODOS sus
 * préstamos ya evaluados por {@link EvaluadorCartera}, así que una cuota vencida es la misma que muestran el listado y
 * el detalle de préstamos.
 *
 * <ul>
 *   <li>ACTIVO: ninguna cuota vencida sin pagar (con o sin préstamos).</li>
 *   <li>MOROSO: al menos una cuota VENCIDA en un préstamo no cancelado.</li>
 *   <li>EXTRAJUDICIAL: desde el vencimiento de su primera cuota impaga ha pasado un año o más.</li>
 * </ul>
 * EXTRAJUDICIAL es PARA SIEMPRE: aunque después pague, el cliente nunca vuelve a MOROSO ni a ACTIVO (su caso ya no lo
 * gestiona el asesor). Las cuotas no tienen memoria, así que la fecha en que pasó se guarda en
 * {@code clientes.extrajudicial_desde} y se recibe en {@link #evaluar}.
 */
public final class EstadoCliente {

    public static final String ACTIVO = "ACTIVO";
    public static final String MOROSO = "MOROSO";
    public static final String EXTRAJUDICIAL = "EXTRAJUDICIAL";

    /** Plazo desde la primera cuota impaga vencida para pasar a EXTRAJUDICIAL. */
    public static final int ANIOS_EXTRAJUDICIAL = 1;

    private EstadoCliente() {
    }

    /** Estado del cliente y, si es extrajudicial, desde cuándo. */
    public record Situacion(String estado, LocalDate extrajudicialDesde) { }

    /**
     * Estado según sus préstamos, recordando si ya fue extrajudicial.
     *
     * @param extrajudicialDesdeGuardado fecha guardada en {@code clientes.extrajudicial_desde}, o null si nunca lo fue.
     *                                   Si existe, el cliente sigue EXTRAJUDICIAL aunque ya no deba nada.
     */
    public static Situacion evaluar(List<Evaluacion> prestamos, LocalDate hoy, LocalDate extrajudicialDesdeGuardado) {
        if (extrajudicialDesdeGuardado != null) {
            return new Situacion(EXTRAJUDICIAL, extrajudicialDesdeGuardado);
        }
        LocalDate primeraImpaga = primeraCuotaImpaga(prestamos);
        if (primeraImpaga == null) {
            return new Situacion(ACTIVO, null);
        }
        LocalDate inicioExtrajudicial = primeraImpaga.plusYears(ANIOS_EXTRAJUDICIAL);
        return hoy.isBefore(inicioExtrajudicial)
                ? new Situacion(MOROSO, null)
                : new Situacion(EXTRAJUDICIAL, inicioExtrajudicial);
    }

    /** Estado calculado SOLO con las cuotas, sin recordar si ya fue extrajudicial. */
    public static String de(List<Evaluacion> prestamos, LocalDate hoy) {
        return evaluar(prestamos, hoy, null).estado();
    }

    /** Vencimiento más antiguo entre las cuotas VENCIDAS de sus préstamos no cancelados; null si no tiene ninguna. */
    private static LocalDate primeraCuotaImpaga(List<Evaluacion> prestamos) {
        LocalDate primeraImpaga = null;
        for (Evaluacion e : prestamos) {
            if (EvaluadorCartera.PRESTAMO_CANCELADO.equals(e.estado())) {
                continue;
            }
            for (CuotaEvaluada q : e.cuotas()) {
                if (EvaluadorCartera.CUOTA_VENCIDA.equals(q.estado())
                        && (primeraImpaga == null || q.fechaVencimiento().isBefore(primeraImpaga))) {
                    primeraImpaga = q.fechaVencimiento();
                }
            }
        }
        return primeraImpaga;
    }

    /** Solo un cliente ACTIVO puede recibir un préstamo nuevo. */
    public static boolean permiteNuevoPrestamo(String estado) {
        return ACTIVO.equals(estado);
    }
}
