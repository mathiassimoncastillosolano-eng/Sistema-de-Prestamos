package com.nexora.backend.prestamos.dominio;

import java.math.BigDecimal;

/** Reglas de negocio fijas del préstamo (BR-PRE-*, BR-END-01). Un solo lugar para cambiarlas. */
public final class ReglasPrestamo {

    public static final String MONEDA = "PEN";
    /** Sin monto mínimo de negocio: basta con un capital positivo (el céntimo es la unidad más pequeña). */
    public static final BigDecimal CAPITAL_MINIMO = new BigDecimal("0.01");
    public static final BigDecimal LIMITE_ENDEUDAMIENTO = new BigDecimal("10000.00");
    public static final int PLAZO_MINIMO_MESES = 1;
    public static final int PLAZO_MAXIMO_MESES = 60;
    /** TEA inicial de referencia: 30 % (escala 6, igual que la columna prestamos.tea). */
    public static final BigDecimal TEA = new BigDecimal("0.300000");

    /** Límites de la fecha del préstamo seleccionable (pruebas con fechas pasadas y futuras; evita errores de tipeo absurdos). */
    public static final java.time.LocalDate FECHA_MINIMA = java.time.LocalDate.of(2000, 1, 1);
    public static final java.time.LocalDate FECHA_MAXIMA = java.time.LocalDate.of(2100, 12, 31);

    private ReglasPrestamo() {
    }
}