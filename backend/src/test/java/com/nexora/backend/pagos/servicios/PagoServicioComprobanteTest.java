package com.nexora.backend.pagos.servicios;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nexora.backend.autenticacion.entidades.Agencia;
import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.dto.PagoDtos.PagoRegistrado;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.ClienteBase;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.CuotaFila;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PagoCreado;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.Politica;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PrestamoBase;
import com.nexora.backend.prestamos.servicios.EstadoClienteServicio;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/**
 * Al registrar un pago se emite, en la misma transacción, una boleta (cliente con DNI) o una factura (cliente con RUC),
 * numerada en su serie y con el IGV de los intereses separado.
 */
class PagoServicioComprobanteTest {

    private final ZoneId lima = ZoneId.of("America/Lima");
    /** Hoy: 10 de diciembre de 2026 en Lima. */
    private final Clock reloj = Clock.fixed(LocalDate.of(2026, 12, 10).atStartOfDay(lima).toInstant().plusSeconds(12 * 3600), lima);
    private final PagoRepositorio repositorio = mock(PagoRepositorio.class);
    private final PagoServicio servicio = new PagoServicio(repositorio, mock(EstadoClienteServicio.class), reloj,
            "Préstamos Castillo", "20612345678", "Av. Arequipa 1234, Lince, Lima");
    private final UUID prestamoId = UUID.randomUUID();
    private final UUID clienteId = UUID.randomUUID();
    private final UUID agenciaId = UUID.randomUUID();
    private Perfil asesora;

    private static BigDecimal d(String v) {
        return new BigDecimal(v);
    }

    @BeforeEach
    void prestamoConCuotaVencidaElCinco() {
        Agencia agencia = mock(Agencia.class);
        when(agencia.getId()).thenReturn(agenciaId);
        asesora = mock(Perfil.class);
        when(asesora.getId()).thenReturn(UUID.randomUUID());
        when(asesora.getRol()).thenReturn("asesor");
        when(asesora.getAgencia()).thenReturn(agencia);

        when(repositorio.bloquearPrestamo(prestamoId)).thenReturn(Optional.of(new PrestamoBase(prestamoId, 1001L, agenciaId,
                "Lima Centro", clienteId, "Vigente", LocalDate.of(2026, 11, 5))));
        when(repositorio.pagoPorClave(any(), anyString())).thenReturn(Optional.empty());
        // Cuota 1: S/ 80 de capital + S/ 20 de interés, vencida el 5-dic → al 10-dic lleva S/ 4 de mora.
        when(repositorio.cuotas(prestamoId)).thenReturn(List.of(
                new CuotaFila(1, LocalDate.of(2026, 12, 5), d("80.00"), d("20.00"), d("100.00"), "PENDIENTE"),
                new CuotaFila(2, LocalDate.of(2027, 1, 5), d("85.00"), d("15.00"), d("100.00"), "PENDIENTE")));
        when(repositorio.abonos(prestamoId)).thenReturn(Map.of());
        when(repositorio.politicaVigente(any())).thenReturn(new Politica("PAUSA_MENSUAL_V1", true));
        when(repositorio.insertarPago(any(), any(), any(), anyString(), any(), any(), any(), any(), any(), any(), anyString(), any(),
                anyBoolean(), anyString())).thenReturn(new PagoCreado(UUID.randomUUID(), 7L, OffsetDateTime.parse("2026-12-10T10:15:00-05:00")));
        when(repositorio.nombreDePerfil(any())).thenReturn("Rosa Elena Quispe");
    }

    private PagoRegistrado pagarCuotaConMora() {
        return servicio.registrar(new PagoServicio.Orden(prestamoId, asesora, "COBRO", LocalDate.of(2026, 12, 10), null, d("104.00"),
                List.of(new PagoServicio.Medio("EFECTIVO", d("104.00"), d("110.00"), null, null, "PRESENCIAL")), "clave-abcdef-1",
                null, null));
    }

    @Test
    void clienteConDniRecibeBoletaB001ConElIgvDeLosInteresesSeparado() {
        when(repositorio.cliente(clienteId)).thenReturn(Optional.of(new ClienteBase(clienteId, "Juan Pérez Quispe", "DNI", "45678912",
                null, "Jr. Las Flores 120, Lima")));
        when(repositorio.siguienteCorrelativo("B001")).thenReturn(12);

        PagoRegistrado r = pagarCuotaConMora();

        assertEquals("B001-00000012", r.comprobante());
        ArgumentCaptor<String> json = ArgumentCaptor.forClass(String.class);
        verify(repositorio).insertarComprobante(any(), eq(7L), eq("comprobante-sunat-1"), json.capture(), anyString(), any(),
                eq("BOLETA"), eq("B001"), eq(12));
        verify(repositorio, never()).siguienteCorrelativo("F001");
        String datos = json.getValue();
        assertTrue(datos.startsWith("{\"tipo\":\"BOLETA\""));
        assertTrue(datos.contains("\"numero\":\"B001-00000012\""));
        assertTrue(datos.contains("\"ruc\":\"20612345678\""));
        assertTrue(datos.contains("\"domicilio\":\"Jr. Las Flores 120, Lima\""));
        assertTrue(datos.contains("\"opGravada\":16.95"));
        assertTrue(datos.contains("\"opInafecta\":84.00"));
        assertTrue(datos.contains("\"igv\":3.05"));
        assertTrue(datos.contains("\"importeTotal\":104.00"));
        assertTrue(!datos.contains("\"leyenda\""));
    }

    @Test
    void clienteConRucRecibeFacturaF001() {
        when(repositorio.cliente(clienteId)).thenReturn(Optional.of(new ClienteBase(clienteId, "Comercial Andina S.A.C.", "RUC 20",
                "20456789012", "Ana Torres", "Av. Brasil 500, Jesús María")));
        when(repositorio.siguienteCorrelativo("F001")).thenReturn(3);

        PagoRegistrado r = pagarCuotaConMora();

        assertEquals("F001-00000003", r.comprobante());
        verify(repositorio).insertarComprobante(any(), eq(7L), eq("comprobante-sunat-1"), anyString(), anyString(), any(),
                eq("FACTURA"), eq("F001"), eq(3));
        verify(repositorio, never()).siguienteCorrelativo("B001");
    }
}
