package com.nexora.backend.pagos.dominio;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * Criterio ÚNICO de redondeo monetario: soles con 2 decimales, mitad hacia arriba (HALF_UP), aplicado a cada cargo diario
 * de mora al momento de devengarlo (nunca al final sobre un acumulado). Así cada día tiene un cargo entero en céntimos y
 * la suma de los cargos es exactamente lo que se cobra.
 */
public final class Dinero {

    public static final BigDecimal CERO = new BigDecimal("0.00");

    private Dinero() {
    }

    public static BigDecimal redondear(BigDecimal importe) {
        return importe.setScale(2, RoundingMode.HALF_UP);
    }

    /** true si el importe tiene como máximo 2 decimales significativos. */
    public static boolean esMonetario(BigDecimal importe) {
        return importe != null && importe.stripTrailingZeros().scale() <= 2;
    }

    public static BigDecimal normalizar(BigDecimal importe) {
        return importe.setScale(2, RoundingMode.UNNECESSARY);
    }

    private static final BigDecimal DECIMO = new BigDecimal("0.10");

    /** true si es múltiplo de S/ 0.10: en efectivo no circulan monedas de 1 ni de 5 céntimos. */
    public static boolean esDecimo(BigDecimal importe) {
        return importe != null && importe.remainder(DECIMO).signum() == 0;
    }

    /** Redondea hacia arriba a S/ 0.10 (12.44 → 12.50): al cobrar en efectivo la empresa nunca regala un céntimo. */
    public static BigDecimal techoDecimo(BigDecimal importe) {
        return importe.setScale(1, RoundingMode.CEILING).setScale(2, RoundingMode.UNNECESSARY);
    }

    public static BigDecimal min(BigDecimal a, BigDecimal b) {
        return a.compareTo(b) <= 0 ? a : b;
    }

    public static BigDecimal max(BigDecimal a, BigDecimal b) {
        return a.compareTo(b) >= 0 ? a : b;
    }
}
