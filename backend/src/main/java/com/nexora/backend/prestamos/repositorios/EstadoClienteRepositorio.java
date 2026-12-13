package com.nexora.backend.prestamos.repositorios;

import com.nexora.backend.prestamos.dominio.EstadoCliente.Situacion;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * Escritura de {@code clientes.estado} y {@code clientes.extrajudicial_desde}. Solo lo usa EstadoClienteServicio; ninguna
 * otra pieza escribe esas columnas.
 */
@Repository
public class EstadoClienteRepositorio {

    private final JdbcTemplate jdbc;

    public EstadoClienteRepositorio(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Ids de todos los clientes, ordenados: las filas se actualizan siempre en el mismo orden (sin interbloqueos). */
    public List<UUID> idsDeClientes() {
        return jdbc.query("select id from public.clientes order by id", (rs, i) -> rs.getObject("id", UUID.class));
    }

    /**
     * Guarda el estado solo si cambió; devuelve true si se escribió la fila. La fecha extrajudicial se pone una sola vez
     * ({@code coalesce}) y nunca se borra; con fecha guardada, el estado queda EXTRAJUDICIAL pase lo que pase (incluso
     * si el cliente ya no tuviera préstamos).
     */
    public boolean guardar(UUID clienteId, Situacion situacion) {
        return jdbc.update("""
                update public.clientes
                set estado = case when extrajudicial_desde is not null then 'EXTRAJUDICIAL' else ? end,
                    extrajudicial_desde = coalesce(extrajudicial_desde, ?)
                where id = ?
                  and (estado is distinct from (case when extrajudicial_desde is not null then 'EXTRAJUDICIAL' else ? end)
                       or (extrajudicial_desde is null and ?::date is not null))
                """, situacion.estado(), situacion.extrajudicialDesde(), clienteId, situacion.estado(),
                situacion.extrajudicialDesde()) > 0;
    }
}
