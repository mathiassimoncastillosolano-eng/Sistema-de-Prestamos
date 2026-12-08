package com.nexora.backend.pagos.dominio;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * Valida lo que el asesor revisó de un voucher. Los datos son de DEMOSTRACIÓN y editables (lectura simulada): aquí solo se
 * comprueba coherencia, nunca se afirma que el documento fue «verificado». Devuelve TODOS los problemas, no solo el primero,
 * para que el asesor los corrija de una vez.
 */
public final class ValidadorVoucher {

    public static final Set<String> MEDIOS = Set.of("YAPE", "TRANSFERENCIA");

    private ValidadorVoucher() {
    }

    public record Problema(String campo, String mensaje) { }

    /** Lo que el asesor confirma. */
    public record Datos(
            String titularOrigen,
            String destinatario,
            LocalDateTime fechaHoraOperacion,
            LocalDate fechaEfectiva,
            BigDecimal monto,
            String moneda,
            String numeroOperacion,
            String medioPago) { }

    /** Lo que el sistema sabe del cliente y de la agencia del préstamo. */
    public record Esperado(String nombreCliente, String representante, String agencia, LocalDate fechaPrestamo, LocalDate hoy) { }

    public static List<Problema> validar(Datos d, Esperado e) {
        List<Problema> p = new ArrayList<>();
        if (vacio(d.titularOrigen())) {
            p.add(new Problema("titularOrigen", "Falta el titular de origen."));
        } else if (!TextoNombres.contieneTodas(d.titularOrigen(), e.nombreCliente())
                && !(e.representante() != null && TextoNombres.contieneTodas(d.titularOrigen(), e.representante()))) {
            p.add(new Problema("titularOrigen", "El titular de origen no corresponde al cliente del préstamo (" + e.nombreCliente() + ")."));
        }
        if (vacio(d.destinatario())) {
            p.add(new Problema("destinatario", "Falta el destinatario o la cuenta de la agencia."));
        } else if (!TextoNombres.contieneTodas(d.destinatario(), e.agencia())) {
            p.add(new Problema("destinatario", "El destinatario no corresponde a la agencia del préstamo (" + e.agencia() + ")."));
        }
        if (d.fechaHoraOperacion() == null) {
            p.add(new Problema("fechaHoraOperacion", "Falta la fecha y hora de la operación."));
        }
        if (d.fechaEfectiva() == null) {
            p.add(new Problema("fechaEfectiva", "Indica la fecha efectiva del pago."));
        } else {
            if (d.fechaEfectiva().isAfter(e.hoy())) {
                p.add(new Problema("fechaEfectiva", "La fecha efectiva no puede ser futura."));
            }
            if (d.fechaEfectiva().isBefore(e.fechaPrestamo())) {
                p.add(new Problema("fechaEfectiva", "La fecha efectiva no puede ser anterior a la fecha del préstamo."));
            }
            if (d.fechaHoraOperacion() != null && d.fechaEfectiva().isBefore(d.fechaHoraOperacion().toLocalDate())) {
                p.add(new Problema("fechaEfectiva", "La fecha efectiva no puede ser anterior a la operación del voucher."));
            }
        }
        if (d.fechaHoraOperacion() != null && d.fechaHoraOperacion().toLocalDate().isAfter(e.hoy())) {
            p.add(new Problema("fechaHoraOperacion", "La operación no puede tener fecha futura."));
        }
        if (d.monto() == null || d.monto().signum() <= 0) {
            p.add(new Problema("monto", "El monto debe ser mayor que cero."));
        } else if (!Dinero.esMonetario(d.monto())) {
            p.add(new Problema("monto", "El monto admite como máximo 2 decimales."));
        }
        if (d.moneda() == null || !"PEN".equalsIgnoreCase(d.moneda().trim())) {
            p.add(new Problema("moneda", "Solo se admite soles (PEN)."));
        }
        if (vacio(d.numeroOperacion())) {
            p.add(new Problema("numeroOperacion", "Falta el número de operación."));
        } else if (d.numeroOperacion().trim().length() > 40) {
            p.add(new Problema("numeroOperacion", "El número de operación es demasiado largo."));
        }
        if (d.medioPago() == null || !MEDIOS.contains(d.medioPago())) {
            p.add(new Problema("medioPago", "El medio de pago debe ser Yape o transferencia."));
        }
        return p;
    }

    private static boolean vacio(String s) {
        return s == null || s.isBlank();
    }
}
