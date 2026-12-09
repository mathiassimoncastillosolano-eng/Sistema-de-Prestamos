package com.nexora.backend.pagos.yape;

import com.nexora.backend.pagos.yape.YapeTipos.Candidato;
import com.nexora.backend.pagos.yape.YapeTipos.Consulta;
import com.nexora.backend.pagos.yape.YapeTipos.Estado;
import com.nexora.backend.pagos.yape.YapeTipos.Falla;
import com.nexora.backend.pagos.yape.YapeTipos.Resultado;
import java.util.List;

/**
 * Validación en SERVIDOR de lo que devuelve el proveedor, antes de aceptar un candidato. No confía en filtros del
 * proveedor ni en el navegador: comprueba importe exacto, código exacto, tipo Yape, moneda y que el candidato pertenezca al
 * local esperado del receptor. Nunca elige automáticamente entre varias coincidencias.
 */
public final class EvaluadorCandidatos {

    public enum Veredicto { ACEPTADO, NO_ENCONTRADO, VARIOS, RECEPTOR_NO_AUTORIZADO, CONTRATO_INESPERADO, ERROR }

    public record Evaluacion(Veredicto veredicto, Candidato candidato, int coincidencias, Resultado origen) { }

    private EvaluadorCandidatos() {
    }

    public static Evaluacion evaluar(Resultado r, Consulta c, String tipoYape, String negocioEsperado) {
        if (r.estado() == Estado.ERROR) {
            return new Evaluacion(Veredicto.ERROR, null, 0, r);
        }
        if (r.estado() == Estado.NO_ENCONTRADO) {
            return new Evaluacion(Veredicto.NO_ENCONTRADO, null, 0, r);
        }
        List<Candidato> validos = new java.util.ArrayList<>();
        for (Candidato k : r.candidatos()) {
            if (k.negocioExternoId() == null || !k.negocioExternoId().equals(negocioEsperado)) {
                // Un candidato de otro local nunca se acepta, aunque monto y código coincidan.
                return new Evaluacion(Veredicto.RECEPTOR_NO_AUTORIZADO, null, r.candidatos().size(), r);
            }
            if (!k.codigoSeg().equals(c.codigo()) || k.monto().compareTo(c.monto()) != 0
                    || !"PEN".equals(k.moneda()) || (k.tipo() != null && !k.tipo().isBlank() && !k.tipo().equalsIgnoreCase(tipoYape))) {
                return new Evaluacion(Veredicto.CONTRATO_INESPERADO, null, r.candidatos().size(),
                        Resultado.error(Falla.CONTRATO_INESPERADO, null, "El resultado no coincide con lo consultado."));
            }
            validos.add(k);
        }
        if (validos.size() > 1 || r.hayMas()) {
            return new Evaluacion(Veredicto.VARIOS, null, validos.size(), r);
        }
        return new Evaluacion(Veredicto.ACEPTADO, validos.get(0), 1, r);
    }
}
