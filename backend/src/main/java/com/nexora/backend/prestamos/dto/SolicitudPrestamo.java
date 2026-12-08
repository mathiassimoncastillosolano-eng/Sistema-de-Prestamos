package com.nexora.backend.prestamos.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

/**
 * Lo que envía el asesor. Asesor, agencia, tasa y estado los decide el servidor. {@code moneda} es opcional: si viene,
 * debe ser PEN.
 *
 * <p>{@code fechaPrestamo} es OBLIGATORIA: la fecha del préstamo que el asesor selecciona explícitamente (pasada, actual o
 * futura). El servidor la usa tal cual para el cronograma, el contrato y el registro. La fecha y hora reales del registro
 * son otra cosa y las pone la base de datos.
 *
 * <p>{@code totalContractualEsperado} es opcional: es el total que el asesor revisó en la pantalla. Si el servidor calcula
 * otro, rechaza el registro con CONDICIONES_DESACTUALIZADAS en lugar de guardar algo distinto de lo revisado.
 */
public record SolicitudPrestamo(
        UUID clienteId,
        BigDecimal capital,
        Integer plazoMeses,
        String moneda,
        String observaciones,
        LocalDate fechaPrestamo,
        BigDecimal totalContractualEsperado) { }
