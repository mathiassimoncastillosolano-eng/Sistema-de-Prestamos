package com.nexora.backend.pagos.yape;

import java.net.URI;
import java.util.function.Function;

/**
 * Configuración de la verificación de Yape, leída UNA vez al arrancar el proceso (no hay activación en caliente: cambiar una
 * variable exige reiniciar o redesplegar). El modo efectivo queda fijo durante la vida del proceso.
 *
 * <p>Esta clase nunca imprime ni expone llaves: {@link #toString()} solo informa el modo y si hay llaves presentes.
 */
public final class ConfiguracionYape {

    /** Modo pedido por el operador (YAPE_VERIFICATION_MODE). */
    public enum Solicitado { AUTO, SIMULADO, REAL }

    /** Modo con el que realmente opera el proceso. */
    public enum Efectivo { SIMULADO, REAL, MAL_CONFIGURADO }

    public record Evaluacion(Efectivo efectivo, String motivo) { }

    public static final String CREDENCIAL_POR_DEFECTO = "DEFAULT";

    private final Solicitado solicitado;
    private final String baseUrl;
    private final String tipoYape;
    private final int minutosBusqueda;
    private final int connectTimeoutMs;
    private final int readTimeoutMs;
    private final Function<String, String> llaves;
    private final Evaluacion evaluacion;

    /**
     * @param solicitadoTexto AUTO | SIMULADO | REAL (vacío = AUTO)
     * @param llaves          resuelve la referencia de credencial (p. ej. DEFAULT, LIMA) a su llave, o null/vacío si no existe
     * @param hayAlgunaLlave  si existe al menos una llave configurada (señal de que se intentó activar el modo real)
     */
    public ConfiguracionYape(String solicitadoTexto, String baseUrl, String tipoYape, int minutosBusqueda,
                             int connectTimeoutMs, int readTimeoutMs, Function<String, String> llaves, boolean hayAlgunaLlave) {
        this.baseUrl = baseUrl == null ? "" : baseUrl.trim();
        this.tipoYape = tipoYape == null || tipoYape.isBlank() ? "yape" : tipoYape.trim();
        this.minutosBusqueda = minutosBusqueda;
        this.connectTimeoutMs = connectTimeoutMs;
        this.readTimeoutMs = readTimeoutMs;
        this.llaves = llaves == null ? r -> null : llaves;
        Solicitado s;
        try {
            s = solicitadoTexto == null || solicitadoTexto.isBlank() ? Solicitado.AUTO
                    : Solicitado.valueOf(solicitadoTexto.trim().toUpperCase());
        } catch (IllegalArgumentException e) {
            s = null;
        }
        this.solicitado = s == null ? Solicitado.AUTO : s;
        this.evaluacion = s == null
                ? new Evaluacion(Efectivo.MAL_CONFIGURADO, "YAPE_VERIFICATION_MODE debe ser AUTO, SIMULADO o REAL.")
                : evaluar(this.solicitado, this.baseUrl, hayAlgunaLlave, minutosBusqueda, connectTimeoutMs, readTimeoutMs);
    }

    /** Regla pura y probada de SIMULADO / REAL / AUTO. */
    public static Evaluacion evaluar(Solicitado solicitado, String baseUrl, boolean hayAlgunaLlave, int minutos,
                                     int connectMs, int readMs) {
        if (solicitado == Solicitado.SIMULADO) {
            return new Evaluacion(Efectivo.SIMULADO, "Modo simulado solicitado: no se realizan llamadas externas.");
        }
        String problema = problemaDeConfiguracion(baseUrl, minutos, connectMs, readMs);
        if (solicitado == Solicitado.REAL) {
            if (!hayAlgunaLlave) {
                return new Evaluacion(Efectivo.MAL_CONFIGURADO, "Modo REAL sin ninguna llave configurada.");
            }
            return problema == null ? new Evaluacion(Efectivo.REAL, "Configuración real completa.")
                    : new Evaluacion(Efectivo.MAL_CONFIGURADO, problema);
        }
        // AUTO
        if (!hayAlgunaLlave) {
            return new Evaluacion(Efectivo.SIMULADO, "AUTO sin configuración real: opera en simulación.");
        }
        return problema == null ? new Evaluacion(Efectivo.REAL, "AUTO con configuración real completa y validada.")
                : new Evaluacion(Efectivo.MAL_CONFIGURADO, "AUTO con configuración parcial: " + problema);
    }

    private static String problemaDeConfiguracion(String baseUrl, int minutos, int connectMs, int readMs) {
        try {
            URI u = URI.create(baseUrl == null ? "" : baseUrl.trim());
            if (!"https".equalsIgnoreCase(u.getScheme()) || u.getHost() == null || u.getUserInfo() != null) {
                return "NOTIPAGOS_BASE_URL debe ser una URL https válida.";
            }
        } catch (IllegalArgumentException e) {
            return "NOTIPAGOS_BASE_URL no es una URL válida.";
        }
        if (minutos < 1 || minutos > 1440) {
            return "NOTIPAGOS_LOOKBACK_MINUTES debe estar entre 1 y 1440.";
        }
        if (connectMs < 100 || connectMs > 30_000 || readMs < 100 || readMs > 60_000) {
            return "Los timeouts de NotiPagos son obligatorios y deben estar en un rango razonable.";
        }
        return null;
    }

    public Solicitado solicitado() {
        return solicitado;
    }

    public Efectivo efectivo() {
        return evaluacion.efectivo();
    }

    public String motivo() {
        return evaluacion.motivo();
    }

    public String baseUrl() {
        return baseUrl.endsWith("/") ? baseUrl : baseUrl + "/";
    }

    public String tipoYape() {
        return tipoYape;
    }

    public int minutosBusqueda() {
        return minutosBusqueda;
    }

    public int connectTimeoutMs() {
        return connectTimeoutMs;
    }

    public int readTimeoutMs() {
        return readTimeoutMs;
    }

    /** Llave de la referencia (uso exclusivo del adaptador HTTP). Puede ser null. */
    public String llave(String credencialRef) {
        String v = llaves.apply(credencialRef == null || credencialRef.isBlank() ? CREDENCIAL_POR_DEFECTO : credencialRef);
        return v == null || v.isBlank() ? null : v.trim();
    }

    public boolean tieneLlave(String credencialRef) {
        return llave(credencialRef) != null;
    }

    @Override
    public String toString() {
        return "ConfiguracionYape[solicitado=" + solicitado + ", efectivo=" + efectivo() + "]";
    }
}
