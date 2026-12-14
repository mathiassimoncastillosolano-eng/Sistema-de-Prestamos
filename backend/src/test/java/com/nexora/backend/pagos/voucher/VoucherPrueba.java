package com.nexora.backend.pagos.voucher;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.nexora.backend.autenticacion.entidades.Agencia;
import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.lectura.LecturaVoucher;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PrestamoBase;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

/** Datos de prueba comunes del pago con voucher. Hora fija: 13/12/2026 10:00 en Lima. */
final class VoucherPrueba {

    static final Clock RELOJ = Clock.fixed(Instant.parse("2026-12-13T15:00:00Z"), ZoneOffset.UTC);
    static final UUID AGENCIA = UUID.randomUUID();
    static final PrestamoBase PRESTAMO = new PrestamoBase(UUID.randomUUID(), 1001, AGENCIA, "Agencia Sur", UUID.randomUUID(),
            "Vigente", LocalDate.of(2026, 1, 5));

    private VoucherPrueba() {
    }

    static Perfil perfil(String rol, UUID agenciaId) {
        Agencia agencia = mock(Agencia.class);
        when(agencia.getId()).thenReturn(agenciaId);
        Perfil p = mock(Perfil.class);
        when(p.getId()).thenReturn(UUID.randomUUID());
        when(p.getRol()).thenReturn(rol);
        when(p.getAgencia()).thenReturn(agencia);
        return p;
    }

    static Perfil asesor() {
        return perfil("asesor", AGENCIA);
    }

    /** Lectura de un Yape completo. */
    static LecturaVoucher yape(String monto, String codigo, String fecha, String hora) {
        return new LecturaVoucher(true, "Constancia de pago", "Yape", "Maria Lopez", null, "Yape", "Lucas Munoz", null, "Yape",
                "12345678", codigo, monto == null ? null : new BigDecimal(monto), "PEN", fecha, hora, "Exitoso", null, null, List.of(),
                List.of());
    }

    /** Constancia de Plin, de una app de banco o de una transferencia: no tiene código de seguridad. */
    static LecturaVoucher otroMedio(String medio, String emisor, String numeroOperacion, String monto, String fecha, String hora) {
        return new LecturaVoucher(true, "Constancia de pago", medio, emisor, null, medio, "Lucas Munoz", null, "Yape",
                numeroOperacion, null, monto == null ? null : new BigDecimal(monto), "PEN", fecha, hora, "Exitoso", null, null,
                List.of(), List.of());
    }

    /**
     * Transferencia o depósito a una cuenta bancaria (no pasa por NotiPagos), como la constancia BBVA → BCP de ejemplo:
     * {@code cuenta} y {@code beneficiario} tal como se ven en la captura.
     */
    static LecturaVoucher transferencia(String banco, String cuenta, String beneficiario, String numeroOperacion, String monto,
                                        String fecha, String hora) {
        return new LecturaVoucher(true, "Constancia de transferencia", "Transferencia interbancaria", "Ana Torres", "•6380", banco,
                beneficiario, cuenta, "Banco de Crédito del Perú", numeroOperacion, null, monto == null ? null : new BigDecimal(monto),
                "PEN", fecha, hora, "Operación exitosa", null, "S/ 0.00", List.of(), List.of(), "CUENTA");
    }
}
