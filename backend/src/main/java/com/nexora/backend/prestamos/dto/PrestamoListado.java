package com.nexora.backend.prestamos.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

/** Fila del listado de préstamos. Los saldos salen del cronograma guardado (ver EvaluadorCartera). */
public record PrestamoListado(
        UUID id,
        Long numero,
        UUID clienteId,
        String clienteNombre,
        String clienteTipoDocumento,
        String clienteNumeroDocumento,
        String agenciaNombre,
        String asesorNombre,
        /** true si el préstamo lo registró el usuario de la sesión. */
        boolean propio,
        BigDecimal capital,
        int plazoMeses,
        LocalDate fechaDesembolso,
        String estado,
        BigDecimal totalContractual,
        BigDecimal capitalPendiente,
        BigDecimal totalPendiente,
        LocalDate proximoVencimiento,
        int cuotasVencidas,
        UUID agenciaId,
        /** Mora ya devengada y pendiente (al cierre de ayer, America/Lima). */
        BigDecimal moraPendiente,
        /** Cuotas pendientes + mora pendiente. */
        BigDecimal deudaTotal,
        /** NEGRO | ROJO | AMARILLO | VERDE | NEUTRO (ver EvaluadorCartera). */
        String senal,
        /** Estado del cliente: ACTIVO | MOROSO | EXTRAJUDICIAL. */
        String estadoCliente,
        /** Etiqueta de situación judicial, independiente del color: EXTRAJUDICIAL | SIN_PROCESO (no hay proceso judicial registrado). */
        String situacionJudicial,
        /** El préstamo tiene alguna cuota que vence dentro del período consultado. */
        boolean venceEnPeriodo,
        /** El usuario puede registrar pagos sobre este préstamo (asesor de la misma agencia). */
        boolean puedeOperar,
        /**
         * Se ve al entrar (cuota del período por cobrar o moroso). En CARTERA, false = no se ve al entrar, pero el chip de
         * su color lo cuenta y lo muestra. En TODOS, siempre true.
         */
        boolean enVistaInicial) { }
