package com.nexora.backend.pagos.voucher;

/**
 * Cuentas donde la empresa recibe los pagos de los clientes. Son los mismos datos que muestra el PDF «Medios de pago» del
 * frontend ({@code src/lib/medios-cobro.ts}): si cambian, se cambian en los dos lugares.
 */
final class CuentasEmpresa {

    /** Titular de todas las cuentas. */
    static final String TITULAR = "Lucas Leonardo Muñoz Wong";
    /** Celular afiliado a Yape y a Plin. */
    static final String CELULAR = "968330483";
    /** Cuenta de ahorros en soles del BCP (transferencias desde el BCP). */
    static final String CUENTA_BCP = "57003703691055";
    /** Código de cuenta interbancario de la misma cuenta (transferencias desde otros bancos). */
    static final String CCI = "00257010370369105503";

    private CuentasEmpresa() {
    }
}
