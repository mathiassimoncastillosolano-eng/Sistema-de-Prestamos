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
import java.math.BigDecimal;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Cobro combinado SIMULADO. Un cobro ABIERTO por (préstamo, asesor) agrupa componentes digitales (Yape/transferencia) que
 * se confirman uno a uno y quedan guardados: si el segundo falla o se recarga la página, el cobro se recupera con lo ya
 * confirmado. Un componente EN_ESPERA nunca se aplica a la deuda; solo al confirmar el cobro se registra UN pago atómico.
 */
@Service
public class CobroServicio {

    public static final String AVISO = "Simulación: no realiza un cobro real. Ninguna referencia corresponde a una operación bancaria.";
    private static final DateTimeFormatter ISO = DateTimeFormatter.ISO_OFFSET_DATE_TIME;
    private static final ZoneId LIMA = ZoneId.of("America/Lima");
    private static final char[] ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789".toCharArray();

    private final PagoRepositorio repositorio;
    private final PagoServicio pagos;
    private final Clock reloj;
    private final SecureRandom azar = new SecureRandom();

    public CobroServicio(PagoRepositorio repositorio, PagoServicio pagos, Clock reloj) {
        this.repositorio = repositorio;
        this.pagos = pagos;
        this.reloj = reloj;
    }

    /** Abre el cobro del asesor sobre el préstamo o recupera el que dejó abierto. */
    @Transactional
    public CobroRespuesta abrirORecuperar(Perfil asesor, UUID prestamoId) {
        PrestamoBase prestamo = repositorio.bloquearPrestamo(prestamoId)
                .orElseThrow(() -> new PrestamoException(Codigo.PRESTAMO_NO_ENCONTRADO, "El préstamo indicado no existe."));
        PagoServicio.exigirOperar(asesor, prestamo);
        CobroFila cobro = repositorio.cobroAbierto(prestamoId, asesor.getId()).orElseGet(() -> repositorio.crearCobro(prestamoId, asesor.getId()));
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
        if (s == null || s.medio() == null || !(s.medio().equals("YAPE") || s.medio().equals("TRANSFERENCIA"))) {
            throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO, "El medio digital debe ser Yape o transferencia.");
        }
        if (s.importe() == null || s.importe().signum() <= 0 || !Dinero.esMonetario(s.importe())) {
            throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO, "El importe debe ser mayor que cero (2 decimales como máximo).");
        }
        String prefijo = s.medio().equals("YAPE") ? "SIM-YAPE-" : "SIM-TRF-";
        repositorio.crearComponente(cobroId, s.medio(), s.importe().setScale(2), prefijo + codigoAleatorio(8));
        return respuesta(cobro);
    }

    /** Resuelve un componente EN_ESPERA: CONFIRMADO (acción explícita «simular confirmación»), CANCELADO o FALLIDO. */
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
        repositorio.resolverComponente(componenteId, resultado, asesor.getId());
        return respuesta(cobro);
    }

    @Transactional
    public CobroRespuesta cancelar(Perfil asesor, UUID cobroId) {
        CobroFila cobro = abierto(asesor, repositorio.bloquearCobro(cobroId));
        List<ComponenteFila> comps = repositorio.componentes(cobroId);
        if (comps.stream().anyMatch(c -> "CONFIRMADO".equals(c.estado()))) {
            throw new PrestamoException(Codigo.PAGO_COMPONENTE_PENDIENTE,
                    "Hay componentes digitales ya confirmados. Complete el cobro: cancelarlo dejaría esas confirmaciones sin aplicar.");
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
     * Confirma el cobro: los componentes digitales CONFIRMADOS + el efectivo declarado forman el abono. Repetir la misma
     * clave (doble clic) devuelve el pago ya registrado.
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
        if ("CONFIRMADO".equals(cobro.estado())) {
            // Reintento: se devuelve el pago ya registrado (la clave coincide con la del primer intento).
            return pagos.registrar(new PagoServicio.Orden(cobro.prestamoId(), asesor, "COBRO", LocalDate.now(reloj), null,
                    BigDecimal.ONE, List.of(), s.claveIdempotencia(), null, null));
        }
        if (!"ABIERTO".equals(cobro.estado())) {
            throw new PrestamoException(Codigo.COBRO_CERRADO, "El cobro está " + cobro.estado() + ".");
        }
        List<ComponenteFila> comps = repositorio.componentes(cobroId);
        if (comps.stream().anyMatch(c -> "EN_ESPERA".equals(c.estado()))) {
            throw new PrestamoException(Codigo.PAGO_COMPONENTE_PENDIENTE,
                    "Hay operaciones digitales en espera. Confírmalas, cancélalas o márcalas como fallidas antes de registrar el pago.");
        }
        List<PagoServicio.Medio> medios = new ArrayList<>();
        BigDecimal digital = Dinero.CERO;
        for (ComponenteFila c : comps) {
            if ("CONFIRMADO".equals(c.estado())) {
                medios.add(new PagoServicio.Medio(c.medio(), c.importe(), c.importe(), c.referencia(), c.id()));
                digital = digital.add(c.importe());
            }
        }
        BigDecimal efectivo = s.efectivoAplicado() == null ? Dinero.CERO : s.efectivoAplicado();
        if (efectivo.signum() > 0) {
            BigDecimal entregado = s.efectivoEntregado() == null ? efectivo : s.efectivoEntregado();
            medios.add(new PagoServicio.Medio("EFECTIVO", efectivo.setScale(2), entregado.setScale(2), null, null));
        }
        BigDecimal importe = s.importe() != null ? s.importe() : digital.add(efectivo);
        PagoRegistrado r = pagos.registrar(new PagoServicio.Orden(cobro.prestamoId(), asesor, "COBRO", LocalDate.now(reloj),
                s.hastaCuota(), importe, medios, s.claveIdempotencia(), null, s.observaciones()));
        repositorio.cerrarCobro(cobroId, "CONFIRMADO", r.pagoId());
        return r;
    }

    // ------------------------------------------------------------------------------------------------ apoyo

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
        List<ComponenteRespuesta> lista = new ArrayList<>();
        for (ComponenteFila c : comps) {
            if ("CONFIRMADO".equals(c.estado())) {
                confirmado = confirmado.add(c.importe());
            } else if ("EN_ESPERA".equals(c.estado())) {
                espera = espera.add(c.importe());
            }
            String qr = "YAPE".equals(c.medio()) && "EN_ESPERA".equals(c.estado())
                    ? "SIMULACION-NO-COBRA|" + c.referencia() + "|S/ " + c.importe().toPlainString() : null;
            lista.add(new ComponenteRespuesta(c.id(), c.medio(), c.importe(), c.referencia(), c.estado(),
                    c.creadoEn().atZoneSameInstant(LIMA).toOffsetDateTime().withNano(0).format(ISO),
                    c.resueltoEn() == null ? null : c.resueltoEn().atZoneSameInstant(LIMA).toOffsetDateTime().withNano(0).format(ISO), qr));
        }
        return new CobroRespuesta(cobro.id(), cobro.prestamoId(), cobro.estado(), cobro.pagoId(), lista, confirmado, espera, true, AVISO);
    }

    private String codigoAleatorio(int n) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < n; i++) {
            sb.append(ALFABETO[azar.nextInt(ALFABETO.length)]);
        }
        return sb.toString();
    }
}
