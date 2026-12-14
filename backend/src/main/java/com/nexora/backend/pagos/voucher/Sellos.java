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
     * Un pago verificado, con lo que se le aplica. Fechas en texto ISO: {@code fechaHora} yyyy-MM-ddTHH:mm (Lima);
     * {@code fechaNotificacion} con zona horaria, o null. {@code medioPago}: YAPE si NotiPagos lo recibió en Yape, si no
     * TRANSFERENCIA. {@code origen}: app o banco con que pagó el cliente, como se ve en la captura. {@code codigoSeguridad}
     * solo en los Yape. {@code verificacion}: NOTIPAGOS (con su id) o CONSTANCIA (transferencia o depósito a la cuenta BCP,
     * sin id de NotiPagos, con la cuenta y el beneficiario leídos).
     */
    record Operacion(String notipagosId, String notipagosHash, BigDecimal monto, String codigoSeguridad, String fechaHora,
                     String fechaNotificacion, String remitente, BigDecimal importeAplicado, String huella,
                     String numeroOperacion, String lecturaJson, String medioPago, String origen, String verificacion,
                     String cuentaDestino, String beneficiario) {

        /**
         * Referencia del medio en {@code pago_medios} (única por medio): el id de NotiPagos o, en una constancia, el n.º de
         * operación con su monto y su minuto (algunos bancos repiten números genéricos como 0000000400000000).
         */
        String referencia() {
            return notipagosId != null ? notipagosId : "OP " + numeroOperacion + " | S/ " + monto.toPlainString() + " | " + fechaHora;
        }
    }

    /** Verificación aprobada: lo único que se puede asociar. {@code deudaAntes} detecta si la deuda cambió entretanto. */
    record Asociacion(String tipo, long vence, UUID prestamoId, UUID asesorId, String fechaEfectiva, BigDecimal deudaAntes,
                      List<Operacion> operaciones) implements FirmaVoucher.Sellable { }
}
