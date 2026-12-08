package com.nexora.backend.pagos.dominio;

import java.text.Normalizer;
import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

/** Comparación tolerante de nombres (mayúsculas, tildes, orden de apellidos, puntuación) para validar titular y destinatario. */
public final class TextoNombres {

    private TextoNombres() {
    }

    public static String normalizar(String texto) {
        if (texto == null) {
            return "";
        }
        String sinTildes = Normalizer.normalize(texto, Normalizer.Form.NFD).replaceAll("\\p{M}+", "");
        return sinTildes.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", " ").trim();
    }

    private static Set<String> palabras(String texto) {
        String n = normalizar(texto);
        return n.isEmpty() ? Set.of() : Arrays.stream(n.split(" ")).collect(Collectors.toSet());
    }

    /** Todas las palabras de {@code esperado} están en {@code presente} (en cualquier orden). */
    public static boolean contieneTodas(String presente, String esperado) {
        Set<String> esperadas = palabras(esperado);
        return !esperadas.isEmpty() && palabras(presente).containsAll(esperadas);
    }

    /** Mismas palabras en cualquier orden: «Pérez Castillo, Juan» == «JUAN CASTILLO PEREZ». */
    public static boolean mismoNombre(String a, String b) {
        Set<String> pa = palabras(a);
        return !pa.isEmpty() && pa.equals(palabras(b));
    }
}
