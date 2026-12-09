package com.nexora.backend.pagos.yape;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

/** Contrato normalizado de la verificación de Yape. Lo comparten el adaptador simulado y el adaptador HTTP real. */
public final class YapeTipos {

    private YapeTipos() {
    }

    /** Procedencia de una operación: nunca se mezcla ni se convierte de una a otra. */
    public enum Modo { SIMULADO, REAL }

    /**
     * Consulta ya resuelta por el SERVIDOR: el local (negocio externo) y la credencial salen de la configuración del
     * receptor de la agencia del préstamo, jamás de un parámetro del navegador.
     */
    public record Consulta(String receptorCodigo, String negocioExternoId, String credencialRef, BigDecimal monto,
                           String codigo, int minutos) { }

    /** Candidato normalizado. {@code remitente} puede ser parcial: no es prueba de titularidad civil. */
    public record Candidato(String pagoExternoId, String hashUnico, BigDecimal monto, String moneda, String remitente,
                            String codigoSeg, OffsetDateTime fechaNotif, OffsetDateTime recibidoAt, String negocioExternoId,
                            String tipo) { }

    public enum Estado { ENCONTRADO, NO_ENCONTRADO, VARIOS, ERROR }

    public enum Falla {
        SIN_CONFIGURACION, CREDENCIAL_INVALIDA, PLAN_SIN_PERMISO, LIMITE, TIMEOUT, ERROR_HTTP, RESPUESTA_INVALIDA,
        CONTRATO_INESPERADO, LOCAL_NO_AUTORIZADO, PETICION_INVALIDA, CONEXION
    }

    /**
     * @param candidatos máximo 10 (límite del proveedor), recientes primero
     * @param hayMas     el proveedor indica que existen más resultados que los devueltos
     * @param falla      solo si {@code estado == ERROR}
     */
    public record Resultado(Estado estado, List<Candidato> candidatos, boolean hayMas, Falla falla, Integer esperaSegundos,
                            String detalle) {

        public static Resultado error(Falla falla, Integer esperaSegundos, String detalle) {
            return new Resultado(Estado.ERROR, List.of(), false, falla, esperaSegundos, detalle);
        }

        public static Resultado noEncontrado() {
            return new Resultado(Estado.NO_ENCONTRADO, List.of(), false, null, null, null);
        }

        public static Resultado de(List<Candidato> candidatos, boolean hayMas) {
            if (candidatos.isEmpty()) {
                return noEncontrado();
            }
            Estado e = (candidatos.size() == 1 && !hayMas) ? Estado.ENCONTRADO : Estado.VARIOS;
            return new Resultado(e, List.copyOf(candidatos), hayMas, null, null, null);
        }
    }

    /** Adaptador del proveedor (simulado o HTTP real). Nunca lanza por errores del proveedor: devuelve {@code Resultado.error}. */
    public interface ProveedorYape {
        Modo modo();

        Resultado verificar(Consulta consulta);
    }
}
