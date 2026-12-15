package com.nexora.backend.pagos.dominio;

import com.nexora.backend.pagos.dominio.AplicadorPagos.Aplicacion;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Instantánea INMUTABLE del comprobante de un pago confirmado. Se guarda como JSON con su huella SHA-256; el PDF se
 * reconstruye siempre a partir de este JSON, así la reimpresión conserva el número y los datos originales aunque
 * cambien después el cliente, la tasa o el cálculo de mora.
 *
 * <p>Desde la plantilla {@link #PLANTILLA_TRIBUTARIA} cada pago es una BOLETA (cliente con DNI) o una FACTURA (cliente con
 * RUC), con serie, correlativo y el detalle tributario de {@link ComprobanteTributario}. Los comprobantes anteriores
 * (CP-000001…) conservan su JSON original y se siguen leyendo igual.
 */
public final class ComprobantePago {

    /** Plantilla de los comprobantes antiguos (CP-000001…): se conserva para leerlos. */
    public static final String PLANTILLA_VERSION = "comprobante-pago-simulado-1";
    /** Boleta o factura con serie, correlativo, IGV y detalle tributario. */
    public static final String PLANTILLA_TRIBUTARIA = "comprobante-sunat-1";
    public static final String LEYENDA = "OPERACIÓN SIMULADA · no se movió dinero real · documento interno de práctica, "
            + "no es boleta, factura ni comprobante electrónico aceptado por SUNAT";
    public static final String LEYENDA_REAL = "Recibo interno del pago · no es boleta, factura ni comprobante electrónico "
            + "aceptado por SUNAT";

    private ComprobantePago() {
    }

    public record Emisor(String denominacion, String ruc, String domicilio) { }

    /** @param procedencia SIMULADA | PRESENCIAL | NOTIPAGOS | POS | MERCADOPAGO (ver PagoServicio.Medio) */
    /** {@code redondeo}: en efectivo, lo cobrado de más para no dar céntimos sueltos (a favor de la empresa; no amortiza). */
    public record Medio(String medio, BigDecimal importeAplicado, BigDecimal importeEntregado, BigDecimal vuelto, String referencia,
                        String procedencia, BigDecimal redondeo) {
        public Medio(String medio, BigDecimal importeAplicado, BigDecimal importeEntregado, BigDecimal vuelto, String referencia,
                     String procedencia) {
            this(medio, importeAplicado, importeEntregado, vuelto, referencia, procedencia, Dinero.CERO);
        }

        public boolean simulado() {
            return procedencia == null || "SIMULADA".equals(procedencia);
        }
    }

    /**
     * Pago de un voucher. {@code fechaHora}: yyyy-MM-ddTHH:mm (Lima), tal como figura en la captura. {@code medio}: app o banco
     * con que pagó el cliente (Yape, Plin, Interbank…), o null. {@code verificacion}: NOTIPAGOS (Yape o Plin confirmado en
     * NotiPagos) o CONSTANCIA (transferencia o depósito a la cuenta BCP validado con la constancia).
     */
    public record OperacionVoucher(String fechaHora, BigDecimal monto, BigDecimal importeAplicado, String numeroOperacion,
                                   String remitente, String medio, String verificacion) {

        /** Operación de un voucher verificado en NotiPagos. */
        public OperacionVoucher(String fechaHora, BigDecimal monto, BigDecimal importeAplicado, String numeroOperacion,
                                String remitente, String medio) {
            this(fechaHora, monto, importeAplicado, numeroOperacion, remitente, medio, "NOTIPAGOS");
        }
    }

    /** Operaciones que respaldan un pago con voucher. */
    public record VoucherDatos(List<OperacionVoucher> operaciones) { }

    /** Boleta o factura: tipo, serie y correlativo asignados en la transacción del pago, y su detalle tributario. */
    public record Tributario(String tipo, String serie, int correlativo, String clienteDomicilio,
                             ComprobanteTributario.Detalle detalle) {
        public String numero() {
            return ComprobanteTributario.numero(serie, correlativo);
        }
    }

    public record Entrada(
            long numero,
            Emisor emisor,
            String clienteNombre,
            String clienteTipoDocumento,
            String clienteNumeroDocumento,
            long prestamoNumero,
            LocalDate fechaPrestamo,
            String agencia,
            String trabajador,
            String origen,
            LocalDate fechaEfectiva,
            /** yyyy-MM-ddTHH:mm:ss±hh:mm en America/Lima: marca real del servidor. */
            String registradoEn,
            List<Medio> medios,
            List<Aplicacion> aplicaciones,
            BigDecimal totalAplicado,
            BigDecimal totalMora,
            BigDecimal totalCuota,
            BigDecimal efectivoEntregado,
            BigDecimal vuelto,
            BigDecimal deudaAntes,
            BigDecimal deudaDespues,
            VoucherDatos voucher,
            /** null en los comprobantes antiguos. */
            Tributario tributario) {

        /** Comprobante sin datos tributarios (formato anterior). */
        public Entrada(long numero, Emisor emisor, String clienteNombre, String clienteTipoDocumento, String clienteNumeroDocumento,
                       long prestamoNumero, LocalDate fechaPrestamo, String agencia, String trabajador, String origen,
                       LocalDate fechaEfectiva, String registradoEn, List<Medio> medios, List<Aplicacion> aplicaciones,
                       BigDecimal totalAplicado, BigDecimal totalMora, BigDecimal totalCuota, BigDecimal efectivoEntregado,
                       BigDecimal vuelto, BigDecimal deudaAntes, BigDecimal deudaDespues, VoucherDatos voucher) {
            this(numero, emisor, clienteNombre, clienteTipoDocumento, clienteNumeroDocumento, prestamoNumero, fechaPrestamo,
                    agencia, trabajador, origen, fechaEfectiva, registradoEn, medios, aplicaciones, totalAplicado, totalMora,
                    totalCuota, efectivoEntregado, vuelto, deudaAntes, deudaDespues, voucher, null);
        }
    }

    /** Código de un comprobante antiguo: CP-000007. */
    public static String codigo(long numero) {
        return String.format("CP-%06d", numero);
    }

    /** B001-00000012 si tiene serie; si no (comprobante antiguo), CP-000007. */
    public static String codigo(long numero, String serie, Integer correlativo) {
        return serie != null && correlativo != null ? ComprobanteTributario.numero(serie, correlativo) : codigo(numero);
    }

    public static String aJson(Entrada e) {
        Map<String, Object> raiz = new LinkedHashMap<>();
        boolean simulado = e.medios().isEmpty() || e.medios().stream().anyMatch(Medio::simulado);
        Tributario tributario = e.tributario();
        if (tributario == null) {
            raiz.put("tipo", simulado ? "COMPROBANTE_DE_PAGO_SIMULADO" : "COMPROBANTE_DE_PAGO");
            raiz.put("plantilla", PLANTILLA_VERSION);
            raiz.put("simulado", simulado);
            raiz.put("leyenda", simulado ? LEYENDA : LEYENDA_REAL);
            raiz.put("numero", codigo(e.numero()));
        } else {
            raiz.put("tipo", tributario.tipo());
            raiz.put("plantilla", PLANTILLA_TRIBUTARIA);
            raiz.put("simulado", simulado);
            raiz.put("serie", tributario.serie());
            raiz.put("correlativo", tributario.correlativo());
            raiz.put("numero", tributario.numero());
        }
        Map<String, Object> emisor = new LinkedHashMap<>();
        emisor.put("denominacion", e.emisor().denominacion());
        emisor.put("ruc", e.emisor().ruc());
        emisor.put("domicilio", e.emisor().domicilio());
        raiz.put("emisor", emisor);
        Map<String, Object> cliente = new LinkedHashMap<>();
        cliente.put("nombre", e.clienteNombre());
        cliente.put("tipoDocumento", e.clienteTipoDocumento());
        cliente.put("numeroDocumento", e.clienteNumeroDocumento());
        if (tributario != null) {
            cliente.put("domicilio", tributario.clienteDomicilio());
        }
        raiz.put("cliente", cliente);
        Map<String, Object> prestamo = new LinkedHashMap<>();
        prestamo.put("codigo", "PR-" + e.prestamoNumero());
        prestamo.put("fechaPrestamo", e.fechaPrestamo());
        prestamo.put("moneda", "PEN");
        raiz.put("prestamo", prestamo);
        raiz.put("agencia", e.agencia());
        raiz.put("trabajador", e.trabajador());
        raiz.put("origen", e.origen());
        raiz.put("fechaEfectiva", e.fechaEfectiva());
        raiz.put("registradoEn", e.registradoEn());

        List<Object> medios = new ArrayList<>();
        for (Medio m : e.medios()) {
            Map<String, Object> o = new LinkedHashMap<>();
            o.put("medio", m.medio());
            o.put("importeAplicado", m.importeAplicado());
            o.put("importeEntregado", m.importeEntregado());
            o.put("vuelto", m.vuelto());
            if (m.redondeo() != null && m.redondeo().signum() > 0) {
                o.put("redondeo", m.redondeo());
            }
            o.put("referencia", m.referencia());
            o.put("procedencia", m.procedencia());
            o.put("simulado", m.simulado());
            medios.add(o);
        }
        raiz.put("medios", medios);

        List<Object> aplicaciones = new ArrayList<>();
        for (Aplicacion a : e.aplicaciones()) {
            Map<String, Object> o = new LinkedHashMap<>();
            o.put("cuota", a.cuotaNumero());
            o.put("vencimiento", a.vencimiento());
            o.put("moraPendienteAntes", a.moraPendienteAntes());
            o.put("saldoCuotaAntes", a.saldoCuotaAntes());
            o.put("aMora", a.aMora());
            o.put("aCuota", a.aCuota());
            o.put("moraPendienteDespues", a.moraPendienteDespues());
            o.put("saldoCuotaDespues", a.saldoCuotaDespues());
            o.put("pausaMoraHasta", a.suspendidaHasta());
            aplicaciones.add(o);
        }
        raiz.put("aplicaciones", aplicaciones);

        Map<String, Object> totales = new LinkedHashMap<>();
        totales.put("aplicado", e.totalAplicado());
        totales.put("aMora", e.totalMora());
        totales.put("aCuota", e.totalCuota());
        totales.put("efectivoEntregado", e.efectivoEntregado());
        totales.put("vuelto", e.vuelto());
        BigDecimal redondeo = e.medios().stream().map(Medio::redondeo).filter(r -> r != null).reduce(Dinero.CERO, BigDecimal::add);
        if (redondeo.signum() > 0) {
            totales.put("redondeo", redondeo);
        }
        totales.put("deudaAntes", e.deudaAntes());
        totales.put("saldoPendiente", e.deudaDespues());
        raiz.put("totales", totales);

        if (tributario != null) {
            List<Object> lineas = new ArrayList<>();
            for (ComprobanteTributario.Linea l : tributario.detalle().lineas()) {
                Map<String, Object> o = new LinkedHashMap<>();
                o.put("descripcion", l.descripcion());
                o.put("afectacion", l.afectacion());
                o.put("valorVenta", l.valorVenta());
                o.put("igv", l.igv());
                o.put("importe", l.importe());
                lineas.add(o);
            }
            raiz.put("detalle", lineas);
            ComprobanteTributario.Totales t = tributario.detalle().totales();
            Map<String, Object> tributos = new LinkedHashMap<>();
            tributos.put("opGravada", t.opGravada());
            tributos.put("opInafecta", t.opInafecta());
            tributos.put("igv", t.igv());
            tributos.put("tasaIgv", ComprobanteTributario.TASA_IGV);
            tributos.put("importeTotal", t.importeTotal());
            raiz.put("tributos", tributos);
        }

        if (e.voucher() != null) {
            List<Object> operaciones = new ArrayList<>();
            for (OperacionVoucher op : e.voucher().operaciones()) {
                Map<String, Object> o = new LinkedHashMap<>();
                o.put("fechaHora", op.fechaHora());
                o.put("monto", op.monto());
                o.put("importeAplicado", op.importeAplicado());
                o.put("numeroOperacion", op.numeroOperacion());
                o.put("remitente", op.remitente());
                o.put("medio", op.medio());
                o.put("verificacion", op.verificacion());
                operaciones.add(o);
            }
            Map<String, Object> v = new LinkedHashMap<>();
            v.put("operaciones", operaciones);
            boolean hayConstancia = e.voucher().operaciones().stream().anyMatch(op -> "CONSTANCIA".equals(op.verificacion()));
            v.put("nota", hayConstancia
                    ? "Operaciones leídas de las capturas. Los pagos a Yape o Plin se verificaron en NotiPagos; las transferencias "
                    + "y depósitos, con la constancia (cuenta de destino de la empresa, n.º de operación, monto, fecha y hora)."
                    : "Operaciones leídas de las capturas y verificadas en NotiPagos (monto, fecha y hora; en Yape, también "
                    + "el código de seguridad).");
            raiz.put("voucher", v);
        }
        return JsonSimple.escribir(raiz);
    }

    public static String huella(String json) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(json.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
