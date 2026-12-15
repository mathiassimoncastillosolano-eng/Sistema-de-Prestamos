package com.nexora.backend.pagos.servicios;

import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.dominio.AplicadorPagos;
import com.nexora.backend.pagos.dominio.AplicadorPagos.Aplicacion;
import com.nexora.backend.pagos.dominio.AplicadorPagos.CuotaConAbonos;
import com.nexora.backend.pagos.dominio.AplicadorPagos.Resultado;
import com.nexora.backend.pagos.dominio.CalculadoraMora;
import com.nexora.backend.pagos.dominio.CalculadoraMora.Abono;
import com.nexora.backend.pagos.dominio.CalculadoraMora.Situacion;
import com.nexora.backend.pagos.dominio.ComprobantePago;
import com.nexora.backend.pagos.dominio.ComprobanteTributario;
import com.nexora.backend.pagos.dominio.ComprobantePago.Emisor;
import com.nexora.backend.pagos.dominio.ComprobantePago.VoucherDatos;
import com.nexora.backend.pagos.dominio.DesgloseMora;
import com.nexora.backend.pagos.dominio.Dinero;
import com.nexora.backend.pagos.dto.PagoDtos.AplicacionVista;
import com.nexora.backend.pagos.dto.PagoDtos.ComprobanteRespuesta;
import com.nexora.backend.pagos.dto.PagoDtos.CuotaDeuda;
import com.nexora.backend.pagos.dto.PagoDtos.PagoListado;
import com.nexora.backend.pagos.dto.PagoDtos.PagoRegistrado;
import com.nexora.backend.pagos.dto.PagoDtos.TramoMora;
import com.nexora.backend.pagos.dto.PagoDtos.VistaPrevia;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.ClienteBase;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.ComprobanteGuardado;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.CuotaFila;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PagoCreado;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PagoResumen;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PrestamoBase;
import com.nexora.backend.prestamos.dominio.EvaluadorCartera;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import com.nexora.backend.prestamos.servicios.EstadoClienteServicio;
import com.nexora.backend.prestamos.servicios.PrestamoConsultaServicio;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Registro de pagos y abonos (SIMULADOS: no se mueve dinero real). Un único punto escribe pagos, aplicaciones, cuotas
 * PAGADA y comprobante, siempre en UNA transacción y con el préstamo bloqueado: o queda todo o no queda nada, y dos cobros
 * del mismo saldo se serializan (el segundo recalcula contra lo ya pagado).
 *
 * <p>La deuda y la mora no se guardan «acumuladas»: se derivan de cuotas + abonos (ver CalculadoraMora y AplicadorPagos), por
 * eso un pago registrado con fecha efectiva anterior no duplica cargos ni altera los comprobantes ya emitidos.
 */
@Service
public class PagoServicio {

    private static final DateTimeFormatter ISO = DateTimeFormatter.ISO_OFFSET_DATE_TIME;
    private static final Set<String> MEDIOS = Set.of("EFECTIVO", "YAPE", "TRANSFERENCIA", "TARJETA", "MERCADOPAGO");

    private final PagoRepositorio repositorio;
    private final EstadoClienteServicio estados;
    private final Clock reloj;
    private final Emisor emisor;

    public PagoServicio(PagoRepositorio repositorio, EstadoClienteServicio estados, Clock reloj,
                        @Value("${nexora.contrato.prestamista.denominacion:Préstamos Castillo}") String denominacion,
                        @Value("${nexora.contrato.prestamista.ruc:}") String ruc,
                        @Value("${nexora.contrato.prestamista.domicilio:}") String domicilio) {
        this.repositorio = repositorio;
        this.estados = estados;
        this.reloj = reloj;
        this.emisor = new Emisor(limpio(denominacion), limpio(ruc), limpio(domicilio));
    }

    private static String limpio(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    // ------------------------------------------------------------------------------------------------ entradas

    /**
     * Un medio del pago. {@code entregado} solo difiere de {@code aplicado} en efectivo (el resto es el vuelto).
     * {@code procedencia}: SIMULADA | PRESENCIAL (efectivo) | NOTIPAGOS (Yape de un voucher verificado en NotiPagos) | POS (tarjeta cobrada en el POS de la agencia) | MERCADOPAGO (pago aprobado por Mercado Pago).
     */
    /**
     * {@code redondeo}: solo en efectivo. Lo aplicado puede tener céntimos (S/ 12.44) pero se cobra en múltiplos de S/ 0.10
     * (S/ 12.50): la diferencia queda a favor de la empresa, no amortiza y no es vuelto.
     */
    public record Medio(String medio, BigDecimal aplicado, BigDecimal entregado, String referencia, UUID componenteId,
                        String procedencia, BigDecimal redondeo) {
        public Medio(String medio, BigDecimal aplicado, BigDecimal entregado, String referencia, UUID componenteId,
                     String procedencia) {
            this(medio, aplicado, entregado, referencia, componenteId, procedencia, Dinero.CERO);
        }

        /** Vuelto que se entrega: lo recibido menos lo aplicado y el redondeo. */
        public BigDecimal vuelto() {
            return entregado.subtract(aplicado).subtract(redondeo == null ? Dinero.CERO : redondeo);
        }

        /** Medio simulado (componentes simulados). */
        public Medio(String medio, BigDecimal aplicado, BigDecimal entregado, String referencia, UUID componenteId) {
            this(medio, aplicado, entregado, referencia, componenteId, "SIMULADA");
        }
    }

    public record Orden(UUID prestamoId, Perfil asesor, String origen, LocalDate fechaEfectiva, Integer hastaCuota,
                        BigDecimal importe, List<Medio> medios, String clave, VoucherDatos voucher, String observaciones) { }

    // ------------------------------------------------------------------------------------------------ permisos

    /** Solo un asesor de la sucursal del préstamo modifica. Consultar otra sucursal no concede este permiso. */
    public static void exigirOperar(Perfil perfil, PrestamoBase prestamo) {
        if (!PrestamoConsultaServicio.puedeOperar(perfil, prestamo.agenciaId())) {
            throw new PrestamoException(Codigo.SIN_PERMISO,
                    "Solo un asesor de la sucursal del préstamo (" + prestamo.agenciaNombre() + ") puede registrar cobros y vouchers.");
        }
    }

    // ------------------------------------------------------------------------------------------------ vista previa

    @Transactional(readOnly = true)
    public VistaPrevia previsualizar(Perfil perfil, UUID prestamoId, Integer hastaCuota, BigDecimal importe, LocalDate fecha) {
        if (perfil == null) {
            throw new PrestamoException(Codigo.SIN_PERMISO, "No se pudo identificar al usuario de la sesión.");
        }
        PrestamoBase prestamo = repositorio.prestamo(prestamoId)
                .orElseThrow(() -> new PrestamoException(Codigo.PRESTAMO_NO_ENCONTRADO, "El préstamo indicado no existe."));
        LocalDate efectiva = fecha != null ? fecha : LocalDate.now(reloj);
        List<CuotaConAbonos> cuotas = cuotasConAbonos(prestamoId);
        return vista(cuotas, efectiva, hastaCuota, importe, prestamo);
    }

    private VistaPrevia vista(List<CuotaConAbonos> cuotas, LocalDate efectiva, Integer hastaSolicitada, BigDecimal importe,
                              PrestamoBase prestamo) {
        int primera = AplicadorPagos.primeraConDeuda(cuotas, efectiva);
        BigDecimal deudaTotal = AplicadorPagos.deudaHasta(cuotas, Integer.MAX_VALUE, efectiva);
        int hasta = hastaSolicitada != null ? hastaSolicitada : hastaPara(cuotas, importe, efectiva, primera);
        List<CuotaDeuda> filas = new ArrayList<>();
        for (CuotaConAbonos c : cuotas) {
            filas.add(cuotaDeuda(c, efectiva));
        }
        List<AplicacionVista> aplicaciones = List.of();
        BigDecimal mora = Dinero.CERO;
        BigDecimal cuota = Dinero.CERO;
        BigDecimal despues = deudaTotal;
        if (importe != null && importe.signum() > 0 && primera > 0) {
            Resultado r = aplicarONegocio(cuotas, importe, efectiva, hasta,
                    repositorio.politicaVigente(LocalDate.now(reloj)).pausaMensual());
            aplicaciones = r.aplicaciones().stream().map(PagoServicio::aVista).toList();
            mora = r.totalMora();
            cuota = r.totalCuota();
            despues = r.deudaTotalDespues();
        }
        return new VistaPrevia(efectiva, Math.max(primera, 0), Math.max(hasta, 0), deudaTotal,
                hasta > 0 ? AplicadorPagos.deudaHasta(cuotas, hasta, efectiva) : Dinero.CERO,
                importe == null ? Dinero.CERO : importe, filas, aplicaciones, mora, cuota, despues);
    }

    /** Menor cuota hasta la que alcanza el importe; sin importe, la primera cuota con deuda. */
    private static int hastaPara(List<CuotaConAbonos> cuotas, BigDecimal importe, LocalDate efectiva, int primera) {
        if (primera <= 0) {
            return 0;
        }
        if (importe == null || importe.signum() <= 0) {
            return primera;
        }
        for (CuotaConAbonos c : cuotas) {
            if (c.numero() >= primera && AplicadorPagos.deudaHasta(cuotas, c.numero(), efectiva).compareTo(importe) >= 0) {
                return c.numero();
            }
        }
        return cuotas.get(cuotas.size() - 1).numero();
    }

    /** Deuda de la cuota a la fecha efectiva, con el desglose de su mora (la mora cierra el día anterior a esa fecha). */
    private static CuotaDeuda cuotaDeuda(CuotaConAbonos c, LocalDate efectiva) {
        LocalDate corte = efectiva.minusDays(1);
        Situacion s = CalculadoraMora.situacion(c.importeCuota(), c.vencimiento(), c.abonos(), corte);
        List<TramoMora> tramos = DesgloseMora.tramos(c.importeCuota(), c.vencimiento(), c.abonos(), corte).stream()
                .map(t -> new TramoMora(t.desde(), t.hasta(), t.dias(), t.baseInicial(), t.primerCargo(), t.mora(), t.pausado()))
                .toList();
        return new CuotaDeuda(c.numero(), c.vencimiento(), c.importeCuota(), s.saldoCuota(), s.moraPendiente(),
                s.totalPendiente(), s.saldada(), s.pausaHasta(), s.moraDevengada(), s.moraPagada(), tramos);
    }

    private static AplicacionVista aVista(Aplicacion a) {
        return new AplicacionVista(a.cuotaNumero(), a.vencimiento(), a.moraPendienteAntes(), a.saldoCuotaAntes(), a.aMora(),
                a.aCuota(), a.moraPendienteDespues(), a.saldoCuotaDespues(), a.suspendidaHasta());
    }

    private static Resultado aplicarONegocio(List<CuotaConAbonos> cuotas, BigDecimal importe, LocalDate efectiva, int hasta,
                                             boolean pausaMensual) {
        try {
            return AplicadorPagos.aplicar(cuotas, importe, efectiva, hasta, pausaMensual);
        } catch (IllegalArgumentException e) {
            throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO, e.getMessage());
        }
    }

    // ------------------------------------------------------------------------------------------------ registro

    /**
     * Registra un pago confirmado. Idempotente por {@code (préstamo, clave)}: repetir la misma orden devuelve el pago ya
     * registrado en lugar de duplicarlo. DEBE llamarse dentro de una transacción (la del cobro o la del voucher).
     */
    @Transactional
    public PagoRegistrado registrar(Orden o) {
        if (o.clave() == null || o.clave().isBlank() || o.clave().trim().length() < 8) {
            throw new PrestamoException(Codigo.PAGO_CLAVE_REQUERIDA, "Falta la clave de idempotencia del cobro (mínimo 8 caracteres).");
        }
        String clave = o.clave().trim();
        PrestamoBase prestamo = repositorio.bloquearPrestamo(o.prestamoId())
                .orElseThrow(() -> new PrestamoException(Codigo.PRESTAMO_NO_ENCONTRADO, "El préstamo indicado no existe."));
        exigirOperar(o.asesor(), prestamo);

        // Reintento (doble clic, recarga, red lenta): ya se registró con esta clave → se devuelve ese mismo pago.
        var existente = repositorio.pagoPorClave(prestamo.id(), clave);
        if (existente.isPresent()) {
            // Misma clave con OTRO contenido: conflicto (nunca se devuelve en silencio un pago distinto del solicitado).
            if (!huellaSolicitud(o.importe(), o.medios()).equals(repositorio.huellaPago(existente.get()))) {
                throw new PrestamoException(Codigo.PAGO_CLAVE_CONFLICTO,
                        "Esa clave de idempotencia ya registró un pago con otro importe o medios. Usa una clave nueva para una operación distinta.");
            }
            return repetido(prestamo, existente.get());
        }

        LocalDate hoy = LocalDate.now(reloj);
        LocalDate efectiva = o.fechaEfectiva();
        exigirFechaYDeuda(prestamo, efectiva, hoy);
        BigDecimal importe = o.importe();
        if (importe == null || importe.signum() <= 0 || !Dinero.esMonetario(importe)) {
            throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO, "El importe a abonar debe ser mayor que cero y tener como máximo 2 decimales.");
        }
        importe = importe.setScale(2);
        BigDecimal efectivoEntregado = validarMedios(o.medios(), importe);

        List<CuotaConAbonos> cuotas = cuotasConAbonos(prestamo.id());
        int primera = AplicadorPagos.primeraConDeuda(cuotas, efectiva);
        if (primera < 0) {
            throw new PrestamoException(Codigo.PAGO_SIN_DEUDA, "El préstamo no tiene deuda pendiente a esa fecha.");
        }
        int hasta = o.hastaCuota() != null ? o.hastaCuota() : hastaPara(cuotas, importe, efectiva, primera);

        exigirSinPagosPosteriores(cuotas, hasta, efectiva);

        // Política de mora de las operaciones NUEVAS: la que indica politicas_mora para hoy (vigente: pausa mensual por abono).
        PagoRepositorio.Politica politica = repositorio.politicaVigente(hoy);
        Resultado r = aplicarONegocio(cuotas, importe, efectiva, hasta, politica.pausaMensual());
        boolean simulado = o.medios().stream().anyMatch(m -> "SIMULADA".equals(m.procedencia()));
        BigDecimal vuelto = efectivoEntregado.signum() > 0 ? efectivoEntregado.subtract(sumaEfectivoCobrado(o.medios())) : Dinero.CERO;

        PagoCreado pago = repositorio.insertarPago(prestamo.id(), prestamo.agenciaId(), o.asesor().getId(), o.origen(), efectiva,
                importe, r.totalMora(), r.totalCuota(), efectivoEntregado, vuelto, clave, o.observaciones(), simulado, politica.codigo());
        for (Medio m : o.medios()) {
            repositorio.insertarMedio(pago.id(), m.medio(), m.aplicado(), m.entregado(), m.vuelto(), m.referencia(), m.componenteId(),
                    m.procedencia(), m.redondeo() == null ? Dinero.CERO : m.redondeo());
        }
        for (Aplicacion a : r.aplicaciones()) {
            repositorio.insertarAplicacion(pago.id(), prestamo.id(), a.cuotaNumero(), efectiva, a.moraPendienteAntes(),
                    a.saldoCuotaAntes(), a.aMora(), a.aCuota(), a.moraPendienteDespues(), a.saldoCuotaDespues(), a.suspendidaHasta(),
                    politica.codigo());
        }
        // En orden ascendente: los triggers de la base exigen que no haya una cuota PENDIENTE antes de una PAGADA.
        for (Aplicacion a : r.aplicaciones()) {
            if (a.cuotaSaldada()) {
                repositorio.marcarCuotaPagada(prestamo.id(), a.cuotaNumero());
            }
        }

        ClienteBase cliente = repositorio.cliente(prestamo.clienteId())
                .orElseThrow(() -> new IllegalStateException("El préstamo no tiene cliente."));
        List<ComprobantePago.Medio> mediosComprobante = o.medios().stream()
                .map(m -> new ComprobantePago.Medio(m.medio(), m.aplicado(), m.entregado(), m.vuelto(), m.referencia(),
                        m.procedencia(), m.redondeo() == null ? Dinero.CERO : m.redondeo()))
                .toList();
        String registradoEn = pago.registradoEn().atZoneSameInstant(ZoneId.of("America/Lima")).toOffsetDateTime().withNano(0).format(ISO);
        ComprobantePago.Tributario tributario = boletaOFactura(prestamo, cliente, r.aplicaciones());
        String json = ComprobantePago.aJson(new ComprobantePago.Entrada(pago.numero(), emisor, cliente.nombre(),
                cliente.tipoDocumento(), cliente.numeroDocumento(), prestamo.numero(), prestamo.fechaPrestamo(),
                prestamo.agenciaNombre(), repositorio.nombreDePerfil(o.asesor().getId()), o.origen(), efectiva, registradoEn,
                mediosComprobante, r.aplicaciones(), r.totalAplicado(), r.totalMora(), r.totalCuota(), efectivoEntregado, vuelto,
                r.deudaTotalAntes(), r.deudaTotalDespues(), o.voucher(), tributario));
        repositorio.insertarComprobante(pago.id(), pago.numero(), ComprobantePago.PLANTILLA_TRIBUTARIA, json,
                ComprobantePago.huella(json), o.asesor().getId(), tributario.tipo(), tributario.serie(), tributario.correlativo());

        // El estado del cliente (ACTIVO/MOROSO/EXTRAJUDICIAL) se recalcula con los nuevos abonos.
        estados.actualizar(prestamo.clienteId());
        return new PagoRegistrado(pago.id(), pago.numero(), tributario.numero(), false, efectiva, importe, r.deudaTotalDespues());
    }

    /**
     * Boleta (cliente con DNI) o factura (cliente con RUC), numerada en su serie dentro de esta misma transacción, con lo
     * pagado de cada cuota separado en intereses (gravados), mora y capital (inafectos).
     */
    private ComprobantePago.Tributario boletaOFactura(PrestamoBase prestamo, ClienteBase cliente, List<Aplicacion> aplicaciones) {
        Map<Integer, CuotaFila> cuotas = new HashMap<>();
        for (CuotaFila c : repositorio.cuotas(prestamo.id())) {
            cuotas.put(c.numero(), c);
        }
        List<ComprobanteTributario.PagoCuota> pagos = aplicaciones.stream()
                .map(a -> ComprobanteTributario.repartir(a, cuotas.get(a.cuotaNumero()).importeCuota(),
                        cuotas.get(a.cuotaNumero()).interes()))
                .toList();
        String tipo = ComprobanteTributario.tipoPara(cliente.tipoDocumento());
        String serie = ComprobanteTributario.seriePara(tipo);
        int correlativo = repositorio.siguienteCorrelativo(serie);
        return new ComprobantePago.Tributario(tipo, serie, correlativo, cliente.domicilio(),
                ComprobanteTributario.detalle("PR-" + prestamo.numero(), pagos));
    }

    private static void exigirFechaYDeuda(PrestamoBase prestamo, LocalDate efectiva, LocalDate hoy) {
        if (efectiva == null || efectiva.isAfter(hoy)) {
            throw new PrestamoException(Codigo.PAGO_FECHA_INVALIDA, "La fecha efectiva del pago no puede ser futura.");
        }
        if (efectiva.isBefore(prestamo.fechaPrestamo())) {
            throw new PrestamoException(Codigo.PAGO_FECHA_INVALIDA, "La fecha efectiva no puede ser anterior a la fecha del préstamo.");
        }
        if (EvaluadorCartera.PRESTAMO_CANCELADO.equals(prestamo.estado())) {
            throw new PrestamoException(Codigo.PAGO_SIN_DEUDA, "El préstamo ya está cancelado: no tiene deuda.");
        }
    }

    /**
     * Un pago con fecha efectiva ANTERIOR a otro ya confirmado sobre las mismas cuotas reescribiría la mora de ese otro pago y
     * su comprobante: no se permite. (Pagos posteriores a lo ya registrado, aunque se anoten tarde, sí.)
     */
    private static void exigirSinPagosPosteriores(List<CuotaConAbonos> cuotas, int hasta, LocalDate efectiva) {
        for (CuotaConAbonos c : cuotas) {
            if (c.numero() <= hasta) {
                for (Abono a : c.abonos()) {
                    if (a.fechaEfectiva().isAfter(efectiva)) {
                        throw new PrestamoException(Codigo.PAGO_FECHA_ANTERIOR_A_PAGOS,
                                "La cuota " + c.numero() + " ya tiene un pago con fecha efectiva " + a.fechaEfectiva()
                                        + ", posterior a " + efectiva + ". Para no alterar su comprobante, este pago no se puede registrar "
                                        + "con una fecha anterior.");
                    }
                }
            }
        }
    }

    /**
     * Cómo se aplicaría {@code importe} con la fecha efectiva dada, con las MISMAS reglas que {@link #registrar}, sin escribir
     * nada. {@code importe} no puede superar la deuda total a esa fecha.
     */
    @Transactional(readOnly = true)
    public VistaPrevia simular(UUID prestamoId, BigDecimal importe, LocalDate efectiva) {
        PrestamoBase prestamo = repositorio.prestamo(prestamoId)
                .orElseThrow(() -> new PrestamoException(Codigo.PRESTAMO_NO_ENCONTRADO, "El préstamo indicado no existe."));
        exigirFechaYDeuda(prestamo, efectiva, LocalDate.now(reloj));
        List<CuotaConAbonos> cuotas = cuotasConAbonos(prestamoId);
        int primera = AplicadorPagos.primeraConDeuda(cuotas, efectiva);
        if (primera < 0) {
            throw new PrestamoException(Codigo.PAGO_SIN_DEUDA, "El préstamo no tiene deuda pendiente a esa fecha.");
        }
        int hasta = hastaPara(cuotas, importe, efectiva, primera);
        exigirSinPagosPosteriores(cuotas, hasta, efectiva);
        return vista(cuotas, efectiva, hasta, importe, prestamo);
    }

    private PagoRegistrado repetido(PrestamoBase prestamo, UUID pagoId) {
        PagoResumen p = repositorio.pagosDe(prestamo.id()).stream().filter(x -> x.id().equals(pagoId)).findFirst()
                .orElseThrow(() -> new IllegalStateException("El pago repetido no se encontró."));
        BigDecimal deuda = AplicadorPagos.deudaHasta(cuotasConAbonos(prestamo.id()), Integer.MAX_VALUE, LocalDate.now(reloj));
        return new PagoRegistrado(pagoId, p.numero(), p.comprobante(), true, p.fechaEfectiva(), p.importeAplicado(), deuda);
    }

    /** Huella del contenido solicitado: importe y medios (medio:importe:referencia) en orden estable (comparable con huellaPago). */
    private static String huellaSolicitud(BigDecimal importe, List<Medio> medios) {
        if (importe == null || medios == null) {
            return "";
        }
        List<String> partes = new ArrayList<>();
        for (Medio m : medios) {
            partes.add(m.medio() + ":" + m.aplicado().setScale(2, java.math.RoundingMode.HALF_UP).toPlainString() + ":"
                    + (m.referencia() == null ? "" : m.referencia()));
        }
        java.util.Collections.sort(partes);
        return importe.setScale(2, java.math.RoundingMode.HALF_UP).toPlainString() + "|" + String.join(",", partes);
    }

    /** Deuda total del préstamo (mora + saldo) a la fecha efectiva dada. */
    @Transactional(readOnly = true)
    public BigDecimal deudaTotal(UUID prestamoId, LocalDate fecha) {
        return AplicadorPagos.deudaHasta(cuotasConAbonos(prestamoId), Integer.MAX_VALUE, fecha);
    }

    /** Reintento de confirmar un cobro ya CONFIRMADO: solo si es la misma clave y el mismo efectivo; si no, conflicto. */
    @Transactional(readOnly = true)
    public PagoRegistrado repetirConfirmado(Perfil asesor, UUID prestamoId, UUID pagoId, String clave, BigDecimal efectivoAplicado) {
        if (clave == null || clave.trim().length() < 8) {
            throw new PrestamoException(Codigo.PAGO_CLAVE_REQUERIDA, "Falta la clave de idempotencia del cobro (mínimo 8 caracteres).");
        }
        PrestamoBase prestamo = repositorio.prestamo(prestamoId)
                .orElseThrow(() -> new PrestamoException(Codigo.PRESTAMO_NO_ENCONTRADO, "El préstamo indicado no existe."));
        exigirOperar(asesor, prestamo);
        UUID registrado = repositorio.pagoPorClave(prestamoId, clave.trim()).orElse(null);
        if (registrado == null || !registrado.equals(pagoId)
                || repositorio.efectivoAplicadoDe(pagoId).compareTo(efectivoAplicado.setScale(2, java.math.RoundingMode.HALF_UP)) != 0) {
            throw new PrestamoException(Codigo.PAGO_CLAVE_CONFLICTO,
                    "Este cobro ya fue registrado con otra solicitud. Consulta su comprobante en el historial del préstamo.");
        }
        return repetido(prestamo, pagoId);
    }

    /** Efectivo cobrado: lo aplicado a la deuda más el redondeo (lo recibido por encima de esto es vuelto). */
    private static BigDecimal sumaEfectivoCobrado(List<Medio> medios) {
        BigDecimal s = Dinero.CERO;
        for (Medio m : medios) {
            if ("EFECTIVO".equals(m.medio())) {
                s = s.add(m.aplicado()).add(m.redondeo() == null ? Dinero.CERO : m.redondeo());
            }
        }
        return s;
    }

    /** Valida los medios y devuelve el efectivo entregado (0 si no hay efectivo). */
    private BigDecimal validarMedios(List<Medio> medios, BigDecimal importe) {
        if (medios == null || medios.isEmpty()) {
            throw new PrestamoException(Codigo.PAGO_MEDIOS_NO_COINCIDEN, "Indica al menos un medio de pago.");
        }
        BigDecimal suma = Dinero.CERO;
        BigDecimal efectivoEntregado = Dinero.CERO;
        Set<String> referencias = new HashSet<>();
        boolean hayEfectivo = false;
        for (Medio m : medios) {
            if (m.medio() == null || !MEDIOS.contains(m.medio())) {
                throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO, "Medio de pago no admitido: solo efectivo, Yape, transferencia, tarjeta o Mercado Pago.");
            }
            if (m.aplicado() == null || m.aplicado().signum() <= 0 || !Dinero.esMonetario(m.aplicado())) {
                throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO, "El importe de cada medio debe ser mayor que cero (2 decimales como máximo).");
            }
            BigDecimal redondeo = m.redondeo() == null ? Dinero.CERO : m.redondeo();
            if (redondeo.signum() < 0 || redondeo.compareTo(new BigDecimal("0.10")) >= 0 || !Dinero.esMonetario(redondeo)
                    || (redondeo.signum() > 0 && !"EFECTIVO".equals(m.medio()))) {
                throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO, "El redondeo solo existe en efectivo y es menor que S/ 0.10.");
            }
            if (m.entregado() == null || m.entregado().compareTo(m.aplicado().add(redondeo)) < 0 || !Dinero.esMonetario(m.entregado())) {
                throw new PrestamoException(Codigo.PAGO_EFECTIVO_INSUFICIENTE,
                        "El dinero entregado no puede ser menor que el importe aplicado a la deuda.");
            }
            if ("EFECTIVO".equals(m.medio())) {
                if (hayEfectivo) {
                    throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO, "Declara el efectivo en una sola línea.");
                }
                hayEfectivo = true;
                efectivoEntregado = m.entregado().setScale(2);
            } else {
                if (m.entregado().compareTo(m.aplicado()) != 0) {
                    throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO, "Un medio digital no tiene vuelto: lo entregado es lo aplicado.");
                }
                if (m.referencia() == null || m.referencia().isBlank()) {
                    throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO, "Falta la referencia de la operación simulada.");
                }
                if (!referencias.add(m.medio() + "|" + m.referencia().trim())) {
                    throw new PrestamoException(Codigo.PAGO_REFERENCIA_DUPLICADA, "La referencia " + m.referencia() + " se repite en el mismo pago.");
                }
                if (m.componenteId() == null && repositorio.referenciaUsada(m.medio(), m.referencia().trim())) {
                    throw new PrestamoException(Codigo.PAGO_REFERENCIA_DUPLICADA,
                            "La operación " + m.referencia() + " ya respalda otro pago confirmado.", Map.of("referencia", m.referencia()));
                }
            }
            suma = suma.add(m.aplicado());
        }
        if (suma.compareTo(importe) != 0) {
            throw new PrestamoException(Codigo.PAGO_MEDIOS_NO_COINCIDEN,
                    "Los medios suman S/ " + suma.toPlainString() + " y el abono es de S/ " + importe.toPlainString() + ".",
                    Map.of("sumaMedios", suma, "importe", importe, "diferencia", importe.subtract(suma)));
        }
        return efectivoEntregado;
    }

    // ------------------------------------------------------------------------------------------------ consultas

    @Transactional(readOnly = true)
    public List<PagoListado> listar(Perfil perfil, UUID prestamoId) {
        if (perfil == null) {
            throw new PrestamoException(Codigo.SIN_PERMISO, "No se pudo identificar al usuario de la sesión.");
        }
        repositorio.prestamo(prestamoId)
                .orElseThrow(() -> new PrestamoException(Codigo.PRESTAMO_NO_ENCONTRADO, "El préstamo indicado no existe."));
        return repositorio.pagosDe(prestamoId).stream().map(p -> new PagoListado(p.id(), p.comprobante(),
                p.origen(), p.fechaEfectiva(),
                p.registradoEn().atZoneSameInstant(ZoneId.of("America/Lima")).toOffsetDateTime().withNano(0).format(ISO),
                p.importeAplicado(), p.importeMora(), p.importeCuota(), p.vuelto(), p.registradoPor(),
                p.medios() == null ? List.<String>of() : Arrays.asList(p.medios().split(",")))).toList();
    }

    /** Comprobante guardado (lectura abierta a todo trabajador autenticado). Se verifica la huella antes de entregarlo. */
    @Transactional(readOnly = true)
    public ComprobanteRespuesta comprobante(Perfil perfil, UUID pagoId) {
        if (perfil == null) {
            throw new PrestamoException(Codigo.SIN_PERMISO, "No se pudo identificar al usuario de la sesión.");
        }
        ComprobanteGuardado c = repositorio.comprobantePorPago(pagoId)
                .orElseThrow(() -> new PrestamoException(Codigo.COMPROBANTE_NO_ENCONTRADO, "No existe un comprobante para ese pago."));
        if (!ComprobantePago.huella(c.datos()).equals(c.huella())) {
            throw new IllegalStateException("La integridad del comprobante guardado no se pudo verificar.");
        }
        return new ComprobanteRespuesta(c.id(), c.codigo(), c.pagoId(), c.prestamoId(), c.plantillaVersion(),
                c.huella(), c.generadoEn().atZoneSameInstant(ZoneId.of("America/Lima")).toOffsetDateTime().withNano(0).format(ISO),
                c.datos());
    }

    // ------------------------------------------------------------------------------------------------ utilidades

    List<CuotaConAbonos> cuotasConAbonos(UUID prestamoId) {
        Map<Integer, List<Abono>> abonos = repositorio.abonos(prestamoId);
        List<CuotaConAbonos> r = new ArrayList<>();
        for (CuotaFila c : repositorio.cuotas(prestamoId)) {
            boolean pagadaEnBd = "PAGADA".equals(c.estadoGuardado());
            List<Abono> suyos = abonos.getOrDefault(c.numero(), List.of());
            // Una cuota que la BD ya tenía PAGADA (anterior a los abonos) no debe deber nada: se modela como un abono que la salda.
            if (pagadaEnBd && suyos.isEmpty()) {
                suyos = List.of(new Abono(c.vencimiento().minusYears(100), Dinero.CERO, c.importeCuota()));
            }
            r.add(new CuotaConAbonos(c.numero(), c.vencimiento(), c.importeCuota(), suyos));
        }
        return r;
    }
}
