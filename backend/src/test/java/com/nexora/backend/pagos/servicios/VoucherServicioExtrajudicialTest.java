package com.nexora.backend.pagos.servicios;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nexora.backend.autenticacion.entidades.Agencia;
import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.dto.PagoDtos.PagoRegistrado;
import com.nexora.backend.pagos.dto.PagoDtos.SolicitudConfirmarVoucher;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PrestamoBase;
import com.nexora.backend.pagos.repositorios.VoucherRepositorio;
import com.nexora.backend.pagos.repositorios.VoucherRepositorio.VoucherFila;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import com.nexora.backend.prestamos.servicios.EstadoClienteServicio;
import java.io.IOException;
import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Bloqueo extrajudicial en el pago con voucher: no se recibe un voucher nuevo ni se confirma uno pendiente. */
class VoucherServicioExtrajudicialTest {

    private static final LocalDate HOY = LocalDate.of(2026, 12, 12);
    private static final byte[] PDF = "%PDF-1.4 voucher de prueba".getBytes();

    @TempDir
    Path almacenamiento;

    private final VoucherRepositorio vouchers = mock(VoucherRepositorio.class);
    private final PagoRepositorio pagosRepo = mock(PagoRepositorio.class);
    private final PagoServicio pagos = mock(PagoServicio.class);
    private final EstadoClienteServicio estados = mock(EstadoClienteServicio.class);
    private final Clock reloj = Clock.fixed(HOY.atStartOfDay(ZoneId.of("America/Lima")).toInstant(), ZoneId.of("America/Lima"));
    private VoucherServicio servicio;

    private final UUID clienteId = UUID.randomUUID();
    private final UUID agenciaId = UUID.randomUUID();
    private Perfil asesor;
    private PrestamoBase prestamo;

    @BeforeEach
    void preparar() {
        servicio = new VoucherServicio(vouchers, pagosRepo, pagos, estados, reloj, almacenamiento.toString());
        Agencia agencia = mock(Agencia.class);
        when(agencia.getId()).thenReturn(agenciaId);
        asesor = mock(Perfil.class);
        when(asesor.getId()).thenReturn(UUID.randomUUID());
        when(asesor.getRol()).thenReturn("asesor");
        when(asesor.getAgencia()).thenReturn(agencia);

        prestamo = new PrestamoBase(UUID.randomUUID(), 1001, agenciaId, "Agencia Prueba", clienteId, "Vigente", HOY.minusYears(2));
        when(pagosRepo.prestamo(prestamo.id())).thenReturn(Optional.of(prestamo));

        doThrow(EstadoClienteServicio.rechazoExtrajudicial()).when(estados).exigirNoExtrajudicial(clienteId);
    }

    private VoucherFila voucher(String estado) {
        return new VoucherFila(UUID.randomUUID(), prestamo.id(), asesor.getId(), OffsetDateTime.now(reloj), "voucher.pdf",
                "application/pdf", PDF.length, "sha-de-prueba", "ruta/voucher.pdf", "{}", null, estado, null);
    }

    private static SolicitudConfirmarVoucher solicitud() {
        return new SolicitudConfirmarVoucher("Cliente Prueba", "Agencia Prueba", "2026-12-11T10:30", HOY.minusDays(1),
                new BigDecimal("80.00"), "PEN", "OP-123456", "YAPE", null, "clave-voucher-1");
    }

    private static void esRechazoExtrajudicial(PrestamoException e) {
        assertEquals(Codigo.CLIENTE_EXTRAJUDICIAL, e.getCodigo());
    }

    @Test
    void no_recibe_un_voucher_de_un_cliente_extrajudicial_ni_guarda_el_archivo() throws IOException {
        esRechazoExtrajudicial(assertThrows(PrestamoException.class,
                () -> servicio.subir(asesor, prestamo.id(), "voucher.pdf", PDF)));

        verify(vouchers, never()).insertar(any(), any(), any(), any(), any(), any(Long.class), any(), any(), any());
        try (Stream<Path> archivos = Files.list(almacenamiento)) {
            assertTrue(archivos.findAny().isEmpty(), "No debe guardarse ningún archivo en disco.");
        }
    }

    @Test
    void no_confirma_un_voucher_pendiente_de_un_cliente_extrajudicial() {
        VoucherFila pendiente = voucher("SUBIDO");
        when(vouchers.bloquear(pendiente.id())).thenReturn(Optional.of(pendiente));

        esRechazoExtrajudicial(assertThrows(PrestamoException.class,
                () -> servicio.confirmar(asesor, pendiente.id(), solicitud())));
        verify(pagos, never()).registrar(any());
    }

    @Test
    void el_reintento_de_un_voucher_ya_confirmado_no_se_bloquea() {
        VoucherFila confirmado = voucher("CONFIRMADO");
        when(vouchers.bloquear(confirmado.id())).thenReturn(Optional.of(confirmado));
        PagoRegistrado yaRegistrado = new PagoRegistrado(UUID.randomUUID(), 7, "CP-000007", true, HOY.minusDays(1),
                new BigDecimal("80.00"), new BigDecimal("420.00"));
        when(pagos.registrar(any())).thenReturn(yaRegistrado);

        assertEquals(yaRegistrado, servicio.confirmar(asesor, confirmado.id(), solicitud()));
        verify(estados, never()).exigirNoExtrajudicial(any());
    }
}
