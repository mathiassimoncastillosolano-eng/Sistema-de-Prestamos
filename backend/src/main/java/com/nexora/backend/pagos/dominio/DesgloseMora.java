package com.nexora.backend.pagos.dominio;

import com.nexora.backend.pagos.dominio.CalculadoraMora.Abono;
import com.nexora.backend.pagos.dominio.CalculadoraMora.Devengo;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/**
 * Explica de dónde sale la mora de UNA cuota, para que el asesor pueda responder al cliente. No calcula nada nuevo:
 * agrupa el libro diario de {@link CalculadoraMora} en tramos de días seguidos con el mismo saldo base y el mismo cargo.
 *
 * <p>Ejemplo: cuota de S/ 100 que vence el 5 de diciembre, consultada el 10. El libro tiene los días 6, 7, 8 y 9 con
 * S/ 1,00 cada uno (el día del pago no genera mora); el desglose es un solo tramo «del 6 al 9 · 4 días × S/ 1,00 = S/ 4,00».
 */
public final class DesgloseMora {

    private DesgloseMora() {
    }

    /** Días seguidos con el mismo saldo base y el mismo cargo diario. Un tramo {@code pausado} no genera mora. */
    public record Tramo(LocalDate desde, LocalDate hasta, int dias, BigDecimal saldoBase, BigDecimal cargoDiario,
                        BigDecimal mora, boolean pausado) { }

    /**
     * Tramos de mora de la cuota hasta el {@code corte} (inclusive), del más antiguo al más reciente.
     * Vacío si el corte no pasa del vencimiento.
     */
    public static List<Tramo> tramos(BigDecimal importeCuota, LocalDate vencimiento, List<Abono> abonos, LocalDate corte) {
        List<Tramo> tramos = new ArrayList<>();
        List<Devengo> dias = new ArrayList<>();
        for (Devengo dia : CalculadoraMora.libro(importeCuota, vencimiento, abonos, corte)) {
            if (!dias.isEmpty() && !mismoTramo(dias.get(0), dia)) {
                tramos.add(cerrar(dias));
                dias.clear();
            }
            dias.add(dia);
        }
        if (!dias.isEmpty()) {
            tramos.add(cerrar(dias));
        }
        return tramos;
    }

    private static boolean mismoTramo(Devengo primero, Devengo dia) {
        return primero.pausado() == dia.pausado()
                && primero.baseSaldo().compareTo(dia.baseSaldo()) == 0
                && primero.cargo().compareTo(dia.cargo()) == 0;
    }

    private static Tramo cerrar(List<Devengo> dias) {
        Devengo primero = dias.get(0);
        BigDecimal mora = Dinero.CERO;
        for (Devengo d : dias) {
            mora = mora.add(d.cargo());
        }
        return new Tramo(primero.fecha(), dias.get(dias.size() - 1).fecha(), dias.size(), primero.baseSaldo(),
                primero.cargo(), mora, primero.pausado());
    }
}
