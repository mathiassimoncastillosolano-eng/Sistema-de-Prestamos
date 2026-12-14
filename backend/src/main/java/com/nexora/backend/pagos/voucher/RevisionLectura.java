package com.nexora.backend.pagos.voucher;

import com.nexora.backend.pagos.dominio.Dinero;
import com.nexora.backend.pagos.lectura.LecturaVoucher;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Qué necesita una lectura para poder consultarse en NotiPagos: una constancia de pago (Yape, Plin, app de banco o
 * transferencia) en soles con monto, fecha y hora. Un Yape además debe mostrar su código de seguridad.
 */
final class RevisionLectura {

    private static final Pattern CODIGO = Pattern.compile("^[0-9]{3}$");
    private static final Pattern HORA = Pattern.compile("^([01][0-9]|2[0-3]):[0-5][0-9]$");

    private RevisionLectura() {
    }

    /** Lo que falta o no cuadra, en frases cortas para el asesor. Vacío = se puede verificar. */
    static List<String> faltantes(LecturaVoucher l) {
        List<String> f = new ArrayList<>();
        if (l == null || !l.esComprobante()) {
            f.add("La imagen no parece una constancia de pago.");
            return f;
        }
        if (monto(l) == null) {
            f.add("No se pudo leer el monto.");
        }
        if (l.moneda() != null && !l.moneda().isBlank() && !"PEN".equalsIgnoreCase(l.moneda().trim())) {
            f.add("El pago debe ser en soles.");
        }
        if (esYape(l) && codigo(l) == null) {
            f.add("No se pudo leer el código de seguridad (3 dígitos).");
        }
        if (fechaHora(l) == null) {
            f.add("No se pudo leer la fecha y la hora de la operación.");
        }
        return f;
    }

    static boolean esYape(LecturaVoucher l) {
        return contieneYape(l.medio()) || contieneYape(l.tipoDocumento()) || contieneYape(l.origenEntidad());
    }

    private static boolean contieneYape(String s) {
        return s != null && s.toLowerCase(Locale.ROOT).contains("yape");
    }

    /** Medio o app con que se pagó, para mostrarlo: «Yape», «Plin», el banco de origen… o null si no se leyó. */
    static String medio(LecturaVoucher l) {
        if (esYape(l)) {
            return "Yape";
        }
        for (String s : new String[] {l.medio(), l.origenEntidad(), l.tipoDocumento()}) {
            if (s != null && !s.isBlank()) {
                return s.trim().length() > 60 ? s.trim().substring(0, 60) : s.trim();
            }
        }
        return null;
    }

    /** Número de operación sin espacios, o null. Identifica pagos que no son Yape (no tienen código de seguridad). */
    static String numeroOperacion(LecturaVoucher l) {
        String n = l.numeroOperacion() == null ? null : l.numeroOperacion().replaceAll("\\s+", "");
        return n == null || n.isEmpty() || n.length() > 40 ? null : n;
    }

    /** Monto positivo con 2 decimales como máximo, o null. */
    static BigDecimal monto(LecturaVoucher l) {
        BigDecimal m = l.monto();
        if (m == null || m.signum() <= 0 || !Dinero.esMonetario(m)) {
            return null;
        }
        return m.setScale(2);
    }

    static String codigo(LecturaVoucher l) {
        String c = l.codigoSeguridad() == null ? null : l.codigoSeguridad().trim();
        return c != null && CODIGO.matcher(c).matches() ? c : null;
    }

    /** Fecha y hora de la captura (Lima, al minuto), o null si no se leyeron bien. */
    static LocalDateTime fechaHora(LecturaVoucher l) {
        if (l.fecha() == null || l.hora() == null || !HORA.matcher(l.hora().trim()).matches()) {
            return null;
        }
        try {
            return LocalDateTime.of(LocalDate.parse(l.fecha().trim()), LocalTime.parse(l.hora().trim()));
        } catch (DateTimeParseException e) {
            return null;
        }
    }
}
