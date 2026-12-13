package com.nexora.backend.pagos.mercadopago;

import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.dominio.Dinero;
import com.nexora.backend.pagos.dto.PagoDtos.CobroRespuesta;
import com.nexora.backend.pagos.mercadopago.MercadoPagoCliente.PagoMp;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.CobroFila;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PrestamoBase;
import com.nexora.backend.pagos.servicios.CobroServicio;
import com.nexora.backend.pagos.servicios.PagoServicio;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import com.nexora.backend.prestamos.servicios.EstadoClienteServicio;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.Optional;
import java.util.UUID;

/**
 * Cobro con Mercado Pago:
 * 1. {@link #crearLink}: el asesor pide un link de pago por el monto exacto; el frontend lo muestra como QR al cliente.
 * 2. El cliente paga con tarjeta o Yape desde su celular.
 * 3. Mercado Pago avisa al webhook ({@link #procesarAviso}) o el asesor pulsa «revisar» ({@link #revisar}). En los dos casos
 *    se le pregunta a Mercado Pago por el pago y solo si dice «approved» se guarda como componente confirmado del cobro.
 * Luego el asesor confirma el cobro como con cualquier otro medio y sale el comprobante.
 */
@Service
public class MercadoPagoServicio {

    private static final Logger LOG = LoggerFactory.getLogger(MercadoPagoServicio.class);

    private final MercadoPagoCliente mercadoPago;
    private final PagoRepositorio repositorio;
    private final PagoServicio pagos;
    private final CobroServicio cobros;
    private final EstadoClienteServicio estados;
    private final Clock reloj;

    public MercadoPagoServicio(MercadoPagoCliente mercadoPago, PagoRepositorio repositorio, PagoServicio pagos,
                               CobroServicio cobros, EstadoClienteServicio estados, Clock reloj) {
        this.mercadoPago = mercadoPago;
        this.repositorio = repositorio;
        this.pagos = pagos;
        this.cobros = cobros;
        this.estados = estados;
        this.reloj = reloj;
    }

    public String crearLink(Perfil asesor, UUID cobroId, BigDecimal monto) {
        CobroFila cobro = cobroAbiertoDe(asesor, cobroId);
        PrestamoBase prestamo = repositorio.prestamo(cobro.prestamoId())
                .orElseThrow(() -> new PrestamoException(Codigo.PRESTAMO_NO_ENCONTRADO, "El préstamo indicado no existe."));
        PagoServicio.exigirOperar(asesor, prestamo);
        // Un cliente extrajudicial no puede pagar con dinero nuevo (misma regla que el efectivo, el Yape y los vouchers).
        estados.exigirNoExtrajudicial(prestamo.clienteId());
        if (monto == null || monto.signum() <= 0 || !Dinero.esMonetario(monto)) {
            throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO, "El monto debe ser mayor que cero (2 decimales como máximo).");
        }
        BigDecimal deuda = pagos.deudaTotal(prestamo.id(), LocalDate.now(reloj));
        if (monto.compareTo(deuda) > 0) {
            throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO, "El monto supera la deuda del préstamo (S/ " + deuda.toPlainString() + ").");
        }
        return mercadoPago.crearLinkDePago(cobroId.toString(), "Pago de préstamo PR-" + prestamo.numero(), monto.setScale(2));
    }

    /** El asesor pregunta si ya llegó el pago (sirve aunque el webhook no haya llegado). */
    @Transactional
    public CobroRespuesta revisar(Perfil asesor, UUID cobroId) {
        cobroAbiertoDe(asesor, cobroId);
        for (PagoMp pago : mercadoPago.pagosDe(cobroId.toString())) {
            registrar(pago);
        }
        return cobros.consultar(asesor, cobroId);
    }

    /**
     * Aviso (webhook) de Mercado Pago. No confiamos en el aviso: con su id consultamos el pago real a la API. Un pago ya
     * aprobado se guarda aunque el cliente haya pasado a extrajudicial: es dinero que ya se recibió (como el Yape confirmado).
     */
    @Transactional
    public void procesarAviso(String pagoMpId) {
        if (pagoMpId == null || !pagoMpId.matches("[0-9]{1,20}")) {
            return;
        }
        registrar(mercadoPago.pago(pagoMpId));
    }

    private void registrar(PagoMp pago) {
        if (!pago.aprobado()) {
            return;
        }
        Optional<UUID> cobroId = uuid(pago.referenciaExterna());
        if (cobroId.isEmpty()) {
            return;
        }
        // Bloquear el cobro evita que el webhook y el botón «revisar» guarden el mismo pago dos veces a la vez.
        CobroFila cobro = repositorio.bloquearCobro(cobroId.get()).orElse(null);
        if (cobro == null || repositorio.pagoMercadoPagoRegistrado(pago.id())) {
            return;
        }
        if (!"ABIERTO".equals(cobro.estado())) {
            LOG.warn("Pago {} de Mercado Pago aprobado para el cobro {} que ya está {}: requiere revisión manual.",
                    pago.id(), cobro.id(), cobro.estado());
            return;
        }
        repositorio.crearComponenteMercadoPago(cobro.id(), pago.monto().setScale(2), pago.id());
    }

    private CobroFila cobroAbiertoDe(Perfil asesor, UUID cobroId) {
        CobroFila cobro = repositorio.cobro(cobroId)
                .orElseThrow(() -> new PrestamoException(Codigo.COBRO_NO_ENCONTRADO, "El cobro indicado no existe."));
        if (asesor == null || !cobro.creadoPor().equals(asesor.getId())) {
            throw new PrestamoException(Codigo.SIN_PERMISO, "Ese cobro lo abrió otro asesor.");
        }
        if (!"ABIERTO".equals(cobro.estado())) {
            throw new PrestamoException(Codigo.COBRO_CERRADO, "El cobro ya está " + cobro.estado() + ".");
        }
        return cobro;
    }

    private static Optional<UUID> uuid(String texto) {
        try {
            return Optional.of(UUID.fromString(texto));
        } catch (IllegalArgumentException | NullPointerException e) {
            return Optional.empty();
        }
    }
}
