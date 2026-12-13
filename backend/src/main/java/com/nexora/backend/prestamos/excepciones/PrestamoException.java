package com.nexora.backend.prestamos.excepciones;

import java.util.Map;
import org.springframework.http.HttpStatus;

/** Error de negocio del módulo de préstamos, con código estable para el frontend. */
public class PrestamoException extends RuntimeException {

    public enum Codigo {
        DATOS_INVALIDOS(HttpStatus.BAD_REQUEST),
        SIN_PERMISO(HttpStatus.FORBIDDEN),
        CLIENTE_NO_ENCONTRADO(HttpStatus.NOT_FOUND),
        CLIENTE_NO_APTO(HttpStatus.UNPROCESSABLE_ENTITY),
        /** Cliente en cobranza extrajudicial: no se admite dinero nuevo (cobros, Yape ni vouchers). */
        CLIENTE_EXTRAJUDICIAL(HttpStatus.CONFLICT),
        CAPITAL_BAJO_MINIMO(HttpStatus.UNPROCESSABLE_ENTITY),
        PLAZO_FUERA_DE_RANGO(HttpStatus.UNPROCESSABLE_ENTITY),
        MONEDA_NO_PERMITIDA(HttpStatus.UNPROCESSABLE_ENTITY),
        LIMITE_EXCEDIDO(HttpStatus.UNPROCESSABLE_ENTITY),
        FECHA_PRESTAMO_REQUERIDA(HttpStatus.BAD_REQUEST),
        FECHA_PRESTAMO_INVALIDA(HttpStatus.UNPROCESSABLE_ENTITY),
        PRESTAMO_NO_ENCONTRADO(HttpStatus.NOT_FOUND),
        CONDICIONES_DESACTUALIZADAS(HttpStatus.CONFLICT),
        /** Préstamo anterior a los contratos (o contrato aún no guardado): no se inventa uno a posteriori. */
        CONTRATO_NO_DISPONIBLE(HttpStatus.NOT_FOUND),
        // ---- pagos, cobros combinados y vouchers (simulados)
        PAGO_IMPORTE_INVALIDO(HttpStatus.UNPROCESSABLE_ENTITY),
        PAGO_FECHA_INVALIDA(HttpStatus.UNPROCESSABLE_ENTITY),
        PAGO_FECHA_ANTERIOR_A_PAGOS(HttpStatus.UNPROCESSABLE_ENTITY),
        PAGO_SIN_DEUDA(HttpStatus.UNPROCESSABLE_ENTITY),
        PAGO_CLAVE_REQUERIDA(HttpStatus.BAD_REQUEST),
        PAGO_MEDIOS_NO_COINCIDEN(HttpStatus.UNPROCESSABLE_ENTITY),
        PAGO_EFECTIVO_INSUFICIENTE(HttpStatus.UNPROCESSABLE_ENTITY),
        PAGO_REFERENCIA_DUPLICADA(HttpStatus.CONFLICT),
        PAGO_COMPONENTE_PENDIENTE(HttpStatus.CONFLICT),
        COBRO_NO_ENCONTRADO(HttpStatus.NOT_FOUND),
        COBRO_CERRADO(HttpStatus.CONFLICT),
        COMPONENTE_NO_ENCONTRADO(HttpStatus.NOT_FOUND),
        COMPONENTE_CERRADO(HttpStatus.CONFLICT),
        COMPROBANTE_NO_ENCONTRADO(HttpStatus.NOT_FOUND),
        VOUCHER_NO_ENCONTRADO(HttpStatus.NOT_FOUND),
        VOUCHER_ARCHIVO_INVALIDO(HttpStatus.UNPROCESSABLE_ENTITY),
        VOUCHER_YA_PROCESADO(HttpStatus.CONFLICT),
        VOUCHER_DUPLICADO(HttpStatus.CONFLICT),
        VOUCHER_DATOS_INCONSISTENTES(HttpStatus.UNPROCESSABLE_ENTITY),
        LECTURA_NO_CONFIGURADA(HttpStatus.SERVICE_UNAVAILABLE),
        LECTURA_FALLIDA(HttpStatus.BAD_GATEWAY),
        PAGO_CLAVE_CONFLICTO(HttpStatus.CONFLICT),
        PAGO_EXCEDENTE_DIGITAL(HttpStatus.CONFLICT),
        VERIFICACION_REAL_REQUERIDA(HttpStatus.CONFLICT),
        YAPE_NO_DISPONIBLE(HttpStatus.CONFLICT),
        YAPE_EVIDENCIA_INVALIDA(HttpStatus.CONFLICT),
        YAPE_LIMITE_INTENTOS(HttpStatus.TOO_MANY_REQUESTS),
        MERCADOPAGO_NO_DISPONIBLE(HttpStatus.SERVICE_UNAVAILABLE);

        private final HttpStatus estado;

        Codigo(HttpStatus estado) {
            this.estado = estado;
        }

        public HttpStatus estado() { return estado; }
    }

    private final Codigo codigo;
    private final Map<String, Object> detalle;

    public PrestamoException(Codigo codigo, String mensaje) {
        this(codigo, mensaje, Map.of());
    }

    public PrestamoException(Codigo codigo, String mensaje, Map<String, Object> detalle) {
        super(mensaje);
        this.codigo = codigo;
        this.detalle = detalle;
    }

    public Codigo getCodigo() { return codigo; }
    public Map<String, Object> getDetalle() { return detalle; }
}