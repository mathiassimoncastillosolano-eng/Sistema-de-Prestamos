package com.nexora.backend.pagos.servicios;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.dto.PagoDtos.CuotaDeuda;
import com.nexora.backend.pagos.dto.PagoDtos.TramoMora;
import com.nexora.backend.pagos.dto.PagoDtos.VistaPrevia;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.CuotaFila;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PrestamoBase;
import com.nexora.backend.prestamos.servicios.EstadoClienteServicio;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** La vista previa del cobro explica la mora de cada cuota: vencimiento, días cobrados y tramos. */
class PagoServicioVistaPreviaTest {

    private final ZoneId lima = ZoneId.of("America/Lima");
    /** Hoy: 10 de diciembre de 2026 en Lima. */
    private final Clock reloj = Clock.fixed(LocalDate.of(2026, 12, 10).atStartOfDay(lima).toInstant().plusSeconds(12 * 3600), lima);
    private final PagoRepositorio repositorio = mock(PagoRepositorio.class);
    private final PagoServicio servicio = new PagoServicio(repositorio, mock(EstadoClienteServicio.class), reloj, "Agencia", "", "");
    private final UUID prestamoId = UUID.randomUUID();

    private static BigDecimal d(String v) {
        return new BigDecimal(v);
    }

    private static void igual(String esperado, BigDecimal real) {
        assertEquals(0, d(esperado).compareTo(real), "esperado " + esperado + " y fue " + real);
    }

    @Test
    void cuotaDeCienVencidaElCincoExplicaCuatroDiasDeMoraCompuestaAlDiez() {
        when(repositorio.prestamo(prestamoId)).thenReturn(Optional.of(new PrestamoBase(prestamoId, 7L, UUID.randomUUID(),
                "Lima Centro", UUID.randomUUID(), "Vigente", LocalDate.of(2026, 11, 5))));
        when(repositorio.cuotas(prestamoId)).thenReturn(List.of(
                new CuotaFila(1, LocalDate.of(2026, 12, 5), d("80.00"), d("20.00"), d("100.00"), "PENDIENTE"),
                new CuotaFila(2, LocalDate.of(2027, 1, 5), d("85.00"), d("15.00"), d("100.00"), "PENDIENTE")));
        when(repositorio.abonos(prestamoId)).thenReturn(Map.of());

        VistaPrevia vista = servicio.previsualizar(mock(Perfil.class), prestamoId, null, null, null);

        assertEquals(LocalDate.of(2026, 12, 10), vista.fechaEfectiva());
        CuotaDeuda vencida = vista.cuotas().get(0);
        igual("4.06", vencida.moraPendiente());
        igual("4.06", vencida.moraDevengada());
        igual("0.00", vencida.moraPagada());
        assertEquals(1, vencida.tramosMora().size());
        TramoMora tramo = vencida.tramosMora().get(0);
        assertEquals(LocalDate.of(2026, 12, 6), tramo.desde());
        assertEquals(LocalDate.of(2026, 12, 9), tramo.hasta());
        assertEquals(4, tramo.dias());
        igual("100.00", tramo.baseInicial());
        igual("1.00", tramo.primerCargo());
        igual("4.06", tramo.mora());

        // La cuota que aún no vence no tiene mora que explicar.
        assertTrue(vista.cuotas().get(1).tramosMora().isEmpty());
    }
}
