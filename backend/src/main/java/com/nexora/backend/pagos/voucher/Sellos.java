package com.nexora.backend.pagos.voucher;

import com.nexora.backend.pagos.lectura.LecturaVoucher;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

/** Contenidos que el servidor sella entre un paso y el siguiente (ver {@link FirmaVoucher}). */
final class Sellos {

    static final String LECTURA = "VOUCHER_LECTURA";
    static final String ASOCIACION = "VOUCHER_ASOCIACION";

    private Sellos() {
    }

    /** Lectura de una captura: válida para el préstamo y el asesor que la pidieron. */
    record Lectura(String tipo, long vence, UUID prestamoId, UUID asesorId, String huella, LecturaVoucher lectura)
            implements FirmaVoucher.Sellable { }

    /**
     * Un Yape verificado en NotiPagos, con lo que se le aplica. Fechas en texto ISO: {@code fechaHora} yyyy-MM-ddTHH:mm (Lima);
     * {@code fechaNotificacion} con zona horaria, o null.
     */
    record Operacion(String notipagosId, String notipagosHash, BigDecimal monto, String codigoSeguridad, String fechaHora,
                     String fechaNotificacion, String remitente, BigDecimal importeAplicado, String huella,
                     String numeroOperacion, String lecturaJson) { }

    /** Verificación aprobada: lo único que se puede asociar. {@code deudaAntes} detecta si la deuda cambió entretanto. */
    record Asociacion(String tipo, long vence, UUID prestamoId, UUID asesorId, String fechaEfectiva, BigDecimal deudaAntes,
                      List<Operacion> operaciones) implements FirmaVoucher.Sellable { }
}
