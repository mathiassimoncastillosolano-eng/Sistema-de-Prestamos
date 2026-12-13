package com.nexora.backend.prestamos.servicios;

import com.nexora.backend.prestamos.dominio.EstadoCliente;
import com.nexora.backend.prestamos.dominio.EstadoCliente.Situacion;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import com.nexora.backend.prestamos.repositorios.EstadoClienteRepositorio;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Mantiene al día {@code clientes.estado}. El valor siempre sale de {@link EstadoCliente} con las cuotas guardadas y la
 * fecha de Lima; se recalcula y se guarda:
 * <ul>
 *   <li>al registrar un préstamo (dentro de su transacción, con el cliente bloqueado);</li>
 *   <li>al consultar la lista o la ficha de clientes, para que reflejen cambios hechos directamente en la BD;</li>
 *   <li>cada día a las 00:00 de Lima, cuando las cuotas de ayer pasan a vencidas;</li>
 *   <li>al arrancar el servidor, por si estuvo apagado o dormido a medianoche.</li>
 * </ul>
 */
@Service
public class EstadoClienteServicio {

    private static final Logger LOG = LoggerFactory.getLogger(EstadoClienteServicio.class);

    private final PrestamoConsultaServicio consultas;
    private final EstadoClienteRepositorio repositorio;

    public EstadoClienteServicio(PrestamoConsultaServicio consultas, EstadoClienteRepositorio repositorio) {
        this.consultas = consultas;
        this.repositorio = repositorio;
    }

    /** Recalcula y guarda el estado de un cliente. Devuelve el estado vigente. */
    @Transactional
    public String actualizar(UUID clienteId) {
        Situacion situacion = consultas.situacionCliente(clienteId);
        repositorio.guardar(clienteId, situacion);
        return situacion.estado();
    }

    /**
     * Recalcula el estado (nunca confía en el guardado) y dice si el cliente está en cobranza extrajudicial.
     * <p>Se guarda en una transacción propia: si después la operación de pago se rechaza y se deshace, el estado recalculado
     * igual queda guardado, y el listado y la ficha del cliente lo muestran sin esperar al recálculo de medianoche.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public boolean esExtrajudicial(UUID clienteId) {
        return EstadoCliente.EXTRAJUDICIAL.equals(actualizar(clienteId));
    }

    /**
     * Rechaza cualquier operación que ingrese dinero nuevo para un cliente en cobranza extrajudicial. La validan los
     * servicios de cobro, Yape y voucher en el servidor: ocultar botones en la pantalla no basta.
     * <p>Transacción propia que no se deshace con el rechazo: el estado recalculado se guarda aunque se lance el 409.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW, noRollbackFor = PrestamoException.class)
    public void exigirNoExtrajudicial(UUID clienteId) {
        if (esExtrajudicial(clienteId)) {
            throw rechazoExtrajudicial();
        }
    }

    /** Error único del bloqueo extrajudicial (409), para que todos los servicios respondan lo mismo. */
    public static PrestamoException rechazoExtrajudicial() {
        return new PrestamoException(Codigo.CLIENTE_EXTRAJUDICIAL,
                "El cliente está en cobranza extrajudicial: no se admiten nuevos cobros, pagos Yape ni vouchers.");
    }

    /** Recalcula y guarda el estado de todos los clientes (los que no tienen préstamos quedan ACTIVO). */
    @Transactional
    public int actualizarTodos() {
        Map<UUID, Situacion> situaciones = consultas.situacionesDeClientes();
        Situacion sinPrestamos = new Situacion(EstadoCliente.ACTIVO, null);
        int cambios = 0;
        for (UUID clienteId : repositorio.idsDeClientes()) {
            if (repositorio.guardar(clienteId, situaciones.getOrDefault(clienteId, sinPrestamos))) {
                cambios++;
            }
        }
        return cambios;
    }

    @Scheduled(cron = "0 0 0 * * *", zone = "America/Lima")
    @Transactional
    public void actualizarCadaDia() {
        LOG.info("Estado de clientes recalculado: {} cambio(s).", actualizarTodos());
    }

    /**
     * Si el servidor estuvo apagado o dormido a medianoche, el recálculo diario no corrió: se hace al arrancar. Un fallo
     * aquí (por ejemplo, la base aún no responde) no impide arrancar: las pantallas igual calculan el estado al momento.
     */
    @EventListener(ApplicationReadyEvent.class)
    @Transactional
    public void actualizarAlArrancar() {
        try {
            LOG.info("Estado de clientes recalculado al arrancar: {} cambio(s).", actualizarTodos());
        } catch (RuntimeException e) {
            LOG.warn("No se pudo recalcular el estado de los clientes al arrancar; se reintentará a medianoche.", e);
        }
    }
}
