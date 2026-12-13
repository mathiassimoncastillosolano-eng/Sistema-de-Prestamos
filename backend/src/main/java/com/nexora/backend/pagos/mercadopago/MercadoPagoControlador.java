package com.nexora.backend.pagos.mercadopago;

import com.fasterxml.jackson.databind.JsonNode;
import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.dto.PagoDtos.CobroRespuesta;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.math.BigDecimal;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api")
public class MercadoPagoControlador {

    public record SolicitudLink(BigDecimal monto) { }

    public record LinkRespuesta(String url) { }

    private final MercadoPagoServicio servicio;

    public MercadoPagoControlador(MercadoPagoServicio servicio) {
        this.servicio = servicio;
    }

    /** El asesor pide el link de pago (se muestra como QR al cliente). */
    @PostMapping("/cobros/{cobroId}/mercadopago")
    public LinkRespuesta crearLink(@RequestAttribute("nexora.perfil") Perfil asesor, @PathVariable UUID cobroId,
                                   @RequestBody SolicitudLink solicitud) {
        return new LinkRespuesta(servicio.crearLink(asesor, cobroId, solicitud == null ? null : solicitud.monto()));
    }

    /** El asesor pregunta a Mercado Pago si ya llegó el pago de este cobro. */
    @PostMapping("/cobros/{cobroId}/mercadopago/revisar")
    public CobroRespuesta revisar(@RequestAttribute("nexora.perfil") Perfil asesor, @PathVariable UUID cobroId) {
        return servicio.revisar(asesor, cobroId);
    }

    /**
     * Webhook: Mercado Pago llama aquí cuando cambia un pago. Es público (Mercado Pago no tiene sesión), por eso solo usamos
     * el id del pago y le preguntamos a Mercado Pago su estado real. Siempre se responde 200 para que no reintente sin fin.
     */
    @PostMapping("/webhooks/mercadopago")
    public ResponseEntity<Void> aviso(@RequestParam Map<String, String> parametros, @RequestBody(required = false) JsonNode cuerpo) {
        String tipo = cuerpo != null ? cuerpo.path("type").asText(parametros.getOrDefault("type", "")) : parametros.getOrDefault("type", "");
        String id = cuerpo != null && cuerpo.path("data").has("id") ? cuerpo.path("data").path("id").asText() : parametros.get("data.id");
        if ("payment".equals(tipo)) {
            try {
                servicio.procesarAviso(id);
            } catch (RuntimeException e) {
                // Si Mercado Pago no respondió, el asesor todavía puede pulsar «revisar pago».
                return ResponseEntity.internalServerError().build();
            }
        }
        return ResponseEntity.ok().build();
    }
}
