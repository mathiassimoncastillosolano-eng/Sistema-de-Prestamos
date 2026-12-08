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
 * <p>NO es boleta, factura ni comprobante electrónico: es un recibo interno de una operación SIMULADA.
 */
public final class ComprobantePago {

    public static final String PLANTILLA_VERSION = "comprobante-pago-simulado-1";
    public static final String LEYENDA = "OPERACIÓN SIMULADA · no se movió dinero real · documento interno de práctica, "
            + "no es boleta, factura ni comprobante electrónico aceptado por SUNAT";

    private ComprobantePago() {
    }

    public record Emisor(String denominacion, String ruc, String domicilio) { }

    public record Medio(String medio, BigDecimal importeAplicado, BigDecimal importeEntregado, BigDecimal vuelto, String referencia) { }

    /** Datos del voucher cuando el pago se registró con voucher (todo declarado por el asesor, nada verificado). */
    public record VoucherDatos(String archivo, String titularOrigen, String destinatario, String fechaHoraOperacion,
                               String numeroOperacion) { }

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
            VoucherDatos voucher) { }

    public static String codigo(long numero) {
        return String.format("CP-%06d", numero);
    }

    public static String aJson(Entrada e) {
        Map<String, Object> raiz = new LinkedHashMap<>();
        raiz.put("tipo", "COMPROBANTE_DE_PAGO_SIMULADO");
        raiz.put("plantilla", PLANTILLA_VERSION);
        raiz.put("simulado", true);
        raiz.put("leyenda", LEYENDA);
        raiz.put("numero", codigo(e.numero()));
        Map<String, Object> emisor = new LinkedHashMap<>();
        emisor.put("denominacion", e.emisor().denominacion());
        emisor.put("ruc", e.emisor().ruc());
        emisor.put("domicilio", e.emisor().domicilio());
        raiz.put("emisor", emisor);
        Map<String, Object> cliente = new LinkedHashMap<>();
        cliente.put("nombre", e.clienteNombre());
        cliente.put("tipoDocumento", e.clienteTipoDocumento());
        cliente.put("numeroDocumento", e.clienteNumeroDocumento());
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
            o.put("referencia", m.referencia());
            o.put("simulado", true);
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
        totales.put("deudaAntes", e.deudaAntes());
        totales.put("saldoPendiente", e.deudaDespues());
        raiz.put("totales", totales);

        if (e.voucher() != null) {
            Map<String, Object> v = new LinkedHashMap<>();
            v.put("archivo", e.voucher().archivo());
            v.put("titularOrigen", e.voucher().titularOrigen());
            v.put("destinatario", e.voucher().destinatario());
            v.put("fechaHoraOperacion", e.voucher().fechaHoraOperacion());
            v.put("numeroOperacion", e.voucher().numeroOperacion());
            v.put("nota", "Datos de demostración revisados y confirmados por el asesor; no fueron verificados con ningún banco.");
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
