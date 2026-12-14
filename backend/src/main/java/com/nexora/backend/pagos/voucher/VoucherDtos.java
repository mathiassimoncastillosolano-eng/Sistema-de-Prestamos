package com.nexora.backend.pagos.voucher;

import com.nexora.backend.pagos.dto.PagoDtos.AplicacionVista;
import com.nexora.backend.pagos.dto.PagoDtos.PagoRegistrado;
import com.nexora.backend.pagos.lectura.LecturaVoucher;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** Contratos JSON del pago con voucher: lectura con IA, verificación en NotiPagos y asociación al préstamo. */
public final class VoucherDtos {

    private VoucherDtos() {
    }

    /**
     * Lo que leyó la IA, sellado por el servidor. {@code faltantes} adelanta qué impedirá verificarla (vacío si nada).
     * {@code huella}: SHA-256 de la captura (la imagen no se guarda).
     */
    public record LecturaSellada(LecturaVoucher lectura, String huella, List<String> faltantes, String sello) { }

    public record SolicitudVerificacion(List<String> sellos) { }

    /** Resultado de una captura. */
    public enum EstadoOperacion {
        /**
         * Confirmada y no respalda ningún otro pago: NotiPagos la registra (Yape, Plin) o la constancia muestra un pago a la
         * cuenta de la empresa (transferencia o depósito).
         */
        VERIFICADA,
        /** NotiPagos no la encuentra (también si es de hace más de 24 horas: no se detalla el motivo). */
        NO_ENCONTRADA,
        /** Ya respalda otro pago. */
        YA_UTILIZADA,
        /** La misma captura u operación aparece dos veces en esta verificación. */
        REPETIDA,
        /** A la lectura le falta algo para consultar (monto, fecha, hora o, en un Yape, el código de seguridad). */
        DATOS_INCOMPLETOS,
        /** El pago fue a otra persona: otro Yape o Plin, otra cuenta u otro beneficiario. */
        DESTINO_INCORRECTO,
        /** La deuda ya queda cubierta con los pagos anteriores. */
        SOBRANTE,
        /** Sin código de seguridad, NotiPagos tiene varios pagos del mismo monto a esa hora y no se puede saber cuál es. */
        AMBIGUA,
        /** No se pudo consultar NotiPagos en este momento. */
        SIN_RESPUESTA
    }

    /**
     * @param medio     medio o app con que se pagó («Yape», «Plin», el banco…), o null si no se leyó
     * @param fechaHora yyyy-MM-ddTHH:mm (Lima) que figura en la captura, o null si no se leyó
     * @param remitente quien pagó: el que informa NotiPagos (a veces parcial) o el que muestra la constancia; solo si se verificó
     * @param importeAplicado parte del monto que se aplica a la deuda (solo si se verificó)
     * @param verificacion NOTIPAGOS (Yape o Plin) o CONSTANCIA (transferencia o depósito a la cuenta BCP)
     */
    public record OperacionVerificada(int indice, EstadoOperacion estado, String mensaje, String medio, BigDecimal monto,
                                      String codigoSeguridad, String numeroOperacion, String fechaHora, String remitente,
                                      BigDecimal importeAplicado, String verificacion) { }

    /**
     * @param cuotasCubiertas cuotas que cubre el abono, con fracción (1.5 = una cuota completa y media)
     * @param excedente lo abonado que supera la deuda: no se aplica y se devuelve al cliente
     */
    public record ResumenVoucher(LocalDate fechaEfectiva, BigDecimal totalAbonado, BigDecimal deudaAntes, BigDecimal importeAplicado,
                                 BigDecimal excedente, BigDecimal deudaDespues, BigDecimal totalMora, BigDecimal totalCuota,
                                 BigDecimal cuotasCubiertas, int cuotasSaldadas, List<AplicacionVista> aplicaciones) { }

    /**
     * @param lista {@code true} solo si TODAS las capturas quedaron verificadas: entonces llega {@code sello} para asociar
     * @param resumen cálculo con las capturas verificadas (null si ninguna lo está)
     */
    public record VerificacionRespuesta(boolean lista, List<OperacionVerificada> operaciones, ResumenVoucher resumen, String sello) { }

    public record SolicitudAsociacion(String sello, String claveIdempotencia) { }

    public record VoucherAsociado(PagoRegistrado pago, BigDecimal totalAbonado, BigDecimal excedente, int operaciones) { }
}
