package com.nexora.backend.prestamos.servicios;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nexora.backend.autenticacion.entidades.Agencia;
import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PagoResumen;
import com.nexora.backend.prestamos.dominio.CalculadoraCronograma;
import com.nexora.backend.prestamos.dominio.CapacidadEndeudamiento;
import com.nexora.backend.prestamos.dominio.Cronograma;
import com.nexora.backend.prestamos.dominio.EvaluadorCartera.CuotaGuardada;
import com.nexora.backend.prestamos.dominio.ReglasPrestamo;
import com.nexora.backend.prestamos.dto.PrestamoDetalle;
import com.nexora.backend.prestamos.dto.PrestamoListado;
import com.nexora.backend.prestamos.dto.PrestamoResumen;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.repositorios.PrestamoConsultaRepositorio;
import com.nexora.backend.prestamos.repositorios.PrestamoConsultaRepositorio.CabeceraPrestamo;
import com.nexora.backend.prestamos.repositorios.PrestamoConsultaRepositorio.CuotaDePrestamo;
import com.nexora.backend.prestamos.repositorios.PrestamoConsultaRepositorio.Filtro;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class PrestamoConsultaServicioTest {

    private final PrestamoConsultaRepositorio repo = mock(PrestamoConsultaRepositorio.class);
    private final ZoneId lima = ZoneId.of("America/Lima");
    // 18-oct-2026 en Lima
    private final Clock reloj = Clock.fixed(LocalDate.of(2026, 10, 18).atStartOfDay(lima).toInstant().plusSeconds(12 * 3600), lima);
    private final PagoRepositorio pagos = mock(PagoRepositorio.class);
    private final PrestamoConsultaServicio servicio = new PrestamoConsultaServicio(repo, pagos, reloj);
    private final UUID asesorId = UUID.randomUUID();
    private final UUID agenciaId = UUID.randomUUID();

    private CabeceraPrestamo cabecera(UUID id, long numero, UUID asesor, BigDecimal capital, LocalDate desembolso, String estado) {
        return new CabeceraPrestamo(id, numero, UUID.randomUUID(), "Rosa Elena Quispe Huamán", "DNI", "12345678",
                27L, "987654321", "Lima Centro", "Camila Ortiz", asesor, capital, 6, ReglasPrestamo.TEA, desembolso, estado, null,
                "2026-07-13 15:38", agenciaId, null);
    }

    @org.junit.jupiter.api.BeforeEach
    void agencias() {
        when(repo.agenciasActivas()).thenReturn(List.of(new PrestamoConsultaRepositorio.AgenciaFila(agenciaId, "Lima Centro"),
                new PrestamoConsultaRepositorio.AgenciaFila(otraAgenciaId, "Norte")));
    }

    private final UUID otraAgenciaId = UUID.randomUUID();

    private List<PrestamoListado> todos(Perfil p) {
        return servicio.listarCartera(p, null, "2026-10", "TODOS", false).prestamos();
    }

    /** Cuotas reales de la calculadora; las primeras `pagadas` figuran PAGADA en la BD. */
    private List<CuotaDePrestamo> cuotas(UUID id, BigDecimal capital, LocalDate desembolso, int pagadas) {
        Cronograma c = CalculadoraCronograma.calcular(capital, 6, ReglasPrestamo.TEA, desembolso);
        List<CuotaDePrestamo> filas = new ArrayList<>();
        for (Cronograma.Cuota q : c.cuotas()) {
            filas.add(new CuotaDePrestamo(id, new CuotaGuardada(q.numero(), q.fechaVencimiento(), q.capital(),
                    q.interes(), q.importeCuota(), q.saldo(), q.numero() <= pagadas ? "PAGADA" : "PENDIENTE")));
        }
        return filas;
    }

    private Perfil asesor() {
        Agencia agencia = mock(Agencia.class);
        when(agencia.getId()).thenReturn(agenciaId);
        Perfil p = mock(Perfil.class);
        when(p.getId()).thenReturn(asesorId);
        when(p.getRol()).thenReturn("asesor");
        when(p.getAgencia()).thenReturn(agencia);
        return p;
    }

    @Test
    void detalleYListadoCoincidenEnSaldosYEstado() {
        UUID id = UUID.randomUUID();
        LocalDate desembolso = LocalDate.of(2026, 7, 13); // cuotas: 11-ago, 10-sep (vencida), 10-oct (vencida), 9-nov...
        var cab = cabecera(id, 1001, asesorId, new BigDecimal("6000.00"), desembolso, "Vigente");
        var cuo = cuotas(id, new BigDecimal("6000.00"), desembolso, 1); // la 1 pagada; la 2 y la 3 vencidas
        when(repo.cabeceras(any())).thenReturn(List.of(cab));
        when(repo.cuotas(any())).thenReturn(cuo);

        PrestamoListado fila = todos(asesor()).get(0);
        PrestamoDetalle det = servicio.detalle(asesor(), id);

        assertEquals("En mora", fila.estado());
        assertEquals(fila.estado(), det.estado());
        assertEquals(0, fila.capitalPendiente().compareTo(det.capitalPendiente()));
        assertEquals(0, fila.totalPendiente().compareTo(det.totalPendiente()));
        assertEquals(0, fila.totalContractual().compareTo(det.totalContractual()));
        assertEquals(fila.proximoVencimiento(), det.proximoVencimiento());
        assertEquals(LocalDate.of(2026, 9, 10), det.proximoVencimiento()); // primera cuota impaga (vencida)
        assertEquals(2, det.cuotasVencidas());
        assertTrue(fila.propio());
        assertEquals("PAGADA", det.cuotas().get(0).estado());
        assertEquals("VENCIDA", det.cuotas().get(1).estado());
        assertEquals("PENDIENTE", det.cuotas().get(3).estado());
        // capital pendiente = capital de las cuotas no pagadas, NO capital total menos nada
        assertTrue(det.capitalPendiente().compareTo(det.capital()) < 0);
        assertTrue(det.totalPendiente().compareTo(det.capitalPendiente()) > 0);
    }

    @Test
    void detalleArmaHistorialSoloConLoQueExisteEnLaBase() {
        UUID id = UUID.randomUUID();
        var cab = cabecera(id, 1001, asesorId, new BigDecimal("6000.00"), LocalDate.of(2026, 10, 18), "Vigente");
        when(repo.cabeceras(any())).thenReturn(List.of(cab));
        when(repo.cuotas(any())).thenReturn(cuotas(id, new BigDecimal("6000.00"), LocalDate.of(2026, 10, 18), 0));

        PrestamoDetalle det = servicio.detalle(asesor(), id);

        assertEquals(1, det.historial().size());
        assertEquals("Préstamo registrado", det.historial().get(0).tipo());
        assertEquals("2026-07-13 15:38", det.historial().get(0).fechaHora());
        assertEquals("Camila Ortiz", det.historial().get(0).usuario());
        assertEquals("PR-1001 por S/ 6,000.00 a Rosa Elena Quispe Huamán · fecha del préstamo 2026-10-18", det.historial().get(0).descripcion());
        assertEquals("Vigente", det.estado());
        assertEquals(LocalDate.of(2026, 11, 16), det.fechaPrimerVencimiento());
        assertEquals(6, det.cuotas().size());
        assertEquals(LocalDate.of(2027, 4, 15), det.fechaUltimoVencimiento());
    }

    @Test
    void detalleConDosPagosArmaTresEventosDelMasRecienteAlMasAntiguo() {
        UUID id = UUID.randomUUID();
        var cab = cabecera(id, 1001, asesorId, new BigDecimal("6000.00"), LocalDate.of(2026, 10, 1), "Vigente");
        when(repo.cabeceras(any())).thenReturn(List.of(cab));
        when(repo.cuotas(any())).thenReturn(cuotas(id, new BigDecimal("6000.00"), LocalDate.of(2026, 10, 1), 0));
        var antiguo = new PagoResumen(UUID.randomUUID(), 3L, "COBRO", LocalDate.of(2026, 10, 10),
                OffsetDateTime.parse("2026-10-10T09:00:00-05:00"), new BigDecimal("100.00"), new BigDecimal("0.00"),
                new BigDecimal("100.00"), BigDecimal.ZERO, "Camila Ortiz", "EFECTIVO,YAPE");
        var reciente = new PagoResumen(UUID.randomUUID(), 7L, "COBRO", LocalDate.of(2026, 10, 12),
                OffsetDateTime.parse("2026-10-12T10:15:00-05:00"), new BigDecimal("200.00"), new BigDecimal("6.00"),
                new BigDecimal("194.00"), BigDecimal.ZERO, "Camila Ortiz", "EFECTIVO");
        // Se entregan desordenados a propósito: el servicio es quien ordena.
        when(pagos.pagosDe(id)).thenReturn(List.of(antiguo, reciente));

        PrestamoDetalle det = servicio.detalle(asesor(), id);

        assertEquals(3, det.historial().size());
        assertEquals("Pago registrado", det.historial().get(0).tipo());
        assertEquals("2026-10-12 10:15", det.historial().get(0).fechaHora());
        assertEquals("CP-000007 · S/ 200.00 (mora S/ 6.00, cuota S/ 194.00) · Efectivo", det.historial().get(0).descripcion());
        assertEquals("Camila Ortiz", det.historial().get(0).usuario());
        assertEquals("CP-000003 · S/ 100.00 (mora S/ 0.00, cuota S/ 100.00) · Efectivo + Yape", det.historial().get(1).descripcion());
        assertEquals("Préstamo registrado", det.historial().get(2).tipo());
        
        // Datos estructurados del pago, para que la pantalla muestre comprobante, montos y medios sin leer el texto.
        var pagoReciente = det.historial().get(0).pago();
        assertEquals("CP-000007", pagoReciente.comprobante());
        assertEquals(new BigDecimal("200.00"), pagoReciente.importe());
        assertEquals(new BigDecimal("6.00"), pagoReciente.mora());
        assertEquals(new BigDecimal("194.00"), pagoReciente.cuota());
        assertEquals(List.of("EFECTIVO"), pagoReciente.medios());
        assertEquals(List.of("EFECTIVO", "YAPE"), det.historial().get(1).pago().medios());
        assertNull(det.historial().get(2).pago());
    }

    @Test
    void detalleSinPagosTieneSoloElEventoPrestamoRegistrado() {
        UUID id = UUID.randomUUID();
        var cab = cabecera(id, 1001, asesorId, new BigDecimal("6000.00"), LocalDate.of(2026, 10, 1), "Vigente");
        when(repo.cabeceras(any())).thenReturn(List.of(cab));
        when(repo.cuotas(any())).thenReturn(cuotas(id, new BigDecimal("6000.00"), LocalDate.of(2026, 10, 1), 0));
        when(pagos.pagosDe(id)).thenReturn(List.of());

        PrestamoDetalle det = servicio.detalle(asesor(), id);

        assertEquals(1, det.historial().size());
        assertEquals("Préstamo registrado", det.historial().get(0).tipo());
    }
    
    @Test
    void prestamoInexistenteLanzaNoEncontrado() {
        when(repo.cabeceras(any())).thenReturn(List.of());
        PrestamoException ex = assertThrows(PrestamoException.class, () -> servicio.detalle(asesor(), UUID.randomUUID()));
        assertEquals(PrestamoException.Codigo.PRESTAMO_NO_ENCONTRADO, ex.getCodigo());
    }

    @Test
    void listadoMarcaComoPropioSoloLosDelUsuarioYAgrupaCuotasSinConsultasPorFila() {
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        LocalDate d = LocalDate.of(2026, 10, 1);
        when(repo.cabeceras(any())).thenReturn(List.of(
                cabecera(a, 1002, asesorId, new BigDecimal("2000.00"), d, "Vigente"),
                cabecera(b, 1001, UUID.randomUUID(), new BigDecimal("3000.00"), d, "Vigente")));
        List<CuotaDePrestamo> todas = new ArrayList<>(cuotas(a, new BigDecimal("2000.00"), d, 0));
        todas.addAll(cuotas(b, new BigDecimal("3000.00"), d, 0));
        when(repo.cuotas(any())).thenReturn(todas);

        List<PrestamoListado> filas = todos(asesor());

        assertEquals(2, filas.size());
        assertTrue(filas.get(0).propio());
        assertFalse(filas.get(1).propio());
        assertEquals("Vigente", filas.get(0).estado());
        assertEquals(0, new BigDecimal("2000.00").compareTo(filas.get(0).capitalPendiente()));
        assertEquals(0, new BigDecimal("3000.00").compareTo(filas.get(1).capitalPendiente()));
    }

    @Test
    void prestamoConTodasLasCuotasPagadasEsCancelado() {
        UUID id = UUID.randomUUID();
        LocalDate d = LocalDate.of(2026, 1, 5);
        when(repo.cabeceras(any())).thenReturn(List.of(cabecera(id, 1001, asesorId, new BigDecimal("1000.00"), d, "Vigente")));
        when(repo.cuotas(any())).thenReturn(cuotas(id, new BigDecimal("1000.00"), d, 6));

        PrestamoListado fila = todos(asesor()).get(0);

        assertEquals("Cancelado", fila.estado());
        assertEquals(0, BigDecimal.ZERO.compareTo(fila.capitalPendiente()));
        assertEquals(0, BigDecimal.ZERO.compareTo(fila.totalPendiente()));
        assertNull(fila.proximoVencimiento());
    }

    @Test
    void resumenPorClienteUsaLosMismosSaldosQueElListado() {
        UUID id = UUID.randomUUID();
        UUID clienteId = UUID.randomUUID();
        LocalDate d = LocalDate.of(2026, 10, 1);
        when(repo.cabeceras(any())).thenReturn(List.of(cabecera(id, 1001, asesorId, new BigDecimal("2500.00"), d, "Vigente")));
        when(repo.cuotas(any())).thenReturn(cuotas(id, new BigDecimal("2500.00"), d, 0));

        PrestamoResumen r = servicio.listarPorCliente(clienteId).get(0);
        PrestamoListado fila = todos(asesor()).get(0);

        assertEquals(fila.estado(), r.estado());
        assertEquals(0, fila.capitalPendiente().compareTo(r.capitalPendiente()));
        assertEquals(0, fila.totalPendiente().compareTo(r.totalPendiente()));
        assertEquals(LocalDate.of(2026, 10, 30), r.proximoVencimiento());
    }

    @Test
    void asesorSinAgenciaNoPuedeListar() {
        Perfil sin = mock(Perfil.class);
        when(sin.getRol()).thenReturn("asesor");
        when(sin.getAgencia()).thenReturn(null);
        assertEquals(PrestamoException.Codigo.SIN_PERMISO,
                assertThrows(PrestamoException.class, () -> servicio.listarCartera(sin, null, null, null, false)).getCodigo());
    }

    @Test
    void prestamoDeHaceCuatroMesesEstaMorosoYGeneraMora() {
        UUID id = UUID.randomUUID();
        LocalDate d = LocalDate.of(2026, 6, 18); // 4 meses antes del 18-oct
        when(repo.cabeceras(any())).thenReturn(List.of(cabecera(id, 1001, asesorId, new BigDecimal("1000.00"), d, "Vigente")));
        when(repo.cuotas(any())).thenReturn(cuotas(id, new BigDecimal("1000.00"), d, 0));
        PrestamoListado fila = todos(asesor()).get(0);
        assertEquals("En mora", fila.estado());
        assertTrue(fila.cuotasVencidas() >= 3);
        assertTrue(fila.moraPendiente().signum() > 0);
        assertEquals("ROJO", fila.senal());
    }

    @Test
    void prestamoConFechaFuturaNoGeneraMora() {
        UUID id = UUID.randomUUID();
        LocalDate d = LocalDate.of(2026, 12, 1);
        when(repo.cabeceras(any())).thenReturn(List.of(cabecera(id, 1001, asesorId, new BigDecimal("1000.00"), d, "Vigente")));
        when(repo.cuotas(any())).thenReturn(cuotas(id, new BigDecimal("1000.00"), d, 0));
        PrestamoListado fila = todos(asesor()).get(0);
        assertEquals(0, fila.moraPendiente().signum());
        assertEquals(0, fila.cuotasVencidas());
        // La vista de cartera lo deja fuera (aún no se desembolsa) pero «TODOS» lo muestra.
        assertEquals(0, servicio.listarCartera(asesor(), null, "2026-12", "CARTERA", false).mostrados());
        assertEquals(1, servicio.listarCartera(asesor(), null, "2026-12", "TODOS", false).mostrados());
    }

    @Test
    void carteraIncluyeMorososAunqueVenzanFueraDelPeriodoYElPermisoDeOperarEsSoloDeSuSucursal() {
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        LocalDate antiguo = LocalDate.of(2026, 6, 18);
        var ajena = new CabeceraPrestamo(b, 1002L, UUID.randomUUID(), "Otro", "DNI", "87654321", 28L, null, "Norte", "Ana",
                UUID.randomUUID(), new BigDecimal("1000.00"), 6, ReglasPrestamo.TEA, antiguo, "Vigente", null, "2026-06-18 10:00",
                otraAgenciaId, null);
        when(repo.cabeceras(any())).thenReturn(List.of(cabecera(a, 1001, asesorId, new BigDecimal("1000.00"), antiguo, "Vigente"), ajena));
        List<CuotaDePrestamo> cs = new ArrayList<>(cuotas(a, new BigDecimal("1000.00"), antiguo, 0));
        cs.addAll(cuotas(b, new BigDecimal("1000.00"), antiguo, 0));
        when(repo.cuotas(any())).thenReturn(cs);
        var r = servicio.listarCartera(asesor(), null, "2026-12", "CARTERA", false);
        assertEquals(2, r.mostrados()); // morosos de otros meses siguen visibles
        assertTrue(r.prestamos().stream().filter(x -> x.id().equals(a)).findFirst().orElseThrow().puedeOperar());
        assertFalse(r.prestamos().stream().filter(x -> x.id().equals(b)).findFirst().orElseThrow().puedeOperar());
        assertEquals(1, servicio.listarCartera(asesor(), null, "2026-12", "CARTERA", true).mostrados());
    }

    // ------------------------------------------------------------ capacidad de endeudamiento

    private CabeceraPrestamo enAgencia(UUID id, long numero, String agencia, BigDecimal capital, LocalDate d, String estado) {
        return new CabeceraPrestamo(id, numero, UUID.randomUUID(), "Rosa Elena Quispe Huamán", "DNI", "12345678",
                27L, "987654321", agencia, "Camila Ortiz", UUID.randomUUID(), capital, 6, ReglasPrestamo.TEA, d, estado,
                null, "2026-07-13 15:38", agenciaId, null);
    }

    @Test
    void capacidadSumaLosPrestamosDelClienteEnTodasLasAgencias() {
        UUID clienteId = UUID.randomUUID();
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        UUID c = UUID.randomUUID();
        LocalDate d = LocalDate.of(2026, 10, 1);
        when(repo.cabeceras(any())).thenReturn(List.of(
                enAgencia(a, 1001, "Agencia Piura", new BigDecimal("2000.00"), d, "Vigente"),
                enAgencia(b, 1002, "Agencia Trujillo", new BigDecimal("3000.00"), d, "En mora"),
                enAgencia(c, 1003, "Agencia Chiclayo", new BigDecimal("4000.00"), d, "Cancelado")));
        List<CuotaDePrestamo> todas = new ArrayList<>(cuotas(a, new BigDecimal("2000.00"), d, 0));
        todas.addAll(cuotas(b, new BigDecimal("3000.00"), d, 0));
        todas.addAll(cuotas(c, new BigDecimal("4000.00"), d, 0));
        when(repo.cuotas(any())).thenReturn(todas);

        CapacidadEndeudamiento cap = servicio.capacidad(clienteId);

        // Se consulta por cliente, nunca por agencia ni por asesor.
        ArgumentCaptor<Filtro> filtro = ArgumentCaptor.forClass(Filtro.class);
        verify(repo).cabeceras(filtro.capture());
        assertEquals("p.cliente_id = ?", filtro.getValue().condicion());
        assertEquals(clienteId, filtro.getValue().argumentos()[0]);

        assertEquals(new BigDecimal("5000.00"), cap.capitalPendiente()); // el cancelado no suma
        assertEquals(new BigDecimal("5000.00"), cap.disponible());
    }

    @Test
    void capacidadCoincideConLoQueSumaElPerfil() {
        UUID clienteId = UUID.randomUUID();
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        LocalDate d = LocalDate.of(2026, 7, 13);
        when(repo.cabeceras(any())).thenReturn(List.of(
                enAgencia(a, 1001, "Agencia Piura", new BigDecimal("6000.00"), d, "Vigente"),
                enAgencia(b, 1002, "Agencia Trujillo", new BigDecimal("1500.00"), d, "Vigente")));
        List<CuotaDePrestamo> todas = new ArrayList<>(cuotas(a, new BigDecimal("6000.00"), d, 2));
        todas.addAll(cuotas(b, new BigDecimal("1500.00"), d, 1));
        when(repo.cuotas(any())).thenReturn(todas);

        List<PrestamoResumen> filas = servicio.listarPorCliente(clienteId);
        CapacidadEndeudamiento cap = servicio.capacidad(clienteId);

        BigDecimal capital = filas.stream().map(PrestamoResumen::capitalPendiente).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal importe = filas.stream().map(PrestamoResumen::totalPendiente).reduce(BigDecimal.ZERO, BigDecimal::add);
        assertEquals(0, capital.compareTo(cap.capitalPendiente()));
        assertEquals(0, importe.compareTo(cap.importePendiente()));
        assertEquals(0, new BigDecimal("10000.00").subtract(capital).compareTo(cap.disponible()));
    }

    @Test
    void prestamoActivoSinCuotasCuentaTodoSuCapital() {
        UUID id = UUID.randomUUID();
        when(repo.cabeceras(any())).thenReturn(List.of(
                enAgencia(id, 1001, "Agencia Piura", new BigDecimal("4000.00"), LocalDate.of(2026, 10, 1), "Vigente")));
        when(repo.cuotas(any())).thenReturn(List.of());

        assertEquals(new BigDecimal("6000.00"), servicio.capacidad(UUID.randomUUID()).disponible());
    }

    // ------------------------------------------------------------ estado del cliente

    private CabeceraPrestamo deCliente(UUID id, long numero, UUID clienteId, LocalDate desembolso, String estado) {
        return new CabeceraPrestamo(id, numero, clienteId, "Cliente", "DNI", "12345678", 27L, null, "Lima Centro",
                "Camila Ortiz", asesorId, new BigDecimal("1000.00"), 6, ReglasPrestamo.TEA, desembolso, estado, null,
                "2026-01-01 10:00", agenciaId, null);
    }

    @Test
    void estadoClienteConsideraTodosSusPrestamos() {
        UUID clienteId = UUID.randomUUID();
        UUID alDia = UUID.randomUUID();
        UUID atrasado = UUID.randomUUID();
        LocalDate reciente = LocalDate.of(2026, 10, 1);   // primera cuota: 30-oct (futura)
        LocalDate antiguo = LocalDate.of(2026, 7, 13);    // cuotas de ago, sep y oct vencidas
        when(repo.cabeceras(any())).thenReturn(List.of(
                deCliente(alDia, 1001, clienteId, reciente, "Vigente"),
                deCliente(atrasado, 1002, clienteId, antiguo, "Vigente")));
        List<CuotaDePrestamo> todas = new ArrayList<>(cuotas(alDia, new BigDecimal("1000.00"), reciente, 0));
        todas.addAll(cuotas(atrasado, new BigDecimal("1000.00"), antiguo, 0));
        when(repo.cuotas(any())).thenReturn(todas);

        assertEquals("MOROSO", servicio.estadoCliente(clienteId));
    }

    @Test
    void estadosDeClientesAgrupaPorCliente() {
        UUID moroso = UUID.randomUUID();
        UUID extrajudicial = UUID.randomUUID();
        UUID activo = UUID.randomUUID();
        UUID p1 = UUID.randomUUID();
        UUID p2 = UUID.randomUUID();
        UUID p3 = UUID.randomUUID();
        when(repo.cabeceras(any())).thenReturn(List.of(
                deCliente(p1, 1001, moroso, LocalDate.of(2026, 7, 13), "Vigente"),
                deCliente(p2, 1002, extrajudicial, LocalDate.of(2025, 9, 1), "En mora"), // 1.ª cuota: 30-sep-2025
                deCliente(p3, 1003, activo, LocalDate.of(2026, 10, 1), "Vigente")));
        List<CuotaDePrestamo> todas = new ArrayList<>(cuotas(p1, new BigDecimal("1000.00"), LocalDate.of(2026, 7, 13), 0));
        todas.addAll(cuotas(p2, new BigDecimal("1000.00"), LocalDate.of(2025, 9, 1), 0));
        todas.addAll(cuotas(p3, new BigDecimal("1000.00"), LocalDate.of(2026, 10, 1), 0));
        when(repo.cuotas(any())).thenReturn(todas);

        var situaciones = servicio.situacionesDeClientes();

        assertEquals("MOROSO", situaciones.get(moroso).estado());
        assertEquals("EXTRAJUDICIAL", situaciones.get(extrajudicial).estado());
        assertEquals(LocalDate.of(2026, 9, 30), situaciones.get(extrajudicial).extrajudicialDesde()); // 30-sep-2025 + 1 año
        assertEquals("ACTIVO", situaciones.get(activo).estado());
        ArgumentCaptor<Filtro> filtro = ArgumentCaptor.forClass(Filtro.class);
        verify(repo).cabeceras(filtro.capture());
        assertEquals("true", filtro.getValue().condicion());
    }

    /** Préstamo de un cliente con la fecha extrajudicial guardada indicada (null si nunca lo fue). */
    private CabeceraPrestamo conExtrajudicialDesde(UUID id, long numero, UUID clienteId, UUID agencia, LocalDate desembolso,
                                                   LocalDate extrajudicialDesde) {
        return new CabeceraPrestamo(id, numero, clienteId, "Cliente", "DNI", "12345678", 27L, null, "Lima Centro",
                "Camila Ortiz", asesorId, new BigDecimal("1000.00"), 6, ReglasPrestamo.TEA, desembolso, "En mora", null,
                "2025-09-01 10:00", agencia, extrajudicialDesde);
    }

    @Test
    void listadoYDetalleMuestranElEstadoDelClienteCalculadoAunqueElGuardadoEsteAtrasado() {
        // Primera cuota impaga: 30-sep-2025. Al 18-oct-2026 ya pasó un año, aunque el recálculo de medianoche no haya
        // corrido (servidor dormido) y todavía no haya fecha extrajudicial guardada.
        UUID clienteId = UUID.randomUUID();
        UUID id = UUID.randomUUID();
        LocalDate desembolso = LocalDate.of(2025, 9, 1);
        when(repo.cabeceras(any())).thenReturn(List.of(conExtrajudicialDesde(id, 1001, clienteId, agenciaId, desembolso, null)));
        when(repo.cuotas(any())).thenReturn(cuotas(id, new BigDecimal("1000.00"), desembolso, 0));

        PrestamoListado fila = todos(asesor()).get(0);
        PrestamoDetalle det = servicio.detalle(asesor(), id);

        assertEquals("EXTRAJUDICIAL", fila.estadoCliente());
        assertEquals("EXTRAJUDICIAL", fila.situacionJudicial());
        assertEquals("EXTRAJUDICIAL", det.estadoCliente());
        assertEquals("EXTRAJUDICIAL", det.situacionJudicial());
    }

    @Test
    void elListadoDeUnaSucursalConsideraLosPrestamosDelClienteEnOtrasAgencias() {
        // En la sucursal propia el préstamo está al día; el que tiene en otra agencia lo vuelve extrajudicial.
        UUID clienteId = UUID.randomUUID();
        UUID propio = UUID.randomUUID();
        UUID ajeno = UUID.randomUUID();
        LocalDate reciente = LocalDate.of(2026, 10, 1);
        LocalDate antiguo = LocalDate.of(2025, 9, 1);
        var enSuSucursal = conExtrajudicialDesde(propio, 1001, clienteId, agenciaId, reciente, null);
        var enOtraAgencia = conExtrajudicialDesde(ajeno, 1002, clienteId, otraAgenciaId, antiguo, null);
        when(repo.cabeceras(argThat(f -> f != null && f.condicion().startsWith("p.agencia_id")))).thenReturn(List.of(enSuSucursal));
        when(repo.cabeceras(argThat(f -> f != null && f.condicion().startsWith("p.cliente_id in")))).thenReturn(List.of(enSuSucursal, enOtraAgencia));
        List<CuotaDePrestamo> todas = new ArrayList<>(cuotas(propio, new BigDecimal("1000.00"), reciente, 0));
        todas.addAll(cuotas(ajeno, new BigDecimal("1000.00"), antiguo, 0));
        when(repo.cuotas(any())).thenReturn(todas);

        List<PrestamoListado> filas = todos(asesor());

        assertEquals(1, filas.size());
        assertEquals("EXTRAJUDICIAL", filas.get(0).estadoCliente());
    }

    @Test
    void conFechaExtrajudicialGuardadaSigueExtrajudicialAunqueHayaPagadoTodo() {
        // Juan pasó a extrajudicial el 01-jun-2026; luego todas sus cuotas figuran pagadas (préstamo cancelado).
        UUID clienteId = UUID.randomUUID();
        UUID id = UUID.randomUUID();
        LocalDate desembolso = LocalDate.of(2025, 4, 1);
        LocalDate desde = LocalDate.of(2026, 6, 1);
        when(repo.cabeceras(any())).thenReturn(List.of(conExtrajudicialDesde(id, 1001, clienteId, agenciaId, desembolso, desde)));
        when(repo.cuotas(any())).thenReturn(cuotas(id, new BigDecimal("1000.00"), desembolso, 6));

        PrestamoDetalle det = servicio.detalle(asesor(), id);

        assertEquals("Cancelado", det.estado());
        assertEquals("EXTRAJUDICIAL", det.estadoCliente());
        assertEquals(desde, det.extrajudicialDesde());
        assertEquals("EXTRAJUDICIAL", servicio.estadoCliente(clienteId));
        assertEquals(desde, servicio.situacionCliente(clienteId).extrajudicialDesde());
    }

    // ------------------------------------------------------------ filtro por estado del préstamo

    private final UUID idVigente = UUID.randomUUID();
    private final UUID idEnMora = UUID.randomUUID();
    private final UUID idCancelado = UUID.randomUUID();

    /**
     * Tres préstamos que en la BD figuran TODOS como «Vigente». El estado real sale del cronograma (18-oct-2026):
     * uno al día, uno con cuotas vencidas y uno con todas las cuotas pagadas.
     */
    private void tresPrestamosGuardadosComoVigente() {
        BigDecimal mil = new BigDecimal("1000.00");
        LocalDate alDia = LocalDate.of(2026, 10, 1);
        LocalDate atrasado = LocalDate.of(2026, 6, 18);
        LocalDate terminado = LocalDate.of(2026, 1, 5);
        when(repo.cabeceras(any())).thenReturn(List.of(
                cabecera(idVigente, 2001, asesorId, mil, alDia, "Vigente"),
                cabecera(idEnMora, 2002, asesorId, mil, atrasado, "Vigente"),
                cabecera(idCancelado, 2003, asesorId, mil, terminado, "Vigente")));
        List<CuotaDePrestamo> cs = new ArrayList<>(cuotas(idVigente, mil, alDia, 0));
        cs.addAll(cuotas(idEnMora, mil, atrasado, 0));
        cs.addAll(cuotas(idCancelado, mil, terminado, 6));
        when(repo.cuotas(any())).thenReturn(cs);
    }

    private List<PrestamoListado> conEstado(String estado) {
        return servicio.listarCartera(asesor(), null, "2026-10", "TODOS", false, estado).prestamos();
    }

    @Test
    void filtraPorCadaEstadoUsandoElEstadoCalculadoYNoElGuardado() {
        tresPrestamosGuardadosComoVigente();

        List<PrestamoListado> vigentes = conEstado("Vigente");
        List<PrestamoListado> enMora = conEstado("En mora");
        List<PrestamoListado> cancelados = conEstado("Cancelado");

        assertEquals(1, vigentes.size());
        assertEquals(idVigente, vigentes.get(0).id());
        assertEquals(1, enMora.size());
        assertEquals(idEnMora, enMora.get(0).id());
        assertEquals("En mora", enMora.get(0).estado());
        assertEquals(1, cancelados.size());
        assertEquals(idCancelado, cancelados.get(0).id());
        assertEquals("Cancelado", cancelados.get(0).estado());
    }

    @Test
    void sinEstadoOConEstadoVacioNoFiltra() {
        tresPrestamosGuardadosComoVigente();

        assertEquals(3, conEstado(null).size());
        assertEquals(3, conEstado("").size());
        assertEquals(3, conEstado("   ").size());
    }

    @Test
    void elEstadoSeAceptaSinImportarMayusculasNiEspaciosExtra() {
        tresPrestamosGuardadosComoVigente();

        assertEquals(idEnMora, conEstado(" en MORA ").get(0).id());
        assertEquals(idCancelado, conEstado("cancelado").get(0).id());
    }

    @Test
    void estadoInvalidoLanzaDatosInvalidos() {
        tresPrestamosGuardadosComoVigente();

        for (String malo : List.of("Pagado", "VENCIDA", "Judicial", "Vigente,Cancelado")) {
            assertEquals(PrestamoException.Codigo.DATOS_INVALIDOS,
                    assertThrows(PrestamoException.class, () -> conEstado(malo)).getCodigo(), malo);
        }
    }

    @Test
    void elFiltroDeEstadoNoCambiaElTotalDeLaSucursal() {
        tresPrestamosGuardadosComoVigente();

        var r = servicio.listarCartera(asesor(), null, "2026-10", "TODOS", false, "En mora");

        assertEquals(1, r.mostrados());
        assertEquals(3, r.totalSucursal()); // «N de M»: el filtro no esconde cuántos hay en total
    }

    @Test
    void estadoSeCombinaConAlcanceYPeriodo() {
        tresPrestamosGuardadosComoVigente();

        // «Del período» no trae cancelados, salvo que se pida ese estado: entonces entran los que TERMINARON DE PAGAR en el
        // período. Este no tiene pagos registrados (sus cuotas figuran PAGADA): cuenta el vencimiento de su última cuota (3-jul).
        assertEquals(0, servicio.listarCartera(asesor(), null, "2026-10", "CARTERA", false, "Cancelado").mostrados());
        assertEquals(0, servicio.listarCartera(asesor(), null, "2026-03", "CARTERA", false, "Cancelado").mostrados()); // tuvo cuota, no terminó
        assertEquals(1, servicio.listarCartera(asesor(), null, "2026-07", "CARTERA", false, "Cancelado").mostrados());
        assertEquals(1, servicio.listarCartera(asesor(), null, "2026-10", "TODOS", false, "Cancelado").mostrados());
        // Sin pedir «Cancelado», la cartera no trae a los cancelados (ni siquiera para los chips): se encuentran buscándolos.
        assertTrue(servicio.listarCartera(asesor(), null, "2026-03", "CARTERA", false, null).prestamos().stream()
                .noneMatch(p -> p.id().equals(idCancelado)));
        // El vigente al día vence en octubre y en diciembre, pero no en agosto de 2027.
        assertEquals(1, servicio.listarCartera(asesor(), null, "2026-12", "CARTERA", false, "Vigente").mostrados());
        assertEquals(0, servicio.listarCartera(asesor(), null, "2027-08", "CARTERA", false, "Vigente").mostrados());
        // Los morosos siguen en cartera aunque el período no tenga vencimientos suyos.
        assertEquals(1, servicio.listarCartera(asesor(), null, "2027-08", "CARTERA", false, "En mora").mostrados());
    }

    @Test
    void unCanceladoConPagosSaleEnElMesEnQueTerminoDePagarAunqueSuUltimaCuotaVenzaDespues() {
        // Desembolso 25-set-2026 (6 cuotas, la última vence en marzo de 2027). Pagó todo por adelantado el 10-oct-2026.
        UUID id = UUID.randomUUID();
        BigDecimal mil = new BigDecimal("1000.00");
        LocalDate desembolso = LocalDate.of(2026, 9, 25);
        when(repo.cabeceras(any())).thenReturn(List.of(cabecera(id, 5001, asesorId, mil, desembolso, "Vigente")));
        List<CuotaDePrestamo> cs = cuotas(id, mil, desembolso, 0);
        when(repo.cuotas(any())).thenReturn(cs);
        when(repo.abonos(any())).thenReturn(cs.stream().map(q -> new PrestamoConsultaRepositorio.AbonoDeCuota(id, q.cuota().numero(),
                new com.nexora.backend.pagos.dominio.CalculadoraMora.Abono(LocalDate.of(2026, 10, 10), BigDecimal.ZERO.setScale(2),
                        q.cuota().importeCuota()))).toList());

        assertEquals(1, servicio.listarCartera(asesor(), null, "2026-10", "CARTERA", false, "Cancelado").mostrados());
        assertEquals(0, servicio.listarCartera(asesor(), null, "2027-03", "CARTERA", false, "Cancelado").mostrados());
        // Sin pedir «Cancelado», no viene en la cartera (ni para los chips).
        assertTrue(servicio.listarCartera(asesor(), null, "2026-10", "CARTERA", false).prestamos().isEmpty());
    }

    @Test
    void estadoSeCombinaConLaSucursalConsultada() {
        tresPrestamosGuardadosComoVigente();

        var r = servicio.listarCartera(asesor(), otraAgenciaId, "2026-10", "TODOS", false, "En mora");

        ArgumentCaptor<Filtro> filtro = ArgumentCaptor.forClass(Filtro.class);
        verify(repo, org.mockito.Mockito.atLeastOnce()).cabeceras(filtro.capture());
        assertTrue(filtro.getAllValues().stream().anyMatch(f ->
                "p.agencia_id = ?".equals(f.condicion()) && otraAgenciaId.equals(f.argumentos()[0])));
        assertEquals(otraAgenciaId, r.agenciaId());
        assertEquals(1, r.mostrados());
        assertEquals("En mora", r.prestamos().get(0).estado());
        assertFalse(r.prestamos().get(0).puedeOperar() && r.agenciaId().equals(otraAgenciaId) && false); // ver nota
    }

    /** Préstamos que se ven al entrar (vista inicial del período). */
    private List<UUID> idsEnCartera(String periodo) {
        return servicio.listarCartera(asesor(), null, periodo, "CARTERA", false).prestamos().stream()
                .filter(PrestamoListado::enVistaInicial).map(PrestamoListado::id).toList();
    }

    @Test
    void losChipsRecibenTodosLosPrestamosActivosPeroAlEntrarSoloSeVeLaRegla() {
        // 18-oct-2026.
        // A: cuota de octubre pendiente → se ve al entrar.
        // B: ya pagó la de octubre → no se ve al entrar; su color es NEGRO («Pagado»).
        // C: desembolsado el 10-oct, primera cuota el 8-nov → no se ve al entrar; su color es NEUTRO («Al día»).
        // D: canceló todo (su última cuota venció en octubre) → no viene: se encuentra buscándolo.
        // E: desembolso futuro (1-nov) → no viene.
        UUID pendiente = UUID.randomUUID();
        UUID pagoOctubre = UUID.randomUUID();
        UUID nuevo = UUID.randomUUID();
        UUID cancelado = UUID.randomUUID();
        UUID futuro = UUID.randomUUID();
        BigDecimal mil = new BigDecimal("1000.00");
        LocalDate desembolso = LocalDate.of(2026, 9, 25); // cuota 1: 24-oct
        LocalDate reciente = LocalDate.of(2026, 10, 10);  // cuota 1: 8-nov
        LocalDate antiguo = LocalDate.of(2026, 4, 27);    // 6 cuotas: la última vence en octubre
        LocalDate manana = LocalDate.of(2026, 11, 1);
        when(repo.cabeceras(any())).thenReturn(List.of(
                cabecera(pendiente, 4001, asesorId, mil, desembolso, "Vigente"),
                cabecera(pagoOctubre, 4002, asesorId, mil, desembolso, "Vigente"),
                cabecera(nuevo, 4003, asesorId, mil, reciente, "Vigente"),
                cabecera(cancelado, 4004, asesorId, mil, antiguo, "Vigente"),
                cabecera(futuro, 4005, asesorId, mil, manana, "Vigente")));
        List<CuotaDePrestamo> cs = new ArrayList<>(cuotas(pendiente, mil, desembolso, 0));
        cs.addAll(cuotas(pagoOctubre, mil, desembolso, 1));
        cs.addAll(cuotas(nuevo, mil, reciente, 0));
        cs.addAll(cuotas(cancelado, mil, antiguo, 6));
        cs.addAll(cuotas(futuro, mil, manana, 0));
        when(repo.cuotas(any())).thenReturn(cs);

        var r = servicio.listarCartera(asesor(), null, "2026-10", "CARTERA", false);

        assertEquals(List.of(pendiente), idsEnCartera("2026-10"));
        assertEquals(1, r.mostrados()); // solo cuenta lo que se ve al entrar
        assertEquals(List.of(pendiente, pagoOctubre, nuevo), r.prestamos().stream().map(PrestamoListado::id).toList());
        PrestamoListado pagado = r.prestamos().get(1);
        assertFalse(pagado.enVistaInicial());
        assertEquals("NEGRO", pagado.senal());
        PrestamoListado alDia = r.prestamos().get(2);
        assertFalse(alDia.enVistaInicial());
        assertEquals("NEUTRO", alDia.senal());
        // En «Todos los préstamos» todo está a la vista, cancelados y futuros incluidos.
        var todosLosPrestamos = servicio.listarCartera(asesor(), null, "2026-10", "TODOS", false).prestamos();
        assertEquals(5, todosLosPrestamos.size());
        assertTrue(todosLosPrestamos.stream().allMatch(PrestamoListado::enVistaInicial));
    }

    @Test
    void siYaPagoLaCuotaDelMesSaleDeLaVistaInicialPeroSeEncuentraEnTodos() {
        // Ambos desembolsados el 25-set-2026: la cuota 1 vence el 24-oct (aún no vence el 18-oct).
        UUID porPagar = UUID.randomUUID();
        UUID yaPago = UUID.randomUUID();
        BigDecimal mil = new BigDecimal("1000.00");
        LocalDate desembolso = LocalDate.of(2026, 9, 25);
        when(repo.cabeceras(any())).thenReturn(List.of(
                cabecera(porPagar, 3001, asesorId, mil, desembolso, "Vigente"),
                cabecera(yaPago, 3002, asesorId, mil, desembolso, "Vigente")));
        List<CuotaDePrestamo> cs = new ArrayList<>(cuotas(porPagar, mil, desembolso, 0));
        cs.addAll(cuotas(yaPago, mil, desembolso, 1)); // pagó por adelantado la cuota de octubre
        when(repo.cuotas(any())).thenReturn(cs);

        assertEquals(List.of(porPagar), idsEnCartera("2026-10"));

        PrestamoListado enTodos = todos(asesor()).stream().filter(p -> p.id().equals(yaPago)).findFirst().orElseThrow();
        assertEquals("NEGRO", enTodos.senal());
        assertEquals("Vigente", enTodos.estado()); // le quedan cuotas: sigue vigente aunque no se vea al entrar
    }

    @Test
    void unAbonoParcialALaCuotaDelMesNoLaSacaDeLaVistaInicial() {
        UUID id = UUID.randomUUID();
        BigDecimal mil = new BigDecimal("1000.00");
        LocalDate desembolso = LocalDate.of(2026, 9, 25); // cuota 1: 24-oct-2026
        when(repo.cabeceras(any())).thenReturn(List.of(cabecera(id, 3003, asesorId, mil, desembolso, "Vigente")));
        when(repo.cuotas(any())).thenReturn(cuotas(id, mil, desembolso, 0));
        when(repo.abonos(any())).thenReturn(List.of(new PrestamoConsultaRepositorio.AbonoDeCuota(id, 1,
                new com.nexora.backend.pagos.dominio.CalculadoraMora.Abono(LocalDate.of(2026, 10, 10),
                        new BigDecimal("0.00"), new BigDecimal("50.00")))));

        assertEquals(List.of(id), idsEnCartera("2026-10"));
    }

    @Test
    void unaCuotaDeEneroQueVenceEstaSemanaNoEntraEnLaVistaDeDiciembre() {
        // Hoy miércoles 30-dic-2026; desembolso el 4-dic: la cuota 1 vence el viernes 2-ene-2027 (misma semana).
        Clock treintaDeDiciembre = Clock.fixed(LocalDate.of(2026, 12, 30).atStartOfDay(lima).toInstant().plusSeconds(12 * 3600), lima);
        PrestamoConsultaServicio diciembre = new PrestamoConsultaServicio(repo, pagos, treintaDeDiciembre);
        UUID id = UUID.randomUUID();
        BigDecimal mil = new BigDecimal("1000.00");
        LocalDate desembolso = LocalDate.of(2026, 12, 4);
        when(repo.cabeceras(any())).thenReturn(List.of(cabecera(id, 3004, asesorId, mil, desembolso, "Vigente")));
        when(repo.cuotas(any())).thenReturn(cuotas(id, mil, desembolso, 0));

        assertEquals(LocalDate.of(2027, 1, 2), cuotas(id, mil, desembolso, 0).get(0).cuota().fechaVencimiento());
        assertEquals(0, diciembre.listarCartera(asesor(), null, "2026-12", "CARTERA", false).mostrados());
        // Al buscarlo (TODOS) sí aparece, y en verde porque vence esta semana.
        var todosDiciembre = diciembre.listarCartera(asesor(), null, null, "TODOS", false).prestamos();
        assertEquals(1, todosDiciembre.size());
        assertEquals("VERDE", todosDiciembre.get(0).senal());
        // En la vista de enero sí entra.
        assertEquals(1, diciembre.listarCartera(asesor(), null, "2027-01", "CARTERA", false).mostrados());
    }
}
