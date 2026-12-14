package com.nexora.backend.pagos.voucher;

import com.nexora.backend.pagos.dominio.ComprobantePago;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** Tabla {@code voucher_operaciones}: cada operación de un voucher (Yape, Plin, banco…) que respalda un pago (solo inserción). */
@Repository
public class VoucherOperacionRepositorio {

    private final JdbcTemplate jdbc;

    public VoucherOperacionRepositorio(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * Comprobante (B001-00000012, o CP-000123 en los antiguos) del pago que ya usa esta operación, buscando por cualquiera
     * de sus identidades: id o hash de NotiPagos, datos visibles (monto + código o n.º de operación + fecha y hora) o la
     * misma captura. Los argumentos nulos no se comparan.
     */
    public Optional<String> usoExistente(String notipagosId, String notipagosHash, BigDecimal monto, String codigo,
                                         String numeroOperacion, OffsetDateTime fechaHora, String huella) {
        return jdbc.query("""
                select p.numero, c.serie, c.correlativo
                  from public.voucher_operaciones v
                  join public.pagos p on p.id = v.pago_id
                  left join public.comprobantes_pago c on c.pago_id = p.id
                 where (cast(? as text) is not null and v.notipagos_id = ?)
                    or (cast(? as text) is not null and v.notipagos_hash = ?)
                    or (v.monto = ? and v.codigo_seguridad = ? and v.fecha_hora_operacion = ?)
                    or (v.monto = ? and v.numero_operacion = ? and v.fecha_hora_operacion = ?)
                    or (cast(? as text) is not null and v.archivo_sha256 = ?)
                 limit 1
                """, (rs, i) -> codigoDe(rs),
                notipagosId, notipagosId, notipagosHash, notipagosHash, monto, codigo, fechaHora, monto, numeroOperacion, fechaHora,
                huella, huella)
                .stream().findFirst();
    }

    /** Comprobante del pago que ya usa este mismo archivo (huella SHA-256). Permite rechazarlo antes de leerlo. */
    public Optional<String> usoPorArchivo(String huella) {
        return jdbc.query("""
                select p.numero, c.serie, c.correlativo
                  from public.voucher_operaciones v
                  join public.pagos p on p.id = v.pago_id
                  left join public.comprobantes_pago c on c.pago_id = p.id
                 where v.archivo_sha256 = ?
                 limit 1
                """, (rs, i) -> codigoDe(rs), huella)
                .stream().findFirst();
    }

    private static String codigoDe(ResultSet rs) throws SQLException {
        return ComprobantePago.codigo(rs.getLong("numero"), rs.getString("serie"), rs.getObject("correlativo", Integer.class));
    }

    /** Medios del pago por referencia (ver {@link Sellos.Operacion#referencia()}). */
    public Map<String, UUID> mediosPorReferencia(UUID pagoId) {
        Map<String, UUID> m = new HashMap<>();
        jdbc.query("select id, referencia from public.pago_medios where pago_id = ?",
                rs -> {
                    m.put(rs.getString("referencia"), rs.getObject("id", UUID.class));
                }, pagoId);
        return m;
    }

    public void insertar(UUID pagoId, UUID pagoMedioId, UUID prestamoId, Sellos.Operacion op, OffsetDateTime fechaHora,
                         OffsetDateTime fechaNotificacion, UUID registradoPor) {
        jdbc.update("""
                insert into public.voucher_operaciones
                    (pago_id, pago_medio_id, prestamo_id, notipagos_id, notipagos_hash, monto, codigo_seguridad,
                     fecha_hora_operacion, fecha_notificacion, remitente, importe_aplicado, archivo_sha256, lectura_ia, registrado_por,
                     numero_operacion, medio_origen, verificacion, cuenta_destino, beneficiario)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, pagoId, pagoMedioId, prestamoId, op.notipagosId(), op.notipagosHash(), op.monto(), op.codigoSeguridad(),
                fechaHora, fechaNotificacion, op.remitente(), op.importeAplicado(), op.huella(), op.lecturaJson(),
                registradoPor, op.numeroOperacion(), op.origen(),
                "CONSTANCIA".equals(op.verificacion()) ? "CONSTANCIA" : "NOTIPAGOS", op.cuentaDestino(), op.beneficiario());
    }
}
