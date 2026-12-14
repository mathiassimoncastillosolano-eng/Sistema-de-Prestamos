package com.nexora.backend.pagos.notipagos;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

/** Contrato normalizado de la consulta a NotiPagos. */
public final class NotipagosTipos {

    private NotipagosTipos() {
    }

    /**
     * Operación tal como la informa NotiPagos. {@code remitente} puede ser parcial: no es prueba de titularidad civil.
     * {@code fechaNotif} es la hora en que NotiPagos recibió la notificación. {@code codigoSeg} solo existe en los Yape;
     * {@code tipo} es el medio que la recibió (yape, plin, un banco…).
     */
    public record Candidato(String id, String hashUnico, BigDecimal monto, String moneda, String remitente, String codigoSeg,
                            OffsetDateTime fechaNotif, OffsetDateTime recibidoAt, String tipo) { }

    public enum Falla {
        SIN_CONFIGURACION, CREDENCIAL_INVALIDA, PLAN_SIN_PERMISO, LIMITE, TIMEOUT, ERROR_HTTP, RESPUESTA_INVALIDA,
        CONTRATO_INESPERADO, LOCAL_NO_AUTORIZADO, PETICION_INVALIDA, CONEXION
    }

    /**
     * @param candidatos máximo 10 (límite del proveedor), recientes primero
     * @param hayMas     el proveedor indica que existen más resultados que los devueltos
     * @param falla      solo si la consulta no se pudo completar
     */
    public record Resultado(List<Candidato> candidatos, boolean hayMas, Falla falla, Integer esperaSegundos, String detalle) {

        public static Resultado error(Falla falla, Integer esperaSegundos, String detalle) {
            return new Resultado(List.of(), false, falla, esperaSegundos, detalle);
        }

        public static Resultado de(List<Candidato> candidatos, boolean hayMas) {
            return new Resultado(List.copyOf(candidatos), hayMas, null, null, null);
        }

        public boolean ok() {
            return falla == null;
        }
    }

    /** Consulta bajo demanda de operaciones recibidas. Nunca lanza por errores del proveedor: devuelve {@code Resultado.error}. */
    public interface ConsultaNotipagos {
        /**
         * @param codigoSeguridad código de un Yape, o null para buscar solo por monto en todos los medios
         * @param minutos         ventana hacia atrás desde ahora (1 a 1440, límite del proveedor)
         */
        Resultado buscar(BigDecimal monto, String codigoSeguridad, int minutos);
    }
}
