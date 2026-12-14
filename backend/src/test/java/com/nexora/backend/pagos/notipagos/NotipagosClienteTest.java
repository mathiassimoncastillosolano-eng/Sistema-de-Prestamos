package com.nexora.backend.pagos.notipagos;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.nexora.backend.pagos.notipagos.NotipagosTipos.Falla;
import com.nexora.backend.pagos.notipagos.NotipagosTipos.Resultado;
import com.sun.net.httpserver.HttpServer;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** Cliente de NotiPagos contra un servidor HTTP CONTROLADO (sin llaves reales ni pagos). */
class NotipagosClienteTest {

    private static final String LLAVE = "LLAVE-DE-PRUEBA-NO-REAL";
    private static final BigDecimal QUINCE = new BigDecimal("15.00");
    private static final String UNO = "{\"ok\":true,\"encontrado\":true,\"coincidencias\":1,\"hay_mas\":false,\"data\":[{\"id\":991,"
            + "\"hash_unico\":\"abc\",\"tipo\":\"yape\",\"banco\":\"Yape\",\"monto\":15.00,\"moneda\":\"PEN\",\"remitente\":\"Maria L. Q.\","
            + "\"codigo_seg\":\"071\",\"fecha_notif\":\"2026-12-08T19:00:00-05:00\",\"recibido_at\":\"2026-12-08 19:00:03\","
            + "\"empresa\":{\"id\":\"EMP-1\",\"nombre\":\"Local\"},\"campo_nuevo\":{\"x\":1}}]}";

    private HttpServer srv;
    private String base;
    private volatile int status = 200;
    private volatile String body = "";
    private volatile long demora = 0;
    private volatile int[] secuencia = null;
    private final AtomicInteger llamadas = new AtomicInteger();
    private volatile String ultimaQuery;
    private volatile String ultimaAuth;

    @BeforeEach
    void levantar() throws Exception {
        srv = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        srv.createContext("/api/ext/v1/pagos/verificar.php", ex -> {
            int n = llamadas.incrementAndGet();
            ultimaQuery = ex.getRequestURI().getRawQuery();
            ultimaAuth = ex.getRequestHeaders().getFirst("Authorization");
            try {
                if (demora > 0) {
                    Thread.sleep(demora);
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            int[] sec = secuencia;
            int st = sec != null && n <= sec.length ? sec[n - 1] : status;
            byte[] b = (sec != null && n <= sec.length ? "oops" : body).getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(st, b.length);
            ex.getResponseBody().write(b);
            ex.close();
        });
        srv.start();
        base = "http://127.0.0.1:" + srv.getAddress().getPort() + "/api/ext/v1/";
    }

    @AfterEach
    void bajar() {
        srv.stop(0);
    }

    private NotipagosCliente cliente(String empresa) {
        return new NotipagosCliente(new NotipagosConfiguracion(base, LLAVE, empresa, "yape", 500, 600), true);
    }

    @Test
    void operacion_encontrada_se_normaliza_y_la_consulta_lleva_los_parametros_del_contrato() {
        body = UNO;
        Resultado r = cliente("EMP-1").buscar(QUINCE, "071", 1440);
        assertTrue(r.ok());
        assertEquals(1, r.candidatos().size());
        var c = r.candidatos().get(0);
        assertEquals("991", c.id());
        assertEquals("abc", c.hashUnico());
        assertEquals("071", c.codigoSeg(), "conserva los ceros a la izquierda");
        assertEquals(QUINCE, c.monto());
        assertEquals("Maria L. Q.", c.remitente());
        assertEquals(OffsetDateTime.parse("2026-12-08T19:00:00-05:00"), c.fechaNotif());
        assertEquals("Bearer " + LLAVE, ultimaAuth);
        for (String p : new String[] {"monto=15.00", "codigo=071", "tipo=yape", "empresa_id=EMP-1", "minutos=1440", "tolerancia=0"}) {
            assertTrue(ultimaQuery.contains(p), p);
        }
        assertFalse(String.valueOf(r).contains("LLAVE"), "la llave no aparece en el resultado");
    }

    @Test
    void sin_empresa_configurada_no_envia_empresa_id_y_los_minutos_se_acotan_a_1440() {
        body = UNO;
        cliente(null).buscar(QUINCE, "071", 99_999);
        assertFalse(ultimaQuery.contains("empresa_id"));
        assertTrue(ultimaQuery.contains("minutos=1440"));
        cliente(" ").buscar(QUINCE, "071", 0);
        assertFalse(ultimaQuery.contains("empresa_id"));
        assertTrue(ultimaQuery.contains("minutos=1"));
    }

    @Test
    void sin_resultados_devuelve_lista_vacia_y_hay_mas_se_respeta() {
        body = "{\"ok\":true,\"encontrado\":false,\"coincidencias\":0,\"hay_mas\":false,\"data\":[]}";
        Resultado r = cliente(null).buscar(QUINCE, "071", 60);
        assertTrue(r.ok());
        assertTrue(r.candidatos().isEmpty());
        String d1 = "{\"id\":1,\"monto\":15.00,\"codigo_seg\":\"071\"}";
        String d2 = "{\"id\":2,\"monto\":15.00,\"codigo_seg\":\"071\"}";
        body = "{\"ok\":true,\"coincidencias\":2,\"hay_mas\":true,\"data\":[" + d1 + "," + d2 + "]}";
        r = cliente(null).buscar(QUINCE, "071", 60);
        assertEquals(2, r.candidatos().size());
        assertTrue(r.hayMas());
    }

    @Test
    void errores_http_se_traducen_a_fallas() {
        NotipagosCliente p = cliente(null);
        status = 401;
        body = "{\"ok\":false,\"code\":\"no_autorizado\",\"error\":\"x\"}";
        assertEquals(Falla.CREDENCIAL_INVALIDA, p.buscar(QUINCE, "071", 60).falla());
        status = 402;
        assertEquals(Falla.PLAN_SIN_PERMISO, p.buscar(QUINCE, "071", 60).falla());
        status = 403;
        body = "{\"ok\":false,\"code\":\"empresa_invalida\",\"error\":\"x\"}";
        assertEquals(Falla.LOCAL_NO_AUTORIZADO, p.buscar(QUINCE, "071", 60).falla());
        body = "{\"ok\":false,\"code\":\"otro\"}";
        assertEquals(Falla.PLAN_SIN_PERMISO, p.buscar(QUINCE, "071", 60).falla());
        status = 429;
        body = "{\"ok\":false,\"code\":\"rate\",\"wait_seconds\":12}";
        Resultado r = p.buscar(QUINCE, "071", 60);
        assertEquals(Falla.LIMITE, r.falla());
        assertEquals(12, r.esperaSegundos());
        status = 400;
        assertEquals(Falla.PETICION_INVALIDA, p.buscar(QUINCE, "071", 60).falla());
        status = 404;
        assertEquals(Falla.ERROR_HTTP, p.buscar(QUINCE, "071", 60).falla());
    }

    @Test
    void sin_codigo_busca_solo_por_monto_en_todos_los_medios_y_acepta_operaciones_sin_codigo() {
        body = "{\"ok\":true,\"data\":[{\"id\":7,\"tipo\":\"plin\",\"monto\":15.00,\"remitente\":\"Juan P.\","
                + "\"fecha_notif\":\"2026-12-08T19:00:00-05:00\"}]}";
        Resultado r = cliente(null).buscar(QUINCE, null, 60);
        assertTrue(r.ok());
        assertEquals("7", r.candidatos().get(0).id());
        assertEquals("plin", r.candidatos().get(0).tipo());
        assertEquals(null, r.candidatos().get(0).codigoSeg());
        assertTrue(ultimaQuery.contains("monto=15.00"));
        assertFalse(ultimaQuery.contains("codigo="), "sin código no se envía");
        assertFalse(ultimaQuery.contains("tipo="), "sin código se busca en todos los medios");
    }

    @Test
    void respuestas_fuera_de_contrato_no_se_aceptan() {
        NotipagosCliente p = cliente(null);
        body = "<html>";
        assertEquals(Falla.RESPUESTA_INVALIDA, p.buscar(QUINCE, "071", 60).falla());
        body = "{\"ok\":true,\"data\":[{\"monto\":15.00}]}";
        assertEquals(Falla.CONTRATO_INESPERADO, p.buscar(QUINCE, "071", 60).falla(), "sin id ni hash");
        body = "{\"ok\":true,\"data\":[{\"id\":1,\"monto\":15.00,\"codigo_seg\":71}]}";
        assertEquals(Falla.CONTRATO_INESPERADO, p.buscar(QUINCE, "071", 60).falla(), "código numérico pierde ceros");
        body = "{\"ok\":true}";
        assertEquals(Falla.CONTRATO_INESPERADO, p.buscar(QUINCE, "071", 60).falla());
        body = "{\"ok\":false,\"data\":[]}";
        assertEquals(Falla.CONTRATO_INESPERADO, p.buscar(QUINCE, "071", 60).falla());
    }

    @Test
    void reintenta_una_vez_ante_5xx_y_no_ante_timeout() {
        NotipagosCliente p = cliente(null);
        body = UNO;
        secuencia = new int[] {503};
        assertTrue(p.buscar(QUINCE, "071", 60).ok());
        assertEquals(2, llamadas.get());
        secuencia = new int[] {503, 503};
        llamadas.set(0);
        assertEquals(Falla.ERROR_HTTP, p.buscar(QUINCE, "071", 60).falla());
        assertEquals(2, llamadas.get());
        secuencia = null;
        demora = 1500;
        llamadas.set(0);
        assertEquals(Falla.TIMEOUT, p.buscar(QUINCE, "071", 60).falla());
        assertEquals(1, llamadas.get());
        demora = 0;
    }

    @Test
    void sin_llave_o_sin_https_no_consulta() {
        body = UNO;
        var sinLlave = new NotipagosClienteTestAcceso(new NotipagosConfiguracion(base, " ", null, "yape", 500, 600));
        assertEquals(Falla.SIN_CONFIGURACION, sinLlave.buscar());
        // El cliente de producción exige https: http (aunque sea local) se rechaza.
        var http = new NotipagosCliente(new NotipagosConfiguracion(base, LLAVE, null, "yape", 500, 600));
        assertEquals(Falla.SIN_CONFIGURACION, http.buscar(QUINCE, "071", 60).falla());
        assertEquals(0, llamadas.get());
    }

    @Test
    void configuracion_valida_lo_necesario_y_nunca_expone_la_llave() {
        var ok = new NotipagosConfiguracion("https://panel.notipagos.net.pe/api/ext/v1", LLAVE, null, null, 5000, 10000);
        assertNull(ok.problema());
        assertTrue(ok.configurada());
        assertEquals("https://panel.notipagos.net.pe/api/ext/v1/", ok.baseUrl());
        assertEquals("yape", ok.tipoYape());
        assertFalse(ok.toString().contains(LLAVE));
        assertTrue(new NotipagosConfiguracion("https://a.pe/", "", null, "yape", 5000, 10000).problema().contains("NOTIPAGOS_API_KEY"));
        assertTrue(new NotipagosConfiguracion("http://a.pe/", LLAVE, null, "yape", 5000, 10000).problema().contains("https"));
        assertTrue(new NotipagosConfiguracion("https://a.pe/", LLAVE, null, "yape", 0, 0).problema().contains("espera"));
    }

    @Test
    void lector_json_conserva_decimales_y_rechaza_json_roto() {
        assertEquals(new BigDecimal("1.50"), ((Map<?, ?>) JsonLector.leer("{\"a\":1.50,\"b\":[true,null,\"x\\u00e9\"]}")).get("a"));
        assertThrows(IllegalArgumentException.class, () -> JsonLector.leer("{\"a\":"));
    }

    /** Acceso al cliente de pruebas sin repetir parámetros. */
    private static final class NotipagosClienteTestAcceso {
        private final NotipagosCliente c;

        NotipagosClienteTestAcceso(NotipagosConfiguracion cfg) {
            this.c = new NotipagosCliente(cfg, true);
        }

        Falla buscar() {
            return c.buscar(QUINCE, "071", 60).falla();
        }
    }
}
