package com.nexora.backend.pagos.yape;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import org.junit.jupiter.api.Test;

import com.nexora.backend.pagos.yape.YapeTipos.*;
import com.sun.net.httpserver.HttpServer;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.*;
import java.util.concurrent.atomic.*;

/** Adaptadores de Yape: contrato NotiPagos contra un servidor HTTP CONTROLADO (sin llaves reales ni pagos), modos y fixtures. */
class ProveedorYapeTest {
    static void eq(String n, Object a, Object b) { assertEquals(b, a, n); }
    static volatile int status = 200; static volatile String body = ""; static volatile long demora = 0;
    static final AtomicInteger llamadas = new AtomicInteger(); static volatile String ultimaQuery, ultimaAuth;
    static volatile int[] secuencia = null;

    @Test
    void contratoModosYSimulacion() throws Exception {
        HttpServer srv = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        srv.createContext("/api/ext/v1/pagos/verificar.php", ex -> {
            int n = llamadas.incrementAndGet();
            ultimaQuery = ex.getRequestURI().getRawQuery(); ultimaAuth = ex.getRequestHeaders().getFirst("Authorization");
            try { if (demora > 0) Thread.sleep(demora); } catch (Exception e) {}
            int st = (secuencia != null && n <= secuencia.length) ? secuencia[n - 1] : status;
            byte[] b = (st >= 500 && secuencia != null && n <= secuencia.length ? "oops" : body).getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(st, b.length); ex.getResponseBody().write(b); ex.close();
        });
        srv.start();
        String base = "http://127.0.0.1:" + srv.getAddress().getPort() + "/api/ext/v1/";
        Map<String,String> llaves = Map.of("DEFAULT", "LLAVE-DE-PRUEBA-NO-REAL");
        ConfiguracionYape cfg = new ConfiguracionYape("REAL", base, "yape", 15, 500, 600, llaves::get, true);
        // la config con http NO es válida para real (exige https): se prueba el adaptador con bandera de pruebas
        eq("cfg http mal", cfg.efectivo(), ConfiguracionYape.Efectivo.MAL_CONFIGURADO);
        ProveedorYapeHttp p = new ProveedorYapeHttp(cfg, true);
        Consulta c = new Consulta("R1", "EMP-1", "DEFAULT", new BigDecimal("15.00"), "071", 15);
        String uno = "{\"ok\":true,\"encontrado\":true,\"coincidencias\":1,\"hay_mas\":false,\"data\":[{\"id\":991,\"hash_unico\":\"abc\",\"tipo\":\"yape\",\"banco\":\"Yape\",\"monto\":15.00,\"moneda\":\"PEN\",\"remitente\":\"Maria L. Q.\",\"codigo_seg\":\"071\",\"fecha_notif\":\"2026-12-08T19:00:00-05:00\",\"recibido_at\":\"2026-12-08 19:00:03\",\"empresa\":{\"id\":\"EMP-1\",\"nombre\":\"Local\"},\"campo_nuevo\":{\"x\":1}}]}";
        body = uno; Resultado r = p.verificar(c);
        eq("encontrado", r.estado(), Estado.ENCONTRADO);
        eq("ceros", r.candidatos().get(0).codigoSeg(), "071");
        eq("monto", r.candidatos().get(0).monto(), new BigDecimal("15.00"));
        eq("id", r.candidatos().get(0).pagoExternoId(), "991");
        eq("empresa", r.candidatos().get(0).negocioExternoId(), "EMP-1");
        eq("bearer", ultimaAuth, "Bearer LLAVE-DE-PRUEBA-NO-REAL");
        for (String s : new String[]{"monto=15.00","codigo=071","tipo=yape","empresa_id=EMP-1","minutos=15","tolerancia=0"})
            eq("param " + s, ultimaQuery.contains(s), true);
        eq("sin llave en resultado", String.valueOf(r).contains("LLAVE"), false);
        eq("sin llave en toString cfg", cfg.toString().contains("LLAVE"), false);
        // 401 402 403 429 400 404
        status = 401; body = "{\"ok\":false,\"code\":\"no_autorizado\",\"error\":\"x\"}"; eq("401", p.verificar(c).falla(), Falla.CREDENCIAL_INVALIDA);
        status = 402; eq("402", p.verificar(c).falla(), Falla.PLAN_SIN_PERMISO);
        status = 403; body = "{\"ok\":false,\"code\":\"empresa_invalida\",\"error\":\"x\"}"; eq("403 empresa", p.verificar(c).falla(), Falla.LOCAL_NO_AUTORIZADO);
        body = "{\"ok\":false,\"code\":\"otro\"}"; eq("403 otro", p.verificar(c).falla(), Falla.PLAN_SIN_PERMISO);
        status = 429; body = "{\"ok\":false,\"code\":\"rate\",\"wait_seconds\":12}"; r = p.verificar(c); eq("429", r.falla(), Falla.LIMITE); eq("espera", r.esperaSegundos(), 12);
        status = 400; eq("400", p.verificar(c).falla(), Falla.PETICION_INVALIDA);
        status = 404; eq("404", p.verificar(c).falla(), Falla.ERROR_HTTP);
        // no JSON y contrato
        status = 200; body = "<html>"; eq("no json", p.verificar(c).falla(), Falla.RESPUESTA_INVALIDA);
        body = "{\"ok\":true,\"data\":[{\"id\":1,\"monto\":15.00}]}"; eq("sin codigo_seg", p.verificar(c).falla(), Falla.CONTRATO_INESPERADO);
        body = "{\"ok\":true,\"data\":[{\"id\":1,\"monto\":15.00,\"codigo_seg\":71}]}"; eq("codigo numerico", p.verificar(c).falla(), Falla.CONTRATO_INESPERADO);
        body = "{\"ok\":true}"; eq("sin data", p.verificar(c).falla(), Falla.CONTRATO_INESPERADO);
        body = "{\"ok\":false,\"data\":[]}"; eq("ok false", p.verificar(c).falla(), Falla.CONTRATO_INESPERADO);
        // no encontrado
        body = "{\"ok\":true,\"encontrado\":false,\"coincidencias\":0,\"hay_mas\":false,\"data\":[]}"; eq("no encontrado", p.verificar(c).estado(), Estado.NO_ENCONTRADO);
        // varias y hay_mas
        String d1 = "{\"id\":1,\"monto\":15.00,\"codigo_seg\":\"071\",\"empresa\":\"EMP-1\"}", d2 = "{\"id\":2,\"monto\":15.00,\"codigo_seg\":\"071\",\"empresa\":\"EMP-1\"}";
        body = "{\"ok\":true,\"coincidencias\":2,\"hay_mas\":false,\"data\":[" + d1 + "," + d2 + "]}"; eq("varios", p.verificar(c).estado(), Estado.VARIOS);
        body = "{\"ok\":true,\"coincidencias\":1,\"hay_mas\":true,\"data\":[" + d1 + "]}"; eq("hay mas", p.verificar(c).estado(), Estado.VARIOS);
        // reintento 5xx -> exito
        body = uno; secuencia = new int[]{503}; llamadas.set(0); r = p.verificar(c); eq("reintento", r.estado(), Estado.ENCONTRADO); eq("2 llamadas", llamadas.get(), 2);
        secuencia = new int[]{503, 503}; llamadas.set(0); eq("5xx persistente", p.verificar(c).falla(), Falla.ERROR_HTTP); eq("max 2 intentos", llamadas.get(), 2);
        secuencia = null;
        // timeout sin reintento
        demora = 1500; llamadas.set(0); eq("timeout", p.verificar(c).falla(), Falla.TIMEOUT); eq("timeout sin reintentos", llamadas.get(), 1); demora = 0;
        // https obligatorio en el adaptador de produccion
        ConfiguracionYape cfgHttp = new ConfiguracionYape("REAL", base, "yape", 15, 500, 600, llaves::get, true);
        eq("http rechazado", new ProveedorYapeHttp(cfgHttp).verificar(c).falla(), Falla.SIN_CONFIGURACION);
        // sin llave
        eq("sin llave", p.verificar(new Consulta("R1","EMP-1","OTRA",new BigDecimal("15.00"),"071",15)).falla(), Falla.SIN_CONFIGURACION);
        eq("sin local", p.verificar(new Consulta("R1",null,"DEFAULT",new BigDecimal("15.00"),"071",15)).falla(), Falla.SIN_CONFIGURACION);
        srv.stop(0);

        // ---- modos
        var E = ConfiguracionYape.Efectivo.class;
        eq("auto sin nada", ConfiguracionYape.evaluar(ConfiguracionYape.Solicitado.AUTO, "https://panel.notipagos.net.pe/api/ext/v1/", false, 15, 3000, 5000).efectivo(), ConfiguracionYape.Efectivo.SIMULADO);
        eq("auto completa", ConfiguracionYape.evaluar(ConfiguracionYape.Solicitado.AUTO, "https://panel.notipagos.net.pe/api/ext/v1/", true, 15, 3000, 5000).efectivo(), ConfiguracionYape.Efectivo.REAL);
        eq("auto parcial (sin timeouts)", ConfiguracionYape.evaluar(ConfiguracionYape.Solicitado.AUTO, "https://panel.notipagos.net.pe/api/ext/v1/", true, 15, 0, 0).efectivo(), ConfiguracionYape.Efectivo.MAL_CONFIGURADO);
        eq("real sin llave", ConfiguracionYape.evaluar(ConfiguracionYape.Solicitado.REAL, "https://panel.notipagos.net.pe/api/ext/v1/", false, 15, 3000, 5000).efectivo(), ConfiguracionYape.Efectivo.MAL_CONFIGURADO);
        eq("real http", ConfiguracionYape.evaluar(ConfiguracionYape.Solicitado.REAL, "http://x/", true, 15, 3000, 5000).efectivo(), ConfiguracionYape.Efectivo.MAL_CONFIGURADO);
        eq("simulado ignora llaves", ConfiguracionYape.evaluar(ConfiguracionYape.Solicitado.SIMULADO, "", true, 0, 0, 0).efectivo(), ConfiguracionYape.Efectivo.SIMULADO);
        eq("valor invalido", new ConfiguracionYape("TAL", "https://a/", "yape", 15, 3000, 5000, k -> null, false).efectivo(), ConfiguracionYape.Efectivo.MAL_CONFIGURADO);
        eq("vacio=AUTO", new ConfiguracionYape("", "https://a.pe/", "yape", 15, 3000, 5000, k -> null, false).efectivo(), ConfiguracionYape.Efectivo.SIMULADO);

        // ---- simulado
        List<ProveedorYapeSimulado.Fixture> fx = List.of(
            new ProveedorYapeSimulado.Fixture("SIM-RECEPTOR","SIM-PAGO-1","h1",new BigDecimal("15.00"),"482","Maria L. Q.",2,null,null),
            new ProveedorYapeSimulado.Fixture("SIM-RECEPTOR","SIM-PAGO-2","h2",new BigDecimal("135.00"),"071","Maria L. Q.",3,null,null),
            new ProveedorYapeSimulado.Fixture("SIM-RECEPTOR","SIM-PAGO-10","h10",new BigDecimal("50.00"),"123","A",3,null,null),
            new ProveedorYapeSimulado.Fixture("SIM-RECEPTOR","SIM-PAGO-11","h11",new BigDecimal("50.00"),"123","B",9,null,null),
            new ProveedorYapeSimulado.Fixture("SIM-OTRO","SIM-PAGO-20","h20",new BigDecimal("25.00"),"456","C",2,null,null),
            new ProveedorYapeSimulado.Fixture("SIM-RECEPTOR","SIM-PAGO-30","h30",new BigDecimal("40.00"),"777","D",40,null,null),
            new ProveedorYapeSimulado.Fixture("SIM-RECEPTOR","SIM-PAGO-92","h92",new BigDecimal("91.02"),"902",null,1,"LIMITE",30));
        ProveedorYapeSimulado.Fixtures f = (m, cod) -> fx.stream().filter(x -> x.monto().compareTo(m) == 0 && x.codigoSeg().equals(cod)).toList();
        ProveedorYapeSimulado s = new ProveedorYapeSimulado(f, Clock.systemUTC());
        Function<String,Consulta> q = null;
        Consulta c1 = new Consulta("SIM","SIM-RECEPTOR","DEFAULT",new BigDecimal("15.00"),"482",15);
        eq("sim encontrado", s.verificar(c1).estado(), Estado.ENCONTRADO);
        eq("sim ceros", s.verificar(new Consulta("SIM","SIM-RECEPTOR","DEFAULT",new BigDecimal("135.00"),"071",15)).estado(), Estado.ENCONTRADO);
        eq("sim codigo incorrecto", s.verificar(new Consulta("SIM","SIM-RECEPTOR","DEFAULT",new BigDecimal("15.00"),"483",15)).estado(), Estado.NO_ENCONTRADO);
        eq("sim 71 != 071", s.verificar(new Consulta("SIM","SIM-RECEPTOR","DEFAULT",new BigDecimal("135.00"),"710",15)).estado(), Estado.NO_ENCONTRADO);
        eq("sim monto incorrecto", s.verificar(new Consulta("SIM","SIM-RECEPTOR","DEFAULT",new BigDecimal("15.01"),"482",15)).estado(), Estado.NO_ENCONTRADO);
        Resultado v = s.verificar(new Consulta("SIM","SIM-RECEPTOR","DEFAULT",new BigDecimal("50.00"),"123",15)); eq("sim varios", v.estado(), Estado.VARIOS); eq("sim 2", v.candidatos().size(), 2);
        eq("sim identidades distintas", v.candidatos().get(0).pagoExternoId().equals(v.candidatos().get(1).pagoExternoId()), false);
        eq("sim con ventana 5 min solo 1 (aun ambiguo no)", s.verificar(new Consulta("SIM","SIM-RECEPTOR","DEFAULT",new BigDecimal("50.00"),"123",5)).estado(), Estado.ENCONTRADO);
        eq("sim retraso fuera de ventana", s.verificar(new Consulta("SIM","SIM-RECEPTOR","DEFAULT",new BigDecimal("40.00"),"777",15)).estado(), Estado.NO_ENCONTRADO);
        eq("sim retraso con ventana amplia", s.verificar(new Consulta("SIM","SIM-RECEPTOR","DEFAULT",new BigDecimal("40.00"),"777",60)).estado(), Estado.ENCONTRADO);
        Resultado l = s.verificar(new Consulta("SIM","SIM-RECEPTOR","DEFAULT",new BigDecimal("91.02"),"902",15)); eq("sim limite", l.falla(), Falla.LIMITE); eq("sim espera", l.esperaSegundos(), 30);
        // cuenta incorrecta: el evaluador la rechaza
        Resultado otra = s.verificar(new Consulta("SIM","SIM-RECEPTOR","DEFAULT",new BigDecimal("25.00"),"456",15));
        eq("cuenta incorrecta llega", otra.estado(), Estado.ENCONTRADO);
        Consulta cOtra = new Consulta("SIM","SIM-RECEPTOR","DEFAULT",new BigDecimal("25.00"),"456",15);
        eq("evaluador rechaza otro local", EvaluadorCandidatos.evaluar(otra, cOtra, "yape", "SIM-RECEPTOR").veredicto(), EvaluadorCandidatos.Veredicto.RECEPTOR_NO_AUTORIZADO);
        eq("evaluador acepta", EvaluadorCandidatos.evaluar(s.verificar(c1), c1, "yape", "SIM-RECEPTOR").veredicto(), EvaluadorCandidatos.Veredicto.ACEPTADO);
        eq("evaluador varios", EvaluadorCandidatos.evaluar(v, new Consulta("SIM","SIM-RECEPTOR","DEFAULT",new BigDecimal("50.00"),"123",15), "yape", "SIM-RECEPTOR").veredicto(), EvaluadorCandidatos.Veredicto.VARIOS);
        // monto distinto en candidato (proveedor devuelve algo aproximado) -> contrato inesperado, nunca aceptado
        var aprox = Resultado.de(List.of(new Candidato("9","h",new BigDecimal("15.50"),"PEN","x","482",null,null,"SIM-RECEPTOR","yape")), false);
        eq("evaluador no acepta aproximado", EvaluadorCandidatos.evaluar(aprox, c1, "yape", "SIM-RECEPTOR").veredicto(), EvaluadorCandidatos.Veredicto.CONTRATO_INESPERADO);
        // json
        eq("json num", ((Map<?,?>) JsonLector.leer("{\"a\":1.50,\"b\":[true,null,\"x\\u00e9\"]}")).get("a"), new BigDecimal("1.50"));
        assertThrows(IllegalArgumentException.class, () -> JsonLector.leer("{\"a\":"));
    }
    interface Function<A,B> { B apply(A a); }
}
