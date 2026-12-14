package com.nexora.backend.pagos.notipagos;

import java.net.URI;

/**
 * Configuración de NotiPagos, leída una vez al arrancar (cambiarla exige reiniciar o redesplegar). La empresa tiene UN solo
 * Yape: una llave ({@code NOTIPAGOS_API_KEY}) y, si NotiPagos lo pide, el id del local ({@code NOTIPAGOS_EMPRESA_ID}).
 *
 * <p>Nunca imprime ni expone la llave: {@link #toString()} solo informa si está configurada.
 */
public final class NotipagosConfiguracion {

    private final String baseUrl;
    private final String llave;
    private final String empresaId;
    private final String tipoYape;
    private final int connectTimeoutMs;
    private final int readTimeoutMs;

    public NotipagosConfiguracion(String baseUrl, String llave, String empresaId, String tipoYape, int connectTimeoutMs,
                                  int readTimeoutMs) {
        String b = baseUrl == null ? "" : baseUrl.trim();
        this.baseUrl = b.isEmpty() || b.endsWith("/") ? b : b + "/";
        this.llave = llave == null || llave.isBlank() ? null : llave.trim();
        this.empresaId = empresaId == null || empresaId.isBlank() ? null : empresaId.trim();
        this.tipoYape = tipoYape == null || tipoYape.isBlank() ? "yape" : tipoYape.trim();
        this.connectTimeoutMs = connectTimeoutMs;
        this.readTimeoutMs = readTimeoutMs;
    }

    /** Qué falta para poder consultar, o {@code null} si la configuración está completa. */
    public String problema() {
        if (llave == null) {
            return "Falta la llave de NotiPagos (NOTIPAGOS_API_KEY) en el servidor.";
        }
        try {
            URI u = URI.create(baseUrl);
            if (!"https".equalsIgnoreCase(u.getScheme()) || u.getHost() == null || u.getUserInfo() != null) {
                return "NOTIPAGOS_BASE_URL debe ser una URL https válida.";
            }
        } catch (IllegalArgumentException e) {
            return "NOTIPAGOS_BASE_URL no es una URL válida.";
        }
        if (connectTimeoutMs < 100 || connectTimeoutMs > 30_000 || readTimeoutMs < 100 || readTimeoutMs > 60_000) {
            return "Los tiempos de espera de NotiPagos deben estar entre 100 ms y 30/60 s.";
        }
        return null;
    }

    public boolean configurada() {
        return problema() == null;
    }

    public String baseUrl() {
        return baseUrl;
    }

    /** Uso exclusivo del cliente HTTP. Puede ser null. */
    String llave() {
        return llave;
    }

    public String empresaId() {
        return empresaId;
    }

    public String tipoYape() {
        return tipoYape;
    }

    public int connectTimeoutMs() {
        return connectTimeoutMs;
    }

    public int readTimeoutMs() {
        return readTimeoutMs;
    }

    @Override
    public String toString() {
        return "NotipagosConfiguracion[llave=" + (llave == null ? "no" : "sí") + ", empresa=" + (empresaId == null ? "no" : "sí") + "]";
    }
}
