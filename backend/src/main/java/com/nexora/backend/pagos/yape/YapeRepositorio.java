package com.nexora.backend.pagos.yape;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * SQL de receptores, evidencias, auditoría y fixtures de Yape. Todo con parámetros enlazados. No importa historiales: solo
 * guarda la evidencia de operaciones que un asesor intenta incorporar a un cobro.
 */
@Repository
public class YapeRepositorio implements ProveedorYapeSimulado.Fixtures {

    private final JdbcTemplate jdbc;

    public YapeRepositorio(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // ------------------------------------------------------------------------------------------------ receptores

    public record ReceptorFila(UUID id, String codigo, String nombre, String titularConfigurado, String negocioExternoId,
                               String credencialRef, String qrTexto, String modoPermitido, boolean activo) { }

    /** Receptor interno asignado a la agencia (agencia → receptor → local externo → referencia de credencial). */
    public Optional<ReceptorFila> receptorDeAgencia(UUID agenciaId) {
        return primero(jdbc.query("""
                select r.id, r.codigo, r.nombre, r.titular_configurado, r.negocio_externo_id, r.credencial_ref, r.qr_texto,
                       r.modo_permitido, r.activo
                from public.agencia_receptores ar join public.yape_receptores r on r.id = ar.receptor_id
                where ar.agencia_id = ?
                """, (rs, i) -> new ReceptorFila(rs.getObject("id", UUID.class), rs.getString("codigo"), rs.getString("nombre"),
                rs.getString("titular_configurado"), rs.getString("negocio_externo_id"), rs.getString("credencial_ref"),
                rs.getString("qr_texto"), rs.getString("modo_permitido"), rs.getBoolean("activo")), agenciaId));
    }

    // ------------------------------------------------------------------------------------------------ evidencias

    public record EvidenciaFila(UUID id, String proveedor, String modo, String negocioExternoId, String pagoExternoId,
                                UUID receptorId, BigDecimal monto, String remitente, OffsetDateTime fechaNotif,
                                OffsetDateTime recibidoAt, String estado, UUID cobroId, UUID prestamoId, UUID componenteId,
                                OffsetDateTime reservadaEn, String receptorNombre) { }

    private static final String COLUMNAS = """
            e.id, e.proveedor, e.modo, e.negocio_externo_id, e.pago_externo_id, e.receptor_id, e.monto, e.remitente_visible,
            e.fecha_notif, e.recibido_at, e.estado, e.cobro_id, e.prestamo_id, e.componente_id, e.reservada_en, r.nombre as receptor_nombre
            """;

    private static EvidenciaFila evidenciaDe(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new EvidenciaFila(rs.getObject("id", UUID.class), rs.getString("proveedor"), rs.getString("modo"),
                rs.getString("negocio_externo_id"), rs.getString("pago_externo_id"), rs.getObject("receptor_id", UUID.class),
                rs.getBigDecimal("monto"), rs.getString("remitente_visible"), rs.getObject("fecha_notif", OffsetDateTime.class),
                rs.getObject("recibido_at", OffsetDateTime.class), rs.getString("estado"), rs.getObject("cobro_id", UUID.class),
                rs.getObject("prestamo_id", UUID.class), rs.getObject("componente_id", UUID.class),
                rs.getObject("reservada_en", OffsetDateTime.class), rs.getString("receptor_nombre"));
    }

    /**
     * Reserva la evidencia. La unicidad de PostgreSQL decide: si otra sesión (otro préstamo, agencia o asesor) ya la tiene,
     * no se inserta nada y se devuelve vacío. {@code ON CONFLICT DO NOTHING} espera a la transacción concurrente.
     */
    public Optional<UUID> reservarEvidencia(String proveedor, String modo, String negocioExternoId, String pagoExternoId,
                                            String hashUnico, UUID receptorId, BigDecimal monto, String remitente, String codigoSeg,
                                            OffsetDateTime fechaNotif, OffsetDateTime recibidoAt, UUID perfilId, UUID agenciaId,
                                            UUID prestamoId, UUID cobroId) {
        return primero(jdbc.query("""
                insert into public.yape_evidencias (proveedor, modo, negocio_externo_id, pago_externo_id, hash_unico, receptor_id,
                       monto, remitente_visible, codigo_seg, fecha_notif, recibido_at, reservada_por, agencia_id, prestamo_id, cobro_id)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                on conflict do nothing
                returning id
                """, (rs, i) -> rs.getObject("id", UUID.class), proveedor, modo, negocioExternoId, pagoExternoId, hashUnico,
                receptorId, monto, remitente, codigoSeg, fechaNotif, recibidoAt, perfilId, agenciaId, prestamoId, cobroId));
    }

    public Optional<EvidenciaFila> evidenciaPorIdentidad(String proveedor, String negocioExternoId, String pagoExternoId) {
        return primero(jdbc.query("select " + COLUMNAS + " from public.yape_evidencias e join public.yape_receptores r on r.id = e.receptor_id "
                + "where e.proveedor = ? and e.negocio_externo_id = ? and e.pago_externo_id = ?",
                (rs, i) -> evidenciaDe(rs), proveedor, negocioExternoId, pagoExternoId));
    }

    /** Evidencia por huella (misma notificación con otro id de pago no puede reutilizarse). */
    public Optional<EvidenciaFila> evidenciaPorHuella(String proveedor, String negocioExternoId, String hashUnico) {
        if (hashUnico == null) {
            return Optional.empty();
        }
        return primero(jdbc.query("select " + COLUMNAS + " from public.yape_evidencias e join public.yape_receptores r on r.id = e.receptor_id "
                + "where e.proveedor = ? and e.negocio_externo_id = ? and e.hash_unico = ?",
                (rs, i) -> evidenciaDe(rs), proveedor, negocioExternoId, hashUnico));
    }

    public Optional<EvidenciaFila> evidencia(UUID id) {
        return primero(jdbc.query("select " + COLUMNAS + " from public.yape_evidencias e join public.yape_receptores r on r.id = e.receptor_id "
                + "where e.id = ?", (rs, i) -> evidenciaDe(rs), id));
    }

    /** Bloquea la evidencia hasta el final de la transacción (orden consistente: se piden por id ascendente). */
    public Optional<EvidenciaFila> bloquearEvidencia(UUID id) {
        return primero(jdbc.query("select " + COLUMNAS + " from public.yape_evidencias e join public.yape_receptores r on r.id = e.receptor_id "
                + "where e.id = ? for update of e", (rs, i) -> evidenciaDe(rs), id));
    }

    /** Crea el componente YAPE ya CONFIRMADO y respaldado por la evidencia, y cierra el vínculo evidencia ↔ componente. */
    public UUID crearComponenteVerificado(UUID cobroId, BigDecimal importe, String referencia, boolean simulado,
                                          UUID evidenciaId, UUID perfilId) {
        UUID id = jdbc.queryForObject("""
                insert into public.cobro_componentes (cobro_id, medio, importe, referencia, estado, simulado, procedencia,
                                                      evidencia_id, resuelto_en, resuelto_por)
                values (?, 'YAPE', ?, ?, 'CONFIRMADO', ?, ?, ?, now(), ?)
                returning id
                """, UUID.class, cobroId, importe, referencia, simulado, simulado ? "SIMULADA" : "NOTIPAGOS", evidenciaId, perfilId);
        jdbc.update("update public.yape_evidencias set componente_id = ? where id = ?", id, evidenciaId);
        return id;
    }

    /** RESERVADA → CONSUMIDA, una sola vez. Devuelve filas afectadas (debe ser 1). */
    public int consumirEvidencia(UUID evidenciaId, UUID pagoId) {
        return jdbc.update("""
                update public.yape_evidencias set estado = 'CONSUMIDA', pago_id = ?, consumida_en = now()
                where id = ? and estado = 'RESERVADA'
                """, pagoId, evidenciaId);
    }

    // ------------------------------------------------------------------------------------------------ auditoría y límites

    public void auditar(UUID perfilId, UUID agenciaId, UUID prestamoId, UUID cobroId, UUID receptorId, String modo,
                        String resultado, UUID evidenciaId) {
        jdbc.update("""
                insert into public.yape_auditoria (perfil_id, agencia_id, prestamo_id, cobro_id, receptor_id, modo, resultado, evidencia_id)
                values (?, ?, ?, ?, ?, ?, ?, ?)
                """, perfilId, agenciaId, prestamoId, cobroId, receptorId, modo, resultado, evidenciaId);
    }

    /** Intentos de un trabajador en los últimos {@code segundos} (límite por persona, coordinado entre instancias). */
    public int intentosDe(UUID perfilId, int segundos) {
        Integer n = jdbc.queryForObject("select count(*) from public.yape_auditoria where perfil_id = ? and ocurrido_en > now() - make_interval(secs => ?)",
                Integer.class, perfilId, segundos);
        return n == null ? 0 : n;
    }

    /** Consultas REALES al proveedor hechas con las credenciales de un receptor (cuota compartida entre todas sus agencias). */
    public int consultasRealesDeReceptor(UUID receptorId, int segundos) {
        Integer n = jdbc.queryForObject("""
                select count(*) from public.yape_auditoria
                where receptor_id = ? and modo = 'REAL' and resultado not in ('LIMITE_LOCAL', 'SIN_CONFIGURACION')
                  and ocurrido_en > now() - make_interval(secs => ?)
                """, Integer.class, receptorId, segundos);
        return n == null ? 0 : n;
    }

    // ------------------------------------------------------------------------------------------------ fixtures (simulador)

    @Override
    public List<ProveedorYapeSimulado.Fixture> buscar(BigDecimal monto, String codigo) {
        return jdbc.query("""
                select receptor_codigo, pago_externo_id, hash_unico, monto, codigo_seg, remitente, minutos_atras, error_simulado, espera_segundos
                from public.yape_simulacion_fixtures where monto = ? and codigo_seg = ? order by pago_externo_id
                """, (rs, i) -> new ProveedorYapeSimulado.Fixture(rs.getString("receptor_codigo"), rs.getString("pago_externo_id"),
                rs.getString("hash_unico"), rs.getBigDecimal("monto"), rs.getString("codigo_seg"), rs.getString("remitente"),
                rs.getInt("minutos_atras"), rs.getString("error_simulado"),
                rs.getObject("espera_segundos") == null ? null : rs.getInt("espera_segundos")), monto, codigo);
    }

    private static <T> Optional<T> primero(List<T> filas) {
        return filas.isEmpty() ? Optional.empty() : Optional.of(filas.get(0));
    }
}
