package com.nexora.backend.pagos.voucher;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Compara el nombre de quien pagó, leído de la captura, con el remitente que informa NotiPagos, que suele venir abreviado
 * («Maria L. Q.») o enmascarado («Juan P***»). No prueba identidad: solo descarta operaciones que claramente son de otra
 * persona cuando el pago no tiene código de seguridad.
 */
final class NombresCompatibles {

    private NombresCompatibles() {
    }

    static boolean ambosConocidos(String captura, String remitente) {
        return !palabras(captura).isEmpty() && !palabras(remitente).isEmpty();
    }

    /**
     * Cada palabra del remitente debe corresponder a una palabra distinta de la captura: igual, o como inicial o prefijo
     * enmascarado. Al menos una debe coincidir completa (con 3 letras o más), para que dos iniciales sueltas no basten.
     */
    static boolean coinciden(String captura, String remitente) {
        List<String> enCaptura = palabras(captura);
        List<String> delRemitente = palabras(remitente);
        if (enCaptura.isEmpty() || delRemitente.isEmpty()) {
            return false;
        }
        boolean[] usada = new boolean[enCaptura.size()];
        boolean[] resuelta = new boolean[delRemitente.size()];
        boolean completa = false;
        // Primero las palabras completas, para que una inicial no ocupe la palabra que otra nombra entera («L. Lucas»).
        for (int j = 0; j < delRemitente.size(); j++) {
            String r = sinMascara(delRemitente.get(j));
            for (int i = 0; i < enCaptura.size() && !resuelta[j]; i++) {
                if (!usada[i] && r.equals(sinMascara(enCaptura.get(i)))) {
                    usada[i] = true;
                    resuelta[j] = true;
                    completa |= r.length() >= 3;
                }
            }
        }
        for (int j = 0; j < delRemitente.size(); j++) {
            for (int i = 0; i < enCaptura.size() && !resuelta[j]; i++) {
                if (!usada[i] && corresponden(enCaptura.get(i), delRemitente.get(j))) {
                    usada[i] = true;
                    resuelta[j] = true;
                }
            }
            if (!resuelta[j]) {
                return false;
            }
        }
        return completa;
    }

    private static boolean corresponden(String a, String b) {
        String x = sinMascara(a);
        String y = sinMascara(b);
        if (x.isEmpty() || y.isEmpty()) {
            return false;
        }
        if (x.equals(y)) {
            return true;
        }
        // Inicial («L») o prefijo enmascarado («Per*»).
        boolean bCorta = y.length() == 1 || b.contains("*");
        boolean aCorta = x.length() == 1 || a.contains("*");
        return (bCorta && x.startsWith(y)) || (aCorta && y.startsWith(x));
    }

    private static String sinMascara(String s) {
        return s.replace("*", "");
    }

    /** Palabras en minúsculas, sin tildes ni signos; conserva los asteriscos de las máscaras. */
    static List<String> palabras(String s) {
        List<String> r = new ArrayList<>();
        if (s == null) {
            return r;
        }
        String plano = Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT);
        for (String p : plano.split("[^a-z*]+")) {
            if (!p.isEmpty() && !sinMascara(p).isEmpty()) {
                r.add(p);
            }
        }
        return r;
    }
}
