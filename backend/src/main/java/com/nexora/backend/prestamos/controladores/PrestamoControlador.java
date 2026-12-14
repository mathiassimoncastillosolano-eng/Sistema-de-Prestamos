package com.nexora.backend.prestamos.controladores;

import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.prestamos.dominio.CapacidadEndeudamiento;
import com.nexora.backend.prestamos.dto.CondicionesRespuesta;
import com.nexora.backend.prestamos.dto.ContratoRespuesta;
import com.nexora.backend.prestamos.dto.PerfilFinancieroRespuesta;
import com.nexora.backend.prestamos.dto.PrestamoDetalle;
import com.nexora.backend.prestamos.dto.ListadoCartera;
import com.nexora.backend.prestamos.dto.PrestamoRespuesta;
import com.nexora.backend.prestamos.dto.PrestamoResumen;
import com.nexora.backend.prestamos.dto.SimulacionRespuesta;
import com.nexora.backend.prestamos.dto.SolicitudPrestamo;
import com.nexora.backend.prestamos.dto.SolicitudSimulacion;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.servicios.PrestamoConsultaServicio;
import com.nexora.backend.prestamos.servicios.PrestamoServicio;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/prestamos")
public class PrestamoControlador {

    private static final String ATRIBUTO_PERFIL = "nexora.perfil";

    private final PrestamoServicio servicio;
    private final PrestamoConsultaServicio consultas;

    public PrestamoControlador(PrestamoServicio servicio, PrestamoConsultaServicio consultas) {
        this.servicio = servicio;
        this.consultas = consultas;
    }

    @PostMapping
    public ResponseEntity<PrestamoRespuesta> registrar(
            HttpServletRequest request,
            @RequestBody SolicitudPrestamo solicitud) {
        PrestamoRespuesta respuesta = servicio.registrar(perfilDe(request), solicitud);
        return ResponseEntity.status(HttpStatus.CREATED).body(respuesta);
    }

    /** Reglas vigentes, límites de fecha y la fecha de hoy en Lima (solo sugerencia del selector). No escribe nada. */
    @GetMapping("/condiciones")
    public CondicionesRespuesta condiciones() {
        return servicio.condiciones();
    }

    /** Cronograma que se guardaría con la fecha del préstamo elegida. No escribe nada. */
    @PostMapping("/simulacion")
    public SimulacionRespuesta simular(@RequestBody SolicitudSimulacion solicitud) {
        return servicio.simular(solicitud);
    }

    /**
     * Cartera por sucursal y período. Sin parámetros: la sucursal del usuario, el mes actual (America/Lima), alcance CARTERA
     * (cuotas sin pagar que vencen en el mes + todos los morosos) y SIN «solo mis préstamos». {@code estado} (Vigente, En mora, Cancelado) filtra 
     * por el estado calculado del préstamo.
     */
    @GetMapping
    public ListadoCartera listar(HttpServletRequest request,
                                 @RequestParam(required = false) UUID agenciaId,
                                 @RequestParam(required = false) String periodo,
                                 @RequestParam(required = false) String alcance,
                                 @RequestParam(required = false, defaultValue = "false") boolean soloMios,
                                 @RequestParam(required = false) String estado) {
        return consultas.listarCartera(perfilDe(request), agenciaId, periodo, alcance, soloMios, estado);
    }

    /** Préstamos de un cliente (detalle del cliente). Cualquier usuario autenticado, igual que la consulta. */
    @GetMapping(params = "clienteId")
    public List<PrestamoResumen> listarPorCliente(@RequestParam UUID clienteId) {
        return consultas.listarPorCliente(clienteId);
    }

    /** Capacidad de endeudamiento del cliente en toda la empresa (perfil y solicitud). No escribe nada. */
    @GetMapping("/capacidad")
    public CapacidadEndeudamiento capacidad(@RequestParam UUID clienteId) {
        return consultas.capacidad(clienteId);
    }

    /**
     * Perfil financiero consolidado (DNI ↔ RUC 10): deuda consolidada, límite, capacidad, cuotas e integrantes. Misma cifra
     * que valida el registro. El detalle de integrantes ajenos a la agencia del usuario se omite (ver PrestamoConsultaServicio).
     */
    @GetMapping("/perfil-financiero")
    public PerfilFinancieroRespuesta perfilFinanciero(HttpServletRequest request, @RequestParam UUID clienteId) {
        return consultas.perfilFinanciero(perfilDe(request), clienteId);
    }

    /** Contrato PRELIMINAR (borrador) de una solicitud, para revisarlo antes de confirmar. No registra nada. */
    @PostMapping("/contrato-preliminar")
    public ContratoRespuesta contratoPreliminar(HttpServletRequest request, @RequestBody SolicitudPrestamo solicitud) {
        return servicio.contratoPreliminar(perfilDe(request), solicitud);
    }

    /** Contrato guardado del préstamo (gerencia: todos; asesor: los de su agencia). */
    @GetMapping("/{id}/contrato")
    public ContratoRespuesta contrato(HttpServletRequest request, @PathVariable UUID id) {
        return servicio.contrato(perfilDe(request), id);
    }

    /** Detalle del préstamo + cronograma + mora. Lectura para cualquier trabajador; {@code puedeOperar} indica si además puede cobrar. */
    @GetMapping("/{id}")
    public PrestamoDetalle consultar(HttpServletRequest request, @PathVariable UUID id) {
        return consultas.detalle(perfilDe(request), id);
    }

    private static Perfil perfilDe(HttpServletRequest request) {
        Object atributo = request.getAttribute(ATRIBUTO_PERFIL);
        if (!(atributo instanceof Perfil perfil)) {
            throw new PrestamoException(
                    PrestamoException.Codigo.SIN_PERMISO,
                    "No se pudo identificar al usuario de la sesión.",
                    Map.of());
        }
        return perfil;
    }
}
