package com.nexora.backend.pagos.voucher;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.lectura.LectorVoucherOpenAI;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import com.nexora.backend.prestamos.servicios.PrestamoConsultaServicio;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class LecturaVoucherServicioTest {

    private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3};

    private final PagoRepositorio pagos = mock(PagoRepositorio.class);
    private final PrestamoConsultaServicio consultas = mock(PrestamoConsultaServicio.class);
    private final LectorVoucherOpenAI ia = mock(LectorVoucherOpenAI.class);
    private final VoucherOperacionRepositorio operaciones = mock(VoucherOperacionRepositorio.class);
    private final FirmaVoucher firma = new FirmaVoucher(VoucherPrueba.RELOJ, new byte[32]);
    private final LecturaVoucherServicio servicio = new LecturaVoucherServicio(pagos, consultas, ia, firma, VoucherPrueba.RELOJ, operaciones);

    @BeforeEach
    void preparar() {
        when(pagos.prestamo(VoucherPrueba.PRESTAMO.id())).thenReturn(Optional.of(VoucherPrueba.PRESTAMO));
        when(consultas.estadoCliente(VoucherPrueba.PRESTAMO.clienteId())).thenReturn("ACTIVO");
    }

    @Test
    void sella_la_lectura_con_la_huella_de_la_captura_para_este_prestamo_y_asesor() {
        Perfil asesor = VoucherPrueba.asesor();
        when(ia.leer(any(), eq("image/png"))).thenReturn(VoucherPrueba.yape("15.00", "071", "2026-12-13", "09:58"));
        var r = servicio.leer(asesor, VoucherPrueba.PRESTAMO.id(), PNG);
        assertEquals("071", r.lectura().codigoSeguridad());
        assertTrue(r.faltantes().isEmpty());
        assertEquals(ArchivoVoucher.sha256(PNG), r.huella());
        Sellos.Lectura s = firma.abrir(r.sello(), Sellos.Lectura.class, Sellos.LECTURA);
        assertEquals(VoucherPrueba.PRESTAMO.id(), s.prestamoId());
        assertEquals(asesor.getId(), s.asesorId());
        assertEquals(r.huella(), s.huella());
        assertEquals(VoucherPrueba.RELOJ.millis() + LecturaVoucherServicio.VIGENCIA.toMillis(), s.vence());
    }

    @Test
    void adelanta_lo_que_impedira_verificar() {
        when(ia.leer(any(), any())).thenReturn(VoucherPrueba.yape("15.00", null, "2026-12-13", "09:58"));
        var r = servicio.leer(VoucherPrueba.asesor(), VoucherPrueba.PRESTAMO.id(), PNG);
        assertEquals(1, r.faltantes().size());
    }

    @Test
    void solo_el_asesor_de_la_sucursal_nunca_un_extrajudicial_y_solo_imagenes_o_pdf() {
        Perfil gerencia = VoucherPrueba.perfil("gerencia", VoucherPrueba.AGENCIA);
        Perfil otraSucursal = VoucherPrueba.perfil("asesor", UUID.randomUUID());
        UUID id = VoucherPrueba.PRESTAMO.id();
        assertEquals(Codigo.SIN_PERMISO, assertThrows(PrestamoException.class, () -> servicio.leer(gerencia, id, PNG)).getCodigo());
        assertEquals(Codigo.SIN_PERMISO, assertThrows(PrestamoException.class, () -> servicio.leer(otraSucursal, id, PNG)).getCodigo());
        Perfil asesor = VoucherPrueba.asesor();
        assertEquals(Codigo.VOUCHER_ARCHIVO_INVALIDO,
                assertThrows(PrestamoException.class, () -> servicio.leer(asesor, id, "texto".getBytes())).getCodigo());
        assertEquals(Codigo.VOUCHER_ARCHIVO_INVALIDO,
                assertThrows(PrestamoException.class, () -> servicio.leer(asesor, id, new byte[0])).getCodigo());
        assertEquals(Codigo.VOUCHER_ARCHIVO_INVALIDO, assertThrows(PrestamoException.class,
                () -> servicio.leer(asesor, id, new byte[(int) ArchivoVoucher.MAX_BYTES + 1])).getCodigo());
        when(consultas.estadoCliente(VoucherPrueba.PRESTAMO.clienteId())).thenReturn("EXTRAJUDICIAL");
        assertEquals(Codigo.CLIENTE_EXTRAJUDICIAL, assertThrows(PrestamoException.class, () -> servicio.leer(asesor, id, PNG)).getCodigo());
        assertEquals(Codigo.PRESTAMO_NO_ENCONTRADO,
                assertThrows(PrestamoException.class, () -> servicio.leer(asesor, UUID.randomUUID(), PNG)).getCodigo());
        verify(ia, never()).leer(any(), any());
    }

    @Test
    void un_archivo_ya_asociado_se_rechaza_sin_llamar_a_la_ia() {
        when(operaciones.usoPorArchivo(ArchivoVoucher.sha256(PNG))).thenReturn(Optional.of("CP-000045"));
        var e = assertThrows(PrestamoException.class, () -> servicio.leer(VoucherPrueba.asesor(), VoucherPrueba.PRESTAMO.id(), PNG));
        assertEquals(Codigo.VOUCHER_DUPLICADO, e.getCodigo());
        assertTrue(e.getMessage().contains("CP-000045"));
        verify(ia, never()).leer(any(), any());
    }

    @Test
    void otra_copia_del_mismo_yape_se_rechaza_por_sus_datos() {
        when(ia.leer(any(), any())).thenReturn(VoucherPrueba.yape("15.00", "071", "2026-12-13", "09:58"));
        when(operaciones.usoExistente(any(), any(), any(), eq("071"), any(), any(), any())).thenReturn(Optional.of("CP-000045"));
        var e = assertThrows(PrestamoException.class, () -> servicio.leer(VoucherPrueba.asesor(), VoucherPrueba.PRESTAMO.id(), PNG));
        assertEquals(Codigo.VOUCHER_DUPLICADO, e.getCodigo());
        assertTrue(e.getMessage().contains("misma evidencia"));
    }

    @Test
    void detecta_el_tipo_real_por_su_firma() {
        assertEquals("image/png", ArchivoVoucher.detectar(PNG));
        assertEquals("image/jpeg", ArchivoVoucher.detectar(new byte[] {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0}));
        assertEquals("application/pdf", ArchivoVoucher.detectar("%PDF-1.7".getBytes()));
        assertEquals(null, ArchivoVoucher.detectar("GIF89a".getBytes()));
    }
}
