package com.nexora.backend.pagos.voucher;

import com.nexora.backend.pagos.lectura.LecturaVoucher;
import java.text.Normalizer;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * ¿La constancia es de un pago a la empresa? Decide por dónde se verifica y compara el destino que se ve en la captura con
 * {@link CuentasEmpresa}. Las apps suelen ocultar parte de la cuenta («****1055», «•6380») y abreviar el nombre («Lucas M.
 * Muñoz W.»): solo se comparan los dígitos y las palabras visibles.
 */
final class DestinoEmpresa {

    /** Cómo se comprueba que el dinero llegó. */
    enum Via {
        /** Al Yape o Plin de la empresa (desde esas apps o desde un banco): lo confirma NotiPagos. */
        NOTIPAGOS,
        /** Transferencia o depósito a la cuenta BCP: NotiPagos no lo notifica; se valida la constancia. */
        CONSTANCIA
    }

    /** Cuántos dígitos visibles de la cuenta deben coincidir como mínimo. */
    static final int DIGITOS_MINIMOS = 4;

    private static final Pattern BILLETERA = Pattern.compile("yape|plin|celular|yapeo|yapear");
    private static final Pattern BANCO_DESTINO = Pattern.compile("bcp|credito|cuenta|cci|interbancari|deposito|transferencia");
    /** Palabras que acompañan al beneficiario en algunas constancias («… - Banco de Crédito del Perú»). */
    private static final Pattern SUFIJO_BANCO = Pattern.compile("(?i)\\s*(-|–|\\(|,)\\s*(banco|bcp|bco).*$");

    private DestinoEmpresa() {
    }

    /**
     * La IA indica si el destino es una billetera o una cuenta ({@code destinoTipo}). Si no lo indica, se deduce: Yape, Plin
     * o un celular van por NotiPagos; una cuenta o CCI, por la constancia. Ante la duda, NotiPagos (como hasta ahora).
     */
    static Via via(LecturaVoucher l) {
        String tipo = l.destinoTipo() == null ? "" : l.destinoTipo().trim().toUpperCase(Locale.ROOT);
        if ("CUENTA".equals(tipo)) {
            return Via.CONSTANCIA;
        }
        if ("BILLETERA".equals(tipo)) {
            return Via.NOTIPAGOS;
        }
        String destino = plano(l.destinoEntidad()) + " " + plano(l.destinatarioNombre());
        if (BILLETERA.matcher(destino).find()) {
            return Via.NOTIPAGOS;
        }
        String cuenta = cuenta(l.destinatarioCuenta());
        if (cuenta.length() >= 12 || BANCO_DESTINO.matcher(plano(l.destinoEntidad())).find()) {
            return Via.CONSTANCIA;
        }
        return Via.NOTIPAGOS;
    }

    // ------------------------------------------------------------------------------------------------ billetera

    /**
     * Motivo por el que un pago a Yape o Plin claramente NO fue a la empresa, o null si es compatible o no se ve el destino.
     * Solo rechaza con evidencia: un nombre que no corresponde al titular o un celular cuyos dígitos visibles no coinciden.
     */
    static String rechazoBilletera(LecturaVoucher l) {
        String nombre = beneficiario(l.destinatarioNombre());
        if (!NombresCompatibles.palabras(nombre).isEmpty() && !NombresCompatibles.coinciden(CuentasEmpresa.TITULAR, nombre)) {
            return "La captura es de un pago a otra persona (" + l.destinatarioNombre().trim()
                    + "). Solo se aceptan pagos al Yape o Plin de la empresa.";
        }
        String celular = celular(l.destinatarioCuenta());
        if (visibles(celular) > 0 && !coincide(celular, CuentasEmpresa.CELULAR, 1)) {
            return "La captura es de un pago a otro celular (" + l.destinatarioCuenta().trim()
                    + "). Solo se aceptan pagos al Yape o Plin de la empresa.";
        }
        return null;
    }

    // ------------------------------------------------------------------------------------------------ cuenta BCP

    /** La cuenta de destino se leyó con al menos {@value #DIGITOS_MINIMOS} dígitos visibles. */
    static boolean cuentaLegible(LecturaVoucher l) {
        return visibles(cuenta(l.destinatarioCuenta())) >= DIGITOS_MINIMOS;
    }

    /**
     * Motivo por el que una transferencia o depósito NO fue a la cuenta de la empresa, o null si cuadra: los dígitos visibles
     * de la cuenta deben ser los de la cuenta BCP o los de la CCI, y el beneficiario, si se ve, debe ser el titular.
     */
    static String rechazoCuenta(LecturaVoucher l) {
        String c = cuenta(l.destinatarioCuenta());
        if (!coincide(c, CuentasEmpresa.CUENTA_BCP, DIGITOS_MINIMOS) && !coincide(c, CuentasEmpresa.CCI, DIGITOS_MINIMOS)) {
            return "La cuenta de destino (" + l.destinatarioCuenta().trim() + ") no es la cuenta BCP ni la CCI de la empresa.";
        }
        String nombre = beneficiario(l.destinatarioNombre());
        if (!NombresCompatibles.palabras(nombre).isEmpty() && !NombresCompatibles.coinciden(CuentasEmpresa.TITULAR, nombre)) {
            return "El beneficiario (" + l.destinatarioNombre().trim() + ") no es el titular de la cuenta de la empresa.";
        }
        return null;
    }

    /** Cuenta o CCI que coincidió («cuenta BCP» o «CCI»), para guardarla con la operación; null si ninguna. */
    static String cuentaCoincidente(LecturaVoucher l) {
        String c = cuenta(l.destinatarioCuenta());
        if (coincide(c, CuentasEmpresa.CUENTA_BCP, DIGITOS_MINIMOS)) {
            return "BCP " + CuentasEmpresa.CUENTA_BCP;
        }
        return coincide(c, CuentasEmpresa.CCI, DIGITOS_MINIMOS) ? "CCI " + CuentasEmpresa.CCI : null;
    }

    // ------------------------------------------------------------------------------------------------ apoyo

    /**
     * Dígitos y máscaras de una cuenta, sin separadores: «002-570-1037…» → «0025701037…»; «****1055» y «•1055» → «****1055».
     */
    static String cuenta(String s) {
        if (s == null) {
            return "";
        }
        StringBuilder r = new StringBuilder();
        for (char ch : s.toCharArray()) {
            if (Character.isDigit(ch)) {
                r.append(ch);
            } else if (ch == '*' || ch == '•' || ch == '·' || ch == '●' || ch == 'x' || ch == 'X') {
                r.append('*');
            }
        }
        return r.toString();
    }

    /** Celular visible sin el prefijo de país: «+51 968 330 483» → «968330483»; «*** **7 042» → «*****7042». */
    static String celular(String s) {
        String c = cuenta(s);
        if (s != null && s.trim().startsWith("+51") && c.startsWith("51")) {
            c = c.substring(2);
        }
        return c.length() > 9 ? c.substring(c.length() - 9) : c;
    }

    static int visibles(String s) {
        int n = 0;
        for (char ch : s.toCharArray()) {
            if (Character.isDigit(ch)) {
                n++;
            }
        }
        return n;
    }

    /**
     * Los dígitos visibles coinciden con la cuenta real en su posición, alineados por la derecha (lo más común: «****1055») o
     * por la izquierda («570-****»), y son al menos {@code minimo}. Si la longitud es la de la cuenta, se compara posición a
     * posición.
     */
    static boolean coincide(String visible, String real, int minimo) {
        if (visible.isEmpty() || visible.length() > real.length() || visibles(visible) < minimo) {
            return false;
        }
        return alineado(visible, real, real.length() - visible.length())
                || (visible.length() < real.length() && alineado(visible, real, 0));
    }

    private static boolean alineado(String visible, String real, int desde) {
        for (int i = 0; i < visible.length(); i++) {
            char v = visible.charAt(i);
            if (v != '*' && v != real.charAt(desde + i)) {
                return false;
            }
        }
        return true;
    }

    /** Nombre del beneficiario sin el banco que algunas apps le añaden («Lucas … Wong - Banco de Crédito del Perú»). */
    static String beneficiario(String s) {
        return s == null ? "" : SUFIJO_BANCO.matcher(s).replaceAll("").trim();
    }

    private static String plano(String s) {
        return s == null ? "" : Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT);
    }
}
