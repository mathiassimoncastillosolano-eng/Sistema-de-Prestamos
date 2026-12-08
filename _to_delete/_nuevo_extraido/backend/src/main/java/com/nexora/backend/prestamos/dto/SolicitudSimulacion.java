package com.nexora.backend.prestamos.dto;

import java.math.BigDecimal;
import java.time.LocalDate;

/** Simulación sin cliente ni persistencia: capital, plazo y la fecha del préstamo elegida por el asesor. */
public record SolicitudSimulacion(BigDecimal capital, Integer plazoMeses, LocalDate fechaPrestamo) { }
