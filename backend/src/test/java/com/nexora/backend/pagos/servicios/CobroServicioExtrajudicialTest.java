package com.nexora.backend.pagos.servicios;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nexora.backend.autenticacion.entidades.Agencia;
import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.dto.PagoDtos.CobroRespuesta;
import com.nexora.backend.pagos.dto.PagoDtos.PagoRegistrado;
import com.nexora.backend.pagos.dto.PagoDtos.SolicitudComponente;
import com.nexora.backend.pagos.dto.PagoDtos.SolicitudConfirmarCobro;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.CobroFila;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.ComponenteFila;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PrestamoBase;
import com.nexora.backend.pagos.yape.ConfiguracionYape;
import com.nexora.backend.pagos.yape.YapeRepositorio;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import com.nexora.backend.prestamos.servicios.EstadoClienteServicio;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/**
 * Bloqueo extrajudicial en el cobro presencial: a un cliente extrajudicial no se le abre un cobro nuevo ni se le acepta dinero
 * nuevo (componentes, confirmaciones ni efectivo), pero el dinero digital YA confirmado sí puede registrarse.
 */
class CobroServicioExtrajudicialTest {

    private static final LocalDate HOY = LocalDate.of(2026, 12, 12);

    private final PagoRepositorio repositorio = mock(PagoRepositorio.class);
    private final PagoServicio pagos = mock(PagoServicio.class);
    private final YapeRepositorio yape = mock(YapeRepositorio.class);
    private final ConfiguracionYape cfg = mock(ConfiguracionYape.class);
    private final EstadoClienteServicio estados = mock(EstadoClienteServicio.class);
    private final Clock reloj = Clock.fixed(HOY.atStartOfDay(ZoneId.of("America/Lima")).toInstant(), ZoneId.of("America/Lima"));
    private final CobroServicio servicio = new CobroServicio(repositorio, pagos, yape, cfg, estados, reloj);

    private final UUID clienteId = UUID.randomUUID();
    private final UUID agenciaId = UUID.randomUUID();
    private Perfil asesor;
    private PrestamoBase prestamo;
    private CobroFila cobro;

    @BeforeEach
    void preparar() {
        Agencia agencia = mock(Agencia.class);
        when(agencia.getId()).thenReturn(agenciaId);
        asesor = mock(Perfil.class);
        when(asesor.getId()).thenReturn(UUID.randomUUID());
        when(asesor.getRol()).thenReturn("asesor");
        when(asesor.getAgencia()).thenReturn(agencia);

        prestamo = new PrestamoBase(UUID.randomUUID(), 1001, agenciaId, "Agencia Prueba", clienteId, "Vigente", HOY.minusYears(2));
        cobro = new CobroFila(UUID.randomUUID(), prestamo.id(), asesor.getId(), "ABIERTO", null);

        when(cfg.efectivo()).thenReturn(ConfiguracionYape.Efectivo.SIMULADO);
        when(repositorio.bloquearPrestamo(prestamo.id())).thenReturn(Optional.of(prestamo));
        when(repositorio.prestamo(prestamo.id())).thenReturn(Optional.of(prestamo));
        when(repositorio.bloquearCobro(cobro.id())).thenReturn(Optional.of(cobro));
    }

    private void clienteExtrajudicial() {
        when(estados.esExtrajudicial(clienteId)).thenReturn(true);
        doThrow(EstadoClienteServicio.rechazoExtrajudicial()).when(estados).exigirNoExtrajudicial(clienteId);
    }

    private ComponenteFila componente(String estado) {
        return new ComponenteFila(UUID.randomUUID(), cobro.id(), "TRANSFERENCIA", new BigDecimal("80.00"), "SIM-TRF-ABCD1234",
                estado, OffsetDateTime.now(reloj), null, "SIMULADA", null);
    }

    private static void esRechazoExtrajudicial(PrestamoException e) {
        assertEquals(Codigo.CLIENTE_EXTRAJUDICIAL, e.getCodigo());
    }

    // ------------------------------------------------------------------------------------------------ abrir o recuperar

    @Test
    void no_abre_un_cobro_nuevo_a_un_cliente_extrajudicial() {
        clienteExtrajudicial();
        when(repositorio.cobroAbierto(prestamo.id(), asesor.getId())).thenReturn(Optional.empty());

        esRechazoExtrajudicial(assertThrows(PrestamoException.class, () -> servicio.abrirORecuperar(asesor, prestamo.id())));
        verify(repositorio, never()).crearCobro(any(), any());
    }

    @Test
    void no_recupera_un_cobro_abierto_sin_dinero_confirmado_de_un_cliente_extrajudicial() {
        clienteExtrajudicial();
        when(repositorio.cobroAbierto(prestamo.id(), asesor.getId())).thenReturn(Optional.of(cobro));
        when(repositorio.componentes(cobro.id())).thenReturn(List.of(componente("EN_ESPERA")));

        esRechazoExtrajudicial(assertThrows(PrestamoException.class, () -> servicio.abrirORecuperar(asesor, prestamo.id())));
    }

    @Test
    void recupera_el_cobro_con_dinero_confirmado_de_un_cliente_extrajudicial_para_registrarlo() {
        clienteExtrajudicial();
        when(repositorio.cobroAbierto(prestamo.id(), asesor.getId())).thenReturn(Optional.of(cobro));
        when(repositorio.componentes(cobro.id())).thenReturn(List.of(componente("CONFIRMADO")));

        CobroRespuesta respuesta = servicio.abrirORecuperar(asesor, prestamo.id());

        assertEquals(cobro.id(), respuesta.id());
        verify(repositorio, never()).crearCobro(any(), any());
    }

    @Test
    void a_un_cliente_moroso_si_le_abre_un_cobro() {
        CobroFila nuevo = new CobroFila(UUID.randomUUID(), prestamo.id(), asesor.getId(), "ABIERTO", null);
        when(repositorio.cobroAbierto(prestamo.id(), asesor.getId())).thenReturn(Optional.empty());
        when(repositorio.crearCobro(prestamo.id(), asesor.getId())).thenReturn(nuevo);

        assertEquals(nuevo.id(), servicio.abrirORecuperar(asesor, prestamo.id()).id());
    }

    // ------------------------------------------------------------------------------------------------ dinero nuevo

    @Test
    void no_agrega_componentes_digitales_a_un_cliente_extrajudicial() {
        clienteExtrajudicial();

        esRechazoExtrajudicial(assertThrows(PrestamoException.class, () -> servicio.agregarComponente(asesor, cobro.id(),
                new SolicitudComponente("TRANSFERENCIA", new BigDecimal("50.00")))));
        verify(repositorio, never()).crearComponente(any(), any(), any(), any());
    }

    @Test
    void no_confirma_un_componente_en_espera_de_un_cliente_extrajudicial() {
        clienteExtrajudicial();
        ComponenteFila enEspera = componente("EN_ESPERA");
        when(repositorio.bloquearComponente(enEspera.id())).thenReturn(Optional.of(enEspera));

        esRechazoExtrajudicial(assertThrows(PrestamoException.class,
                () -> servicio.resolverComponente(asesor, cobro.id(), enEspera.id(), "CONFIRMADO")));
        verify(repositorio, never()).resolverComponente(any(), any(), any());
    }

    @Test
    void si_permite_cancelar_un_componente_en_espera_de_un_cliente_extrajudicial() {
        clienteExtrajudicial();
        ComponenteFila enEspera = componente("EN_ESPERA");
        when(repositorio.bloquearComponente(enEspera.id())).thenReturn(Optional.of(enEspera));

        servicio.resolverComponente(asesor, cobro.id(), enEspera.id(), "CANCELADO");

        verify(repositorio).resolverComponente(enEspera.id(), "CANCELADO", asesor.getId());
    }

    // ------------------------------------------------------------------------------------------------ confirmar

    @Test
    void rechaza_el_efectivo_al_confirmar_el_cobro_de_un_cliente_extrajudicial() {
        clienteExtrajudicial();
        when(repositorio.componentes(cobro.id())).thenReturn(List.of(componente("CONFIRMADO")));
        SolicitudConfirmarCobro conEfectivo = new SolicitudConfirmarCobro("clave-prueba-1", null, new BigDecimal("100.00"),
                new BigDecimal("20.00"), new BigDecimal("20.00"), null, true);

        esRechazoExtrajudicial(assertThrows(PrestamoException.class, () -> servicio.confirmar(asesor, cobro.id(), conEfectivo)));
        verify(pagos, never()).registrar(any());
    }

    @Test
    void registra_solo_el_dinero_digital_ya_confirmado_de_un_cliente_extrajudicial() {
        clienteExtrajudicial();
        when(repositorio.componentes(cobro.id())).thenReturn(List.of(componente("CONFIRMADO")));
        when(pagos.deudaTotal(prestamo.id(), HOY)).thenReturn(new BigDecimal("500.00"));
        PagoRegistrado registrado = new PagoRegistrado(UUID.randomUUID(), 7, "CP-000007", false, HOY,
                new BigDecimal("80.00"), new BigDecimal("420.00"));
        when(pagos.registrar(any())).thenReturn(registrado);
        SolicitudConfirmarCobro soloConfirmado = new SolicitudConfirmarCobro("clave-prueba-2", null, new BigDecimal("80.00"),
                BigDecimal.ZERO, BigDecimal.ZERO, null, true);

        assertEquals(registrado, servicio.confirmar(asesor, cobro.id(), soloConfirmado));
        verify(repositorio).cerrarCobro(cobro.id(), "CONFIRMADO", registrado.pagoId());
    }
}
