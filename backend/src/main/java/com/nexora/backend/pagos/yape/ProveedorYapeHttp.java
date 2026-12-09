package com.nexora.backend.pagos.yape;

import com.nexora.backend.pagos.yape.YapeTipos.Candidato;
import com.nexora.backend.pagos.yape.YapeTipos.Consulta;
import com.nexora.backend.pagos.yape.YapeTipos.Falla;
import com.nexora.backend.pagos.yape.YapeTipos.Modo;
import com.nexora.backend.pagos.yape.YapeTipos.ProveedorYape;
import com.nexora.backend.pagos.yape.YapeTipos.Resultado;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Adaptador HTTP real contra el contrato publicado de NotiPagos (versión 2026-11-16): UNA sola consulta bajo demanda,
 * {@code GET pagos/verificar.php}. No usa webhooks, widget, list.php ni sincronización. La llave viaja solo en la cabecera
 * Authorization y jamás en logs, errores ni resultados. Destino fijo desde la configuración del servidor (HTTPS).
 *
 * <p>Parámetros enviados: monto (obligatorio), codigo, tipo, empresa_id, minutos y tolerancia=0. La tolerancia es siempre 0.
 */
public final class ProveedorYapeHttp implements ProveedorYape {

    private static final ZoneId LIMA = ZoneId.of("America/Lima");
    private static final int INTENTOS_MAX = 2;

    private final ConfiguracionYape cfg;
    private final HttpClient http;
    private final boolean permitirHttpLocal;

    public ProveedorYapeHttp(ConfiguracionYape cfg) {
        this(cfg, false);
    }

    /**
     * @param permitirHttpLocal SOLO para pruebas con un servidor controlado: admite http únicamente contra 127.0.0.1/localhost.
     *                          En producción es siempre {@code false}: el acceso externo exige HTTPS verificado.
     */
    ProveedorYapeHttp(ConfiguracionYape cfg, boolean permitirHttpLocal) {
        this.permitirHttpLocal = permitirHttpLocal;
        this.cfg = cfg;
        this.http = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(cfg.connectTimeoutMs()))
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
    }

    @Override
    public Modo modo() {
        return Modo.REAL;
    }

    @Override
    public Resultado verificar(Consulta c) {
        String llave = cfg.llave(c.credencialRef());
        if (llave == null) {
            return Resultado.error(Falla.SIN_CONFIGURACION, null, "No hay llave configurada para la credencial del receptor.");
        }
        if (c.negocioExternoId() == null || c.negocioExternoId().isBlank()) {
            return Resultado.error(Falla.SIN_CONFIGURACION, null, "El receptor no tiene local externo configurado.");
        }
        URI destino = URI.create(cfg.baseUrl());
        boolean https = "https".equalsIgnoreCase(destino.getScheme());
        boolean local = permitirHttpLocal && "http".equalsIgnoreCase(destino.getScheme())
                && ("127.0.0.1".equals(destino.getHost()) || "localhost".equals(destino.getHost()));
        if (!https && !local) {
            return Resultado.error(Falla.SIN_CONFIGURACION, null, "El destino del proveedor debe ser HTTPS.");
        }
        int minutos = Math.max(1, Math.min(1440, c.minutos()));
        String query = "monto=" + enc(c.monto().setScale(2, java.math.RoundingMode.UNNECESSARY).toPlainString())
                + "&codigo=" + enc(c.codigo())
                + "&tipo=" + enc(cfg.tipoYape())
                + "&empresa_id=" + enc(c.negocioExternoId())
                + "&minutos=" + minutos
                + "&tolerancia=0";
        URI uri = URI.create(cfg.baseUrl() + "pagos/verificar.php?" + query);
        HttpRequest req = HttpRequest.newBuilder(uri)
                .timeout(Duration.ofMillis(cfg.readTimeoutMs()))
                .header("Authorization", "Bearer " + llave)
                .header("Accept", "application/json")
                .GET().build();

        Resultado ultimo = null;
        for (int intento = 1; intento <= INTENTOS_MAX; intento++) {
            try {
                HttpResponse<String> r = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
                if (r.statusCode() >= 500 && intento < INTENTOS_MAX) {
                    ultimo = Resultado.error(Falla.ERROR_HTTP, null, "El proveedor respondió HTTP " + r.statusCode() + ".");
                    pausa();
                    continue;
                }
                return interpretar(r.statusCode(), r.body(), c);
            } catch (HttpTimeoutException e) {
                return Resultado.error(Falla.TIMEOUT, null, "El proveedor no respondió a tiempo.");
            } catch (IOException e) {
                ultimo = Resultado.error(Falla.CONEXION, null, "No se pudo conectar con el proveedor.");
                if (intento < INTENTOS_MAX) {
                    pausa();
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return Resultado.error(Falla.CONEXION, null, "Consulta interrumpida.");
            }
        }
        return ultimo != null ? ultimo : Resultado.error(Falla.CONEXION, null, "No se pudo consultar al proveedor.");
    }

    private static void pausa() {
        try {
            Thread.sleep(250);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private static String enc(String v) {
        return URLEncoder.encode(v, StandardCharsets.UTF_8);
    }

    // ------------------------------------------------------------------------------------------------ interpretación

    /** Visible para pruebas: convierte una respuesta HTTP del proveedor en un resultado normalizado. */
    static Resultado interpretar(int status, String body, Consulta c) {
        Map<String, Object> raiz;
        try {
            Object o = JsonLector.leer(body);
            if (!(o instanceof Map<?, ?> m)) {
                return status == 200 ? Resultado.error(Falla.RESPUESTA_INVALIDA, null, "La respuesta no es un objeto JSON.")
                        : errorHttp(status, null);
            }
            @SuppressWarnings("unchecked")
            Map<String, Object> mm = (Map<String, Object>) m;
            raiz = mm;
        } catch (IllegalArgumentException e) {
            return status == 200 ? Resultado.error(Falla.RESPUESTA_INVALIDA, null, "La respuesta del proveedor no es JSON.")
                    : errorHttp(status, null);
        }
        if (status != 200) {
            return errorHttp(status, raiz);
        }
        if (!Boolean.TRUE.equals(raiz.get("ok")) || !(raiz.get("data") instanceof List<?> data)) {
            return Resultado.error(Falla.CONTRATO_INESPERADO, null, "La respuesta no cumple el contrato (ok/data).");
        }
        List<Candidato> candidatos = new ArrayList<>();
        for (Object item : data) {
            Candidato cand = candidato(item);
            if (cand == null) {
                return Resultado.error(Falla.CONTRATO_INESPERADO, null,
                        "Un resultado no trae los campos obligatorios (identidad, monto o código de seguridad).");
            }
            candidatos.add(cand);
        }
        boolean hayMas = Boolean.TRUE.equals(raiz.get("hay_mas"));
        if (raiz.get("coincidencias") instanceof BigDecimal n && n.intValue() > candidatos.size()) {
            hayMas = true;
        }
        return Resultado.de(candidatos, hayMas);
    }

    private static Resultado errorHttp(int status, Map<String, Object> cuerpo) {
        String code = cuerpo != null && cuerpo.get("code") instanceof String s ? s : "";
        Integer espera = cuerpo != null && cuerpo.get("wait_seconds") instanceof BigDecimal b ? Integer.valueOf(b.intValue()) : null;
        return switch (status) {
            case 400 -> Resultado.error(Falla.PETICION_INVALIDA, null, "El proveedor rechazó la consulta (400 " + code + ").");
            case 401 -> Resultado.error(Falla.CREDENCIAL_INVALIDA, null, "La llave de NotiPagos no es válida o fue revocada.");
            case 402 -> Resultado.error(Falla.PLAN_SIN_PERMISO, null, "El plan de NotiPagos está suspendido o no incluye esta consulta.");
            case 403 -> "empresa_invalida".equals(code)
                    ? Resultado.error(Falla.LOCAL_NO_AUTORIZADO, null, "La llave no puede consultar el local configurado para este receptor.")
                    : Resultado.error(Falla.PLAN_SIN_PERMISO, null, "La llave no tiene permiso para esta consulta.");
            case 429 -> Resultado.error(Falla.LIMITE, espera, "Límite de consultas del proveedor alcanzado.");
            default -> Resultado.error(Falla.ERROR_HTTP, null, "El proveedor respondió HTTP " + status + ".");
        };
    }

    private static Candidato candidato(Object item) {
        if (!(item instanceof Map<?, ?> raw)) {
            return null;
        }
        @SuppressWarnings("unchecked")
        Map<String, Object> m = (Map<String, Object>) raw;
        String id = texto(m.get("id"));
        String hash = m.get("hash_unico") instanceof String h && !h.isBlank() ? h : null;
        BigDecimal monto = importe(m.get("monto"));
        // El código DEBE llegar como texto de tres dígitos: un número perdería los ceros iniciales y no sería comparable.
        String codigo = m.get("codigo_seg") instanceof String cs && cs.matches("[0-9]{3}") ? cs : null;
        if ((id == null && hash == null) || monto == null || codigo == null) {
            return null;
        }
        String remitente = m.get("remitente") instanceof String r && !r.isBlank() ? r : null;
        String moneda = m.get("moneda") instanceof String mo && !mo.isBlank() ? mo.toUpperCase() : "PEN";
        String tipo = m.get("tipo") instanceof String t ? t : "";
        String empresa = null;
        Object e = m.get("empresa");
        if (e instanceof Map<?, ?> em) {
            empresa = texto(em.get("id"));
        } else {
            empresa = texto(e);
        }
        return new Candidato(id != null ? id : hash, hash, monto, moneda, remitente, codigo,
                fecha(m.get("fecha_notif")), fecha(m.get("recibido_at")), empresa, tipo);
    }

    private static String texto(Object o) {
        if (o instanceof String s && !s.isBlank()) {
            return s.trim();
        }
        if (o instanceof BigDecimal b) {
            return b.toBigInteger().toString();
        }
        return null;
    }

    private static BigDecimal importe(Object o) {
        try {
            BigDecimal b = o instanceof BigDecimal x ? x : o instanceof String s ? new BigDecimal(s.trim()) : null;
            return b == null || b.signum() <= 0 || b.stripTrailingZeros().scale() > 2 ? null : b.setScale(2);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    /** La documentación no fija zona horaria de fecha_notif: se interpreta como hora de Lima solo si no trae desfase. */
    private static OffsetDateTime fecha(Object o) {
        if (!(o instanceof String s) || s.isBlank()) {
            return null;
        }
        try {
            return OffsetDateTime.parse(s.trim());
        } catch (RuntimeException e) {
            try {
                return LocalDateTime.parse(s.trim().replace(' ', 'T')).atZone(LIMA).toOffsetDateTime();
            } catch (RuntimeException ex) {
                return null;
            }
        }
    }
}
