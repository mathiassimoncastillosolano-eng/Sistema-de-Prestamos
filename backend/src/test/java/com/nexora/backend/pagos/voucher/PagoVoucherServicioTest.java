package com.nexora.backend.pagos.voucher;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.dto.PagoDtos.AplicacionVista;
import com.nexora.backend.pagos.dto.PagoDtos.PagoRegistrado;
import com.nexora.backend.pagos.dto.PagoDtos.VistaPrevia;
import com.nexora.backend.pagos.lectura.LecturaVoucher;
import com.nexora.backend.pagos.notipagos.NotipagosConfiguracion;
import com.nexora.backend.pagos.notipagos.NotipagosTipos.Candidato;
import com.nexora.backend.pagos.notipagos.NotipagosTipos.ConsultaNotipagos;
import com.nexora.backend.pagos.notipagos.NotipagosTipos.Falla;
import com.nexora.backend.pagos.notipagos.NotipagosTipos.Resultado;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.pagos.servicios.PagoServicio;
import com.nexora.backend.pagos.voucher.VoucherDtos.EstadoOperacion;
import com.nexora.backend.pagos.voucher.VoucherDtos.SolicitudAsociacion;
import com.nexora.backend.pagos.voucher.VoucherDtos.SolicitudVerificacion;
import com.nexora.backend.pagos.voucher.VoucherDtos.VerificacionRespuesta;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import com.nexora.backend.prestamos.servicios.EstadoClienteServicio;
import com.nexora.backend.prestamos.servicios.PrestamoConsultaServicio;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.DuplicateKeyException;

/** Verificación en NotiPagos y asociación del pago con voucher (NotiPagos y la base, simulados con dobles de prueba). */
class PagoVoucherServicioTest {

    private static final UUID PRESTAMO = VoucherPrueba.PRESTAMO.id();
    private static final LocalDate HOY = LocalDate.of(2026, 12, 13);

    /** NotiPagos de prueba: devuelve los candidatos con el monto y código pedidos y anota cada consulta. */
    private static final class NotipagosFalso implements ConsultaNotipagos {
        final List<Candidato> registrados = new ArrayList<>();
        final List<String> consultas = new ArrayList<>();
        Resultado falla;

        @Override
        public Resultado buscar(BigDecimal monto, String codigo, int minutos) {
            consultas.add(monto.toPlainString() + "|" + codigo + "|" + minutos);
            if (falla != null) {
                return falla;
            }
            return Resultado.de(registrados.stream()
                    .filter(c -> c.monto().compareTo(monto) == 0 && (codigo == null || codigo.equals(c.codigoSeg()))).toList(), false);
        }

        /** Pago sin código de seguridad (Plin, banco…) recibido en {@code tipo}. */
        void registrarSinCodigo(String id, String monto, String remitente, String fechaNotif, String tipo) {
            registrados.add(new Candidato(id, "h" + id, new BigDecimal(monto), "PEN", remitente, null,
                    OffsetDateTime.parse(fechaNotif), null, tipo));
        }

        void registrar(String id, String monto, String codigo, String fechaNotif) {
            registrados.add(new Candidato(id, "h" + id, new BigDecimal(monto), "PEN", "Maria L. Q.", codigo,
                    OffsetDateTime.parse(fechaNotif), null, "yape"));
        }
    }

    private final PagoRepositorio pagosRepo = mock(PagoRepositorio.class);
    private final PrestamoConsultaServicio consultas = mock(PrestamoConsultaServicio.class);
    private final EstadoClienteServicio estados = mock(EstadoClienteServicio.class);
    private final PagoServicio pagos = mock(PagoServicio.class);
    private final VoucherOperacionRepositorio operaciones = mock(VoucherOperacionRepositorio.class);
    private final FirmaVoucher firma = new FirmaVoucher(VoucherPrueba.RELOJ, new byte[32]);
    private final NotipagosFalso notipagos = new NotipagosFalso();
    private final Perfil asesor = VoucherPrueba.asesor();
    private NotipagosConfiguracion configuracion =
            new NotipagosConfiguracion("https://panel.notipagos.net.pe/api/ext/v1/", "llave", null, "yape", 5000, 10000);

    private PagoVoucherServicio servicio() {
        return new PagoVoucherServicio(pagosRepo, consultas, estados, pagos, notipagos, configuracion, operaciones, firma,
                VoucherPrueba.RELOJ);
    }

    @BeforeEach
    void preparar() {
        when(pagosRepo.prestamo(PRESTAMO)).thenReturn(Optional.of(VoucherPrueba.PRESTAMO));
        when(consultas.estadoCliente(VoucherPrueba.PRESTAMO.clienteId())).thenReturn("ACTIVO");
        when(pagos.deudaTotal(eq(PRESTAMO), any())).thenReturn(new BigDecimal("300.00"));
        when(pagos.simular(eq(PRESTAMO), any(), any())).thenAnswer(i -> vista(i.getArgument(1), new BigDecimal("300.00")));
    }

    /** Vista previa simple: todo el importe va a la cuota 1, que debía {@code deuda}. */
    private static VistaPrevia vista(BigDecimal importe, BigDecimal deuda) {
        AplicacionVista a = new AplicacionVista(1, LocalDate.of(2026, 12, 5), new BigDecimal("0.00"), deuda, new BigDecimal("0.00"),
                importe, new BigDecimal("0.00"), deuda.subtract(importe), null);
        return new VistaPrevia(HOY, 1, 1, deuda, deuda, importe, List.of(), List.of(a), new BigDecimal("0.00"), importe,
                deuda.subtract(importe));
    }

    private String sello(LecturaVoucher l, String huella) {
        return sello(l, huella, PRESTAMO, asesor.getId());
    }

    private String sello(LecturaVoucher l, String huella, UUID prestamo, UUID asesorId) {
        return firma.sellar(new Sellos.Lectura(Sellos.LECTURA, VoucherPrueba.RELOJ.millis() + 60_000, prestamo, asesorId,
                huella.repeat(64).substring(0, 64), l));
    }

    private VerificacionRespuesta verificar(String... sellos) {
        return servicio().verificar(asesor, PRESTAMO, new SolicitudVerificacion(List.of(sellos)));
    }

    // ------------------------------------------------------------------------------------------------ verificación

    @Test
    void un_yape_registrado_en_notipagos_dentro_de_los_2_minutos_queda_verificado_y_listo_para_asociar() {
        notipagos.registrar("991", "15.00", "071", "2026-12-13T10:00:00-05:00");
        VerificacionRespuesta r = verificar(sello(VoucherPrueba.yape("15.00", "071", "2026-12-13", "09:58"), "a"));

        assertTrue(r.lista());
        assertEquals(EstadoOperacion.VERIFICADA, r.operaciones().get(0).estado());
        assertEquals("Maria L. Q.", r.operaciones().get(0).remitente());
        assertEquals("2026-12-13T09:58", r.operaciones().get(0).fechaHora());
        // Consulta: monto exacto, código con ceros y ventana desde 2 min antes de la captura (09:58 → ahora 10:00).
        assertEquals(List.of("15.00|071|5"), notipagos.consultas);
        assertEquals(HOY, r.resumen().fechaEfectiva());
        assertEquals(new BigDecimal("15.00"), r.resumen().importeAplicado());
        assertEquals(new BigDecimal("0.00"), r.resumen().excedente());
        assertEquals(new BigDecimal("285.00"), r.resumen().deudaDespues());
        assertEquals(new BigDecimal("0.05"), r.resumen().cuotasCubiertas());
        Sellos.Asociacion a = firma.abrir(r.sello(), Sellos.Asociacion.class, Sellos.ASOCIACION);
        assertEquals("991", a.operaciones().get(0).notipagosId());
        assertEquals("2026-12-13T09:58", a.operaciones().get(0).fechaHora());
        assertEquals(new BigDecimal("300.00"), a.deudaAntes());
        verify(pagos, never()).registrar(any());
    }

    @Test
    void fuera_de_los_2_minutos_o_con_otro_codigo_no_se_encuentra() {
        notipagos.registrar("991", "15.00", "071", "2026-12-13T10:01:00-05:00");
        notipagos.registrar("992", "15.00", "072", "2026-12-13T09:58:00-05:00");
        VerificacionRespuesta r = verificar(sello(VoucherPrueba.yape("15.00", "071", "2026-12-13", "09:58"), "a"));
        assertFalse(r.lista());
        assertEquals(EstadoOperacion.NO_ENCONTRADA, r.operaciones().get(0).estado());
        assertNull(r.resumen());
        assertNull(r.sello());
        // Por debajo: 09:56 sigue dentro.
        notipagos.registrar("993", "15.00", "071", "2026-12-13T09:56:30-05:00");
        assertTrue(verificar(sello(VoucherPrueba.yape("15.00", "071", "2026-12-13", "09:58"), "b")).lista());
    }

    @Test
    void un_plin_sin_codigo_se_busca_solo_por_monto_y_hora_y_queda_verificado() {
        notipagos.registrarSinCodigo("801", "20.00", "Juan P. R.", "2026-12-13T09:59:00-05:00", "plin");
        VerificacionRespuesta r = verificar(sello(VoucherPrueba.otroMedio("Plin", "Juan Perez Rojas", "0045-77", "20.00",
                "2026-12-13", "09:58"), "a"));
        assertTrue(r.lista());
        var op = r.operaciones().get(0);
        assertEquals(EstadoOperacion.VERIFICADA, op.estado());
        assertEquals("Plin", op.medio());
        assertNull(op.codigoSeguridad());
        assertEquals("0045-77", op.numeroOperacion());
        assertEquals(List.of("20.00|null|5"), notipagos.consultas, "sin código ni tipo: todos los medios");
        Sellos.Operacion s = firma.abrir(r.sello(), Sellos.Asociacion.class, Sellos.ASOCIACION).operaciones().get(0);
        assertEquals("TRANSFERENCIA", s.medioPago(), "lo recibió Plin, no el Yape de la empresa");
        assertEquals("Plin", s.origen());
    }

    @Test
    void desde_una_app_de_banco_al_yape_de_la_empresa_queda_como_yape_en_el_libro() {
        notipagos.registrarSinCodigo("802", "35.50", "Rosa Q.", "2026-12-13T09:40:00-05:00", "yape");
        VerificacionRespuesta r = verificar(sello(VoucherPrueba.otroMedio("Interbank", "Rosa Quispe", null, "35.50",
                "2026-12-13", "09:41"), "a"));
        assertTrue(r.lista());
        assertEquals("YAPE", firma.abrir(r.sello(), Sellos.Asociacion.class, Sellos.ASOCIACION).operaciones().get(0).medioPago());
    }

    @Test
    void sin_codigo_el_remitente_debe_coincidir_con_quien_pago() {
        notipagos.registrarSinCodigo("803", "20.00", "Carlos M.", "2026-12-13T09:58:00-05:00", "plin");
        VerificacionRespuesta r = verificar(sello(VoucherPrueba.otroMedio("Plin", "Juan Perez", null, "20.00",
                "2026-12-13", "09:58"), "a"));
        assertEquals(EstadoOperacion.NO_ENCONTRADA, r.operaciones().get(0).estado());
        assertFalse(r.lista());
    }

    @Test
    void sin_codigo_si_hay_varios_pagos_iguales_no_se_elige_ninguno_salvo_que_el_nombre_lo_resuelva() {
        notipagos.registrarSinCodigo("804", "20.00", "Juan P.", "2026-12-13T09:58:00-05:00", "plin");
        notipagos.registrarSinCodigo("805", "20.00", "Ana T.", "2026-12-13T09:59:00-05:00", "plin");
        VerificacionRespuesta sinNombre = verificar(sello(VoucherPrueba.otroMedio("Plin", null, null, "20.00",
                "2026-12-13", "09:58"), "a"));
        assertEquals(EstadoOperacion.AMBIGUA, sinNombre.operaciones().get(0).estado());
        assertTrue(sinNombre.operaciones().get(0).mensaje().contains("nombre completo"));
        assertNull(sinNombre.sello());

        VerificacionRespuesta conNombre = verificar(sello(VoucherPrueba.otroMedio("Plin", "Ana Torres", null, "20.00",
                "2026-12-13", "09:58"), "b"));
        assertTrue(conNombre.lista());
        assertEquals("805", firma.abrir(conNombre.sello(), Sellos.Asociacion.class, Sellos.ASOCIACION).operaciones().get(0).notipagosId());
    }

    @Test
    void sin_codigo_se_descartan_las_operaciones_que_ya_respaldan_otro_pago() {
        notipagos.registrarSinCodigo("806", "20.00", null, "2026-12-13T09:58:00-05:00", "plin");
        notipagos.registrarSinCodigo("807", "20.00", null, "2026-12-13T09:58:00-05:00", "plin");
        when(operaciones.usoExistente(eq("806"), any(), any(), any(), any(), any(), any())).thenReturn(Optional.of("CP-000050"));
        VerificacionRespuesta r = verificar(sello(VoucherPrueba.otroMedio("Plin", null, null, "20.00", "2026-12-13", "09:58"), "a"));
        assertTrue(r.lista());
        assertEquals("807", firma.abrir(r.sello(), Sellos.Asociacion.class, Sellos.ASOCIACION).operaciones().get(0).notipagosId());
    }

    @Test
    void un_yape_de_hace_mas_de_24_horas_o_del_futuro_se_rechaza_sin_detallar_el_motivo() {
        notipagos.registrar("991", "15.00", "071", "2026-12-12T09:59:00-05:00");
        VerificacionRespuesta viejo = verificar(sello(VoucherPrueba.yape("15.00", "071", "2026-12-12", "09:59"), "a"));
        VerificacionRespuesta futuro = verificar(sello(VoucherPrueba.yape("15.00", "071", "2026-12-13", "10:05"), "b"));
        VerificacionRespuesta noExiste = verificar(sello(VoucherPrueba.yape("16.00", "071", "2026-12-13", "09:00"), "c"));
        assertEquals(EstadoOperacion.NO_ENCONTRADA, viejo.operaciones().get(0).estado());
        assertEquals(EstadoOperacion.NO_ENCONTRADA, futuro.operaciones().get(0).estado());
        assertEquals(noExiste.operaciones().get(0).mensaje(), viejo.operaciones().get(0).mensaje(), "mismo mensaje: no se detalla");
        assertEquals(List.of("16.00|071|63"), notipagos.consultas, "ni el viejo ni el futuro se consultan");
    }

    @Test
    void un_yape_que_ya_respalda_otro_pago_no_se_puede_usar() {
        notipagos.registrar("991", "15.00", "071", "2026-12-13T09:58:00-05:00");
        notipagos.registrar("994", "20.00", "123", "2026-12-13T09:50:00-05:00");
        // El primero se descubre por sus datos (antes de consultar); el segundo, por su id en NotiPagos.
        when(operaciones.usoExistente(eq(null), eq(null), eq(new BigDecimal("15.00")), eq("071"), any(), any(), any()))
                .thenReturn(Optional.of("CP-000010"));
        when(operaciones.usoExistente(eq("994"), any(), any(), any(), any(), any(), any())).thenReturn(Optional.of("CP-000011"));
        VerificacionRespuesta r = verificar(sello(VoucherPrueba.yape("15.00", "071", "2026-12-13", "09:58"), "a"),
                sello(VoucherPrueba.yape("20.00", "123", "2026-12-13", "09:50"), "b"));
        assertFalse(r.lista());
        assertEquals(EstadoOperacion.YA_UTILIZADA, r.operaciones().get(0).estado());
        assertTrue(r.operaciones().get(0).mensaje().contains("CP-000010"));
        assertEquals(EstadoOperacion.YA_UTILIZADA, r.operaciones().get(1).estado());
        assertTrue(r.operaciones().get(1).mensaje().contains("CP-000011"));
        assertEquals(List.of("20.00|123|13"), notipagos.consultas);
    }

    @Test
    void la_misma_captura_u_operacion_dos_veces_se_marca_repetida() {
        notipagos.registrar("991", "15.00", "071", "2026-12-13T09:58:00-05:00");
        String uno = sello(VoucherPrueba.yape("15.00", "071", "2026-12-13", "09:58"), "a");
        String otraFotoMismaOperacion = sello(VoucherPrueba.yape("15.00", "071", "2026-12-13", "09:58"), "b");
        VerificacionRespuesta r = verificar(uno, uno, otraFotoMismaOperacion);
        assertEquals(EstadoOperacion.VERIFICADA, r.operaciones().get(0).estado());
        assertEquals(EstadoOperacion.REPETIDA, r.operaciones().get(1).estado());
        assertEquals(EstadoOperacion.REPETIDA, r.operaciones().get(2).estado());
        assertFalse(r.lista());
        assertNotNull(r.resumen(), "el cálculo se muestra con las verificadas");
        assertEquals(1, notipagos.consultas.size());
    }

    @Test
    void sin_codigo_de_seguridad_no_se_consulta() {
        VerificacionRespuesta r = verificar(sello(VoucherPrueba.yape("15.00", null, "2026-12-13", "09:58"), "a"));
        assertEquals(EstadoOperacion.DATOS_INCOMPLETOS, r.operaciones().get(0).estado());
        assertTrue(r.operaciones().get(0).mensaje().contains("código de seguridad"));
        assertTrue(notipagos.consultas.isEmpty());
    }

    @Test
    void varios_yape_se_aplican_en_orden_hasta_saldar_la_deuda_y_el_resto_es_excedente() {
        when(pagos.deudaTotal(eq(PRESTAMO), any())).thenReturn(new BigDecimal("120.00"));
        when(pagos.simular(eq(PRESTAMO), any(), any())).thenAnswer(i -> vista(i.getArgument(1), new BigDecimal("120.00")));
        notipagos.registrar("1", "100.00", "111", "2026-12-12T18:00:00-05:00");
        notipagos.registrar("2", "50.00", "222", "2026-12-13T09:30:00-05:00");
        // Se suben en desorden: se aplican por fecha y hora.
        VerificacionRespuesta r = verificar(sello(VoucherPrueba.yape("50.00", "222", "2026-12-13", "09:30"), "b"),
                sello(VoucherPrueba.yape("100.00", "111", "2026-12-12", "18:00"), "a"));
        assertTrue(r.lista());
        assertEquals(new BigDecimal("20.00"), r.operaciones().get(0).importeAplicado());
        assertEquals(new BigDecimal("100.00"), r.operaciones().get(1).importeAplicado());
        assertEquals(new BigDecimal("150.00"), r.resumen().totalAbonado());
        assertEquals(new BigDecimal("120.00"), r.resumen().importeAplicado());
        assertEquals(new BigDecimal("30.00"), r.resumen().excedente());
        assertEquals(new BigDecimal("0.00"), r.resumen().deudaDespues());
        assertEquals(new BigDecimal("1.00"), r.resumen().cuotasCubiertas());
        assertEquals(1, r.resumen().cuotasSaldadas());
        // Un pago, con la fecha del Yape más reciente (y la mora calculada a esa fecha).
        assertEquals(HOY, r.resumen().fechaEfectiva());
        verify(pagos).deudaTotal(PRESTAMO, HOY);
        verify(pagos).simular(PRESTAMO, new BigDecimal("120.00"), HOY);
    }

    @Test
    void un_yape_que_ya_no_hace_falta_se_marca_sobrante_y_no_deja_asociar() {
        when(pagos.deudaTotal(eq(PRESTAMO), any())).thenReturn(new BigDecimal("80.00"));
        notipagos.registrar("1", "100.00", "111", "2026-12-13T09:00:00-05:00");
        notipagos.registrar("2", "50.00", "222", "2026-12-13T09:30:00-05:00");
        VerificacionRespuesta r = verificar(sello(VoucherPrueba.yape("100.00", "111", "2026-12-13", "09:00"), "a"),
                sello(VoucherPrueba.yape("50.00", "222", "2026-12-13", "09:30"), "b"));
        assertEquals(EstadoOperacion.VERIFICADA, r.operaciones().get(0).estado());
        assertEquals(EstadoOperacion.SOBRANTE, r.operaciones().get(1).estado());
        assertNull(r.operaciones().get(1).importeAplicado());
        assertFalse(r.lista());
        assertNull(r.sello());
        assertEquals(new BigDecimal("80.00"), r.resumen().importeAplicado());
        assertEquals(new BigDecimal("20.00"), r.resumen().excedente());
    }

    @Test
    void sin_respuesta_de_notipagos_se_informa_y_se_puede_reintentar() {
        notipagos.falla = Resultado.error(Falla.LIMITE, 30, "x");
        VerificacionRespuesta r = verificar(sello(VoucherPrueba.yape("15.00", "071", "2026-12-13", "09:58"), "a"));
        assertEquals(EstadoOperacion.SIN_RESPUESTA, r.operaciones().get(0).estado());
        assertTrue(r.operaciones().get(0).mensaje().contains("30 segundos"));
        notipagos.falla = Resultado.error(Falla.CREDENCIAL_INVALIDA, null, "x");
        assertTrue(verificar(sello(VoucherPrueba.yape("15.00", "071", "2026-12-13", "09:58"), "a")).operaciones().get(0).mensaje()
                .contains("administrador"));
    }

    @Test
    void reglas_previas_a_consultar() {
        String s = sello(VoucherPrueba.yape("15.00", "071", "2026-12-13", "09:58"), "a");
        assertEquals(Codigo.DATOS_INVALIDOS, assertThrows(PrestamoException.class, this::verificar).getCodigo());
        String[] once = new String[11];
        java.util.Arrays.fill(once, s);
        assertEquals(Codigo.DATOS_INVALIDOS, assertThrows(PrestamoException.class, () -> verificar(once)).getCodigo());
        String otroPrestamo = sello(VoucherPrueba.yape("15.00", "071", "2026-12-13", "09:58"), "a", UUID.randomUUID(), asesor.getId());
        assertEquals(Codigo.VOUCHER_SELLO_INVALIDO, assertThrows(PrestamoException.class, () -> verificar(otroPrestamo)).getCodigo());
        String otroAsesor = sello(VoucherPrueba.yape("15.00", "071", "2026-12-13", "09:58"), "a", PRESTAMO, UUID.randomUUID());
        assertEquals(Codigo.VOUCHER_SELLO_INVALIDO, assertThrows(PrestamoException.class, () -> verificar(otroAsesor)).getCodigo());
        Perfil gerencia = VoucherPrueba.perfil("gerencia", VoucherPrueba.AGENCIA);
        assertEquals(Codigo.SIN_PERMISO, assertThrows(PrestamoException.class,
                () -> servicio().verificar(gerencia, PRESTAMO, new SolicitudVerificacion(List.of(s)))).getCodigo());
        configuracion = new NotipagosConfiguracion("https://panel.notipagos.net.pe/api/ext/v1/", "", null, "yape", 5000, 10000);
        assertEquals(Codigo.NOTIPAGOS_NO_CONFIGURADO, assertThrows(PrestamoException.class, () -> verificar(s)).getCodigo());
        when(consultas.estadoCliente(VoucherPrueba.PRESTAMO.clienteId())).thenReturn("EXTRAJUDICIAL");
        assertEquals(Codigo.CLIENTE_EXTRAJUDICIAL, assertThrows(PrestamoException.class, () -> verificar(s)).getCodigo());
        assertTrue(notipagos.consultas.isEmpty());
    }

    @Test
    void sin_deuda_a_la_fecha_del_yape_no_hay_nada_que_asociar() {
        when(pagos.deudaTotal(eq(PRESTAMO), any())).thenReturn(new BigDecimal("0.00"));
        notipagos.registrar("991", "15.00", "071", "2026-12-13T09:58:00-05:00");
        String s = sello(VoucherPrueba.yape("15.00", "071", "2026-12-13", "09:58"), "a");
        assertEquals(Codigo.PAGO_SIN_DEUDA, assertThrows(PrestamoException.class, () -> verificar(s)).getCodigo());
    }

    @Test
    void cuotas_cubiertas_cuenta_fracciones() {
        AplicacionVista completa = new AplicacionVista(1, HOY, new BigDecimal("5.00"), new BigDecimal("95.00"), new BigDecimal("5.00"),
                new BigDecimal("95.00"), new BigDecimal("0.00"), new BigDecimal("0.00"), null);
        AplicacionVista media = new AplicacionVista(2, HOY, new BigDecimal("0.00"), new BigDecimal("100.00"), new BigDecimal("0.00"),
                new BigDecimal("50.00"), new BigDecimal("0.00"), new BigDecimal("50.00"), null);
        AplicacionVista tercio = new AplicacionVista(3, HOY, new BigDecimal("0.00"), new BigDecimal("90.00"), new BigDecimal("0.00"),
                new BigDecimal("30.00"), new BigDecimal("0.00"), new BigDecimal("60.00"), null);
        assertEquals(new BigDecimal("1.50"), PagoVoucherServicio.cuotasCubiertas(List.of(completa, media)));
        assertEquals(new BigDecimal("1.83"), PagoVoucherServicio.cuotasCubiertas(List.of(completa, media, tercio)));
        assertEquals(new BigDecimal("0.00"), PagoVoucherServicio.cuotasCubiertas(List.of()));
    }

    // ------------------------------------------------------------------------------------------------ asociación

    private String selloAsociacion(UUID prestamo) {
        notipagos.registrar("991", "100.00", "071", "2026-12-13T09:58:00-05:00");
        when(pagos.deudaTotal(eq(PRESTAMO), any())).thenReturn(new BigDecimal("80.00"));
        VerificacionRespuesta r = verificar(sello(VoucherPrueba.yape("100.00", "071", "2026-12-13", "09:58"), "a"));
        assertTrue(r.lista());
        if (prestamo.equals(PRESTAMO)) {
            clearInvocations(operaciones);
            return r.sello();
        }
        clearInvocations(operaciones);
        Sellos.Asociacion a = firma.abrir(r.sello(), Sellos.Asociacion.class, Sellos.ASOCIACION);
        return firma.sellar(new Sellos.Asociacion(a.tipo(), a.vence(), prestamo, a.asesorId(), a.fechaEfectiva(), a.deudaAntes(),
                a.operaciones()));
    }

    private static PagoRegistrado registrado(UUID pagoId, boolean repetido) {
        return new PagoRegistrado(pagoId, 12, "CP-000012", repetido, HOY, new BigDecimal("80.00"), new BigDecimal("0.00"));
    }

    @Test
    void asociar_registra_un_pago_con_el_yape_de_notipagos_y_guarda_la_operacion() {
        String sello = selloAsociacion(PRESTAMO);
        UUID pagoId = UUID.randomUUID();
        UUID medioId = UUID.randomUUID();
        when(pagos.registrar(any())).thenReturn(registrado(pagoId, false));
        when(operaciones.mediosPorReferencia(pagoId)).thenReturn(Map.of("991", medioId));

        var r = servicio().asociar(asesor, PRESTAMO, new SolicitudAsociacion(sello, "clave-voucher-1"));

        ArgumentCaptor<PagoServicio.Orden> orden = ArgumentCaptor.forClass(PagoServicio.Orden.class);
        verify(pagos).registrar(orden.capture());
        PagoServicio.Orden o = orden.getValue();
        assertEquals("VOUCHER", o.origen());
        assertEquals(HOY, o.fechaEfectiva());
        assertEquals(new BigDecimal("80.00"), o.importe());
        assertEquals("clave-voucher-1", o.clave());
        assertEquals(List.of(new PagoServicio.Medio("YAPE", new BigDecimal("80.00"), new BigDecimal("80.00"), "991", null, "NOTIPAGOS")),
                o.medios());
        assertEquals("2026-12-13T09:58", o.voucher().operaciones().get(0).fechaHora());
        assertEquals(new BigDecimal("100.00"), o.voucher().operaciones().get(0).monto());

        ArgumentCaptor<Sellos.Operacion> op = ArgumentCaptor.forClass(Sellos.Operacion.class);
        UUID asesorId = asesor.getId();
        verify(operaciones).insertar(eq(pagoId), eq(medioId), eq(PRESTAMO), op.capture(),
                eq(OffsetDateTime.parse("2026-12-13T09:58:00-05:00")), eq(OffsetDateTime.parse("2026-12-13T09:58:00-05:00")),
                eq(asesorId));
        assertEquals(new BigDecimal("80.00"), op.getValue().importeAplicado());
        assertEquals("071", op.getValue().codigoSeguridad());
        assertTrue(op.getValue().lecturaJson().contains("\"codigoSeguridad\":\"071\""));
        verify(estados).exigirNoExtrajudicial(VoucherPrueba.PRESTAMO.clienteId());
        assertEquals(new BigDecimal("100.00"), r.totalAbonado());
        assertEquals(new BigDecimal("20.00"), r.excedente());
        assertEquals(1, r.operaciones());
    }

    @Test
    void repetir_la_misma_clave_devuelve_el_mismo_pago_sin_volver_a_guardar() {
        String sello = selloAsociacion(PRESTAMO);
        UUID pagoId = UUID.randomUUID();
        when(pagosRepo.pagoPorClave(PRESTAMO, "clave-voucher-1")).thenReturn(Optional.of(pagoId));
        when(pagos.registrar(any())).thenReturn(registrado(pagoId, true));
        var r = servicio().asociar(asesor, PRESTAMO, new SolicitudAsociacion(sello, " clave-voucher-1 "));
        assertTrue(r.pago().repetido());
        verify(operaciones, never()).insertar(any(), any(), any(), any(), any(), any(), any());
        verify(operaciones, never()).usoExistente(eq("991"), any(), any(), any(), any(), any(), any());
    }

    @Test
    void si_otro_pago_uso_el_yape_entretanto_no_se_registra_nada() {
        String sello = selloAsociacion(PRESTAMO);
        when(operaciones.usoExistente(eq("991"), any(), any(), any(), any(), any(), any())).thenReturn(Optional.of("CP-000030"));
        var e = assertThrows(PrestamoException.class,
                () -> servicio().asociar(asesor, PRESTAMO, new SolicitudAsociacion(sello, "clave-voucher-1")));
        assertEquals(Codigo.VOUCHER_DUPLICADO, e.getCodigo());
        assertTrue(e.getMessage().contains("CP-000030"));
        verify(pagos, never()).registrar(any());
    }

    @Test
    void la_base_impide_el_doble_uso_aunque_dos_asesores_asocien_a_la_vez() {
        String sello = selloAsociacion(PRESTAMO);
        UUID pagoId = UUID.randomUUID();
        when(pagos.registrar(any())).thenReturn(registrado(pagoId, false));
        when(operaciones.mediosPorReferencia(pagoId)).thenReturn(Map.of("991", UUID.randomUUID()));
        doThrow(new DuplicateKeyException("voucher_operaciones_notipagos_uq")).when(operaciones)
                .insertar(any(), any(), any(), any(), any(), any(), any());
        assertEquals(Codigo.VOUCHER_DUPLICADO, assertThrows(PrestamoException.class,
                () -> servicio().asociar(asesor, PRESTAMO, new SolicitudAsociacion(sello, "clave-voucher-1"))).getCodigo());
    }

    @Test
    void si_el_mismo_yape_se_registra_a_la_vez_en_otro_pago_se_rechaza_sin_error_generico() {
        String sello = selloAsociacion(PRESTAMO);
        when(pagos.registrar(any())).thenThrow(new DuplicateKeyException("pago_medios_referencia_uq"));
        var e = assertThrows(PrestamoException.class,
                () -> servicio().asociar(asesor, PRESTAMO, new SolicitudAsociacion(sello, "clave-voucher-1")));
        assertEquals(Codigo.VOUCHER_DUPLICADO, e.getCodigo());
        verify(operaciones, never()).insertar(any(), any(), any(), any(), any(), any(), any());
    }

    @Test
    void si_la_deuda_cambio_desde_la_verificacion_hay_que_verificar_otra_vez() {
        String sello = selloAsociacion(PRESTAMO);
        when(pagos.deudaTotal(eq(PRESTAMO), any())).thenReturn(new BigDecimal("50.00"));
        assertEquals(Codigo.VOUCHER_VERIFICACION_VENCIDA, assertThrows(PrestamoException.class,
                () -> servicio().asociar(asesor, PRESTAMO, new SolicitudAsociacion(sello, "clave-voucher-1"))).getCodigo());
        verify(pagos, never()).registrar(any());
    }

    @Test
    void el_sello_solo_vale_para_su_prestamo_su_asesor_y_un_cliente_no_extrajudicial() {
        String ajeno = selloAsociacion(UUID.randomUUID());
        assertEquals(Codigo.VOUCHER_SELLO_INVALIDO, assertThrows(PrestamoException.class,
                () -> servicio().asociar(asesor, PRESTAMO, new SolicitudAsociacion(ajeno, "clave-voucher-1"))).getCodigo());
        String lectura = sello(VoucherPrueba.yape("15.00", "071", "2026-12-13", "09:58"), "a");
        assertEquals(Codigo.VOUCHER_SELLO_INVALIDO, assertThrows(PrestamoException.class,
                () -> servicio().asociar(asesor, PRESTAMO, new SolicitudAsociacion(lectura, "clave-voucher-1"))).getCodigo());
        String propio = selloAsociacion(PRESTAMO);
        doThrow(EstadoClienteServicio.rechazoExtrajudicial()).when(estados).exigirNoExtrajudicial(VoucherPrueba.PRESTAMO.clienteId());
        assertEquals(Codigo.CLIENTE_EXTRAJUDICIAL, assertThrows(PrestamoException.class,
                () -> servicio().asociar(asesor, PRESTAMO, new SolicitudAsociacion(propio, "clave-voucher-1"))).getCodigo());
        assertEquals(Codigo.DATOS_INVALIDOS,
                assertThrows(PrestamoException.class, () -> servicio().asociar(asesor, PRESTAMO, null)).getCodigo());
        verify(pagos, never()).registrar(any());
    }

    // ------------------------------------------------------------------------------------------------ cuenta BCP y yapeos desde bancos

    /** La constancia BBVA → BCP de ejemplo: transferencia interbancaria a la CCI de la empresa. */
    private static LecturaVoucher bbvaABcp(String fecha, String hora) {
        return VoucherPrueba.transferencia("BBVA", "002-570-103703691055-03", "Lucas Leonardo Munoz Wong - Banco de Crédito del Perú",
                "00000004000000000", "1.00", fecha, hora);
    }

    /** Correo «Realizaste un yapeo a celular» del BCP: no tiene código de seguridad. */
    private static LecturaVoucher yapeoDesdeBcp(String destinatario, String celular, String monto, String hora) {
        return new LecturaVoucher(true, "Correo de confirmación", "Yapear a celular", "Ana Torres", "**** 1055", "BCP", destinatario,
                celular, "Yape", "02891716", null, new BigDecimal(monto), "PEN", "2026-12-13", hora, "Exitosa", null, null, List.of(),
                List.of(), "BILLETERA");
    }

    @Test
    void una_transferencia_a_la_cci_de_la_empresa_se_valida_con_la_constancia_sin_consultar_notipagos() {
        VerificacionRespuesta r = verificar(sello(bbvaABcp("2026-12-12", "14:22"), "t"));

        assertTrue(r.lista());
        var op = r.operaciones().get(0);
        assertEquals(EstadoOperacion.VERIFICADA, op.estado());
        assertEquals("CONSTANCIA", op.verificacion());
        assertTrue(op.mensaje().startsWith("Constancia validada"));
        assertEquals("Ana Torres", op.remitente(), "quien pagó, según la constancia");
        assertEquals("00000004000000000", op.numeroOperacion());
        assertEquals(new BigDecimal("1.00"), op.importeAplicado());
        assertTrue(notipagos.consultas.isEmpty(), "una transferencia a la cuenta BCP no se busca en NotiPagos");
    }

    @Test
    void las_transferencias_funcionan_aunque_notipagos_no_este_configurado_pero_un_yape_no() {
        configuracion = new NotipagosConfiguracion("https://panel.notipagos.net.pe/api/ext/v1/", "", null, "yape", 5000, 10000);

        assertTrue(verificar(sello(bbvaABcp("2026-12-12", "14:22"), "t")).lista());
        assertEquals(Codigo.NOTIPAGOS_NO_CONFIGURADO, assertThrows(PrestamoException.class,
                () -> verificar(sello(bbvaABcp("2026-12-12", "14:22"), "t"), sello(VoucherPrueba.yape("15.00", "071", "2026-12-13", "09:58"), "a")))
                .getCodigo());
    }

    @Test
    void una_transferencia_o_deposito_a_la_cuenta_bcp_con_digitos_ocultos_tambien_se_valida() {
        LecturaVoucher bcpABcp = VoucherPrueba.transferencia("BCP", "****1055", "Lucas L. Muñoz W.", "12345678", "50.00", "2026-12-10", "18:05");
        LecturaVoucher agente = VoucherPrueba.transferencia("Agente BCP", "570-03703691055", null, "004512", "80.00", "2026-12-11", "11:40");

        VerificacionRespuesta r = verificar(sello(bcpABcp, "b"), sello(agente, "c"));

        assertTrue(r.lista());
        assertEquals(List.of(EstadoOperacion.VERIFICADA, EstadoOperacion.VERIFICADA),
                r.operaciones().stream().map(o -> o.estado()).toList());
    }

    @Test
    void una_transferencia_a_otra_cuenta_o_a_otro_beneficiario_se_rechaza_por_destino() {
        LecturaVoucher otraCuenta = VoucherPrueba.transferencia("BBVA", "002-570-103703691099-03", "Lucas Leonardo Munoz Wong", "111",
                "1.00", "2026-12-12", "14:22");
        LecturaVoucher otroTitular = VoucherPrueba.transferencia("BBVA", "002-570-103703691055-03", "Mathias Castillo Solano", "222",
                "1.00", "2026-12-12", "14:23");

        VerificacionRespuesta r = verificar(sello(otraCuenta, "d"), sello(otroTitular, "e"));

        assertFalse(r.lista());
        assertNull(r.sello());
        assertEquals(EstadoOperacion.DESTINO_INCORRECTO, r.operaciones().get(0).estado());
        assertTrue(r.operaciones().get(0).mensaje().contains("no es la cuenta BCP ni la CCI de la empresa"));
        assertEquals(EstadoOperacion.DESTINO_INCORRECTO, r.operaciones().get(1).estado());
        assertTrue(r.operaciones().get(1).mensaje().contains("no es el titular"));
        assertTrue(notipagos.consultas.isEmpty());
    }

    @Test
    void una_constancia_ya_usada_en_otro_pago_no_se_acepta_otra_vez() {
        when(operaciones.usoExistente(isNull(), isNull(), eq(new BigDecimal("1.00")), isNull(), eq("00000004000000000"),
                eq(OffsetDateTime.parse("2026-12-12T14:22:00-05:00")), any())).thenReturn(Optional.of("CP-000007"));

        VerificacionRespuesta r = verificar(sello(bbvaABcp("2026-12-12", "14:22"), "t"));

        assertEquals(EstadoOperacion.YA_UTILIZADA, r.operaciones().get(0).estado());
        assertTrue(r.operaciones().get(0).mensaje().contains("CP-000007"));
        assertFalse(r.lista());
    }

    @Test
    void una_transferencia_no_tiene_antiguedad_maxima_pero_no_puede_ser_del_futuro() {
        assertEquals(EstadoOperacion.VERIFICADA, verificar(sello(bbvaABcp("2025-06-01", "08:00"), "t")).operaciones().get(0).estado());
        var futura = verificar(sello(bbvaABcp("2026-12-13", "10:30"), "t")).operaciones().get(0);
        assertEquals(EstadoOperacion.DATOS_INCOMPLETOS, futura.estado());
        assertTrue(futura.mensaje().contains("posteriores a este momento"));
    }

    @Test
    void sin_numero_de_operacion_o_sin_cuenta_legible_una_transferencia_no_se_puede_validar() {
        LecturaVoucher sinOperacion = VoucherPrueba.transferencia("BBVA", "002-570-103703691055-03", "Lucas Munoz", null, "1.00",
                "2026-12-12", "14:22");
        LecturaVoucher sinCuenta = VoucherPrueba.transferencia("BBVA", "****55", "Lucas Munoz", "333", "1.00", "2026-12-12", "14:25");

        VerificacionRespuesta r = verificar(sello(sinOperacion, "f"), sello(sinCuenta, "g"));

        assertEquals(EstadoOperacion.DATOS_INCOMPLETOS, r.operaciones().get(0).estado());
        assertTrue(r.operaciones().get(0).mensaje().contains("No se pudo leer el número de operación."));
        assertEquals(EstadoOperacion.DATOS_INCOMPLETOS, r.operaciones().get(1).estado());
        assertTrue(r.operaciones().get(1).mensaje().contains("No se pudo leer la cuenta de destino."));
    }

    @Test
    void un_yapeo_desde_el_bcp_a_otra_persona_se_rechaza_sin_consultar_notipagos() {
        VerificacionRespuesta r = verificar(sello(yapeoDesdeBcp("Mathias S Castillo S.", "*** **7 042", "1.00", "09:44"), "h"));

        assertEquals(EstadoOperacion.DESTINO_INCORRECTO, r.operaciones().get(0).estado());
        assertTrue(r.operaciones().get(0).mensaje().contains("Mathias S Castillo S."));
        assertTrue(notipagos.consultas.isEmpty());
    }

    @Test
    void un_yapeo_desde_el_bcp_a_la_empresa_no_exige_codigo_y_se_confirma_en_notipagos() {
        notipagos.registrarSinCodigo("77", "1.00", "Ana T.", "2026-12-13T09:44:00-05:00", "yape");

        VerificacionRespuesta r = verificar(sello(yapeoDesdeBcp("Lucas L. Muñoz W.", "*** ***483", "1.00", "09:44"), "h"));

        assertTrue(r.lista());
        assertEquals(EstadoOperacion.VERIFICADA, r.operaciones().get(0).estado());
        assertEquals("NOTIPAGOS", r.operaciones().get(0).verificacion());
        assertEquals("1.00|null|19", notipagos.consultas.get(0), "sin código: solo por monto");
        Sellos.Asociacion a = firma.abrir(r.sello(), Sellos.Asociacion.class, Sellos.ASOCIACION);
        assertEquals("YAPE", a.operaciones().get(0).medioPago());
        assertEquals("NOTIPAGOS", a.operaciones().get(0).verificacion());
    }

    @Test
    void asociar_una_transferencia_registra_el_medio_como_constancia_y_guarda_cuenta_y_beneficiario() {
        when(pagos.deudaTotal(eq(PRESTAMO), any())).thenReturn(new BigDecimal("80.00"));
        VerificacionRespuesta v = verificar(sello(bbvaABcp("2026-12-12", "14:22"), "t"));
        assertTrue(v.lista());
        UUID pagoId = UUID.randomUUID();
        UUID medioId = UUID.randomUUID();
        String referencia = "OP 00000004000000000 | S/ 1.00 | 2026-12-12T14:22";
        when(pagos.registrar(any())).thenReturn(registrado(pagoId, false));
        when(operaciones.mediosPorReferencia(pagoId)).thenReturn(Map.of(referencia, medioId));
        clearInvocations(operaciones);

        servicio().asociar(asesor, PRESTAMO, new SolicitudAsociacion(v.sello(), "clave-transferencia"));

        ArgumentCaptor<PagoServicio.Orden> orden = ArgumentCaptor.forClass(PagoServicio.Orden.class);
        verify(pagos).registrar(orden.capture());
        assertEquals(List.of(new PagoServicio.Medio("TRANSFERENCIA", new BigDecimal("1.00"), new BigDecimal("1.00"), referencia, null,
                "CONSTANCIA")), orden.getValue().medios());
        assertEquals("CONSTANCIA", orden.getValue().voucher().operaciones().get(0).verificacion());
        assertTrue(orden.getValue().observaciones().contains("constancia bancaria"));

        ArgumentCaptor<Sellos.Operacion> op = ArgumentCaptor.forClass(Sellos.Operacion.class);
        UUID asesorId = asesor.getId();
        verify(operaciones).insertar(eq(pagoId), eq(medioId), eq(PRESTAMO), op.capture(),
                eq(OffsetDateTime.parse("2026-12-12T14:22:00-05:00")), isNull(), eq(asesorId));
        assertNull(op.getValue().notipagosId());
        assertEquals("CONSTANCIA", op.getValue().verificacion());
        assertEquals("CCI 00257010370369105503", op.getValue().cuentaDestino());
        assertEquals("Lucas Leonardo Munoz Wong", op.getValue().beneficiario());
        assertEquals("BBVA", op.getValue().origen(), "banco con que pagó el cliente");
    }
}
