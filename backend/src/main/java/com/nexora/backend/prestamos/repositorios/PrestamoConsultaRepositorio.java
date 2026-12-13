package com.nexora.backend.prestamos.repositorios;

import com.nexora.backend.prestamos.dominio.EvaluadorCartera.CuotaGuardada;
import com.nexora.backend.pagos.dominio.CalculadoraMora.Abono;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * Consultas de solo lectura para el listado y el detalle de préstamos. Cada una trae todo en dos sentencias
 * (préstamos con sus joins y cuotas del mismo filtro): no hay consultas por fila.
 */
@Repository
public class PrestamoConsultaRepositorio {

    private static final String NOMBRE_ASESOR = "btrim(regexp_replace(pf.nombres || ' ' || pf.apellidos, '\\s+', ' ', 'g'))";

    private final JdbcTemplate jdbc;

    public PrestamoConsultaRepositorio(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Qué préstamos se consultan. Las condiciones son literales del código; los valores siempre van enlazados. */
    public record Filtro(String condicion, Object[] argumentos) {
        public static Filtro todos() { return new Filtro("true", new Object[0]); }
        public static Filtro deAgencia(UUID agenciaId) { return new Filtro("p.agencia_id = ?", new Object[] { agenciaId }); }
        public static Filtro deCliente(UUID clienteId) { return new Filtro("p.cliente_id = ?", new Object[] { clienteId }); }
        /** Préstamos de varios clientes (grupo crediticio). Solo se genera "?" por cliente: los ids siempre van enlazados. */
        public static Filtro deClientes(List<UUID> clienteIds) {
            String marcas = String.join(",", Collections.nCopies(clienteIds.size(), "?"));
            return new Filtro("p.cliente_id in (" + marcas + ")", clienteIds.toArray());
        }
        public static Filtro deUnPrestamo(UUID prestamoId) { return new Filtro("p.id = ?", new Object[] { prestamoId }); }
    }

    public record CabeceraPrestamo(
            UUID id,
            Long numero,
            UUID clienteId,
            String clienteNombre,
            String clienteTipoDocumento,
            String clienteNumeroDocumento,
            /** Código de cliente (clientes.numero) y celular, tal como están en la BD; el celular puede ser null. */
            Long clienteCodigo,
            String clienteTelefono,
            String agenciaNombre,
            String asesorNombre,
            UUID asesorId,
            BigDecimal capital,
            int plazoMeses,
            BigDecimal tea,
            LocalDate fechaDesembolso,
            String estado,
            String observaciones,
            /** yyyy-MM-dd HH:mm en America/Lima: fecha y hora REALES del registro (no la fecha del préstamo). */
            String registradoEn,
            UUID agenciaId,
            /** clientes.extrajudicial_desde: si existe, el cliente es EXTRAJUDICIAL para siempre. */
            LocalDate clienteExtrajudicialDesde) { }

    /** Integrante del grupo crediticio de un cliente (él mismo incluido). */
    public record IntegranteGrupo(UUID id, String nombre, String tipoDocumento, String numeroDocumento, UUID agenciaId) { }

    public record CuotaDePrestamo(UUID prestamoId, CuotaGuardada cuota) { }

    /** Un abono confirmado (pago_aplicaciones) con la cuota a la que se aplicó. */
    public record AbonoDeCuota(UUID prestamoId, int cuotaNumero, Abono abono) { }

    public record AgenciaFila(UUID id, String nombre) { }

    /** Quiénes suman su deuda con la del cliente: ver GrupoCrediticioSql. Vacío si el cliente no existe. */
    public List<IntegranteGrupo> integrantesDelGrupo(UUID clienteId) {
        return new NamedParameterJdbcTemplate(jdbc).query(GrupoCrediticioSql.INTEGRANTES, Map.of("id", clienteId),
                (rs, i) -> new IntegranteGrupo(uuid(rs, "id"), rs.getString("nombre"), rs.getString("tipo_documento"),
                        rs.getString("numero_documento"), uuid(rs, "agencia_id")));
    }

    public List<CabeceraPrestamo> cabeceras(Filtro filtro) {
        String sql = """
                select p.id, p.numero, p.cliente_id, c.nombre as cliente_nombre, c.tipo_documento, c.numero_documento,
                       c.numero as cliente_codigo, c.telefono as cliente_telefono,
                       a.nombre as agencia, %s as asesor, p.asesor_id, p.capital, p.plazo_meses, p.tea,
                       p.fecha_desembolso, p.estado, p.observaciones,
                       to_char(p.creado_en at time zone 'America/Lima', 'YYYY-MM-DD HH24:MI') as registrado,
                       p.agencia_id, c.extrajudicial_desde as cliente_extrajudicial_desde
                from public.prestamos p
                join public.clientes c on c.id = p.cliente_id
                join public.agencias a on a.id = p.agencia_id
                join public.perfiles pf on pf.id = p.asesor_id
                where %s
                order by p.fecha_desembolso desc, p.numero desc
                """.formatted(NOMBRE_ASESOR, filtro.condicion());
        return jdbc.query(sql, (rs, i) -> new CabeceraPrestamo(
                uuid(rs, "id"), rs.getLong("numero"), uuid(rs, "cliente_id"), rs.getString("cliente_nombre"),
                rs.getString("tipo_documento"), rs.getString("numero_documento"),
                rs.getObject("cliente_codigo", Long.class), rs.getString("cliente_telefono"), rs.getString("agencia"),
                rs.getString("asesor"), uuid(rs, "asesor_id"), rs.getBigDecimal("capital"), rs.getInt("plazo_meses"),
                rs.getBigDecimal("tea"), rs.getObject("fecha_desembolso", LocalDate.class), rs.getString("estado"),
                rs.getString("observaciones"), rs.getString("registrado"), uuid(rs, "agencia_id"),
                rs.getObject("cliente_extrajudicial_desde", LocalDate.class)), filtro.argumentos());
    }

    public List<CuotaDePrestamo> cuotas(Filtro filtro) {
        String sql = """
                select cu.prestamo_id, cu.numero, cu.fecha_vencimiento, cu.capital, cu.interes, cu.importe_cuota,
                       cu.saldo, cu.estado
                from public.cuotas cu
                join public.prestamos p on p.id = cu.prestamo_id
                where %s
                order by cu.prestamo_id, cu.numero
                """.formatted(filtro.condicion());
        return jdbc.query(sql, (rs, i) -> new CuotaDePrestamo(uuid(rs, "prestamo_id"), new CuotaGuardada(
                rs.getInt("numero"), rs.getObject("fecha_vencimiento", LocalDate.class),
                rs.getBigDecimal("capital"), rs.getBigDecimal("interes"), rs.getBigDecimal("importe_cuota"),
                rs.getBigDecimal("saldo"), rs.getString("estado"))), filtro.argumentos());
    }

    /**
     * Abonos confirmados de los préstamos del filtro, en el orden en que se aplicaron (fecha efectiva y número de pago).
     * Es lo único que, junto con el cronograma, define saldos y mora.
     */
    public List<AbonoDeCuota> abonos(Filtro filtro) {
        String sql = """
                select pa.prestamo_id, pa.cuota_numero, pa.fecha_efectiva, pa.a_mora, pa.a_cuota, pm.pausa_mensual
                from public.pago_aplicaciones pa
                join public.pagos pg on pg.id = pa.pago_id
                join public.politicas_mora pm on pm.codigo = pa.politica_mora
                join public.prestamos p on p.id = pa.prestamo_id
                where %s
                order by pa.prestamo_id, pa.cuota_numero, pa.fecha_efectiva, pg.numero
                """.formatted(filtro.condicion());
        return jdbc.query(sql, (rs, i) -> new AbonoDeCuota(uuid(rs, "prestamo_id"), rs.getInt("cuota_numero"),
                new Abono(rs.getObject("fecha_efectiva", LocalDate.class), rs.getBigDecimal("a_mora"),
                        rs.getBigDecimal("a_cuota"), rs.getBoolean("pausa_mensual"))), filtro.argumentos());
    }

    /** Agencias activas, para el filtro de sucursal de la cartera. */
    public List<AgenciaFila> agenciasActivas() {
        return jdbc.query("select id, nombre from public.agencias where activa order by nombre",
                (rs, i) -> new AgenciaFila(uuid(rs, "id"), rs.getString("nombre")));
    }

    private static UUID uuid(ResultSet rs, String columna) throws SQLException {
        return rs.getObject(columna, UUID.class);
    }
}
