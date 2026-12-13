package com.nexora.backend.pagos.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/** Contratos JSON de pagos, cobros combinados, vouchers y comprobantes. Todo es SIMULADO en esta etapa. */
public final class PagoDtos {

    private PagoDtos() {
    }

    // ------------------------------------------------------------------------------------------------ deuda y vista previa

    /** Deuda de una cuota a la fecha efectiva (mora devengada al cierre del día anterior + importe pendiente). */
    public record CuotaDeuda(
            int numero,
            LocalDate vencimiento,
            BigDecimal importeCuota,
            BigDecimal saldoCuota,
            BigDecimal moraPendiente,
            BigDecimal totalPendiente,
            boolean pagada,
            /** Último día sin nuevos cargos de mora por un abono previo que redujo la cuota, o null. */
            LocalDate pausaMoraHasta) { }

    public record AplicacionVista(
            int cuota,
            LocalDate vencimiento,
            BigDecimal moraPendienteAntes,
            BigDecimal saldoCuotaAntes,
            BigDecimal aMora,
            BigDecimal aCuota,
            BigDecimal moraPendienteDespues,
            BigDecimal saldoCuotaDespues,
            LocalDate pausaMoraHasta) { }

    public record SolicitudVista(Integer hastaCuota, BigDecimal importe, LocalDate fechaEfectiva) { }

    public record VistaPrevia(
            LocalDate fechaEfectiva,
            /** Primera cuota con deuda (0 si todo está pagado). */
            int primeraCuotaConDeuda,
            /** Última cuota incluida en el abono. */
            int hastaCuota,
            BigDecimal deudaTotal,
            BigDecimal deudaHastaCuota,
            BigDecimal importe,
            List<CuotaDeuda> cuotas,
            List<AplicacionVista> aplicaciones,
            BigDecimal totalMora,
            BigDecimal totalCuota,
            BigDecimal deudaDespues) { }

    // ------------------------------------------------------------------------------------------------ cobro combinado

    public record ComponenteRespuesta(
            UUID id,
            String medio,
            BigDecimal importe,
            /** Referencia FICTICIA generada por el sistema; no corresponde a ninguna cuenta ni operación real. */
            String referencia,
            /** EN_ESPERA | CONFIRMADO | CANCELADO | FALLIDO */
            String estado,
            String creadoEn,
            String resueltoEn,
            /** Texto del QR de demostración (sin destino real de cobro). Solo para Yape simulado en espera. */
            String qrDemostracion,
            /** SIMULADA | NOTIPAGOS | POS | MERCADOPAGO: procedencia propia del componente (nunca se hereda del cobro). */
            String procedencia,
            /** Evidencia verificada (solo Yape verificado): datos mínimos visibles para el asesor. */
            EvidenciaVista evidencia) { }

    /**
     * Datos mínimos de la evidencia. {@code fechaNotif} es la hora de la notificación informada por el proveedor, NO una
     * hora bancaria certificada; {@code remitente} puede ser parcial y no prueba titularidad civil.
     */
    public record EvidenciaVista(String modo, String remitente, String receptor, String fechaNotif, String recibidoProveedor,
                                 String registradoLocal, String estado) { }

    public record CobroRespuesta(
            UUID id,
            UUID prestamoId,
            /** ABIERTO | CONFIRMADO | CANCELADO */
            String estado,
            UUID pagoId,
            List<ComponenteRespuesta> componentes,
            BigDecimal totalConfirmado,
            BigDecimal totalEnEspera,
            /** true si algún componente digital vigente es simulado. */
            boolean simulado,
            String aviso,
            /** REAL | SIMULADA | MIXTA | SIN_DIGITAL, derivado de la procedencia de cada componente. */
            String procedenciaGeneral,
            /** Modo con el que opera ESTE proceso: SIMULADO | REAL | MAL_CONFIGURADO. */
            String modoVerificacion) { }

    /** {@code numeroOperacion}: solo para TARJETA, el número que imprime el POS en el voucher. */
    public record SolicitudComponente(String medio, BigDecimal importe, String numeroOperacion) {
        /** Yape y transferencia no llevan número de operación. */
        public SolicitudComponente(String medio, BigDecimal importe) {
            this(medio, importe, null);
        }
    }

    /**
     * Confirma el cobro: lo digital sale de los componentes YA confirmados; el efectivo se declara aquí. {@code claveIdempotencia}
     * viaja en cada reintento del mismo cobro (doble clic, recarga): se registra una sola vez.
     */
    public record SolicitudConfirmarCobro(
            String claveIdempotencia,
            Integer hastaCuota,
            BigDecimal importe,
            BigDecimal efectivoAplicado,
            BigDecimal efectivoEntregado,
            String observaciones,
            /** true = «Registrar abono recibido»: cancela los componentes en espera y cierra con lo confirmado. */
            Boolean descartarPendientes) { }

    // ------------------------------------------------------------------------------------------------ Yape verificado

    /** Monto realmente transferido y código de 3 dígitos del comprobante. {@code minutosAprox} solo para desambiguar. */
    public record SolicitudVerificarYape(BigDecimal monto, String codigo, Integer minutosAprox) { }

    /** Resultado de una verificación. {@code resultado}: VERIFICADO | NO_ENCONTRADO | VARIOS | RECEPTOR_NO_AUTORIZADO | YA_UTILIZADO | EN_CURSO | ERROR. */
    public record VerificacionYape(String resultado, String codigo, String mensaje, Integer esperaSegundos, CobroRespuesta cobro) { }

    /** Receptor/QR que ve el asesor. En SIMULADO el QR es solo demostración y NO recibe dinero. */
    public record YapeReceptorVista(String modo, String motivo, String receptor, String titularConfigurado, boolean qrReal,
                                    String qrTexto, boolean puedeVerificar, String aviso) { }

    public record PagoRegistrado(UUID pagoId, long numero, String comprobante, boolean repetido, LocalDate fechaEfectiva,
                                 BigDecimal importeAplicado, BigDecimal saldoPendiente) { }

    public record PagoListado(
            UUID id,
            String numero,
            String origen,
            LocalDate fechaEfectiva,
            String registradoEn,
            BigDecimal importeAplicado,
            BigDecimal importeMora,
            BigDecimal importeCuota,
            BigDecimal vuelto,
            String registradoPor,
            List<String> medios) { }

    public record ComprobanteRespuesta(
            UUID id,
            String numero,
            UUID pagoId,
            UUID prestamoId,
            String plantilla,
            String huella,
            String generadoEn,
            /** JSON guardado e inmutable: el PDF se dibuja siempre desde aquí. */
            String datos) { }

    // ------------------------------------------------------------------------------------------------ voucher

    public record VoucherRespuesta(
            UUID id,
            UUID prestamoId,
            String archivoNombre,
            String contentType,
            long tamanoBytes,
            String subidoEn,
            /** SUBIDO | CONFIRMADO | DESCARTADO */
            String estado,
            UUID pagoId,
            /** Lectura SIMULADA propuesta (JSON). No es OCR ni verificación. */
            String extraccion,
            /** Lo que el asesor confirmó (JSON) o null. */
            String datosConfirmados,
            boolean simulado) { }

    public record SolicitudConfirmarVoucher(
            String titularOrigen,
            String destinatario,
            /** yyyy-MM-ddTHH:mm (hora de Lima). */
            String fechaHoraOperacion,
            LocalDate fechaEfectiva,
            BigDecimal monto,
            String moneda,
            String numeroOperacion,
            String medioPago,
            Integer hastaCuota,
            String claveIdempotencia) { }

    public record Motivo(String campo, String mensaje) { }
}
