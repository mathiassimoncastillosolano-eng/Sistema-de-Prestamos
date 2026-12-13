package com.nexora.backend.pagos.yape;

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
import com.nexora.backend.pagos.dto.PagoDtos.SolicitudVerificarYape;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.CobroFila;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PrestamoBase;
import com.nexora.backend.pagos.servicios.CobroServicio;
import com.nexora.backend.pagos.yape.YapeTipos.ProveedorYape;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import com.nexora.backend.prestamos.servicios.EstadoClienteServicio;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;

/** Bloqueo extrajudicial al verificar un Yape: se rechaza antes de consultar al proveedor de pagos. */
class VerificacionYapeExtrajudicialTest {

    private static final LocalDate HOY = LocalDate.of(2026, 12, 12);

    @Test
    void no_verifica_un_yape_de_un_cliente_extrajudicial_ni_consulta_al_proveedor() {
        UUID clienteId = UUID.randomUUID();
        UUID agenciaId = UUID.randomUUID();
        Agencia agencia = mock(Agencia.class);
        when(agencia.getId()).thenReturn(agenciaId);
        Perfil asesor = mock(Perfil.class);
        when(asesor.getId()).thenReturn(UUID.randomUUID());
        when(asesor.getRol()).thenReturn("asesor");
        when(asesor.getAgencia()).thenReturn(agencia);

        PrestamoBase prestamo = new PrestamoBase(UUID.randomUUID(), 1001, agenciaId, "Agencia Prueba", clienteId, "Vigente",
                HOY.minusYears(2));
        CobroFila cobro = new CobroFila(UUID.randomUUID(), prestamo.id(), asesor.getId(), "ABIERTO", null);
        PagoRepositorio pagos = mock(PagoRepositorio.class);
        when(pagos.cobro(cobro.id())).thenReturn(Optional.of(cobro));
        when(pagos.prestamo(prestamo.id())).thenReturn(Optional.of(prestamo));

        EstadoClienteServicio estados = mock(EstadoClienteServicio.class);
        doThrow(EstadoClienteServicio.rechazoExtrajudicial()).when(estados).exigirNoExtrajudicial(clienteId);
        ProveedorYape simulado = mock(ProveedorYape.class);
        ProveedorYape real = mock(ProveedorYape.class);
        Clock reloj = Clock.fixed(HOY.atStartOfDay(ZoneId.of("America/Lima")).toInstant(), ZoneId.of("America/Lima"));

        VerificacionYapeServicio servicio = new VerificacionYapeServicio(pagos, mock(YapeRepositorio.class),
                mock(ConfiguracionYape.class), new YapeConfiguracionSpring.Proveedores(simulado, real),
                mock(CobroServicio.class), estados, mock(PlatformTransactionManager.class), reloj);

        PrestamoException e = assertThrows(PrestamoException.class, () -> servicio.verificar(asesor, cobro.id(),
                new SolicitudVerificarYape(new BigDecimal("50.00"), "012", null)));

        assertEquals(Codigo.CLIENTE_EXTRAJUDICIAL, e.getCodigo());
        verify(simulado, never()).verificar(any());
        verify(real, never()).verificar(any());
    }
}
