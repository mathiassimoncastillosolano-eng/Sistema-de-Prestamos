package com.nexora.backend.prestamos.controladores;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.eq;

import com.nexora.backend.prestamos.dominio.CapacidadEndeudamiento;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.servicios.PrestamoConsultaServicio;
import com.nexora.backend.prestamos.servicios.PrestamoServicio;
import com.nexora.backend.prestamos.dto.ListadoCartera;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;
import java.time.LocalDate;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class PrestamoControladorConsultaTest {

    private PrestamoConsultaServicio servicio;
    private MockMvc mvc;

    @BeforeEach
    void preparar() {
        servicio = mock(PrestamoConsultaServicio.class);
        mvc = MockMvcBuilders.standaloneSetup(new PrestamoControlador(mock(PrestamoServicio.class), servicio))
                .setControllerAdvice(new ManejadorErroresPrestamo())
                .build();
    }

    @Test
    void idQueNoEsUuidDevuelve400() throws Exception {
        mvc.perform(get("/api/prestamos/no-es-uuid"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.codigo").value("DATOS_INVALIDOS"));
    }

    @Test
    void prestamoInexistenteDevuelve404() throws Exception {
        when(servicio.detalle(any(), any())).thenThrow(new PrestamoException(
                PrestamoException.Codigo.PRESTAMO_NO_ENCONTRADO, "El préstamo indicado no existe."));

        mvc.perform(get("/api/prestamos/" + UUID.randomUUID()).requestAttr("nexora.perfil", mock(com.nexora.backend.autenticacion.entidades.Perfil.class)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.codigo").value("PRESTAMO_NO_ENCONTRADO"));
    }

    @Test
    void listarPorClienteDevuelveLosPrestamosDelCliente() throws Exception {
        UUID clienteId = UUID.randomUUID();
        when(servicio.listarPorCliente(clienteId)).thenReturn(List.of());

        mvc.perform(get("/api/prestamos").param("clienteId", clienteId.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isArray());
    }

    @Test
    void listarConClienteQueNoEsUuidDevuelve400() throws Exception {
        mvc.perform(get("/api/prestamos").param("clienteId", "no-es-uuid"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.codigo").value("DATOS_INVALIDOS"));
    }

    @Test
    void capacidadDevuelveLimitePendienteYDisponible() throws Exception {
        UUID clienteId = UUID.randomUUID();
        when(servicio.capacidad(clienteId)).thenReturn(new CapacidadEndeudamiento(new BigDecimal("10000.00"),
                new BigDecimal("3738.29"), new BigDecimal("5658.04"), new BigDecimal("6261.71")));

        mvc.perform(get("/api/prestamos/capacidad").param("clienteId", clienteId.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.limite").value(10000.00))
                .andExpect(jsonPath("$.capitalPendiente").value(3738.29))
                .andExpect(jsonPath("$.importePendiente").value(5658.04))
                .andExpect(jsonPath("$.disponible").value(6261.71));
    }

    @Test
    void capacidadSinClienteValidoDevuelve400() throws Exception {
        mvc.perform(get("/api/prestamos/capacidad").param("clienteId", "no-es-uuid"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.codigo").value("DATOS_INVALIDOS"));
    }

    @Test
    void estadoDeLaUrlLlegaAlServicio() throws Exception {
        LocalDate hoy = LocalDate.of(2026, 12, 13);
        when(servicio.listarCartera(any(), any(), any(), any(), anyBoolean(), eq("En mora")))
                .thenReturn(new ListadoCartera(null, null, "2026-12", "CARTERA", false, hoy, hoy, hoy, 0, 0, false,
                        List.of(), List.of()));

        mvc.perform(get("/api/prestamos").param("estado", "En mora")
                        .requestAttr("nexora.perfil", mock(com.nexora.backend.autenticacion.entidades.Perfil.class)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.alcance").value("CARTERA"));
    }

    @Test
    void estadoInvalidoDevuelve400DatosInvalidos() throws Exception {
        when(servicio.listarCartera(any(), any(), any(), any(), anyBoolean(), eq("Pagado")))
                .thenThrow(new PrestamoException(PrestamoException.Codigo.DATOS_INVALIDOS,
                        "El estado debe ser Vigente, En mora o Cancelado."));

        mvc.perform(get("/api/prestamos").param("estado", "Pagado")
                        .requestAttr("nexora.perfil", mock(com.nexora.backend.autenticacion.entidades.Perfil.class)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.codigo").value("DATOS_INVALIDOS"));
    }
}
