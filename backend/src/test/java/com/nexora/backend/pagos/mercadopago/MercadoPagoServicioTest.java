package com.nexora.backend.pagos.mercadopago;

import com.nexora.backend.pagos.mercadopago.MercadoPagoCliente.PagoMp;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.CobroFila;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.Clock;
import java.util.Optional;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** El webhook solo guarda pagos que Mercado Pago confirma como aprobados, una sola vez y en cobros abiertos. */
class MercadoPagoServicioTest {

    private final UUID cobroId = UUID.randomUUID();
    private MercadoPagoCliente mp;
    private PagoRepositorio repo;
    private MercadoPagoServicio servicio;

    @BeforeEach
    void preparar() {
        mp = mock(MercadoPagoCliente.class);
        repo = mock(PagoRepositorio.class);
        servicio = new MercadoPagoServicio(mp, repo, null, null, null, Clock.systemUTC());
    }

    private void cobro(String estado) {
        when(repo.bloquearCobro(cobroId)).thenReturn(Optional.of(new CobroFila(cobroId, UUID.randomUUID(), UUID.randomUUID(), estado, null)));
    }

    @Test
    void pagoAprobadoSeGuardaEnElCobro() {
        cobro("ABIERTO");
        when(mp.pago("123")).thenReturn(new PagoMp("123", "approved", new BigDecimal("10"), "PEN", cobroId.toString()));
        servicio.procesarAviso("123");
        verify(repo).crearComponenteMercadoPago(cobroId, new BigDecimal("10.00"), "123");
    }

    @Test
    void pagoPendienteOrechazadoNoSeGuarda() {
        cobro("ABIERTO");
        when(mp.pago("124")).thenReturn(new PagoMp("124", "pending", new BigDecimal("10"), "PEN", cobroId.toString()));
        servicio.procesarAviso("124");
        verify(repo, never()).crearComponenteMercadoPago(any(), any(), anyString());
    }

    @Test
    void elMismoPagoNoSeGuardaDosVeces() {
        cobro("ABIERTO");
        when(repo.pagoMercadoPagoRegistrado("125")).thenReturn(true);
        when(mp.pago("125")).thenReturn(new PagoMp("125", "approved", new BigDecimal("10"), "PEN", cobroId.toString()));
        servicio.procesarAviso("125");
        verify(repo, never()).crearComponenteMercadoPago(any(), any(), anyString());
    }

    @Test
    void cobroYaCerradoNoRecibePagos() {
        cobro("CONFIRMADO");
        when(mp.pago("126")).thenReturn(new PagoMp("126", "approved", new BigDecimal("10"), "PEN", cobroId.toString()));
        servicio.procesarAviso("126");
        verify(repo, never()).crearComponenteMercadoPago(any(), any(), anyString());
    }

    @Test
    void idRaroNiSiquieraConsultaAMercadoPago() {
        servicio.procesarAviso("../../x");
        verify(mp, never()).pago(anyString());
    }
}
