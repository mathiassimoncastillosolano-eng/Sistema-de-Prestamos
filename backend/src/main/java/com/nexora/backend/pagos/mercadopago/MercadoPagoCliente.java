package com.nexora.backend.pagos.mercadopago;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.math.BigDecimal;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Habla con la API de Mercado Pago. Solo hace tres cosas: crear el link de pago (preferencia), consultar un pago por su id
 * y buscar los pagos de un cobro. El Access Token vive en el .env del servidor (MP_ACCESS_TOKEN), nunca en el navegador.
 */
@Component
public class MercadoPagoCliente {

    private static final Logger LOG = LoggerFactory.getLogger(MercadoPagoCliente.class);

    /** Lo que nos importa de un pago de Mercado Pago. */
    public record PagoMp(String id, String estado, BigDecimal monto, String moneda, String referenciaExterna) {
        public boolean aprobado() {
            return "approved".equals(estado) && "PEN".equals(moneda);
        }
    }

    private final RestClient api;
    private final boolean configurado;
    private final String urlNotificacion;
    private final ObjectMapper json = new ObjectMapper();

    public MercadoPagoCliente(@Value("${mercadopago.access-token:}") String token,
                              @Value("${mercadopago.url-notificacion:}") String urlNotificacion) {
        this.configurado = token != null && !token.isBlank();
        this.urlNotificacion = urlNotificacion;
        SimpleClientHttpRequestFactory fabrica = new SimpleClientHttpRequestFactory();
        fabrica.setConnectTimeout(Duration.ofSeconds(5));
        fabrica.setReadTimeout(Duration.ofSeconds(15));
        this.api = RestClient.builder()
                .baseUrl("https://api.mercadopago.com")
                .requestFactory(fabrica)
                .defaultHeader(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                .defaultHeader(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE)
                .build();
    }

    public boolean configurado() {
        return configurado;
    }

    /** Crea el link de pago por un monto fijo. {@code referencia} es el id de nuestro cobro: así sabemos a qué cobro pertenece. */
    public String crearLinkDePago(String referencia, String titulo, BigDecimal monto) {
        exigirConfiguracion();
        Map<String, Object> item = Map.of("title", titulo, "quantity", 1, "currency_id", "PEN", "unit_price", monto);
        Map<String, Object> cuerpo = new java.util.HashMap<>();
        cuerpo.put("items", List.of(item));
        cuerpo.put("external_reference", referencia);
        if (urlNotificacion != null && !urlNotificacion.isBlank()) {
            cuerpo.put("notification_url", urlNotificacion);
        }
        JsonNode r = llamar(() -> api.post().uri("/checkout/preferences")
                .contentType(MediaType.APPLICATION_JSON).body(cuerpo).retrieve().body(String.class));
        String link = r.path("init_point").asText("");
        if (link.isBlank()) {
            throw new PrestamoException(Codigo.MERCADOPAGO_NO_DISPONIBLE, "Mercado Pago no devolvió el link de pago.");
        }
        return link;
    }

    public PagoMp pago(String id) {
        exigirConfiguracion();
        return aPago(llamar(() -> api.get().uri("/v1/payments/{id}", id).retrieve().body(String.class)));
    }

    /** Todos los pagos que Mercado Pago tiene registrados con nuestra referencia de cobro. */
    public List<PagoMp> pagosDe(String referencia) {
        exigirConfiguracion();
        JsonNode r = llamar(() -> api.get()
                .uri(u -> u.path("/v1/payments/search").queryParam("external_reference", referencia).build())
                .retrieve().body(String.class));
        List<PagoMp> lista = new ArrayList<>();
        for (JsonNode p : r.path("results")) {
            lista.add(aPago(p));
        }
        return lista;
    }

    private PagoMp aPago(JsonNode p) {
        return new PagoMp(p.path("id").asText(), p.path("status").asText(),
                p.path("transaction_amount").decimalValue(), p.path("currency_id").asText(), p.path("external_reference").asText());
    }

    private void exigirConfiguracion() {
        if (!configurado) {
            throw new PrestamoException(Codigo.MERCADOPAGO_NO_DISPONIBLE,
                    "Mercado Pago no está configurado en el servidor (falta MP_ACCESS_TOKEN).");
        }
    }

    private JsonNode llamar(java.util.function.Supplier<String> peticion) {
        try {
            return json.readTree(peticion.get());
        } catch (RestClientException | com.fasterxml.jackson.core.JsonProcessingException e) {
            LOG.warn("Error al llamar a Mercado Pago: {}", e.getMessage());
            throw new PrestamoException(Codigo.MERCADOPAGO_NO_DISPONIBLE, "No se pudo conectar con Mercado Pago. Inténtalo de nuevo.");
        }
    }
}
