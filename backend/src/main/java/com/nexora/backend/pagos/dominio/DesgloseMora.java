package com.nexora.backend.pagos.dominio;

import com.nexora.backend.pagos.dominio.CalculadoraMora.Abono;
import com.nexora.backend.pagos.dominio.CalculadoraMora.Devengo;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/**
 * Explica de dónde sale la mora de UNA cuota, para que el asesor pueda responder al cliente. No calcula nada nuevo:
 * agrupa el libro diario de {@link CalculadoraMora} en tramos. Como la mora es compuesta, cada día cobra un poco más que
 * el anterior; un tramo es un grupo de días seguidos sin abonos de por medio y con el mismo estado (con mora o en pausa).
 *
 * <p>Ejemplo: cuota de S/ 100 que vence el 5 de diciembre, consultada el 10. El libro tiene los días 6, 7, 8 y 9 con
 * 1,00 + 1,01 + 1,02 + 1,03 (el día del pago no genera mora); el desglose es un solo tramo «del 6 al 9 · 4 días · base
 * inicial S/ 100,00 · mora S/ 4,06».
 */
public final class DesgloseMora {

    private DesgloseMora() {
    }

    /**
     * Días seguidos sin abonos de por medio. {@code baseInicial}: saldo de la cuota + mora pendiente el primer día del
     * tramo; {@code primerCargo}: lo que cobró ese primer día. Un tramo {@code pausado} no genera mora.
     */
    public record Tramo(LocalDate desde, LocalDate hasta, int dias, BigDecimal baseInicial, BigDecimal primerCargo,
                        BigDecimal mora, boolean pausado) { }

    /**
     * Tramos de mora de la cuota hasta el {@code corte} (inclusive), del más antiguo al más reciente.
     * Vacío si el corte no pasa del vencimiento.
     */
    public static List<Tramo> tramos(BigDecimal importeCuota, LocalDate vencimiento, List<Abono> abonos, LocalDate corte) {
        List<Tramo> tramos = new ArrayList<>();
        List<Devengo> dias = new ArrayList<>();
        for (Devengo dia : CalculadoraMora.libro(importeCuota, vencimiento, abonos, corte)) {
            if (!dias.isEmpty() && !continua(dias.get(dias.size() - 1), dia)) {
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

    /**
     * ¿El día sigue el mismo tramo que el anterior? Sí, si no cambió la pausa ni el saldo de la cuota y la mora pendiente
     * es exactamente la de ayer más su cargo (es decir, ese día no hubo un abono).
     */
    private static boolean continua(Devengo ayer, Devengo dia) {
        return ayer.pausado() == dia.pausado()
                && ayer.saldoCuota().compareTo(dia.saldoCuota()) == 0
                && ayer.moraPendiente().add(ayer.cargo()).compareTo(dia.moraPendiente()) == 0;
    }

    private static Tramo cerrar(List<Devengo> dias) {
        Devengo primero = dias.get(0);
        BigDecimal mora = Dinero.CERO;
        for (Devengo d : dias) {
            mora = mora.add(d.cargo());
        }
        return new Tramo(primero.fecha(), dias.get(dias.size() - 1).fecha(), dias.size(), primero.base(),
                primero.cargo(), mora, primero.pausado());
    }
}
