package com.nexora.backend.pagos.notipagos;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Lector JSON mínimo y estricto (sin dependencias) para las respuestas del proveedor. Devuelve Map, List, String,
 * BigDecimal, Boolean o null. Los importes se leen como BigDecimal (nunca como double). Lanza
 * {@link IllegalArgumentException} si el texto no es JSON válido.
 */
public final class JsonLector {

    private final String s;
    private int i;

    private JsonLector(String s) {
        this.s = s;
    }

    public static Object leer(String texto) {
        if (texto == null) {
            throw new IllegalArgumentException("vacío");
        }
        JsonLector l = new JsonLector(texto);
        l.espacios();
        Object v = l.valor(0);
        l.espacios();
        if (l.i != l.s.length()) {
            throw new IllegalArgumentException("texto sobrante");
        }
        return v;
    }

    private void espacios() {
        while (i < s.length() && Character.isWhitespace(s.charAt(i))) {
            i++;
        }
    }

    private Object valor(int prof) {
        if (prof > 20 || i >= s.length()) {
            throw new IllegalArgumentException("estructura no válida");
        }
        char c = s.charAt(i);
        if (c == '{') {
            return objeto(prof);
        }
        if (c == '[') {
            return arreglo(prof);
        }
        if (c == '"') {
            return cadena();
        }
        if (s.startsWith("true", i)) {
            i += 4;
            return Boolean.TRUE;
        }
        if (s.startsWith("false", i)) {
            i += 5;
            return Boolean.FALSE;
        }
        if (s.startsWith("null", i)) {
            i += 4;
            return null;
        }
        return numero();
    }

    private Map<String, Object> objeto(int prof) {
        Map<String, Object> m = new LinkedHashMap<>();
        i++;
        espacios();
        if (i < s.length() && s.charAt(i) == '}') {
            i++;
            return m;
        }
        while (true) {
            espacios();
            if (i >= s.length() || s.charAt(i) != '"') {
                throw new IllegalArgumentException("clave esperada");
            }
            String k = cadena();
            espacios();
            esperar(':');
            espacios();
            m.put(k, valor(prof + 1));
            espacios();
            if (i < s.length() && s.charAt(i) == ',') {
                i++;
                continue;
            }
            esperar('}');
            return m;
        }
    }

    private List<Object> arreglo(int prof) {
        List<Object> l = new ArrayList<>();
        i++;
        espacios();
        if (i < s.length() && s.charAt(i) == ']') {
            i++;
            return l;
        }
        while (true) {
            espacios();
            l.add(valor(prof + 1));
            espacios();
            if (i < s.length() && s.charAt(i) == ',') {
                i++;
                continue;
            }
            esperar(']');
            return l;
        }
    }

    private void esperar(char c) {
        if (i >= s.length() || s.charAt(i) != c) {
            throw new IllegalArgumentException("se esperaba '" + c + "'");
        }
        i++;
    }

    private String cadena() {
        StringBuilder sb = new StringBuilder();
        i++;
        while (i < s.length()) {
            char c = s.charAt(i++);
            if (c == '"') {
                return sb.toString();
            }
            if (c == '\\') {
                if (i >= s.length()) {
                    break;
                }
                char e = s.charAt(i++);
                switch (e) {
                    case '"', '\\', '/' -> sb.append(e);
                    case 'b' -> sb.append('\b');
                    case 'f' -> sb.append('\f');
                    case 'n' -> sb.append('\n');
                    case 'r' -> sb.append('\r');
                    case 't' -> sb.append('\t');
                    case 'u' -> {
                        if (i + 4 > s.length()) {
                            throw new IllegalArgumentException("unicode truncado");
                        }
                        sb.append((char) Integer.parseInt(s.substring(i, i + 4), 16));
                        i += 4;
                    }
                    default -> throw new IllegalArgumentException("escape no válido");
                }
            } else {
                sb.append(c);
            }
        }
        throw new IllegalArgumentException("cadena sin cerrar");
    }

    private BigDecimal numero() {
        int ini = i;
        while (i < s.length() && "+-0123456789.eE".indexOf(s.charAt(i)) >= 0) {
            i++;
        }
        if (ini == i) {
            throw new IllegalArgumentException("valor no válido");
        }
        try {
            return new BigDecimal(s.substring(ini, i));
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("número no válido");
        }
    }
}
