package com.nexora.backend.pagos.repositorios;

import com.nexora.backend.pagos.dominio.CalculadoraMora.Abono;
import com.nexora.backend.pagos.dominio.ComprobantePago;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * SQL de pagos, abonos, cobros en curso y comprobantes. Todo con parámetros enlazados. Las tablas de pagos son de solo
 * inserción (la base lo impone con triggers); este repositorio nunca actualiza ni borra un pago confirmado.
 */
@Repository
public class PagoRepositorio {

    private final JdbcTemplate jdbc;

    public PagoRepositorio(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // ------------------------------------------------------------------------------------------------ préstamo y cuotas

    public record PrestamoBase(UUID id, long numero, UUID agenciaId, String agenciaNombre, UUID clienteId, String estado,
                               LocalDate fechaPrestamo) { }

    public record ClienteBase(UUID id, String nombre, String tipoDocumento, String numeroDocumento, String representante,
                              String domicilio) { }

    public record CuotaFila(int numero, LocalDate vencimiento, BigDecimal capital, BigDecimal interes, BigDecimal importeCuota,
                            String estadoGuardado) { }

    /** Bloquea la fila del préstamo hasta el final de la transacción: dos cobros del mismo saldo se serializan aquí. */
    public Optional<PrestamoBase> bloquearPrestamo(UUID prestamoId) {
        return primero(jdbc.query("""
                select p.id, p.numero, p.agencia_id, a.nombre as agencia, p.cliente_id, p.estado, p.fecha_desembolso
                from public.prestamos p join public.agencias a on a.id = p.agencia_id
                where p.id = ?
                for update of p
                """, (rs, i) -> new PrestamoBase(rs.getObject("id", UUID.class), rs.getLong("numero"),
                rs.getObject("agencia_id", UUID.class), rs.getString("agencia"), rs.getObject("cliente_id", UUID.class),
                rs.getString("estado"), rs.getObject("fecha_desembolso", LocalDate.class)), prestamoId));
    }

    public Optional<PrestamoBase> prestamo(UUID prestamoId) {
        return primero(jdbc.query("""
                select p.id, p.numero, p.agencia_id, a.nombre as agencia, p.cliente_id, p.estado, p.fecha_desembolso
                from public.prestamos p join public.agencias a on a.id = p.agencia_id
                where p.id = ?
                """, (rs, i) -> new PrestamoBase(rs.getObject("id", UUID.class), rs.getLong("numero"),
                rs.getObject("agencia_id", UUID.class), rs.getString("agencia"), rs.getObject("cliente_id", UUID.class),
                rs.getString("estado"), rs.getObject("fecha_desembolso", LocalDate.class)), prestamoId));
    }

    public Optional<ClienteBase> cliente(UUID clienteId) {
        return primero(jdbc.query("""
                select id, nombre, tipo_documento, numero_documento, representante_nombre, domicilio
                from public.clientes where id = ?
                """, (rs, i) -> new ClienteBase(rs.getObject("id", UUID.class), rs.getString("nombre"),
                rs.getString("tipo_documento"), rs.getString("numero_documento"), rs.getString("representante_nombre"),
                rs.getString("domicilio")), clienteId));
    }

    public List<CuotaFila> cuotas(UUID prestamoId) {
        return jdbc.query("""
                select numero, fecha_vencimiento, capital, interes, importe_cuota, estado
                from public.cuotas where prestamo_id = ? order by numero
                """, (rs, i) -> new CuotaFila(rs.getInt("numero"), rs.getObject("fecha_vencimiento", LocalDate.class),
                rs.getBigDecimal("capital"), rs.getBigDecimal("interes"), rs.getBigDecimal("importe_cuota"),
                rs.getString("estado")), prestamoId);
    }

    /** Abonos confirmados por cuota, en el orden en que se aplicaron. */
    public Map<Integer, List<Abono>> abonos(UUID prestamoId) {
        Map<Integer, List<Abono>> mapa = new HashMap<>();
        jdbc.query("""
                select pa.cuota_numero, pa.fecha_efectiva, pa.a_mora, pa.a_cuota, pm.pausa_mensual
                from public.pago_aplicaciones pa join public.pagos pg on pg.id = pa.pago_id
                join public.politicas_mora pm on pm.codigo = pa.politica_mora
                where pa.prestamo_id = ?
                order by pa.cuota_numero, pa.fecha_efectiva, pg.numero
                """, rs -> {
            mapa.computeIfAbsent(rs.getInt("cuota_numero"), k -> new ArrayList<>()).add(new Abono(
                    rs.getObject("fecha_efectiva", LocalDate.class), rs.getBigDecimal("a_mora"), rs.getBigDecimal("a_cuota"),
                    rs.getBoolean("pausa_mensual")));
        }, prestamoId);
        return mapa;
    }

    /** Fija PAGADA (los triggers de la base validan el orden y cancelan el préstamo cuando todas lo están). */
    public int marcarCuotaPagada(UUID prestamoId, int numero) {
        return jdbc.update("update public.cuotas set estado = 'PAGADA' where prestamo_id = ? and numero = ? and estado <> 'PAGADA'",
                prestamoId, numero);
    }

    public record Identidad(String nombre, String agenciaNombre) { }

    public String nombreDePerfil(UUID perfilId) {
        return jdbc.queryForObject("""
                select btrim(regexp_replace(nombres || ' ' || apellidos, '\\s+', ' ', 'g')) from public.perfiles where id = ?
                """, String.class, perfilId);
    }

    // ------------------------------------------------------------------------------------------------ pagos

    public record PagoCreado(UUID id, long numero, OffsetDateTime registradoEn) { }

    public Optional<UUID> pagoPorClave(UUID prestamoId, String clave) {
        return primero(jdbc.query("select id from public.pagos where prestamo_id = ? and clave_idempotencia = ?",
                (rs, i) -> rs.getObject("id", UUID.class), prestamoId, clave));
    }

    public PagoCreado insertarPago(UUID prestamoId, UUID agenciaId, UUID registradoPor, String origen, LocalDate fechaEfectiva,
                                   BigDecimal aplicado, BigDecimal mora, BigDecimal cuota, BigDecimal efectivoEntregado,
                                   BigDecimal vuelto, String clave, String observaciones, boolean simulado, String politicaMora) {
        return jdbc.queryForObject("""
                insert into public.pagos (prestamo_id, agencia_id, registrado_por, origen, fecha_efectiva, importe_aplicado,
                                          importe_mora, importe_cuota, efectivo_entregado, vuelto, clave_idempotencia, observaciones,
                                          simulado, politica_mora)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                returning id, numero, registrado_en
                """, (rs, i) -> new PagoCreado(rs.getObject("id", UUID.class), rs.getLong("numero"),
                rs.getObject("registrado_en", OffsetDateTime.class)),
                prestamoId, agenciaId, registradoPor, origen, fechaEfectiva, aplicado, mora, cuota, efectivoEntregado, vuelto,
                clave, observaciones, simulado, politicaMora);
    }

    /** {@code redondeo}: efectivo cobrado de más para no dar céntimos sueltos (a favor de la empresa); 0 en los demás medios. */
    public void insertarMedio(UUID pagoId, String medio, BigDecimal aplicado, BigDecimal entregado, BigDecimal vuelto,
                              String referencia, UUID componenteId, String procedencia, BigDecimal redondeo) {
        jdbc.update("""
                insert into public.pago_medios (pago_id, medio, importe_aplicado, importe_entregado, vuelto, referencia, componente_id,
                                                procedencia, redondeo)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, pagoId, medio, aplicado, entregado, vuelto, referencia, componenteId, procedencia, redondeo);
    }

    public void insertarAplicacion(UUID pagoId, UUID prestamoId, int cuota, LocalDate fechaEfectiva, BigDecimal moraAntes,
                                   BigDecimal saldoAntes, BigDecimal aMora, BigDecimal aCuota, BigDecimal moraDespues,
                                   BigDecimal saldoDespues, LocalDate suspendidaHasta, String politicaMora) {
        jdbc.update("""
                insert into public.pago_aplicaciones (pago_id, prestamo_id, cuota_numero, fecha_efectiva, mora_pendiente_antes,
                       saldo_cuota_antes, a_mora, a_cuota, mora_pendiente_despues, saldo_cuota_despues, suspendida_hasta, politica_mora)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, pagoId, prestamoId, cuota, fechaEfectiva, moraAntes, saldoAntes, aMora, aCuota, moraDespues,
                saldoDespues, suspendidaHasta, politicaMora);
    }

    /** ¿Ya existe un pago confirmado con esta referencia digital? (Yape o transferencia). */
    public boolean referenciaUsada(String medio, String referencia) {
        Integer n = jdbc.queryForObject("select count(*) from public.pago_medios where medio = ? and referencia = ?",
                Integer.class, medio, referencia);
        return n != null && n > 0;
    }

    public record PagoResumen(UUID id, long numero, String origen, LocalDate fechaEfectiva, OffsetDateTime registradoEn,
                              BigDecimal importeAplicado, BigDecimal importeMora, BigDecimal importeCuota, BigDecimal vuelto,
                              String registradoPor, String medios, String serie, Integer correlativo) {

        /** Pago con comprobante antiguo (sin serie). */
        public PagoResumen(UUID id, long numero, String origen, LocalDate fechaEfectiva, OffsetDateTime registradoEn,
                           BigDecimal importeAplicado, BigDecimal importeMora, BigDecimal importeCuota, BigDecimal vuelto,
                           String registradoPor, String medios) {
            this(id, numero, origen, fechaEfectiva, registradoEn, importeAplicado, importeMora, importeCuota, vuelto, registradoPor,
                    medios, null, null);
        }

        /** B001-00000012, F001-00000003 o, en los antiguos, CP-000007. */
        public String comprobante() {
            return ComprobantePago.codigo(numero, serie, correlativo);
        }
    }

    /** Pagos de un préstamo, del más reciente al más antiguo (para el detalle y la reimpresión de comprobantes). */
    public List<PagoResumen> pagosDe(UUID prestamoId) {
        return jdbc.query("""
                select pg.id, pg.numero, pg.origen, pg.fecha_efectiva, pg.registrado_en, pg.importe_aplicado, pg.importe_mora,
                       pg.importe_cuota, pg.vuelto,
                       btrim(regexp_replace(pf.nombres || ' ' || pf.apellidos, '\\s+', ' ', 'g')) as trabajador,
                       (select string_agg(m.medio, ',' order by m.medio) from public.pago_medios m where m.pago_id = pg.id) as medios,
                       c.serie, c.correlativo
                from public.pagos pg join public.perfiles pf on pf.id = pg.registrado_por
                left join public.comprobantes_pago c on c.pago_id = pg.id
                where pg.prestamo_id = ?
                order by pg.registrado_en desc, pg.numero desc
                """, (rs, i) -> new PagoResumen(rs.getObject("id", UUID.class), rs.getLong("numero"), rs.getString("origen"),
                rs.getObject("fecha_efectiva", LocalDate.class), rs.getObject("registrado_en", OffsetDateTime.class),
                rs.getBigDecimal("importe_aplicado"), rs.getBigDecimal("importe_mora"), rs.getBigDecimal("importe_cuota"),
                rs.getBigDecimal("vuelto"), rs.getString("trabajador"), rs.getString("medios"), rs.getString("serie"),
                rs.getObject("correlativo", Integer.class)), prestamoId);
    }

    // ------------------------------------------------------------------------------------------------ comprobantes

    public record ComprobanteGuardado(UUID id, long numero, UUID pagoId, UUID prestamoId, String plantillaVersion, String datos,
                                      String huella, OffsetDateTime generadoEn, String serie, Integer correlativo) {

        /** B001-00000012, F001-00000003 o, en los antiguos, CP-000007. */
        public String codigo() {
            return ComprobantePago.codigo(numero, serie, correlativo);
        }
    }

    /**
     * Siguiente correlativo de la serie (B001 o F001). La fila del contador queda bloqueada hasta el final de la transacción
     * del pago: dos pagos simultáneos nunca reciben el mismo número y, si el pago falla, el número no se consume.
     */
    public int siguienteCorrelativo(String serie) {
        return primero(jdbc.query("""
                update public.comprobante_series set ultimo_correlativo = ultimo_correlativo + 1
                where serie = ?
                returning ultimo_correlativo
                """, (rs, i) -> rs.getInt(1), serie))
                .orElseThrow(() -> new IllegalStateException("La serie " + serie + " no existe en comprobante_series."));
    }

    /**
     * Guarda el comprobante. El número interno es el del pago (identity), para que el JSON y la fila coincidan; la boleta
     * o factura guarda además su tipo, serie y correlativo (únicos por serie en la base).
     */
    public void insertarComprobante(UUID pagoId, long numero, String plantilla, String datos, String huella, UUID generadoPor,
                                    String tipo, String serie, int correlativo) {
        jdbc.update("""
                insert into public.comprobantes_pago (numero, pago_id, plantilla_version, datos, huella_sha256, generado_por,
                                                      tipo_comprobante, serie, correlativo)
                overriding system value
                values (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, numero, pagoId, plantilla, datos, huella, generadoPor, tipo, serie, correlativo);
    }

    public Optional<ComprobanteGuardado> comprobantePorPago(UUID pagoId) {
        return primero(jdbc.query("""
                select c.id, c.numero, c.pago_id, pg.prestamo_id, c.plantilla_version, c.datos, c.huella_sha256, c.generado_en,
                       c.serie, c.correlativo
                from public.comprobantes_pago c join public.pagos pg on pg.id = c.pago_id
                where c.pago_id = ?
                """, (rs, i) -> new ComprobanteGuardado(rs.getObject("id", UUID.class), rs.getLong("numero"),
                rs.getObject("pago_id", UUID.class), rs.getObject("prestamo_id", UUID.class), rs.getString("plantilla_version"),
                rs.getString("datos"), rs.getString("huella_sha256"), rs.getObject("generado_en", OffsetDateTime.class),
                rs.getString("serie"), rs.getObject("correlativo", Integer.class)), pagoId));
    }

    // ------------------------------------------------------------------------------------------------ cobros en curso

    public record CobroFila(UUID id, UUID prestamoId, UUID creadoPor, String estado, UUID pagoId) { }

    public record ComponenteFila(UUID id, UUID cobroId, String medio, BigDecimal importe, String referencia, String estado,
                                 OffsetDateTime creadoEn, OffsetDateTime resueltoEn, String procedencia) { }

    private static ComponenteFila componenteDe(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new ComponenteFila(rs.getObject("id", UUID.class), rs.getObject("cobro_id", UUID.class),
                rs.getString("medio"), rs.getBigDecimal("importe"), rs.getString("referencia"), rs.getString("estado"),
                rs.getObject("creado_en", OffsetDateTime.class), rs.getObject("resuelto_en", OffsetDateTime.class),
                rs.getString("procedencia"));
    }

    private static CobroFila cobroDe(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new CobroFila(rs.getObject("id", UUID.class), rs.getObject("prestamo_id", UUID.class),
                rs.getObject("creado_por", UUID.class), rs.getString("estado"), rs.getObject("pago_id", UUID.class));
    }

    public Optional<CobroFila> cobroAbierto(UUID prestamoId, UUID perfilId) {
        return primero(jdbc.query("""
                select id, prestamo_id, creado_por, estado, pago_id from public.cobros
                where prestamo_id = ? and creado_por = ? and estado = 'ABIERTO'
                """, (rs, i) -> cobroDe(rs), prestamoId, perfilId));
    }

    public CobroFila crearCobro(UUID prestamoId, UUID perfilId) {
        return jdbc.queryForObject("""
                insert into public.cobros (prestamo_id, creado_por) values (?, ?)
                returning id, prestamo_id, creado_por, estado, pago_id
                """, (rs, i) -> cobroDe(rs), prestamoId, perfilId);
    }

    public Optional<CobroFila> cobro(UUID cobroId) {
        return primero(jdbc.query("select id, prestamo_id, creado_por, estado, pago_id from public.cobros where id = ?",
                (rs, i) -> cobroDe(rs), cobroId));
    }

    public Optional<CobroFila> bloquearCobro(UUID cobroId) {
        return primero(jdbc.query("select id, prestamo_id, creado_por, estado, pago_id from public.cobros where id = ? for update",
                (rs, i) -> cobroDe(rs), cobroId));
    }

    public void cerrarCobro(UUID cobroId, String estado, UUID pagoId) {
        jdbc.update("update public.cobros set estado = ?, pago_id = ? where id = ? and estado = 'ABIERTO'", estado, pagoId, cobroId);
    }

    public List<ComponenteFila> componentes(UUID cobroId) {
        return jdbc.query("""
                select id, cobro_id, medio, importe, referencia, estado, creado_en, resuelto_en, procedencia
                from public.cobro_componentes where cobro_id = ? order by creado_en, id
                """, (rs, i) -> componenteDe(rs), cobroId);
    }

    public Optional<ComponenteFila> bloquearComponente(UUID componenteId) {
        return primero(jdbc.query("""
                select id, cobro_id, medio, importe, referencia, estado, creado_en, resuelto_en, procedencia
                from public.cobro_componentes where id = ? for update
                """, (rs, i) -> componenteDe(rs), componenteId));
    }

    public ComponenteFila crearComponente(UUID cobroId, String medio, BigDecimal importe, String referencia) {
        return jdbc.queryForObject("""
                insert into public.cobro_componentes (cobro_id, medio, importe, referencia) values (?, ?, ?, ?)
                returning id, cobro_id, medio, importe, referencia, estado, creado_en, resuelto_en, procedencia
                """, (rs, i) -> componenteDe(rs),
                cobroId, medio, importe, referencia);
    }

    /** Pago con tarjeta cobrado en el POS de la agencia: es dinero real, por eso no va marcado como simulado. */
    public ComponenteFila crearComponenteTarjeta(UUID cobroId, BigDecimal importe, String numeroOperacion) {
        return jdbc.queryForObject("""
                insert into public.cobro_componentes (cobro_id, medio, importe, referencia, procedencia, simulado)
                values (?, 'TARJETA', ?, ?, 'POS', false)
                returning id, cobro_id, medio, importe, referencia, estado, creado_en, resuelto_en, procedencia
                """, (rs, i) -> componenteDe(rs),
                cobroId, importe, numeroOperacion);
    }

    /** ¿Ese número de voucher ya está en otro componente vigente (en espera o confirmado)? */
    public boolean voucherTarjetaEnUso(String numeroOperacion) {
        Integer n = jdbc.queryForObject("""
                select count(*) from public.cobro_componentes
                where medio = 'TARJETA' and referencia = ? and estado in ('EN_ESPERA', 'CONFIRMADO')
                """, Integer.class, numeroOperacion);
        return (n != null && n > 0) || referenciaUsada("TARJETA", numeroOperacion);
    }

    /** Pago aprobado por Mercado Pago: entra ya CONFIRMADO, con el id de pago de Mercado Pago como referencia. */
    public void crearComponenteMercadoPago(UUID cobroId, BigDecimal importe, String pagoMpId) {
        jdbc.update("""
                insert into public.cobro_componentes (cobro_id, medio, importe, referencia, estado, resuelto_en, procedencia, simulado)
                values (?, 'MERCADOPAGO', ?, ?, 'CONFIRMADO', now(), 'MERCADOPAGO', false)
                """, cobroId, importe, pagoMpId);
    }

    /** ¿Ese pago de Mercado Pago ya está guardado en algún cobro? */
    public boolean pagoMercadoPagoRegistrado(String pagoMpId) {
        Integer n = jdbc.queryForObject(
                "select count(*) from public.cobro_componentes where medio = 'MERCADOPAGO' and referencia = ?",
                Integer.class, pagoMpId);
        return n != null && n > 0;
    }

    public int resolverComponente(UUID componenteId, String estado, UUID perfilId) {
        return jdbc.update("""
                update public.cobro_componentes set estado = ?, resuelto_en = now(), resuelto_por = ?
                where id = ? and estado = 'EN_ESPERA'
                """, estado, perfilId, componenteId);
    }

    // ------------------------------------------------------------------------------------------------ política y repetición

    public record Politica(String codigo, boolean pausaMensual) { }

    /** Política de mora que rige las operaciones NUEVAS registradas en la fecha dada (vigencia explícita en la base). */
    public Politica politicaVigente(LocalDate hoy) {
        return jdbc.queryForObject("""
                select codigo, pausa_mensual from public.politicas_mora where vigente_desde <= ?
                order by vigente_desde desc limit 1
                """, (rs, i) -> new Politica(rs.getString("codigo"), rs.getBoolean("pausa_mensual")), hoy);
    }

    /** Huella del contenido de un pago ya registrado: importe y medios (medio:importe:referencia), en orden estable. */
    public String huellaPago(UUID pagoId) {
        return jdbc.queryForObject("""
                select to_char(pg.importe_aplicado, 'FM999999990.00') || '|' || coalesce((
                    select string_agg(m.medio || ':' || to_char(m.importe_aplicado, 'FM999999990.00') || ':' || coalesce(m.referencia, ''),
                                      ',' order by m.medio collate "C", coalesce(m.referencia, '') collate "C")
                    from public.pago_medios m where m.pago_id = pg.id), '')
                from public.pagos pg where pg.id = ?
                """, String.class, pagoId);
    }

    public BigDecimal efectivoAplicadoDe(UUID pagoId) {
        return jdbc.queryForObject("select coalesce(sum(importe_aplicado), 0) from public.pago_medios where pago_id = ? and medio = 'EFECTIVO'",
                BigDecimal.class, pagoId);
    }

    public Optional<UUID> pagoDeCobro(UUID cobroId) {
        return primero(jdbc.query("select pago_id from public.cobros where id = ? and pago_id is not null",
                (rs, i) -> rs.getObject("pago_id", UUID.class), cobroId));
    }

    /** Marca como CANCELADO un componente EN_ESPERA (no representa dinero recibido). */
    public int cancelarEnEspera(UUID cobroId, UUID perfilId) {
        return jdbc.update("""
                update public.cobro_componentes set estado = 'CANCELADO', resuelto_en = now(), resuelto_por = ?
                where cobro_id = ? and estado = 'EN_ESPERA'
                """, perfilId, cobroId);
    }

    // ------------------------------------------------------------------------------------------------ utilidades

    private static <T> Optional<T> primero(List<T> filas) {
        return filas.isEmpty() ? Optional.empty() : Optional.of(filas.get(0));
    }
}
