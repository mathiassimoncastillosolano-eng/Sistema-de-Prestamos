package com.nexora.backend.pagos.notipagos;

import com.nexora.backend.pagos.notipagos.NotipagosTipos.Candidato;
import com.nexora.backend.pagos.notipagos.NotipagosTipos.ConsultaNotipagos;
import com.nexora.backend.pagos.notipagos.NotipagosTipos.Falla;
import com.nexora.backend.pagos.notipagos.NotipagosTipos.Resultado;
import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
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
 * Cliente HTTP del contrato publicado de NotiPagos (versión 2026-11-16): UNA consulta bajo demanda,
 * {@code GET pagos/verificar.php}. Solo responde si una operación recibida existe; no mueve dinero. No usa webhooks, widget,
 * list.php ni sincronización. La llave viaja solo en la cabecera Authorization y jamás en logs, errores ni resultados.
 *
 * <p>Parámetros enviados: monto (el único obligatorio del contrato), minutos, tolerancia=0, empresa_id si está configurado y,
 * solo cuando se conoce el código de seguridad de un Yape, codigo y tipo. Sin código (Plin, apps de bancos) se busca por monto
 * en todos los medios. La tolerancia de monto es siempre 0: la de ±2 minutos en la hora se aplica al comparar con la captura.
 */
public final class NotipagosCliente implements ConsultaNotipagos {

    private static final ZoneId LIMA = ZoneId.of("America/Lima");
    private static final int INTENTOS_MAX = 2;

    private final NotipagosConfiguracion cfg;
    private final HttpClient http;
    private final boolean permitirHttpLocal;

    public NotipagosCliente(NotipagosConfiguracion cfg) {
        this(cfg, false);
    }

    /**
     * @param permitirHttpLocal SOLO para pruebas con un servidor controlado: admite http únicamente contra 127.0.0.1/localhost.
     *                          En producción es siempre {@code false}: el acceso externo exige HTTPS verificado.
     */
    NotipagosCliente(NotipagosConfiguracion cfg, boolean permitirHttpLocal) {
        this.permitirHttpLocal = permitirHttpLocal;
        this.cfg = cfg;
        this.http = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(Math.max(100, cfg.connectTimeoutMs())))
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
    }

    @Override
    public Resultado buscar(BigDecimal monto, String codigo, int minutosAtras) {
        String llave = cfg.llave();
        if (llave == null) {
            return Resultado.error(Falla.SIN_CONFIGURACION, null, "No hay llave de NotiPagos configurada.");
        }
        URI destino;
        try {
            destino = URI.create(cfg.baseUrl());
        } catch (IllegalArgumentException e) {
            return Resultado.error(Falla.SIN_CONFIGURACION, null, "La URL de NotiPagos no es válida.");
        }
        boolean https = "https".equalsIgnoreCase(destino.getScheme());
        boolean local = permitirHttpLocal && "http".equalsIgnoreCase(destino.getScheme())
                && ("127.0.0.1".equals(destino.getHost()) || "localhost".equals(destino.getHost()));
        if (!https && !local) {
            return Resultado.error(Falla.SIN_CONFIGURACION, null, "El destino de NotiPagos debe ser HTTPS.");
        }
        int minutos = Math.max(1, Math.min(1440, minutosAtras));
        String query = "monto=" + enc(monto.setScale(2, RoundingMode.UNNECESSARY).toPlainString())
                + (codigo != null ? "&codigo=" + enc(codigo) + "&tipo=" + enc(cfg.tipoYape()) : "")
                + (cfg.empresaId() != null ? "&empresa_id=" + enc(cfg.empresaId()) : "")
                + "&minutos=" + minutos
                + "&tolerancia=0";
        URI uri = URI.create(cfg.baseUrl() + "pagos/verificar.php?" + query);
        HttpRequest req = HttpRequest.newBuilder(uri)
                .timeout(Duration.ofMillis(Math.max(100, cfg.readTimeoutMs())))
                .header("Authorization", "Bearer " + llave)
                .header("Accept", "application/json")
                .GET().build();

        Resultado ultimo = null;
        for (int intento = 1; intento <= INTENTOS_MAX; intento++) {
            try {
                HttpResponse<String> r = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
                if (r.statusCode() >= 500 && intento < INTENTOS_MAX) {
                    ultimo = Resultado.error(Falla.ERROR_HTTP, null, "NotiPagos respondió HTTP " + r.statusCode() + ".");
                    pausa();
                    continue;
                }
                return interpretar(r.statusCode(), r.body());
            } catch (HttpTimeoutException e) {
                return Resultado.error(Falla.TIMEOUT, null, "NotiPagos no respondió a tiempo.");
            } catch (IOException e) {
                ultimo = Resultado.error(Falla.CONEXION, null, "No se pudo conectar con NotiPagos.");
                if (intento < INTENTOS_MAX) {
                    pausa();
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return Resultado.error(Falla.CONEXION, null, "Consulta interrumpida.");
            }
        }
        return ultimo != null ? ultimo : Resultado.error(Falla.CONEXION, null, "No se pudo consultar NotiPagos.");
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
    static Resultado interpretar(int status, String body) {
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
            case 400 -> Resultado.error(Falla.PETICION_INVALIDA, null, "NotiPagos rechazó la consulta (400 " + code + ").");
            case 401 -> Resultado.error(Falla.CREDENCIAL_INVALIDA, null, "La llave de NotiPagos no es válida o fue revocada.");
            case 402 -> Resultado.error(Falla.PLAN_SIN_PERMISO, null, "El plan de NotiPagos está suspendido o no incluye esta consulta.");
            case 403 -> "empresa_invalida".equals(code)
                    ? Resultado.error(Falla.LOCAL_NO_AUTORIZADO, null, "La llave no puede consultar el local configurado (NOTIPAGOS_EMPRESA_ID).")
                    : Resultado.error(Falla.PLAN_SIN_PERMISO, null, "La llave no tiene permiso para esta consulta.");
            case 429 -> Resultado.error(Falla.LIMITE, espera, "Límite de consultas de NotiPagos alcanzado.");
            default -> Resultado.error(Falla.ERROR_HTTP, null, "NotiPagos respondió HTTP " + status + ".");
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
        // Solo los Yape traen código. Si llega, DEBE ser texto de tres dígitos: un número perdería los ceros iniciales.
        Object cs = m.get("codigo_seg");
        boolean sinCodigo = cs == null || cs instanceof String t && t.isBlank();
        String codigo = cs instanceof String t && t.matches("[0-9]{3}") ? t : null;
        if ((id == null && hash == null) || monto == null || (!sinCodigo && codigo == null)) {
            return null;
        }
        String remitente = m.get("remitente") instanceof String r && !r.isBlank() ? r : null;
        String moneda = m.get("moneda") instanceof String mo && !mo.isBlank() ? mo.toUpperCase() : "PEN";
        String tipo = m.get("tipo") instanceof String t ? t : "";
        return new Candidato(id != null ? id : hash, hash, monto, moneda, remitente, codigo,
                fecha(m.get("fecha_notif")), fecha(m.get("recibido_at")), tipo);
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
