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

/** Qué necesita una lectura para poder consultarse en NotiPagos: que sea un Yape en soles con monto, código, fecha y hora. */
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
        if (!esYape(l)) {
            f.add("No es una constancia de Yape.");
        }
        if (monto(l) == null) {
            f.add("No se pudo leer el monto.");
        }
        if (l.moneda() != null && !l.moneda().isBlank() && !"PEN".equalsIgnoreCase(l.moneda().trim())) {
            f.add("El Yape debe ser en soles.");
        }
        if (codigo(l) == null) {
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
