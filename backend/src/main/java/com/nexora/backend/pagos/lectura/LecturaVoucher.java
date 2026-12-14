package com.nexora.backend.pagos.lectura;

import java.math.BigDecimal;
import java.util.List;

/**
 * Datos que la IA rescató de un voucher. Todo lo que no figura en el documento llega {@code null}. Son solo lo que se lee: no
 * acreditan que el dinero haya llegado. Lo acredita la verificación en NotiPagos (monto, código de seguridad, fecha y hora).
 */
public record LecturaVoucher(
        boolean esComprobante,
        String tipoDocumento,
        String medio,
        String emisorNombre,
        String emisorCuenta,
        String origenEntidad,
        String destinatarioNombre,
        String destinatarioCuenta,
        String destinoEntidad,
        String numeroOperacion,
        /** Código de seguridad de 3 dígitos que muestra la constancia de Yape, con sus ceros a la izquierda. */
        String codigoSeguridad,
        BigDecimal monto,
        String moneda,
        String fecha,
        String hora,
        String estadoOperacion,
        String concepto,
        String comision,
        List<Dato> otrosDatos,
        List<String> observaciones) {

    public record Dato(String etiqueta, String valor) { }
}
