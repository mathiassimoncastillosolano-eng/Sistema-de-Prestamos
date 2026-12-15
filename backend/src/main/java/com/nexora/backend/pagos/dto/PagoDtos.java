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
            LocalDate pausaMoraHasta,
            /** Mora generada desde el vencimiento y la parte ya pagada: moraPendiente = moraDevengada − moraPagada. */
            BigDecimal moraDevengada,
            BigDecimal moraPagada,
            /** De dónde sale la mora, del tramo más antiguo al más reciente (vacío si no hay atraso). */
            List<TramoMora> tramosMora) { }

    /**
     * Días seguidos sin abonos de por medio: «del 6 al 9 · 4 días · base inicial S/ 100,00 · mora S/ 4,06». La base es
     * saldo de la cuota + mora pendiente (mora compuesta). Pausado = sin mora por un abono.
     */
    public record TramoMora(
            LocalDate desde,
            LocalDate hasta,
            int dias,
            BigDecimal baseInicial,
            BigDecimal primerCargo,
            BigDecimal mora,
            boolean pausado) { }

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
            /** Texto del QR de demostración (sin destino real de cobro). Solo para un Yape simulado antiguo aún en espera. */
            String qrDemostracion,
            /** SIMULADA | POS | MERCADOPAGO: procedencia propia del componente (nunca se hereda del cobro). */
            String procedencia) { }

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
            String procedenciaGeneral) { }

    /** {@code numeroOperacion}: solo para TARJETA, el número que imprime el POS en el voucher. */
    public record SolicitudComponente(String medio, BigDecimal importe, String numeroOperacion) {
        /** La transferencia no lleva número de operación. */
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

    public record Motivo(String campo, String mensaje) { }
}
