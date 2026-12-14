package com.nexora.backend.prestamos.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/** Préstamo guardado, con su cronograma real, saldos y los eventos administrativos que existen en la BD. */
public record PrestamoDetalle(
        UUID id,
        Long numero,
        UUID clienteId,
        String clienteNombre,
        String clienteTipoDocumento,
        String clienteNumeroDocumento,
        Long clienteCodigo,
        String clienteTelefono,
        String agenciaNombre,
        String asesorNombre,
        String moneda,
        BigDecimal capital,
        int plazoMeses,
        BigDecimal tea,
        LocalDate fechaDesembolso,
        LocalDate fechaPrimerVencimiento,
        LocalDate fechaUltimoVencimiento,
        String estado,
        String observaciones,
        BigDecimal cuotaMensual,
        BigDecimal totalIntereses,
        BigDecimal totalContractual,
        BigDecimal capitalPendiente,
        BigDecimal totalPendiente,
        LocalDate proximoVencimiento,
        int cuotasVencidas,
        List<CuotaDetalle> cuotas,
        List<EventoHistorial> historial,
        UUID agenciaId,
        /** Fecha y hora REALES del registro (yyyy-MM-dd HH:mm, America/Lima); distinta de la fecha del préstamo. */
        String registradoEn,
        BigDecimal moraPendiente,
        BigDecimal deudaTotal,
        String senal,
        String estadoCliente,
        String situacionJudicial,
        /** Fecha en que el cliente pasó a cobranza extrajudicial; null si no lo es. */
        LocalDate extrajudicialDesde,
        boolean puedeOperar,
        /** Fecha de negocio (America/Lima) con la que se evaluó todo. */
        LocalDate fechaCorte) {

    public record CuotaDetalle(
            int numero,
            LocalDate fechaVencimiento,
            BigDecimal capital,
            BigDecimal interes,
            BigDecimal importeCuota,
            /** Saldo de capital tras esta cuota, según el cronograma original. */
            BigDecimal saldo,
            /** PENDIENTE | PAGADA | VENCIDA */
            String estado,
            /** Importe de la cuota que aún no figura como pagado. */
            BigDecimal importePendiente,
            long diasAtraso,
            BigDecimal pagadoCuota,
            BigDecimal moraDevengada,
            BigDecimal moraPagada,
            BigDecimal moraPendiente,
            /** Cuota + mora que se debe hoy. */
            BigDecimal totalPendiente,
            /** Último día (inclusive) sin nuevos cargos de mora por un abono que redujo la cuota, o null. */
            LocalDate pausaMoraHasta,
            String senal) { }

        /**
     * {@code fechaHora} = yyyy-MM-dd HH:mm en America/Lima. {@code pago} solo viene en los eventos "Pago registrado"
     * (datos estructurados para que la pantalla no tenga que leer el texto de {@code descripcion}); en el resto es null.
     */
    public record EventoHistorial(String fechaHora, String tipo, String descripcion, String usuario, PagoEvento pago) {

        /** Evento sin datos de pago (p. ej. "Préstamo registrado"). */
        public EventoHistorial(String fechaHora, String tipo, String descripcion, String usuario) {
            this(fechaHora, tipo, descripcion, usuario, null);
        }
    }

    /** Datos del pago de un evento. {@code medios} son códigos: EFECTIVO, YAPE, TRANSFERENCIA, TARJETA, MERCADOPAGO. */
    public record PagoEvento(String comprobante, BigDecimal importe, BigDecimal mora, BigDecimal cuota, List<String> medios) { }
}
