package com.nexora.backend.pagos.voucher;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.dominio.ComprobantePago;
import com.nexora.backend.pagos.dominio.Dinero;
import com.nexora.backend.pagos.dto.PagoDtos.AplicacionVista;
import com.nexora.backend.pagos.dto.PagoDtos.PagoRegistrado;
import com.nexora.backend.pagos.dto.PagoDtos.VistaPrevia;
import com.nexora.backend.pagos.lectura.LecturaVoucher;
import com.nexora.backend.pagos.notipagos.NotipagosConfiguracion;
import com.nexora.backend.pagos.notipagos.NotipagosTipos.Candidato;
import com.nexora.backend.pagos.notipagos.NotipagosTipos.ConsultaNotipagos;
import com.nexora.backend.pagos.notipagos.NotipagosTipos.Falla;
import com.nexora.backend.pagos.notipagos.NotipagosTipos.Resultado;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PrestamoBase;
import com.nexora.backend.pagos.servicios.PagoServicio;
import com.nexora.backend.pagos.voucher.VoucherDtos.EstadoOperacion;
import com.nexora.backend.pagos.voucher.VoucherDtos.OperacionVerificada;
import com.nexora.backend.pagos.voucher.VoucherDtos.ResumenVoucher;
import com.nexora.backend.pagos.voucher.VoucherDtos.SolicitudAsociacion;
import com.nexora.backend.pagos.voucher.VoucherDtos.SolicitudVerificacion;
import com.nexora.backend.pagos.voucher.VoucherDtos.VerificacionRespuesta;
import com.nexora.backend.pagos.voucher.VoucherDtos.VoucherAsociado;
import com.nexora.backend.prestamos.dominio.EstadoCliente;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import com.nexora.backend.prestamos.servicios.EstadoClienteServicio;
import com.nexora.backend.prestamos.servicios.PrestamoConsultaServicio;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Pago con voucher: el asesor sube capturas de pago (Yape, Plin, apps de bancos), la IA las lee ({@link LecturaVoucherServicio}) y aquí:
 *
 * <ol>
 *   <li>{@link #verificar}: cada captura se busca en NotiPagos por monto (y, si es un Yape, por su código de seguridad), y se
 *       exige que la hora de la notificación esté a ±{@value #TOLERANCIA_MINUTOS} minutos de la hora de la captura. Sin código
 *       (Plin, apps de bancos, transferencias) el nombre de quien pagó debe coincidir con el que informa NotiPagos cuando
 *       ambos se conocen, y si quedan varias operaciones posibles no se elige ninguna. Luego se comprueba que la operación no
 *       respalde ya otro pago. NO escribe nada: devuelve el cálculo y, si todo cuadra, un sello.</li>
 *   <li>{@link #asociar}: solo con ese sello (los datos no se pueden cambiar) registra UN pago en el libro y una fila por
 *       operación en {@code voucher_operaciones}, que impide usar la misma operación dos veces.</li>
 * </ol>
 *
 * <p>Varias operaciones forman un solo pago con la fecha efectiva de la más reciente. Si suman más que la deuda, se aplica hasta
 * saldarla (en orden cronológico) y el resto se informa como excedente a devolver.
 */
@Service
public class PagoVoucherServicio {

    static final int TOLERANCIA_MINUTOS = 2;
    static final int MAX_CAPTURAS = 10;
    /** NotiPagos solo busca hasta 24 horas atrás. */
    static final int MINUTOS_MAXIMOS = 1440;
    static final Duration VIGENCIA_ASOCIACION = Duration.ofMinutes(15);
    private static final ZoneId LIMA = ZoneId.of("America/Lima");

    private final PagoRepositorio pagosRepo;
    private final PrestamoConsultaServicio consultas;
    private final EstadoClienteServicio estados;
    private final PagoServicio pagos;
    private final ConsultaNotipagos notipagos;
    private final NotipagosConfiguracion configuracion;
    private final VoucherOperacionRepositorio operaciones;
    private final FirmaVoucher firma;
    private final Clock reloj;
    private final ObjectMapper json = new ObjectMapper();

    public PagoVoucherServicio(PagoRepositorio pagosRepo, PrestamoConsultaServicio consultas, EstadoClienteServicio estados,
                               PagoServicio pagos, ConsultaNotipagos notipagos, NotipagosConfiguracion configuracion,
                               VoucherOperacionRepositorio operaciones, FirmaVoucher firma, Clock reloj) {
        this.pagosRepo = pagosRepo;
        this.consultas = consultas;
        this.estados = estados;
        this.pagos = pagos;
        this.notipagos = notipagos;
        this.configuracion = configuracion;
        this.operaciones = operaciones;
        this.firma = firma;
        this.reloj = reloj;
    }

    // ------------------------------------------------------------------------------------------------ verificación

    /** Una captura en curso de verificación. */
    private static final class Captura {
        final int indice;
        final Sellos.Lectura sello;
        final LecturaVoucher lectura;
        BigDecimal monto;
        String codigo;
        String numeroOperacion;
        String medio;
        LocalDateTime fechaHora;
        EstadoOperacion estado;
        String mensaje;
        Candidato candidato;
        BigDecimal aplicado;

        Captura(int indice, Sellos.Lectura sello) {
            this.indice = indice;
            this.sello = sello;
            this.lectura = sello.lectura();
        }

        boolean pendiente() {
            return estado == null;
        }

        void marcar(EstadoOperacion e, String m) {
            estado = e;
            mensaje = m;
        }
    }

    /**
     * No escribe en la base: puede repetirse cuantas veces se quiera. Sin transacción a propósito: no se retiene una conexión
     * mientras responde NotiPagos.
     */
    public VerificacionRespuesta verificar(Perfil asesor, UUID prestamoId, SolicitudVerificacion solicitud) {
        PrestamoBase prestamo = prestamoOperable(asesor, prestamoId);
        if (EstadoCliente.EXTRAJUDICIAL.equals(consultas.estadoCliente(prestamo.clienteId()))) {
            throw EstadoClienteServicio.rechazoExtrajudicial();
        }
        List<String> sellos = solicitud == null || solicitud.sellos() == null ? List.of() : solicitud.sellos();
        if (sellos.isEmpty()) {
            throw new PrestamoException(Codigo.DATOS_INVALIDOS, "Sube al menos una captura de pago.");
        }
        if (sellos.size() > MAX_CAPTURAS) {
            throw new PrestamoException(Codigo.DATOS_INVALIDOS, "Verifica como máximo " + MAX_CAPTURAS + " capturas a la vez.");
        }
        if (!configuracion.configurada()) {
            throw new PrestamoException(Codigo.NOTIPAGOS_NO_CONFIGURADO,
                    "La verificación con NotiPagos no está configurada en el servidor. Avisa al administrador.");
        }

        List<Captura> capturas = new ArrayList<>();
        for (int i = 0; i < sellos.size(); i++) {
            Sellos.Lectura l = firma.abrir(sellos.get(i), Sellos.Lectura.class, Sellos.LECTURA);
            exigirMismoTramite(l.prestamoId(), l.asesorId(), prestamoId, asesor);
            capturas.add(new Captura(i, l));
        }

        Set<String> huellas = new HashSet<>();
        Set<String> datos = new HashSet<>();
        for (Captura c : capturas) {
            List<String> faltan = RevisionLectura.faltantes(c.lectura);
            c.monto = RevisionLectura.monto(c.lectura);
            c.codigo = RevisionLectura.esYape(c.lectura) ? RevisionLectura.codigo(c.lectura) : null;
            c.numeroOperacion = RevisionLectura.numeroOperacion(c.lectura);
            c.medio = RevisionLectura.medio(c.lectura);
            c.fechaHora = RevisionLectura.fechaHora(c.lectura);
            String identidad = c.codigo != null ? "codigo:" + c.codigo : "operacion:" + c.numeroOperacion;
            if (!faltan.isEmpty()) {
                c.marcar(EstadoOperacion.DATOS_INCOMPLETOS, String.join(" ", faltan) + " Sube una captura más nítida.");
            } else if (!huellas.add(c.sello.huella()) || !datos.add(c.monto + "|" + identidad + "|" + c.fechaHora)) {
                c.marcar(EstadoOperacion.REPETIDA, "Esta operación ya está en la lista: quita la captura repetida.");
            }
        }

        LocalDateTime ahora = LocalDateTime.now(reloj.withZone(LIMA)).truncatedTo(ChronoUnit.MINUTES);
        for (Captura c : capturas) {
            if (c.pendiente()) {
                usoPrevio(c, null).ifPresent(cp -> c.marcar(EstadoOperacion.YA_UTILIZADA, yaUtilizada(cp)));
            }
            if (c.pendiente()) {
                buscarEnNotipagos(c, ahora);
            }
            if (c.pendiente()) {
                usoPrevio(c, c.candidato).ifPresent(cp -> c.marcar(EstadoOperacion.YA_UTILIZADA, yaUtilizada(cp)));
            }
        }
        // Dos capturas distintas que NotiPagos identifica como la misma operación.
        Set<String> ids = new HashSet<>();
        for (Captura c : capturas) {
            if (c.pendiente() && !ids.add(c.candidato.id())) {
                c.marcar(EstadoOperacion.REPETIDA, "Esta operación ya está en la lista: quita la captura repetida.");
            }
        }

        List<Captura> verificadas = capturas.stream().filter(Captura::pendiente)
                .sorted(Comparator.comparing((Captura c) -> c.fechaHora).thenComparingInt(c -> c.indice)).toList();
        ResumenVoucher resumen = null;
        Sellos.Asociacion asociacion = null;
        if (!verificadas.isEmpty()) {
            LocalDate efectiva = verificadas.get(verificadas.size() - 1).fechaHora.toLocalDate();
            BigDecimal deudaAntes = pagos.deudaTotal(prestamoId, efectiva);
            if (deudaAntes.signum() == 0) {
                throw new PrestamoException(Codigo.PAGO_SIN_DEUDA, "El préstamo no tiene deuda pendiente a la fecha del pago.");
            }
            BigDecimal restante = deudaAntes;
            BigDecimal total = Dinero.CERO;
            for (Captura c : verificadas) {
                total = total.add(c.monto);
                c.aplicado = Dinero.min(c.monto, restante);
                restante = restante.subtract(c.aplicado);
                if (c.aplicado.signum() == 0) {
                    c.marcar(EstadoOperacion.SOBRANTE,
                            "La deuda ya queda saldada con los pagos anteriores: quita esta captura y devuelve ese importe al cliente.");
                    c.aplicado = null;
                } else {
                    c.marcar(EstadoOperacion.VERIFICADA, "Operación confirmada en NotiPagos.");
                }
            }
            List<Captura> aplicadas = verificadas.stream().filter(c -> c.estado == EstadoOperacion.VERIFICADA).toList();
            BigDecimal importe = aplicadas.stream().map(c -> c.aplicado).reduce(Dinero.CERO, BigDecimal::add);
            VistaPrevia v = pagos.simular(prestamoId, importe, efectiva);
            BigDecimal totalAplicadas = aplicadas.stream().map(c -> c.monto).reduce(Dinero.CERO, BigDecimal::add);
            resumen = new ResumenVoucher(efectiva, totalAplicadas, deudaAntes, importe, totalAplicadas.subtract(importe),
                    v.deudaDespues(), v.totalMora(), v.totalCuota(), cuotasCubiertas(v.aplicaciones()),
                    (int) v.aplicaciones().stream().filter(PagoVoucherServicio::saldada).count(), v.aplicaciones());
            if (aplicadas.size() == capturas.size()) {
                asociacion = new Sellos.Asociacion(Sellos.ASOCIACION, reloj.millis() + VIGENCIA_ASOCIACION.toMillis(), prestamoId,
                        asesor.getId(), efectiva.toString(), deudaAntes, aplicadas.stream().map(this::operacion).toList());
            }
        }

        List<OperacionVerificada> salida = capturas.stream().map(PagoVoucherServicio::vista).toList();
        return new VerificacionRespuesta(asociacion != null, salida, resumen, asociacion == null ? null : firma.sellar(asociacion));
    }

    private void buscarEnNotipagos(Captura c, LocalDateTime ahora) {
        long minutosAtras = Duration.between(c.fechaHora, ahora).toMinutes();
        // Más de 24 horas o en el futuro: no se puede verificar. No se detalla el motivo.
        if (minutosAtras > MINUTOS_MAXIMOS || minutosAtras < -TOLERANCIA_MINUTOS) {
            c.marcar(EstadoOperacion.NO_ENCONTRADA, noEncontrada());
            return;
        }
        int ventana = (int) Math.min(MINUTOS_MAXIMOS, Math.max(1, minutosAtras + TOLERANCIA_MINUTOS + 1));
        Resultado r = notipagos.buscar(c.monto, c.codigo, ventana);
        if (!r.ok()) {
            c.marcar(EstadoOperacion.SIN_RESPUESTA, sinRespuesta(r));
            return;
        }
        List<Candidato> cercanos = r.candidatos().stream()
                .filter(x -> x.monto() != null && x.monto().compareTo(c.monto) == 0)
                .filter(x -> c.codigo == null || c.codigo.equals(x.codigoSeg()))
                .filter(x -> distanciaMinutos(x, c.fechaHora) <= TOLERANCIA_MINUTOS)
                .sorted(Comparator.comparingLong(x -> distanciaMinutos(x, c.fechaHora)))
                .toList();
        if (cercanos.isEmpty()) {
            c.marcar(EstadoOperacion.NO_ENCONTRADA, noEncontrada());
            return;
        }
        if (c.codigo != null) {
            // El código de seguridad identifica el Yape.
            c.candidato = cercanos.get(0);
            return;
        }
        elegirSinCodigo(c, cercanos);
    }

    /**
     * Sin código de seguridad el monto y la hora pueden coincidir con otro pago. Por eso: si se conocen el nombre de quien pagó
     * (en la captura) y el remitente (en NotiPagos), deben coincidir; se descartan las operaciones que ya respaldan otro pago; y
     * si aun así queda más de una, no se elige ninguna.
     */
    private void elegirSinCodigo(Captura c, List<Candidato> cercanos) {
        String pagador = c.lectura.emisorNombre();
        List<Candidato> compatibles = cercanos.stream()
                .filter(x -> !NombresCompatibles.ambosConocidos(pagador, x.remitente()) || NombresCompatibles.coinciden(pagador, x.remitente()))
                .toList();
        if (compatibles.isEmpty()) {
            c.marcar(EstadoOperacion.NO_ENCONTRADA, noEncontrada());
            return;
        }
        List<Candidato> libres = compatibles.stream()
                .filter(x -> operaciones.usoExistente(x.id(), x.hashUnico(), null, null, null, null, null).isEmpty())
                .toList();
        if (libres.isEmpty()) {
            // Todas ya respaldan otro pago: la comprobación siguiente lo informa con su comprobante.
            c.candidato = compatibles.get(0);
            return;
        }
        if (libres.size() > 1) {
            List<Candidato> porNombre = libres.stream().filter(x -> NombresCompatibles.coinciden(pagador, x.remitente())).toList();
            if (porNombre.size() != 1) {
                c.marcar(EstadoOperacion.AMBIGUA, "NotiPagos tiene varios pagos de S/ " + c.monto.toPlainString()
                        + " a esa hora y la captura no permite saber cuál es. Sube una captura donde se lea el nombre completo de quien pagó.");
                return;
            }
            libres = porNombre;
        }
        c.candidato = libres.get(0);
    }

    /** Minutos entre la notificación (Lima, al minuto) y la hora de la captura; MAX si NotiPagos no informa la hora. */
    static long distanciaMinutos(Candidato x, LocalDateTime fechaHora) {
        OffsetDateTime f = x.fechaNotif() != null ? x.fechaNotif() : x.recibidoAt();
        if (f == null) {
            return Long.MAX_VALUE;
        }
        LocalDateTime lima = f.atZoneSameInstant(LIMA).toLocalDateTime().truncatedTo(ChronoUnit.MINUTES);
        return Math.abs(Duration.between(lima, fechaHora).toMinutes());
    }

    private Optional<String> usoPrevio(Captura c, Candidato x) {
        return operaciones.usoExistente(x == null ? null : x.id(), x == null ? null : x.hashUnico(), c.monto, c.codigo,
                c.numeroOperacion, c.fechaHora.atZone(LIMA).toOffsetDateTime(), c.sello.huella());
    }

    private static String yaUtilizada(String comprobante) {
        return "Esta operación ya respalda el pago " + comprobante + ": no se puede usar otra vez.";
    }

    private static String noEncontrada() {
        return "NotiPagos no registra esta operación. Revisa que la captura sea de un pago a la cuenta de la empresa y esté completa.";
    }

    private static String sinRespuesta(Resultado r) {
        if (r.falla() == Falla.LIMITE) {
            return "NotiPagos pidió esperar" + (r.esperaSegundos() != null ? " " + r.esperaSegundos() + " segundos" : "")
                    + " antes de consultar otra vez.";
        }
        if (r.falla() == Falla.CREDENCIAL_INVALIDA || r.falla() == Falla.PLAN_SIN_PERMISO || r.falla() == Falla.LOCAL_NO_AUTORIZADO
                || r.falla() == Falla.SIN_CONFIGURACION) {
            return "NotiPagos rechazó la consulta del servidor. Avisa al administrador.";
        }
        return "No se pudo consultar NotiPagos en este momento. Inténtalo de nuevo.";
    }

    private Sellos.Operacion operacion(Captura c) {
        String lecturaJson;
        try {
            lecturaJson = json.writeValueAsString(c.lectura);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
        OffsetDateTime notif = c.candidato.fechaNotif() != null ? c.candidato.fechaNotif() : c.candidato.recibidoAt();
        return new Sellos.Operacion(c.candidato.id(), c.candidato.hashUnico(), c.monto, c.codigo, c.fechaHora.toString(),
                notif == null ? null : notif.toString(), c.candidato.remitente(),
                c.aplicado, c.sello.huella(), c.numeroOperacion, lecturaJson, medioPago(c), c.medio);
    }

    /** Medio en el libro: YAPE si el dinero llegó al Yape de la empresa (aunque el cliente pagara desde Plin o su banco). */
    private static String medioPago(Captura c) {
        String tipo = c.candidato.tipo() == null ? "" : c.candidato.tipo().trim().toLowerCase(java.util.Locale.ROOT);
        return tipo.contains("yape") || (tipo.isEmpty() && c.codigo != null) ? "YAPE" : "TRANSFERENCIA";
    }

    private static OperacionVerificada vista(Captura c) {
        boolean verificada = c.estado == EstadoOperacion.VERIFICADA || c.estado == EstadoOperacion.SOBRANTE;
        return new OperacionVerificada(c.indice, c.estado, c.mensaje, c.medio, c.monto, c.codigo, c.numeroOperacion,
                c.fechaHora == null ? null : c.fechaHora.toString(), verificada ? c.candidato.remitente() : null, c.aplicado);
    }

    /** Cuotas que cubre el abono: suma de lo aplicado a cada cuota sobre lo que debía (1.50 = una completa y media). */
    static BigDecimal cuotasCubiertas(List<AplicacionVista> aplicaciones) {
        BigDecimal total = BigDecimal.ZERO;
        for (AplicacionVista a : aplicaciones) {
            BigDecimal debia = a.moraPendienteAntes().add(a.saldoCuotaAntes());
            if (debia.signum() > 0) {
                total = total.add(a.aMora().add(a.aCuota()).divide(debia, 6, RoundingMode.DOWN));
            }
        }
        return total.setScale(2, RoundingMode.DOWN);
    }

    private static boolean saldada(AplicacionVista a) {
        return a.saldoCuotaDespues().signum() == 0 && a.moraPendienteDespues().signum() == 0;
    }

    // ------------------------------------------------------------------------------------------------ asociación

    /**
     * Registra el pago verificado. Idempotente por {@code claveIdempotencia}: repetirla devuelve el mismo pago. Si otra persona
     * usó una de estas operaciones entretanto, el índice único de {@code voucher_operaciones} lo impide y nada se registra.
     */
    @Transactional
    public VoucherAsociado asociar(Perfil asesor, UUID prestamoId, SolicitudAsociacion solicitud) {
        if (solicitud == null) {
            throw new PrestamoException(Codigo.DATOS_INVALIDOS, "Falta el cuerpo de la solicitud.");
        }
        PrestamoBase prestamo = prestamoOperable(asesor, prestamoId);
        Sellos.Asociacion a = firma.abrir(solicitud.sello(), Sellos.Asociacion.class, Sellos.ASOCIACION);
        exigirMismoTramite(a.prestamoId(), a.asesorId(), prestamoId, asesor);
        LocalDate efectiva = LocalDate.parse(a.fechaEfectiva());

        BigDecimal importe = a.operaciones().stream().map(Sellos.Operacion::importeAplicado).reduce(Dinero.CERO, BigDecimal::add);
        BigDecimal totalAbonado = a.operaciones().stream().map(Sellos.Operacion::monto).reduce(Dinero.CERO, BigDecimal::add);
        List<PagoServicio.Medio> medios = a.operaciones().stream()
                .map(op -> new PagoServicio.Medio(op.medioPago(), op.importeAplicado(), op.importeAplicado(), op.notipagosId(), null,
                        "NOTIPAGOS"))
                .toList();
        String clave = solicitud.claveIdempotencia() == null ? null : solicitud.claveIdempotencia().trim();
        boolean reintento = clave != null && !clave.isEmpty() && pagosRepo.pagoPorClave(prestamoId, clave).isPresent();

        if (!reintento) {
            estados.exigirNoExtrajudicial(prestamo.clienteId());
            for (Sellos.Operacion op : a.operaciones()) {
                Optional<String> uso = operaciones.usoExistente(op.notipagosId(), op.notipagosHash(), op.monto(), op.codigoSeguridad(),
                        op.numeroOperacion(), enLima(op.fechaHora()), op.huella());
                if (uso.isPresent()) {
                    throw duplicado(op, uso.get());
                }
            }
            if (pagos.deudaTotal(prestamoId, efectiva).compareTo(a.deudaAntes()) != 0) {
                throw new PrestamoException(Codigo.VOUCHER_VERIFICACION_VENCIDA,
                        "La deuda del préstamo cambió desde la verificación (se registró otro pago). Verifica otra vez.");
            }
        }

        List<ComprobantePago.OperacionVoucher> enComprobante = a.operaciones().stream()
                .map(op -> new ComprobantePago.OperacionVoucher(op.fechaHora(), op.monto(), op.importeAplicado(),
                        op.numeroOperacion(), op.remitente(), op.origen()))
                .toList();
        PagoRegistrado r;
        try {
            r = pagos.registrar(new PagoServicio.Orden(prestamoId, asesor, "VOUCHER", efectiva, null, importe,
                    medios, clave, new ComprobantePago.VoucherDatos(enComprobante), "Pago con voucher verificado en NotiPagos"));
        } catch (DuplicateKeyException e) {
            // Otro asesor registró la misma operación entretanto: la base rechaza su referencia repetida en pago_medios.
            throw new PrestamoException(Codigo.VOUCHER_DUPLICADO,
                    "Una de estas operaciones acaba de asociarse a otro pago. No se registró nada: verifica otra vez.");
        }

        if (!r.repetido()) {
            Map<String, UUID> medioPorReferencia = operaciones.mediosPorReferencia(r.pagoId());
            for (Sellos.Operacion op : a.operaciones()) {
                UUID medioId = medioPorReferencia.get(op.notipagosId());
                if (medioId == null) {
                    throw new IllegalStateException("El medio de la operación " + op.notipagosId() + " no se registró con el pago.");
                }
                try {
                    operaciones.insertar(r.pagoId(), medioId, prestamoId, op, enLima(op.fechaHora()),
                            op.fechaNotificacion() == null ? null : OffsetDateTime.parse(op.fechaNotificacion()), asesor.getId());
                } catch (DuplicateKeyException e) {
                    throw duplicado(op, "otro pago");
                }
            }
        }
        return new VoucherAsociado(r, totalAbonado, totalAbonado.subtract(importe), a.operaciones().size());
    }

    private static PrestamoException duplicado(Sellos.Operacion op, String comprobante) {
        return new PrestamoException(Codigo.VOUCHER_DUPLICADO, "El pago de S/ " + op.monto().toPlainString() + " ("
                + op.fechaHora().substring(11) + ") ya respalda " + (esCodigoDeComprobante(comprobante) ? "el pago " : "") + comprobante
                + ". No se registró nada: verifica otra vez.");
    }

    /** CP-000007 (antiguo), B001-00000012 o F001-00000003; «otro pago» no es un código. */
    private static boolean esCodigoDeComprobante(String texto) {
        return texto.matches("CP-\\d+|[BF][A-Z0-9]{3}-\\d{8}");
    }

    // ------------------------------------------------------------------------------------------------ apoyo

    private static OffsetDateTime enLima(String fechaHora) {
        return LocalDateTime.parse(fechaHora).atZone(LIMA).toOffsetDateTime();
    }

    private PrestamoBase prestamoOperable(Perfil asesor, UUID prestamoId) {
        if (asesor == null) {
            throw new PrestamoException(Codigo.SIN_PERMISO, "No se pudo identificar al usuario de la sesión.");
        }
        PrestamoBase prestamo = pagosRepo.prestamo(prestamoId)
                .orElseThrow(() -> new PrestamoException(Codigo.PRESTAMO_NO_ENCONTRADO, "El préstamo indicado no existe."));
        PagoServicio.exigirOperar(asesor, prestamo);
        return prestamo;
    }

    /** Un sello vale solo para el préstamo y el asesor que lo obtuvieron. */
    private static void exigirMismoTramite(UUID prestamoSello, UUID asesorSello, UUID prestamoId, Perfil asesor) {
        if (!prestamoId.equals(prestamoSello) || !asesor.getId().equals(asesorSello)) {
            throw new PrestamoException(Codigo.VOUCHER_SELLO_INVALIDO,
                    "Estas capturas se leyeron para otro préstamo u otro asesor. Vuelve a subirlas aquí.");
        }
    }
}
