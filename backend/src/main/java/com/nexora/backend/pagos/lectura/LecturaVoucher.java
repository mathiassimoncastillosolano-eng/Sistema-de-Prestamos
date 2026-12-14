package com.nexora.backend.pagos.lectura;

import java.math.BigDecimal;
import java.util.List;

/**
 * Datos que la IA rescató de un voucher (captura, correo, PDF o foto de un voucher impreso). Todo lo que no figura en el
 * documento llega {@code null}. Son solo lo que se lee: no acreditan que el dinero haya llegado. Un pago a Yape o Plin lo
 * acredita NotiPagos; una transferencia o depósito a la cuenta BCP se valida con la propia constancia.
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
        List<String> observaciones,
        /** BILLETERA si el dinero fue a un Yape o Plin (celular); CUENTA si fue a una cuenta bancaria o CCI; null si no se sabe. */
        String destinoTipo) {

    /** Lectura sin {@code destinoTipo} (lecturas anteriores a ese campo): se deduce del resto de datos. */
    public LecturaVoucher(boolean esComprobante, String tipoDocumento, String medio, String emisorNombre, String emisorCuenta,
                          String origenEntidad, String destinatarioNombre, String destinatarioCuenta, String destinoEntidad,
                          String numeroOperacion, String codigoSeguridad, BigDecimal monto, String moneda, String fecha, String hora,
                          String estadoOperacion, String concepto, String comision, List<Dato> otrosDatos, List<String> observaciones) {
        this(esComprobante, tipoDocumento, medio, emisorNombre, emisorCuenta, origenEntidad, destinatarioNombre, destinatarioCuenta,
                destinoEntidad, numeroOperacion, codigoSeguridad, monto, moneda, fecha, hora, estadoOperacion, concepto, comision,
                otrosDatos, observaciones, null);
    }

    public record Dato(String etiqueta, String valor) { }
}
