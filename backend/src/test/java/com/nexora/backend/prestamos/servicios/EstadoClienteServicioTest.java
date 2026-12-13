package com.nexora.backend.prestamos.servicios;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nexora.backend.prestamos.dominio.EstadoCliente;
import com.nexora.backend.prestamos.dominio.EstadoCliente.Situacion;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import com.nexora.backend.prestamos.repositorios.EstadoClienteRepositorio;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

class EstadoClienteServicioTest {

    private final PrestamoConsultaServicio consultas = mock(PrestamoConsultaServicio.class);
    private final EstadoClienteRepositorio repositorio = mock(EstadoClienteRepositorio.class);
    private final EstadoClienteServicio servicio = new EstadoClienteServicio(consultas, repositorio);

    private static final Situacion ACTIVO = new Situacion(EstadoCliente.ACTIVO, null);
    private static final Situacion MOROSO = new Situacion(EstadoCliente.MOROSO, null);
    private static final Situacion EXTRAJUDICIAL = new Situacion(EstadoCliente.EXTRAJUDICIAL, LocalDate.of(2026, 9, 30));

    @Test
    void actualizar_guarda_y_devuelve_el_estado_calculado() {
        UUID id = UUID.randomUUID();
        when(consultas.situacionCliente(id)).thenReturn(MOROSO);

        assertEquals(EstadoCliente.MOROSO, servicio.actualizar(id));
        verify(repositorio).guardar(id, MOROSO);
    }

    @Test
    void exigir_no_extrajudicial_rechaza_con_409_al_cliente_extrajudicial() {
        UUID id = UUID.randomUUID();
        when(consultas.situacionCliente(id)).thenReturn(EXTRAJUDICIAL);

        PrestamoException e = assertThrows(PrestamoException.class, () -> servicio.exigirNoExtrajudicial(id));

        assertEquals(Codigo.CLIENTE_EXTRAJUDICIAL, e.getCodigo());
        assertEquals(HttpStatus.CONFLICT, e.getCodigo().estado());
    }

    @Test
    void exigir_no_extrajudicial_deja_pasar_al_cliente_activo_y_al_moroso() {
        UUID activo = UUID.randomUUID();
        UUID moroso = UUID.randomUUID();
        when(consultas.situacionCliente(activo)).thenReturn(ACTIVO);
        when(consultas.situacionCliente(moroso)).thenReturn(MOROSO);

        assertDoesNotThrow(() -> servicio.exigirNoExtrajudicial(activo));
        assertDoesNotThrow(() -> servicio.exigirNoExtrajudicial(moroso));
    }

    @Test
    void actualizar_todos_deja_activo_a_quien_no_tiene_prestamos_y_cuenta_solo_los_cambios() {
        UUID moroso = UUID.randomUUID();
        UUID extrajudicial = UUID.randomUUID();
        UUID sinPrestamos = UUID.randomUUID();
        when(consultas.situacionesDeClientes()).thenReturn(Map.of(moroso, MOROSO, extrajudicial, EXTRAJUDICIAL));
        when(repositorio.idsDeClientes()).thenReturn(List.of(moroso, extrajudicial, sinPrestamos));
        when(repositorio.guardar(any(), any())).thenReturn(true, false, true);

        assertEquals(2, servicio.actualizarTodos());
        verify(repositorio).guardar(moroso, MOROSO);
        verify(repositorio).guardar(extrajudicial, EXTRAJUDICIAL);
        verify(repositorio).guardar(sinPrestamos, ACTIVO);
    }

    @Test
    void el_estado_recalculado_se_guarda_en_una_transaccion_propia_que_el_rechazo_no_deshace() throws NoSuchMethodException {
        // La propagación solo se comprueba de verdad contra una base real; aquí se fija la configuración para que no se pierda.
        Transactional consulta = EstadoClienteServicio.class.getMethod("esExtrajudicial", UUID.class).getAnnotation(Transactional.class);
        Transactional exigencia = EstadoClienteServicio.class.getMethod("exigirNoExtrajudicial", UUID.class).getAnnotation(Transactional.class);

        assertEquals(Propagation.REQUIRES_NEW, consulta.propagation());
        assertEquals(Propagation.REQUIRES_NEW, exigencia.propagation());
        assertArrayEquals(new Class<?>[] {PrestamoException.class}, exigencia.noRollbackFor());
    }

    @Test
    void al_arrancar_recalcula_y_guarda_el_estado_de_todos_los_clientes() {
        UUID atrasado = UUID.randomUUID();
        when(consultas.situacionesDeClientes()).thenReturn(Map.of(atrasado, EXTRAJUDICIAL));
        when(repositorio.idsDeClientes()).thenReturn(List.of(atrasado));

        servicio.actualizarAlArrancar();

        verify(repositorio).guardar(atrasado, EXTRAJUDICIAL);
    }

    @Test
    void si_la_base_falla_al_arrancar_el_servidor_igual_arranca() {
        when(consultas.situacionesDeClientes()).thenThrow(new IllegalStateException("La base aún no responde"));

        assertDoesNotThrow(servicio::actualizarAlArrancar);
    }
}
