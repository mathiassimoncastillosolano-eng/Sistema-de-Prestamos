package com.nexora.backend.prestamos.servicios;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nexora.backend.autenticacion.entidades.Agencia;
import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.cuotas.repositorios.CuotaRepositorio;
import com.nexora.backend.prestamos.dominio.CapacidadEndeudamiento;
import com.nexora.backend.prestamos.dominio.EstadoCliente;
import com.nexora.backend.prestamos.dominio.EvaluadorCartera.Evaluacion;
import com.nexora.backend.prestamos.dto.ContratoRespuesta;
import com.nexora.backend.prestamos.dto.PrestamoRespuesta;
import com.nexora.backend.prestamos.dto.SolicitudPrestamo;
import com.nexora.backend.prestamos.entidades.ClienteResumen;
import com.nexora.backend.prestamos.entidades.Prestamo;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import com.nexora.backend.prestamos.repositorios.ClienteResumenRepositorio;
import com.nexora.backend.prestamos.repositorios.PrestamoRepositorio;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.mockito.InOrder;

class PrestamoServicioTest {

    private final PrestamoRepositorio prestamos = mock(PrestamoRepositorio.class);
    private final CuotaRepositorio cuotas = mock(CuotaRepositorio.class);
    private final ClienteResumenRepositorio clientes = mock(ClienteResumenRepositorio.class);
    private final PrestamoConsultaServicio consultas = mock(PrestamoConsultaServicio.class);
    private final EstadoClienteServicio estados = mock(EstadoClienteServicio.class);
    private final ContratoServicio contratos = mock(ContratoServicio.class);
    // 22:00 del 17-oct en Lima = 03:00 UTC del 18-oct: prueba que se usa la fecha de Perú, no la de UTC.
    private final Clock reloj = Clock.fixed(Instant.parse("2026-10-18T03:00:00Z"), ZoneId.of("America/Lima"));

    private final UUID clienteId = UUID.randomUUID();
    private static final LocalDate HOY = LocalDate.of(2026, 10, 17);
    private PrestamoServicio servicio;
    private Perfil asesor;

    @BeforeEach
    void preparar() {
        servicio = new PrestamoServicio(prestamos, cuotas, clientes, consultas, estados, contratos, reloj);

        Agencia agencia = mock(Agencia.class);
        when(agencia.getId()).thenReturn(UUID.randomUUID());
        asesor = mock(Perfil.class);
        when(asesor.getId()).thenReturn(UUID.randomUUID());
        when(asesor.getRol()).thenReturn("asesor");
        when(asesor.getAgencia()).thenReturn(agencia);

        ClienteResumen cliente = mock(ClienteResumen.class);
        when(cliente.getId()).thenReturn(clienteId);
        when(clientes.buscarBloqueando(clienteId)).thenReturn(Optional.of(cliente));

        when(prestamos.save(any(Prestamo.class))).thenAnswer(i -> i.getArgument(0));
        when(prestamos.obtenerNumero(any())).thenReturn(1001L);
        when(estados.actualizar(clienteId)).thenReturn(EstadoCliente.ACTIVO);
        acumulado("0");
    }

    /** Capital pendiente del cliente en toda la empresa, tal como lo calcula la consulta de capacidad. */
    private void acumulado(String valor) {
        when(consultas.capacidad(clienteId)).thenReturn(capacidadCon(valor));
    }

    private static CapacidadEndeudamiento capacidadCon(String capitalPendiente) {
        BigDecimal v = new BigDecimal(capitalPendiente);
        return CapacidadEndeudamiento.de(List.of(new Evaluacion("Vigente", v, v, v, null, 0, List.of())));
    }

    private PrestamoRespuesta registrar(String capital, Integer plazo, String moneda) {
        BigDecimal c = capital == null ? null : new BigDecimal(capital);
        return servicio.registrar(asesor, new SolicitudPrestamo(clienteId, c, plazo, moneda, null, HOY, null));
    }

    private PrestamoException rechaza(Codigo esperado, Executable accion) {
        // Olvida las llamadas de registros válidos previos del mismo test (conserva los stubs).
        clearInvocations(prestamos, cuotas);
        PrestamoException ex = assertThrows(PrestamoException.class, accion);
        assertEquals(esperado, ex.getCodigo());
        verify(prestamos, never()).save(any());
        verify(cuotas, never()).saveAll(any());
        return ex;
    }

    @Test
    void registra_prestamo_valido_con_cronograma_y_datos_del_servidor() {
        PrestamoRespuesta r = registrar("1000", 12, null);

        assertEquals(12, r.cuotas().size());
        assertEquals("Vigente", r.estado());
        assertEquals("PEN", r.moneda());
        assertEquals(0, new BigDecimal("0.30").compareTo(r.tea()));
        assertEquals(LocalDate.of(2026, 10, 17), r.fechaDesembolso());
        assertEquals(LocalDate.of(2026, 11, 15), r.fechaPrimerVencimiento());
        assertEquals(new BigDecimal("1149.43"), r.totalContractual());
        assertEquals(1001L, r.numero());
        verify(prestamos).save(any(Prestamo.class));
        verify(cuotas).saveAll(any());
    }

    @Test
    void capital_sin_minimo_acepta_montos_pequenos_y_rechaza_cero() {
        assertDoesNotThrow(() -> registrar("10", 6, "PEN"));
        assertDoesNotThrow(() -> registrar("5", 1, null));
        rechaza(Codigo.CAPITAL_BAJO_MINIMO, () -> registrar("0", 6, null));
    }

    @Test
    void capital_vacio_o_con_mas_de_dos_decimales_se_rechaza() {
        rechaza(Codigo.DATOS_INVALIDOS, () -> registrar(null, 6, null));
        rechaza(Codigo.DATOS_INVALIDOS, () -> registrar("1000.123", 6, null));
    }

    @Test
    void plazo_1_y_60_se_aceptan_y_0_y_61_se_rechazan() {
        assertDoesNotThrow(() -> registrar("1000", 1, null));
        assertDoesNotThrow(() -> registrar("1000", 60, null));
        rechaza(Codigo.PLAZO_FUERA_DE_RANGO, () -> registrar("1000", 0, null));
        rechaza(Codigo.PLAZO_FUERA_DE_RANGO, () -> registrar("1000", 61, null));
        rechaza(Codigo.DATOS_INVALIDOS, () -> registrar("1000", null, null));
    }

    @Test
    void moneda_distinta_de_pen_se_rechaza() {
        rechaza(Codigo.MONEDA_NO_PERMITIDA, () -> registrar("1000", 6, "USD"));
    }

    @Test
    void solo_un_asesor_puede_registrar() {
        when(asesor.getRol()).thenReturn("gerencia");
        rechaza(Codigo.SIN_PERMISO, () -> registrar("1000", 6, null));
    }

    @Test
    void cliente_inexistente_se_rechaza() {
        UUID otro = UUID.randomUUID();
        when(clientes.buscarBloqueando(otro)).thenReturn(Optional.empty());
        rechaza(Codigo.CLIENTE_NO_ENCONTRADO, () ->
                servicio.registrar(asesor, new SolicitudPrestamo(otro, new BigDecimal("1000"), 6, null, null, HOY, null)));
    }

    @Test
    void acumulado_9000_mas_1000_llega_al_limite_y_se_permite() {
        acumulado("9000");
        assertDoesNotThrow(() -> registrar("1000", 12, null));
    }

    @Test
    void acumulado_9000_mas_1001_se_bloquea_y_informa_acumulado_y_excedente() {
        acumulado("9000");
        PrestamoException ex = rechaza(Codigo.LIMITE_EXCEDIDO, () -> registrar("1001", 12, null));
        assertEquals(new BigDecimal("9000.00"), ex.getDetalle().get("acumulado"));
        assertEquals(new BigDecimal("1.00"), ex.getDetalle().get("excedente"));
    }

    // ------------------------------------------------------------ capacidad disponible

    @Test
    void con_capacidad_6261_71_se_permite_6261_71_y_se_rechaza_6261_72() {
        acumulado("3738.29"); // disponible 6,261.71
        assertDoesNotThrow(() -> registrar("6261.71", 12, null));
        PrestamoException ex = rechaza(Codigo.LIMITE_EXCEDIDO, () -> registrar("6261.72", 12, null));
        assertEquals(new BigDecimal("6261.71"), ex.getDetalle().get("disponible"));
        assertEquals(new BigDecimal("0.01"), ex.getDetalle().get("excedente"));
    }

    @Test
    void con_capacidad_8000_se_permiten_5000_y_8000_pero_no_8001() {
        acumulado("2000");
        assertDoesNotThrow(() -> registrar("5000", 12, null));
        assertDoesNotThrow(() -> registrar("8000", 12, null));
        rechaza(Codigo.LIMITE_EXCEDIDO, () -> registrar("8001", 12, null));
    }

    @Test
    void sin_deuda_se_permiten_los_10000() {
        acumulado("0");
        assertDoesNotThrow(() -> registrar("10000", 12, null));
    }

    @Test
    void con_capacidad_0_no_se_registra() {
        acumulado("10000");
        PrestamoException ex = rechaza(Codigo.LIMITE_EXCEDIDO, () -> registrar("1000", 12, null));
        assertTrue(ex.getMessage().contains("no tiene capacidad suficiente"));
    }

    @Test
    void sin_monto_minimo_con_capacidad_900_se_registra_un_monto_pequeno_pero_no_uno_mayor() {
        acumulado("9100"); // disponible 900
        assertDoesNotThrow(() -> registrar("10", 12, null));
        PrestamoException ex = rechaza(Codigo.LIMITE_EXCEDIDO, () -> registrar("1000", 12, null));
        assertTrue(ex.getMessage().contains("supera la capacidad disponible"));
    }

    @Test
    void cliente_moroso_no_puede_registrar_un_prestamo() {
        when(estados.actualizar(clienteId)).thenReturn(EstadoCliente.MOROSO);
        PrestamoException ex = rechaza(Codigo.CLIENTE_NO_APTO, () -> registrar("1000", 12, null));
        assertEquals(EstadoCliente.MOROSO, ex.getDetalle().get("estado"));
        verify(consultas, never()).capacidad(any());
    }

    @Test
    void cliente_extrajudicial_no_puede_registrar_un_prestamo() {
        when(estados.actualizar(clienteId)).thenReturn(EstadoCliente.EXTRAJUDICIAL);
        PrestamoException ex = rechaza(Codigo.CLIENTE_NO_APTO, () -> registrar("1000", 12, null));
        assertEquals(EstadoCliente.EXTRAJUDICIAL, ex.getDetalle().get("estado"));
    }

    @Test
    void el_estado_se_recalcula_despues_de_bloquear_al_cliente_y_antes_de_guardar() {
        registrar("1000", 12, null);
        InOrder orden = inOrder(clientes, estados, prestamos);
        orden.verify(clientes).buscarBloqueando(clienteId);
        orden.verify(estados).actualizar(clienteId);
        orden.verify(prestamos).save(any(Prestamo.class));
    }

    @Test
    void la_capacidad_se_lee_despues_de_bloquear_al_cliente() {
        registrar("1000", 12, null);
        InOrder orden = inOrder(clientes, consultas, prestamos);
        orden.verify(clientes).buscarBloqueando(clienteId);
        orden.verify(consultas).capacidad(clienteId);
        orden.verify(prestamos).save(any(Prestamo.class));
    }

    @Test
    void si_la_deuda_cambia_entre_la_consulta_y_el_registro_manda_la_deuda_actual() {
        // El formulario vio 8,000 disponibles; antes de registrar, otro asesor dejó al cliente con 5,000.
        when(consultas.capacidad(clienteId)).thenReturn(capacidadCon("2000"), capacidadCon("5000"));
        assertEquals(new BigDecimal("8000.00"), consultas.capacidad(clienteId).disponible()); // lo que mostró la pantalla
        PrestamoException ex = rechaza(Codigo.LIMITE_EXCEDIDO, () -> registrar("8000", 12, null));
        assertEquals(new BigDecimal("5000.00"), ex.getDetalle().get("disponible"));
    }

    // ------------------------------------------------------------ consolidación DNI <-> RUC 10 y contrato

    @Test
    void se_bloquea_el_grupo_completo_antes_que_la_fila_del_cliente_y_antes_de_leer_la_deuda() {
        registrar("1000", 12, null);
        InOrder orden = inOrder(clientes, consultas, prestamos);
        orden.verify(clientes).bloquearGrupo(clienteId);
        orden.verify(clientes).buscarBloqueando(clienteId);
        orden.verify(consultas).capacidad(clienteId);
        orden.verify(prestamos).save(any(Prestamo.class));
    }

    /** Capacidad de un grupo: empresa vinculada con 8,000 y persona sin deuda. */
    private void grupoConDeuda(String capital) {
        BigDecimal v = new BigDecimal(capital);
        when(consultas.capacidad(clienteId)).thenReturn(
                CapacidadEndeudamiento.de(List.of(new Evaluacion("Vigente", v, v, v, null, 0, List.of())), 2));
    }

    @Test
    void con_empresa_vinculada_de_8000_se_rechazan_3000_y_se_aceptan_2000() {
        grupoConDeuda("8000");
        PrestamoException ex = rechaza(Codigo.LIMITE_EXCEDIDO, () -> registrar("3000", 12, null));
        assertEquals(new BigDecimal("8000.00"), ex.getDetalle().get("acumulado"));
        assertEquals(new BigDecimal("1000.00"), ex.getDetalle().get("excedente"));
        assertTrue(ex.getMessage().contains("consolidado"), ex.getMessage());
        assertDoesNotThrow(() -> registrar("2000", 12, null));
    }

    @Test
    void el_prestamo_registrado_guarda_su_contrato_definitivo_despues_de_las_cuotas() {
        registrar("1000", 12, null);
        InOrder orden = inOrder(prestamos, cuotas, contratos);
        orden.verify(prestamos).save(any(Prestamo.class));
        orden.verify(cuotas).saveAll(any());
        orden.verify(contratos).guardarDefinitivo(eq(asesor), any(Prestamo.class), eq(1001L), any());
    }

    @Test
    void si_el_contrato_falla_el_registro_falla_y_la_transaccion_lo_revierte() {
        org.mockito.Mockito.doThrow(new IllegalStateException("fallo al guardar contrato"))
                .when(contratos).guardarDefinitivo(any(), any(), any(), any());
        assertThrows(IllegalStateException.class, () -> registrar("1000", 12, null));
    }

    @Test
    void un_rechazo_por_limite_no_guarda_contrato() {
        acumulado("9500");
        rechaza(Codigo.LIMITE_EXCEDIDO, () -> registrar("1000", 12, null));
        verify(contratos, never()).guardarDefinitivo(any(), any(), any(), any());
    }

    @Test
    void el_contrato_preliminar_valida_igual_que_el_registro_y_no_guarda_nada() {
        ClienteResumen cliente = mock(ClienteResumen.class);
        when(cliente.getId()).thenReturn(clienteId);
        when(clientes.findById(clienteId)).thenReturn(Optional.of(cliente));
        when(consultas.estadoCliente(clienteId)).thenReturn(EstadoCliente.ACTIVO);
        when(contratos.preliminar(any(), any(), any(), any(), org.mockito.ArgumentMatchers.anyInt(), any(), any(), any(), any()))
                .thenReturn(new ContratoRespuesta("BORRADOR", null, 0, 0, "P", "2026-10-17 22:00", "h", "{}"));
        clearInvocations(prestamos, cuotas);

        ContratoRespuesta r = servicio.contratoPreliminar(asesor,
                new SolicitudPrestamo(clienteId, new BigDecimal("1000"), 12, null, null, HOY, null));

        assertEquals("BORRADOR", r.estado());
        verify(prestamos, never()).save(any());
        verify(cuotas, never()).saveAll(any());
        verify(clientes, never()).buscarBloqueando(any());
        verify(estados, never()).actualizar(any());
        verify(contratos, never()).guardarDefinitivo(any(), any(), any(), any());
    }

    @Test
    void el_contrato_preliminar_rechaza_lo_que_el_registro_rechazaria() {
        ClienteResumen cliente = mock(ClienteResumen.class);
        when(cliente.getId()).thenReturn(clienteId);
        when(clientes.findById(clienteId)).thenReturn(Optional.of(cliente));
        when(consultas.estadoCliente(clienteId)).thenReturn(EstadoCliente.ACTIVO);
        grupoConDeuda("8000");
        PrestamoException ex = assertThrows(PrestamoException.class, () -> servicio.contratoPreliminar(asesor,
                new SolicitudPrestamo(clienteId, new BigDecimal("3000"), 12, null, null, HOY, null)));
        assertEquals(Codigo.LIMITE_EXCEDIDO, ex.getCodigo());

        when(consultas.estadoCliente(clienteId)).thenReturn(EstadoCliente.MOROSO);
        assertEquals(Codigo.CLIENTE_NO_APTO, assertThrows(PrestamoException.class, () -> servicio.contratoPreliminar(asesor,
                new SolicitudPrestamo(clienteId, new BigDecimal("1000"), 12, null, null, HOY, null))).getCodigo());

        when(asesor.getRol()).thenReturn("gerencia");
        assertEquals(Codigo.SIN_PERMISO, assertThrows(PrestamoException.class, () -> servicio.contratoPreliminar(asesor,
                new SolicitudPrestamo(clienteId, new BigDecimal("1000"), 12, null, null, HOY, null))).getCodigo());
    }

    @Test
    void el_contrato_preliminar_rechaza_condiciones_revisadas_desactualizadas() {
        ClienteResumen cliente = mock(ClienteResumen.class);
        when(cliente.getId()).thenReturn(clienteId);
        when(clientes.findById(clienteId)).thenReturn(Optional.of(cliente));
        when(consultas.estadoCliente(clienteId)).thenReturn(EstadoCliente.ACTIVO);
        assertEquals(Codigo.CONDICIONES_DESACTUALIZADAS, assertThrows(PrestamoException.class, () ->
                servicio.contratoPreliminar(asesor, new SolicitudPrestamo(clienteId, new BigDecimal("1000"), 12, null, null,
                        HOY, new BigDecimal("1200.00")))).getCodigo());
    }

    // ------------------------------------------------------------ condiciones y simulación

    @Test
    void condiciones_usan_la_fecha_de_lima_y_el_desembolso_cuenta_como_dia_1() {
        var c = servicio.condiciones();
        assertEquals(HOY, c.fechaActual()); // no el 18 de UTC: es solo la sugerencia del selector
        assertEquals(LocalDate.of(2026, 11, 15), c.fechaPrimerVencimiento());
        assertEquals("America/Lima", c.zonaHoraria());
        assertEquals(0, new BigDecimal("0.01").compareTo(c.capitalMinimo()));
        assertEquals(60, c.plazoMaximoMeses());
    }

    @Test
    void simulacion_coincide_con_lo_que_se_registra_y_no_toca_la_base() {
        var sim = servicio.simular(new com.nexora.backend.prestamos.dto.SolicitudSimulacion(new BigDecimal("1000"), 12, HOY));
        PrestamoRespuesta real = registrar("1000", 12, null);

        assertEquals(12, sim.cuotas().size());
        assertEquals(real.fechaDesembolso(), sim.fechaDesembolso());
        assertEquals(HOY, real.fechaDesembolso());
        assertEquals(real.fechaPrimerVencimiento(), sim.fechaPrimerVencimiento());
        assertEquals(LocalDate.of(2026, 11, 15), sim.cuotas().get(0).fechaVencimiento());
        assertEquals(0, real.cuotaMensual().compareTo(sim.cuotaMensual()));
        assertEquals(0, real.totalContractual().compareTo(sim.totalContractual()));
        for (int i = 0; i < 12; i++) {
            assertEquals(real.cuotas().get(i), sim.cuotas().get(i));
        }
    }

    @Test
    void simulacion_no_guarda_nada() {
        clearInvocations(prestamos, cuotas, clientes);
        servicio.simular(new com.nexora.backend.prestamos.dto.SolicitudSimulacion(new BigDecimal("2500"), 6, HOY));
        verify(prestamos, never()).save(any());
        verify(cuotas, never()).saveAll(any());
        verify(clientes, never()).buscarBloqueando(any());
    }

    @Test
    void simulacion_valida_capital_y_plazo_como_el_registro() {
        assertEquals(Codigo.CAPITAL_BAJO_MINIMO, assertThrows(PrestamoException.class, () ->
                servicio.simular(new com.nexora.backend.prestamos.dto.SolicitudSimulacion(new BigDecimal("0"), 12, HOY))).getCodigo());
        assertEquals(Codigo.PLAZO_FUERA_DE_RANGO, assertThrows(PrestamoException.class, () ->
                servicio.simular(new com.nexora.backend.prestamos.dto.SolicitudSimulacion(new BigDecimal("1000"), 0, HOY))).getCodigo());
        assertEquals(Codigo.PLAZO_FUERA_DE_RANGO, assertThrows(PrestamoException.class, () ->
                servicio.simular(new com.nexora.backend.prestamos.dto.SolicitudSimulacion(new BigDecimal("1000"), 61, HOY))).getCodigo());
    }

    // ------------------------------------------------------------ lo revisado = lo registrado

    @Test
    void la_fecha_elegida_se_respeta_pasada_presente_o_futura_y_el_vencimiento_es_fecha_mas_30k_menos_1() {
        for (LocalDate fecha : List.of(HOY.minusMonths(4), HOY, HOY.plusMonths(2))) {
            PrestamoRespuesta r = servicio.registrar(asesor, new SolicitudPrestamo(clienteId, new BigDecimal("1000"), 6, null, null, fecha, null));
            assertEquals(fecha, r.fechaDesembolso());
            assertEquals(fecha.plusDays(29), r.fechaPrimerVencimiento());
            for (int k = 1; k <= 6; k++) {
                assertEquals(fecha.plusDays(30L * k - 1), r.cuotas().get(k - 1).fechaVencimiento());
            }
        }
    }

    @Test
    void simulacion_y_registro_con_fecha_pasada_dan_el_mismo_cronograma() {
        LocalDate fecha = HOY.minusMonths(4);
        var sim = servicio.simular(new com.nexora.backend.prestamos.dto.SolicitudSimulacion(new BigDecimal("1000"), 12, fecha));
        PrestamoRespuesta real = servicio.registrar(asesor, new SolicitudPrestamo(clienteId, new BigDecimal("1000"), 12, null, null, fecha, null));
        assertEquals(sim.fechaDesembolso(), real.fechaDesembolso());
        for (int i = 0; i < 12; i++) {
            assertEquals(real.cuotas().get(i), sim.cuotas().get(i));
        }
    }

    @Test
    void la_fecha_del_prestamo_es_obligatoria_y_debe_estar_en_rango() {
        rechaza(Codigo.FECHA_PRESTAMO_REQUERIDA, () -> servicio.registrar(asesor,
                new SolicitudPrestamo(clienteId, new BigDecimal("1000"), 12, null, null, null, null)));
        rechaza(Codigo.FECHA_PRESTAMO_INVALIDA, () -> servicio.registrar(asesor,
                new SolicitudPrestamo(clienteId, new BigDecimal("1000"), 12, null, null, LocalDate.of(1999, 12, 31), null)));
        rechaza(Codigo.FECHA_PRESTAMO_INVALIDA, () -> servicio.registrar(asesor,
                new SolicitudPrestamo(clienteId, new BigDecimal("1000"), 12, null, null, LocalDate.of(2101, 1, 1), null)));
    }

    @Test
    void el_registro_no_necesita_caja_ni_aprobacion_ni_saldo() {
        // El constructor ya no recibe ningún colaborador de caja: registrar solo depende del cliente, sus reglas y el cronograma.
        assertDoesNotThrow(() -> registrar("9000", 12, null));
    }

    @Test
    void si_el_total_revisado_no_coincide_no_se_registra() {
        rechaza(Codigo.CONDICIONES_DESACTUALIZADAS, () -> servicio.registrar(asesor, new SolicitudPrestamo(
                clienteId, new BigDecimal("1000"), 12, null, null, HOY, new BigDecimal("1200.00"))));
    }

    @Test
    void si_lo_revisado_coincide_se_registra() {
        PrestamoRespuesta r = servicio.registrar(asesor, new SolicitudPrestamo(clienteId, new BigDecimal("1000"), 12,
                null, null, HOY, new BigDecimal("1149.43")));
        assertEquals(12, r.cuotas().size());
    }
}
