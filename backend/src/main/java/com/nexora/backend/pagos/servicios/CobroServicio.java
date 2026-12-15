package com.nexora.backend.pagos.servicios;

import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.dominio.Dinero;
import com.nexora.backend.pagos.dto.PagoDtos.CobroRespuesta;
import com.nexora.backend.pagos.dto.PagoDtos.ComponenteRespuesta;
import com.nexora.backend.pagos.dto.PagoDtos.PagoRegistrado;
import com.nexora.backend.pagos.dto.PagoDtos.SolicitudComponente;
import com.nexora.backend.pagos.dto.PagoDtos.SolicitudConfirmarCobro;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.CobroFila;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.ComponenteFila;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PrestamoBase;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import com.nexora.backend.prestamos.servicios.EstadoClienteServicio;
import java.math.BigDecimal;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Cobro combinado. Un cobro ABIERTO por (préstamo, asesor) agrupa componentes digitales que se confirman uno a uno y quedan
 * guardados: si el segundo falla o se recarga la página, el cobro se recupera con lo ya confirmado. Un componente nunca se
 * aplica a la deuda hasta que se confirma el cobro: entonces se registra UN pago atómico (con su comprobante).
 *
 * <p>Medios digitales: tarjeta en el POS de la agencia, Mercado Pago (QR con tarjeta o Yape, ver MercadoPagoServicio) y
 * transferencia, que sigue SIMULADA. El Yape ya no se verifica aquí: se cobra con el QR de Mercado Pago.
 */
@Service
public class CobroServicio {

    public static final String AVISO_SIMULADO = "Simulación: no realiza un cobro real. Las referencias simuladas no corresponden a operaciones bancarias.";
    public static final String AVISO_REAL = "Operaciones aprobadas por Mercado Pago o por el POS de la agencia.";
    private static final DateTimeFormatter ISO = DateTimeFormatter.ISO_OFFSET_DATE_TIME;
    private static final ZoneId LIMA = ZoneId.of("America/Lima");
    private static final char[] ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789".toCharArray();

    private final PagoRepositorio repositorio;
    private final PagoServicio pagos;
    private final EstadoClienteServicio estados;
    private final Clock reloj;
    private final SecureRandom azar = new SecureRandom();

    public CobroServicio(PagoRepositorio repositorio, PagoServicio pagos, EstadoClienteServicio estados, Clock reloj) {
        this.repositorio = repositorio;
        this.pagos = pagos;
        this.estados = estados;
        this.reloj = reloj;
    }

    /**
     * Abre el cobro del asesor sobre el préstamo o recupera el que dejó abierto. A un cliente extrajudicial nunca se le abre
     * un cobro nuevo: solo se recupera el que ya tiene dinero confirmado, para que ese dinero pueda registrarse.
     */
    @Transactional
    public CobroRespuesta abrirORecuperar(Perfil asesor, UUID prestamoId) {
        PrestamoBase prestamo = repositorio.bloquearPrestamo(prestamoId)
                .orElseThrow(() -> new PrestamoException(Codigo.PRESTAMO_NO_ENCONTRADO, "El préstamo indicado no existe."));
        PagoServicio.exigirOperar(asesor, prestamo);
        Optional<CobroFila> abierto = repositorio.cobroAbierto(prestamoId, asesor.getId());
        if (estados.esExtrajudicial(prestamo.clienteId())) {
            CobroFila conDineroConfirmado = abierto.filter(this::tieneDineroConfirmado)
                    .orElseThrow(EstadoClienteServicio::rechazoExtrajudicial);
            return respuesta(conDineroConfirmado);
        }
        CobroFila cobro = abierto.orElseGet(() -> repositorio.crearCobro(prestamoId, asesor.getId()));
        return respuesta(cobro);
    }

    @Transactional(readOnly = true)
    public CobroRespuesta consultar(Perfil asesor, UUID cobroId) {
        CobroFila cobro = propio(asesor, repositorio.cobro(cobroId));
        return respuesta(cobro);
    }

    @Transactional
    public CobroRespuesta agregarComponente(Perfil asesor, UUID cobroId, SolicitudComponente s) {
        CobroFila cobro = abierto(asesor, repositorio.bloquearCobro(cobroId));
        PrestamoBase prestamo = repositorio.prestamo(cobro.prestamoId()).orElseThrow();
        PagoServicio.exigirOperar(asesor, prestamo);
        estados.exigirNoExtrajudicial(prestamo.clienteId());
        // El Yape se cobra con el QR de Mercado Pago (POST /cobros/{id}/mercadopago), no como componente manual.
        if (s == null || s.medio() == null || !List.of("TRANSFERENCIA", "TARJETA").contains(s.medio())) {
            throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO, "El medio debe ser transferencia o tarjeta. El Yape se cobra con el QR de Mercado Pago.");
        }
        if (s.importe() == null || s.importe().signum() <= 0 || !Dinero.esMonetario(s.importe())) {
            throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO, "El importe debe ser mayor que cero (2 decimales como máximo).");
        }
        if (s.medio().equals("TARJETA")) {
            String numero = s.numeroOperacion() == null ? "" : s.numeroOperacion().trim();
            if (!numero.matches("[0-9]{4,12}")) {
                throw new PrestamoException(Codigo.DATOS_INVALIDOS, "Escribe el número de operación del voucher del POS (de 4 a 12 dígitos).");
            }
            if (repositorio.voucherTarjetaEnUso(numero)) {
                throw new PrestamoException(Codigo.PAGO_REFERENCIA_DUPLICADA, "El voucher " + numero + " ya fue registrado en otro cobro.");
            }
            repositorio.crearComponenteTarjeta(cobroId, s.importe().setScale(2), numero);
            return respuesta(cobro);
        }
        repositorio.crearComponente(cobroId, s.medio(), s.importe().setScale(2), "SIM-TRF-" + codigoAleatorio(8));
        return respuesta(cobro);
    }

    /** Resuelve un componente EN_ESPERA: CONFIRMADO (solo simulado), CANCELADO o FALLIDO. */
    @Transactional
    public CobroRespuesta resolverComponente(Perfil asesor, UUID cobroId, UUID componenteId, String resultado) {
        if (!List.of("CONFIRMADO", "CANCELADO", "FALLIDO").contains(resultado)) {
            throw new PrestamoException(Codigo.DATOS_INVALIDOS, "Resultado no válido: use CONFIRMADO, CANCELADO o FALLIDO.");
        }
        CobroFila cobro = abierto(asesor, repositorio.bloquearCobro(cobroId));
        ComponenteFila comp = repositorio.bloquearComponente(componenteId)
                .filter(c -> c.cobroId().equals(cobroId))
                .orElseThrow(() -> new PrestamoException(Codigo.COMPONENTE_NO_ENCONTRADO, "El componente indicado no existe en este cobro."));
        if (!"EN_ESPERA".equals(comp.estado())) {
            throw new PrestamoException(Codigo.COMPONENTE_CERRADO, "Ese componente ya fue resuelto (" + comp.estado() + ").");
        }
        // La tarjeta la confirma el asesor cuando el POS imprime el voucher como APROBADO.
        boolean confirmable = "SIMULADA".equals(comp.procedencia()) || "POS".equals(comp.procedencia());
        if ("CONFIRMADO".equals(resultado) && !confirmable) {
            throw new PrestamoException(Codigo.VERIFICACION_REAL_REQUERIDA, "Este componente no admite confirmación manual.");
        }
        // Confirmar suma dinero nuevo; cancelar o marcar como fallido no, y se permiten para cerrar el trámite.
        if ("CONFIRMADO".equals(resultado)) {
            PrestamoBase prestamo = repositorio.prestamo(cobro.prestamoId()).orElseThrow();
            estados.exigirNoExtrajudicial(prestamo.clienteId());
        }
        repositorio.resolverComponente(componenteId, resultado, asesor.getId());
        return respuesta(cobro);
    }

    @Transactional
    public CobroRespuesta cancelar(Perfil asesor, UUID cobroId) {
        CobroFila cobro = abierto(asesor, repositorio.bloquearCobro(cobroId));
        List<ComponenteFila> comps = repositorio.componentes(cobroId);
        if (comps.stream().anyMatch(c -> "CONFIRMADO".equals(c.estado()))) {
            throw new PrestamoException(Codigo.PAGO_COMPONENTE_PENDIENTE,
                    "Hay operaciones ya verificadas o confirmadas. Regístralas con «Registrar abono recibido»: cancelar el cobro dejaría ese dinero sin aplicar.");
        }
        for (ComponenteFila c : comps) {
            if ("EN_ESPERA".equals(c.estado())) {
                repositorio.resolverComponente(c.id(), "CANCELADO", asesor.getId());
            }
        }
        repositorio.cerrarCobro(cobroId, "CANCELADO", null);
        return respuesta(repositorio.cobro(cobroId).orElseThrow());
    }

    /**
     * Confirma el cobro: los componentes CONFIRMADOS + el efectivo declarado forman el abono, que puede ser MENOR que la cuota
     * («registrar solo lo recibido»). Los componentes EN_ESPERA no son dinero recibido: con {@code descartarPendientes} se
     * cancelan y el abono se cierra con lo confirmado. Orden de bloqueos: cobro → préstamo.
     * Repetir exactamente la misma solicitud devuelve el pago ya persistido; otra clave u otro contenido es un conflicto.
     */
    @Transactional
    public PagoRegistrado confirmar(Perfil asesor, UUID cobroId, SolicitudConfirmarCobro s) {
        if (s == null) {
            throw new PrestamoException(Codigo.DATOS_INVALIDOS, "Falta el cuerpo de la solicitud.");
        }
        CobroFila cobro = repositorio.bloquearCobro(cobroId)
                .orElseThrow(() -> new PrestamoException(Codigo.COBRO_NO_ENCONTRADO, "El cobro indicado no existe."));
        if (!cobro.creadoPor().equals(asesor.getId())) {
            throw new PrestamoException(Codigo.SIN_PERMISO, "Ese cobro lo abrió otro asesor.");
        }
        BigDecimal efectivo = s.efectivoAplicado() == null ? Dinero.CERO : s.efectivoAplicado();
        if (efectivo.signum() < 0 || !Dinero.esMonetario(efectivo)) {
            throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO, "El efectivo debe ser un importe válido (2 decimales como máximo).");
        }
        if ("CONFIRMADO".equals(cobro.estado())) {
            return pagos.repetirConfirmado(asesor, cobro.prestamoId(), cobro.pagoId(), s.claveIdempotencia(), efectivo);
        }
        if (!"ABIERTO".equals(cobro.estado())) {
            throw new PrestamoException(Codigo.COBRO_CERRADO, "El cobro está " + cobro.estado() + ".");
        }
        List<ComponenteFila> comps = repositorio.componentes(cobroId);
        boolean hayEnEspera = comps.stream().anyMatch(c -> "EN_ESPERA".equals(c.estado()));
        if (hayEnEspera) {
            if (!Boolean.TRUE.equals(s.descartarPendientes())) {
                throw new PrestamoException(Codigo.PAGO_COMPONENTE_PENDIENTE,
                        "Hay operaciones digitales sin verificar. Verifícalas, cancélalas o usa «Registrar abono recibido» para cerrar solo con lo confirmado.");
            }
            repositorio.cancelarEnEspera(cobroId, asesor.getId());
            comps = repositorio.componentes(cobroId);
        }
        PrestamoBase prestamo = repositorio.bloquearPrestamo(cobro.prestamoId())
                .orElseThrow(() -> new PrestamoException(Codigo.PRESTAMO_NO_ENCONTRADO, "El préstamo indicado no existe."));
        PagoServicio.exigirOperar(asesor, prestamo);
        // Cliente extrajudicial: solo se registra el dinero digital ya confirmado; el efectivo sería dinero nuevo.
        if (efectivo.signum() > 0 && estados.esExtrajudicial(prestamo.clienteId())) {
            throw new PrestamoException(Codigo.CLIENTE_EXTRAJUDICIAL,
                    "El cliente está en cobranza extrajudicial: solo puede registrarse el dinero digital ya confirmado, sin efectivo.");
        }

        List<PagoServicio.Medio> medios = new ArrayList<>();
        BigDecimal digital = Dinero.CERO;
        for (ComponenteFila c : comps) {
            if (!"CONFIRMADO".equals(c.estado())) {
                continue;
            }
            medios.add(new PagoServicio.Medio(c.medio(), c.importe(), c.importe(), c.referencia(), c.id(), c.procedencia()));
            digital = digital.add(c.importe());
        }
        BigDecimal efectivoAplicado = efectivo;
        if (efectivoAplicado.signum() > 0) {
            medios.add(medioEfectivo(efectivoAplicado, s.efectivoEntregado(), digital, s.importe()));
        }
        BigDecimal recibido = digital.add(efectivoAplicado);
        if (recibido.signum() <= 0) {
            throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO, "No hay nada recibido que registrar: confirma una operación o declara efectivo.");
        }
        // Excedente: no se aplica de más ni se descarta. El cobro sigue abierto con lo confirmado (resolución pendiente).
        BigDecimal deuda = pagos.deudaTotal(prestamo.id(), LocalDate.now(reloj));
        if (digital.signum() > 0 && recibido.compareTo(deuda) > 0) {
            throw new PrestamoException(Codigo.PAGO_EXCEDENTE_DIGITAL,
                    "Lo recibido (S/ " + recibido.toPlainString() + ") supera la deuda aplicable (S/ " + deuda.toPlainString()
                            + "). El ingreso digital se conserva en el cobro y NO se aplicó: requiere resolución operativa (no se convierte en vuelto).",
                    Map.of("recibido", recibido, "deuda", deuda));
        }
        BigDecimal importe = s.importe() != null ? s.importe() : recibido;
        PagoRegistrado r = pagos.registrar(new PagoServicio.Orden(cobro.prestamoId(), asesor, "COBRO", LocalDate.now(reloj),
                s.hastaCuota(), importe, medios, s.claveIdempotencia(), null, s.observaciones()));
        repositorio.cerrarCobro(cobroId, "CONFIRMADO", r.pagoId());
        return r;
    }

    // ------------------------------------------------------------------------------------------------ apoyo

    /**
     * Efectivo con un decimal: no circulan monedas de 1 ni de 5 céntimos. Lo recibido va en múltiplos de S/ 0.10, y lo
     * aplicado también, salvo cuando el efectivo completa el importe (deuda o cuota con céntimos, o lo que falta tras un pago
     * digital): entonces se cobra redondeado hacia arriba (12.44 → 12.50) y la diferencia queda como redondeo a favor de la
     * empresa. Así nunca se regala un céntimo.
     */
    static PagoServicio.Medio medioEfectivo(BigDecimal aplicado, BigDecimal entregadoSolicitado, BigDecimal digital, BigDecimal importe) {
        BigDecimal cobrado = Dinero.techoDecimo(aplicado);
        if (!Dinero.esDecimo(aplicado)) {
            BigDecimal total = importe != null ? importe : digital.add(aplicado);
            if (digital.add(aplicado).compareTo(total) != 0) {
                throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO,
                        "El efectivo va con un decimal (S/ 0.10 como mínimo). Solo el efectivo que completa el importe puede tener céntimos, y se cobra redondeado hacia arriba (S/ "
                                + cobrado.toPlainString() + ").");
            }
        }
        BigDecimal entregado = entregadoSolicitado == null ? cobrado : entregadoSolicitado;
        if (!Dinero.esMonetario(entregado) || !Dinero.esDecimo(entregado)) {
            throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO,
                    "El dinero recibido en efectivo va con un decimal: no hay monedas de 1 ni de 5 céntimos.");
        }
        if (entregado.compareTo(cobrado) < 0) {
            throw new PrestamoException(Codigo.PAGO_EFECTIVO_INSUFICIENTE,
                    "El dinero recibido (S/ " + entregado.setScale(2).toPlainString() + ") no alcanza: en efectivo se cobran S/ "
                            + cobrado.toPlainString() + ".");
        }
        return new PagoServicio.Medio("EFECTIVO", aplicado.setScale(2), entregado.setScale(2), null, null, "PRESENCIAL",
                cobrado.subtract(aplicado).setScale(2));
    }

    private boolean tieneDineroConfirmado(CobroFila cobro) {
        return repositorio.componentes(cobro.id()).stream().anyMatch(c -> "CONFIRMADO".equals(c.estado()));
    }

    private CobroFila propio(Perfil asesor, java.util.Optional<CobroFila> c) {
        CobroFila cobro = c.orElseThrow(() -> new PrestamoException(Codigo.COBRO_NO_ENCONTRADO, "El cobro indicado no existe."));
        if (asesor == null || !cobro.creadoPor().equals(asesor.getId())) {
            throw new PrestamoException(Codigo.SIN_PERMISO, "Ese cobro lo abrió otro asesor.");
        }
        return cobro;
    }

    private CobroFila abierto(Perfil asesor, java.util.Optional<CobroFila> c) {
        CobroFila cobro = propio(asesor, c);
        if (!"ABIERTO".equals(cobro.estado())) {
            throw new PrestamoException(Codigo.COBRO_CERRADO, "El cobro ya está " + cobro.estado() + ".");
        }
        return cobro;
    }

    private CobroRespuesta respuesta(CobroFila cobro) {
        List<ComponenteFila> comps = repositorio.componentes(cobro.id());
        BigDecimal confirmado = Dinero.CERO;
        BigDecimal espera = Dinero.CERO;
        boolean hayReal = false;
        boolean haySimulado = false;
        List<ComponenteRespuesta> lista = new ArrayList<>();
        for (ComponenteFila c : comps) {
            if ("CONFIRMADO".equals(c.estado())) {
                confirmado = confirmado.add(c.importe());
                hayReal |= List.of("POS", "MERCADOPAGO").contains(c.procedencia());
                haySimulado |= "SIMULADA".equals(c.procedencia());
            } else if ("EN_ESPERA".equals(c.estado())) {
                espera = espera.add(c.importe());
                haySimulado |= "SIMULADA".equals(c.procedencia());
            }
            String qr = "YAPE".equals(c.medio()) && "EN_ESPERA".equals(c.estado()) && "SIMULADA".equals(c.procedencia())
                    ? "SIMULACION-NO-COBRA|" + c.referencia() + "|S/ " + c.importe().toPlainString() : null;
            lista.add(new ComponenteRespuesta(c.id(), c.medio(), c.importe(), c.referencia(), c.estado(),
                    c.creadoEn().atZoneSameInstant(LIMA).toOffsetDateTime().withNano(0).format(ISO),
                    c.resueltoEn() == null ? null : c.resueltoEn().atZoneSameInstant(LIMA).toOffsetDateTime().withNano(0).format(ISO),
                    qr, c.procedencia()));
        }
        // Un cobro solo es «real» si ningún componente digital vigente es simulado.
        String general = hayReal && haySimulado ? "MIXTA" : hayReal ? "REAL" : haySimulado ? "SIMULADA" : "SIN_DIGITAL";
        return new CobroRespuesta(cobro.id(), cobro.prestamoId(), cobro.estado(), cobro.pagoId(), lista, confirmado, espera,
                haySimulado, haySimulado ? AVISO_SIMULADO : (hayReal ? AVISO_REAL : ""), general);
    }

    private String codigoAleatorio(int n) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < n; i++) {
            sb.append(ALFABETO[azar.nextInt(ALFABETO.length)]);
        }
        return sb.toString();
    }
}
