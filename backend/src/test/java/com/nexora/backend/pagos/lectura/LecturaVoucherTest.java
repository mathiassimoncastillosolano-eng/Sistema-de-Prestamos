package com.nexora.backend.pagos.lectura;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nexora.backend.autenticacion.entidades.Agencia;
import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PrestamoBase;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import com.nexora.backend.prestamos.servicios.PrestamoConsultaServicio;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDate;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

/** Lectura de vouchers con IA, contra un servidor local que imita a OpenAI (nunca se llama a la API real). */
class LecturaVoucherTest {

    private static final byte[] PDF = "%PDF-1.4 voucher de prueba".getBytes();
    private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A};
    private final ObjectMapper json = new ObjectMapper();

    private static LectorVoucherOpenAI lector(URI destino) {
        return new LectorVoucherOpenAI("llave-de-prueba", "modelo-de-prueba", destino, Duration.ofSeconds(5));
    }

    private String respuesta(String texto) throws IOException {
        return json.writeValueAsString(Map.of("status", "completed", "output",
                new Object[] {Map.of("type", "message", "content", new Object[] {Map.of("type", "output_text", "text", texto)})}));
    }

    @Test
    void enviaElArchivoYDevuelveLosDatosLeidos() throws IOException {
        AtomicReference<String> cuerpo = new AtomicReference<>();
        AtomicReference<String> autorizacion = new AtomicReference<>();
        byte[] salida = respuesta("""
                {"esComprobante":true,"medio":"Yape","emisorNombre":"Ana Pérez","monto":150.50,"moneda":"PEN",
                 "numeroOperacion":"00123","otrosDatos":[{"etiqueta":"Código de seguridad","valor":"123"}],"observaciones":[]}
                """).getBytes(StandardCharsets.UTF_8);
        HttpServer servidor = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        servidor.createContext("/", x -> {
            autorizacion.set(x.getRequestHeaders().getFirst("Authorization"));
            cuerpo.set(new String(x.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            x.sendResponseHeaders(200, salida.length);
            x.getResponseBody().write(salida);
            x.close();
        });
        servidor.start();
        try {
            URI destino = URI.create("http://127.0.0.1:" + servidor.getAddress().getPort() + "/");
            LecturaVoucher l = lector(destino).leer(PNG, "image/png");
            assertEquals("Ana Pérez", l.emisorNombre());
            assertEquals("00123", l.numeroOperacion());
            assertEquals("150.50", l.monto().setScale(2).toPlainString());
            assertEquals("123", l.otrosDatos().get(0).valor());
            assertNull(l.destinatarioNombre());
        } finally {
            servidor.stop(0);
        }
        assertEquals("Bearer llave-de-prueba", autorizacion.get());
        var enviado = json.readTree(cuerpo.get());
        assertEquals("modelo-de-prueba", enviado.path("model").asText());
        assertEquals(false, enviado.path("store").asBoolean(true));
        assertTrue(enviado.path("input").path(0).path("content").path(1).path("image_url").asText().startsWith("data:image/png;base64,"));
    }

    @Test
    void elPdfViajaComoArchivo() {
        var parte = json.valueToTree(lector(URI.create("http://127.0.0.1:1/")).cuerpo(PDF, "application/pdf"))
                .path("input").path(0).path("content").path(1);
        assertEquals("input_file", parte.path("type").asText());
        assertTrue(parte.path("file_data").asText().startsWith("data:application/pdf;base64,"));
    }

    @Test
    void sinLlaveOModeloSeExplicaQueFaltaConfigurar() {
        var sinLlave = new LectorVoucherOpenAI("", "modelo", URI.create("http://127.0.0.1:1/"), Duration.ofSeconds(1));
        var e = assertThrows(PrestamoException.class, () -> sinLlave.leer(PNG, "image/png"));
        assertEquals(Codigo.LECTURA_NO_CONFIGURADA, e.getCodigo());
    }

    @Test
    void losErroresDeOpenAiNoFiltranSuMensaje() {
        var e = assertThrows(PrestamoException.class, () -> lector(URI.create("http://127.0.0.1:1/"))
                .interpretar(401, "{\"error\":{\"message\":\"Incorrect API key sk-abc\",\"code\":\"invalid_api_key\"}}"));
        assertEquals(Codigo.LECTURA_FALLIDA, e.getCodigo());
        assertTrue(!e.getMessage().contains("sk-abc"));
    }

    @Test
    void respuestaIncompletaOSinTextoEsUnFallo() {
        var l = lector(URI.create("http://127.0.0.1:1/"));
        assertThrows(PrestamoException.class, () -> l.interpretar(200, "{\"status\":\"incomplete\",\"output\":[]}"));
        assertThrows(PrestamoException.class, () -> l.interpretar(200, "no es json"));
    }

    @Test
    void soloElAsesorDeLaSucursalYNuncaUnExtrajudicial() {
        PagoRepositorio pagos = mock(PagoRepositorio.class);
        PrestamoConsultaServicio consultas = mock(PrestamoConsultaServicio.class);
        LectorVoucherOpenAI ia = mock(LectorVoucherOpenAI.class);
        var servicio = new LecturaVoucherServicio(pagos, consultas, ia);
        UUID agenciaId = UUID.randomUUID();
        var prestamo = new PrestamoBase(UUID.randomUUID(), 1001, agenciaId, "Agencia", UUID.randomUUID(), "Vigente", LocalDate.of(2025, 1, 1));
        when(pagos.prestamo(prestamo.id())).thenReturn(Optional.of(prestamo));
        Agencia agencia = mock(Agencia.class);
        when(agencia.getId()).thenReturn(agenciaId);
        Perfil asesor = mock(Perfil.class);
        when(asesor.getRol()).thenReturn("asesor");
        when(asesor.getAgencia()).thenReturn(agencia);
        Perfil gerencia = mock(Perfil.class);
        when(gerencia.getRol()).thenReturn("gerencia");

        assertEquals(Codigo.SIN_PERMISO,
                assertThrows(PrestamoException.class, () -> servicio.leer(gerencia, prestamo.id(), PNG)).getCodigo());
        when(consultas.estadoCliente(prestamo.clienteId())).thenReturn("EXTRAJUDICIAL");
        assertEquals(Codigo.CLIENTE_EXTRAJUDICIAL,
                assertThrows(PrestamoException.class, () -> servicio.leer(asesor, prestamo.id(), PNG)).getCodigo());
        when(consultas.estadoCliente(prestamo.clienteId())).thenReturn("ACTIVO");
        assertEquals(Codigo.VOUCHER_ARCHIVO_INVALIDO,
                assertThrows(PrestamoException.class, () -> servicio.leer(asesor, prestamo.id(), "texto".getBytes())).getCodigo());
        verify(ia, never()).leer(any(), any());
    }
}
