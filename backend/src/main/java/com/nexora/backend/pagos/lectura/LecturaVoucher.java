package com.nexora.backend.pagos.lectura;

import java.math.BigDecimal;
import java.util.List;

/**
 * Datos que la IA rescató de un voucher. Todo lo que no figura en el documento llega {@code null}. Son solo lo que se lee:
 * no acreditan que el dinero haya llegado, no registran ningún pago y no se guardan en ningún sitio.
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
