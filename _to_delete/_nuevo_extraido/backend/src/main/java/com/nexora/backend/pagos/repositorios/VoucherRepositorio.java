package com.nexora.backend.pagos.repositorios;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** public.vouchers: el archivo (ruta + SHA-256), la lectura SIMULADA y lo que el asesor confirmó. */
@Repository
public class VoucherRepositorio {

    private final JdbcTemplate jdbc;

    public VoucherRepositorio(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record VoucherFila(UUID id, UUID prestamoId, UUID subidoPor, OffsetDateTime subidoEn, String archivoNombre,
                              String contentType, long tamanoBytes, String sha256, String ruta, String extraccion,
                              String datosConfirmados, String estado, UUID pagoId) { }

    private static final String COLUMNAS = """
            id, prestamo_id, subido_por, subido_en, archivo_nombre, content_type, tamano_bytes, sha256, ruta_almacenamiento,
            extraccion, datos_confirmados, estado, pago_id""";

    private static VoucherFila fila(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new VoucherFila(rs.getObject("id", UUID.class), rs.getObject("prestamo_id", UUID.class),
                rs.getObject("subido_por", UUID.class), rs.getObject("subido_en", OffsetDateTime.class),
                rs.getString("archivo_nombre"), rs.getString("content_type"), rs.getLong("tamano_bytes"), rs.getString("sha256"),
                rs.getString("ruta_almacenamiento"), rs.getString("extraccion"), rs.getString("datos_confirmados"),
                rs.getString("estado"), rs.getObject("pago_id", UUID.class));
    }

    public VoucherFila insertar(UUID id, UUID prestamoId, UUID subidoPor, String nombre, String contentType, long tamano,
                                String sha256, String ruta, String extraccion) {
        return jdbc.queryForObject("""
                insert into public.vouchers (id, prestamo_id, subido_por, archivo_nombre, content_type, tamano_bytes, sha256,
                                             ruta_almacenamiento, extraccion)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?)
                returning """ + COLUMNAS, (rs, i) -> fila(rs), id, prestamoId, subidoPor, nombre, contentType, tamano, sha256, ruta,
                extraccion);
    }

    public Optional<VoucherFila> porId(UUID id) {
        List<VoucherFila> filas = jdbc.query("select " + COLUMNAS + " from public.vouchers where id = ?", (rs, i) -> fila(rs), id);
        return filas.isEmpty() ? Optional.empty() : Optional.of(filas.get(0));
    }

    public Optional<VoucherFila> bloquear(UUID id) {
        List<VoucherFila> filas = jdbc.query("select " + COLUMNAS + " from public.vouchers where id = ? for update",
                (rs, i) -> fila(rs), id);
        return filas.isEmpty() ? Optional.empty() : Optional.of(filas.get(0));
    }

    public List<VoucherFila> deUnPrestamo(UUID prestamoId) {
        return jdbc.query("select " + COLUMNAS + " from public.vouchers where prestamo_id = ? order by subido_en desc",
                (rs, i) -> fila(rs), prestamoId);
    }

    /** ¿Este mismo archivo ya respaldó un pago confirmado? */
    public boolean archivoYaConfirmado(String sha256) {
        Integer n = jdbc.queryForObject("select count(*) from public.vouchers where sha256 = ? and estado = 'CONFIRMADO'",
                Integer.class, sha256);
        return n != null && n > 0;
    }

    public void confirmar(UUID id, String datosConfirmados, UUID pagoId) {
        jdbc.update("update public.vouchers set estado = 'CONFIRMADO', datos_confirmados = ?, pago_id = ? where id = ? and estado = 'SUBIDO'",
                datosConfirmados, pagoId, id);
    }

    public int descartar(UUID id) {
        return jdbc.update("update public.vouchers set estado = 'DESCARTADO' where id = ? and estado = 'SUBIDO'", id);
    }
}
