package com.nexora.backend.pagos.yape;

import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.dominio.Dinero;
import com.nexora.backend.pagos.dto.PagoDtos.SolicitudVerificarYape;
import com.nexora.backend.pagos.dto.PagoDtos.VerificacionYape;
import com.nexora.backend.pagos.dto.PagoDtos.YapeReceptorVista;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.CobroFila;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PrestamoBase;
import com.nexora.backend.pagos.servicios.CobroServicio;
import com.nexora.backend.pagos.servicios.PagoServicio;
import com.nexora.backend.pagos.yape.EvaluadorCandidatos.Evaluacion;
import com.nexora.backend.pagos.yape.EvaluadorCandidatos.Veredicto;
import com.nexora.backend.pagos.yape.YapeRepositorio.EvidenciaFila;
import com.nexora.backend.pagos.yape.YapeRepositorio.ReceptorFila;
import com.nexora.backend.pagos.yape.YapeTipos.Candidato;
import com.nexora.backend.pagos.yape.YapeTipos.Consulta;
import com.nexora.backend.pagos.yape.YapeTipos.Falla;
import com.nexora.backend.pagos.yape.YapeTipos.Modo;
import com.nexora.backend.pagos.yape.YapeTipos.ProveedorYape;
import com.nexora.backend.pagos.yape.YapeTipos.Resultado;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import com.nexora.backend.prestamos.servicios.EstadoClienteServicio;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Verificación de un Yape bajo demanda. NO aplica nada a la deuda: deja una evidencia RESERVADA y un componente CONFIRMADO
 * («verificado, pendiente de aplicar»). La aplicación ocurre solo al confirmar el cobro (CobroServicio.confirmar).
 *
 * <p>La llamada externa se hace FUERA de toda transacción: ninguna fila queda bloqueada mientras se espera al proveedor. Antes
 * y después se usan transacciones cortas. Dos asesores que intenten la misma operación a la vez se resuelven en PostgreSQL
 * con la unicidad de la identidad externa (proveedor + local + id de pago / huella).
 */
@Service
public class VerificacionYapeServicio {

    /** Intentos por trabajador y minuto. */
    static final int INTENTOS_POR_MINUTO = 6;
    /** Consultas reales por receptor/credencial y minuto: por debajo de los 120/min que concede el proveedor. */
    static final int CONSULTAS_RECEPTOR_POR_MINUTO = 90;
    private static final BigDecimal MONTO_MAXIMO = new BigDecimal("100000.00");

    private final PagoRepositorio pagos;
    private final YapeRepositorio yape;
    private final ConfiguracionYape cfg;
    private final YapeConfiguracionSpring.Proveedores proveedores;
    private final CobroServicio cobros;
    private final EstadoClienteServicio estados;
    private final TransactionTemplate tx;
    private final Clock reloj;
    /** Evita tormentas por doble clic: una consulta en curso por (trabajador, cobro). */
    private final Set<String> enCurso = ConcurrentHashMap.newKeySet();

    public VerificacionYapeServicio(PagoRepositorio pagos, YapeRepositorio yape, ConfiguracionYape cfg,
                                    YapeConfiguracionSpring.Proveedores proveedores, CobroServicio cobros,
                                    EstadoClienteServicio estados, PlatformTransactionManager tm, Clock reloj) {
        this.pagos = pagos;
        this.yape = yape;
        this.cfg = cfg;
        this.proveedores = proveedores;
        this.cobros = cobros;
        this.estados = estados;
        this.tx = new TransactionTemplate(tm);
        this.reloj = reloj;
    }

    private record Contexto(CobroFila cobro, PrestamoBase prestamo, ReceptorFila receptor, Modo modo, boolean limiteLocal) { }

    // ------------------------------------------------------------------------------------------------ receptor / QR

    /** Qué receptor, QR y modo ve el asesor para el préstamo. En simulación el QR es solo demostración y está marcado. */
    public YapeReceptorVista receptor(Perfil asesor, UUID prestamoId) {
        PrestamoBase prestamo = pagos.prestamo(prestamoId)
                .orElseThrow(() -> new PrestamoException(Codigo.PRESTAMO_NO_ENCONTRADO, "El préstamo indicado no existe."));
        PagoServicio.exigirOperar(asesor, prestamo);
        Optional<ReceptorFila> r = yape.receptorDeAgencia(prestamo.agenciaId());
        ConfiguracionYape.Efectivo modo = cfg.efectivo();
        if (modo == ConfiguracionYape.Efectivo.SIMULADO) {
            return new YapeReceptorVista("SIMULADO", cfg.motivo(), r.map(ReceptorFila::nombre).orElse("Receptor de demostración"),
                    null, false, "SIMULACION-NO-COBRA|RECEPTOR-DEMO", true,
                    "QR de demostración: NO recibe dinero. Las operaciones verificadas son de prueba.");
        }
        if (modo == ConfiguracionYape.Efectivo.MAL_CONFIGURADO) {
            return new YapeReceptorVista("MAL_CONFIGURADO", cfg.motivo(), r.map(ReceptorFila::nombre).orElse(null), null, false,
                    null, false, "La verificación Yape no está bien configurada. No se simula un éxito: avisa al administrador.");
        }
        String problema = problemaDeReceptorReal(r.orElse(null));
        if (problema != null) {
            return new YapeReceptorVista("REAL", cfg.motivo(), r.map(ReceptorFila::nombre).orElse(null), null, false, null, false,
                    problema);
        }
        ReceptorFila rec = r.get();
        return new YapeReceptorVista("REAL", cfg.motivo(), rec.nombre(), rec.titularConfigurado(), true, rec.qrTexto(), true,
                "Pide al cliente que confirme en su app el beneficiario «" + rec.titularConfigurado()
                        + "» (nombre configurado por nosotros; no certifica titularidad) y el monto.");
    }

    private String problemaDeReceptorReal(ReceptorFila r) {
        if (r == null) {
            return "Esta agencia no tiene un receptor Yape asignado.";
        }
        if (!r.activo()) {
            return "El receptor de esta agencia está desactivado.";
        }
        if (!"REAL".equals(r.modoPermitido()) || r.negocioExternoId() == null || r.credencialRef() == null) {
            return "El receptor de esta agencia aún no está habilitado para operar en real (local, credencial o QR sin configurar).";
        }
        if (r.qrTexto() == null || r.qrTexto().isBlank()) {
            return "El receptor no tiene un QR cargado desde una fuente autorizada.";
        }
        if (!cfg.tieneLlave(r.credencialRef())) {
            return "Falta la llave de la credencial " + r.credencialRef() + " en el servidor.";
        }
        return null;
    }

    // ------------------------------------------------------------------------------------------------ verificar

    public VerificacionYape verificar(Perfil asesor, UUID cobroId, SolicitudVerificarYape s) {
        validar(s);
        BigDecimal monto = s.monto().setScale(2);
        String codigo = s.codigo();
        String clave = asesor.getId() + ":" + cobroId;
        if (!enCurso.add(clave)) {
            return respuesta(asesor, cobroId, "EN_CURSO", "EN_CURSO", "Ya hay una consulta en curso para este cobro. Espera su resultado.", null);
        }
        try {
            Contexto ctx = tx.execute(st -> preparar(asesor, cobroId));
            if (ctx.limiteLocal()) {
                tx.executeWithoutResult(st -> auditar(asesor, ctx, "LIMITE_LOCAL", null));
                return respuesta(asesor, cobroId, "ERROR", Falla.LIMITE.name(),
                        "Se alcanzó el límite de consultas de esta credencial. Espera un momento y consulta nuevamente.", 30);
            }
            String negocio = ctx.modo() == Modo.REAL ? ctx.receptor().negocioExternoId() : ProveedorYapeSimulado.NEGOCIO_SIMULADO;
            ProveedorYape proveedor = ctx.modo() == Modo.REAL ? proveedores.real() : proveedores.simulado();
            Consulta consulta = new Consulta(ctx.receptor().codigo(), negocio, ctx.receptor().credencialRef(), monto, codigo,
                    cfg.minutosBusqueda());

            Resultado r;
            try {
                // Llamada externa: fuera de toda transacción y sin bloqueos.
                r = proveedor.verificar(consulta);
            } catch (RuntimeException e) {
                r = Resultado.error(Falla.CONEXION, null, "No se pudo consultar al proveedor.");
            }
            Evaluacion ev = EvaluadorCandidatos.evaluar(r, consulta, cfg.tipoYape(), negocio);
            if (ev.veredicto() == Veredicto.VARIOS && !r.hayMas() && s.minutosAprox() != null) {
                ev = acotarPorTiempo(r, consulta, s.minutosAprox(), negocio, ev);
            }
            return resolver(asesor, cobroId, ctx, ev, monto, codigo);
        } finally {
            enCurso.remove(clave);
        }
    }

    private static void validar(SolicitudVerificarYape s) {
        if (s == null || s.monto() == null || s.monto().signum() <= 0 || !Dinero.esMonetario(s.monto())
                || s.monto().compareTo(MONTO_MAXIMO) > 0) {
            throw new PrestamoException(Codigo.PAGO_IMPORTE_INVALIDO,
                    "El monto transferido debe ser mayor que cero y tener como máximo 2 decimales.");
        }
        if (s.codigo() == null || !s.codigo().matches("[0-9]{3}")) {
            throw new PrestamoException(Codigo.DATOS_INVALIDOS,
                    "El código de seguridad del comprobante son exactamente 3 dígitos (conserva los ceros iniciales).");
        }
        if (s.minutosAprox() != null && (s.minutosAprox() < 1 || s.minutosAprox() > 60)) {
            throw new PrestamoException(Codigo.DATOS_INVALIDOS, "El tiempo aproximado debe estar entre 1 y 60 minutos.");
        }
    }

    /** Transacción corta de lectura: permisos, estado del cobro, receptor y límites. */
    private Contexto preparar(Perfil asesor, UUID cobroId) {
        CobroFila cobro = pagos.cobro(cobroId)
                .orElseThrow(() -> new PrestamoException(Codigo.COBRO_NO_ENCONTRADO, "El cobro indicado no existe."));
        if (!cobro.creadoPor().equals(asesor.getId())) {
            throw new PrestamoException(Codigo.SIN_PERMISO, "Ese cobro lo abrió otro asesor.");
        }
        if (!"ABIERTO".equals(cobro.estado())) {
            throw new PrestamoException(Codigo.COBRO_CERRADO, "El cobro ya está " + cobro.estado() + ".");
        }
        PrestamoBase prestamo = pagos.prestamo(cobro.prestamoId()).orElseThrow();
        PagoServicio.exigirOperar(asesor, prestamo);
        // Antes de consultar al proveedor: verificar un Yape suma dinero nuevo, y eso no se admite a un extrajudicial.
        estados.exigirNoExtrajudicial(prestamo.clienteId());
        ReceptorFila receptor = yape.receptorDeAgencia(prestamo.agenciaId()).orElse(null);
        ConfiguracionYape.Efectivo modo = cfg.efectivo();
        if (modo == ConfiguracionYape.Efectivo.MAL_CONFIGURADO) {
            throw new PrestamoException(Codigo.YAPE_NO_DISPONIBLE,
                    "La verificación Yape está mal configurada (" + cfg.motivo() + "). No se simula un éxito.");
        }
        if (receptor == null || !receptor.activo()) {
            throw new PrestamoException(Codigo.YAPE_NO_DISPONIBLE, "Esta agencia no tiene un receptor Yape activo asignado.");
        }
        if (modo == ConfiguracionYape.Efectivo.REAL) {
            String problema = problemaDeReceptorReal(receptor);
            if (problema != null || proveedores.real() == null) {
                throw new PrestamoException(Codigo.YAPE_NO_DISPONIBLE, problema != null ? problema : "Proveedor real no disponible.");
            }
        }
        if (yape.intentosDe(asesor.getId(), 60) >= INTENTOS_POR_MINUTO) {
            throw new PrestamoException(Codigo.YAPE_LIMITE_INTENTOS,
                    "Demasiados intentos de verificación en un minuto. Espera unos segundos antes de consultar nuevamente.");
        }
        Modo m = modo == ConfiguracionYape.Efectivo.REAL ? Modo.REAL : Modo.SIMULADO;
        boolean limite = m == Modo.REAL && yape.consultasRealesDeReceptor(receptor.id(), 60) >= CONSULTAS_RECEPTOR_POR_MINUTO;
        return new Contexto(cobro, prestamo, receptor, m, limite);
    }

    /** Con varias coincidencias y un tiempo aproximado del asesor: solo se acepta si queda UNA dentro de ±2 minutos. */
    private Evaluacion acotarPorTiempo(Resultado r, Consulta c, int minutosAprox, String negocio, Evaluacion original) {
        OffsetDateTime ahora = OffsetDateTime.now(reloj);
        List<Candidato> cercanos = new ArrayList<>();
        for (Candidato k : r.candidatos()) {
            if (k.fechaNotif() == null) {
                return original;
            }
            long minutos = Duration.between(k.fechaNotif(), ahora).toMinutes();
            if (Math.abs(minutos - minutosAprox) <= 2) {
                cercanos.add(k);
            }
        }
        return cercanos.size() == 1
                ? EvaluadorCandidatos.evaluar(Resultado.de(cercanos, false), c, cfg.tipoYape(), negocio) : original;
    }

    private VerificacionYape resolver(Perfil asesor, UUID cobroId, Contexto ctx, Evaluacion ev, BigDecimal monto, String codigo) {
        switch (ev.veredicto()) {
            case NO_ENCONTRADO -> {
                tx.executeWithoutResult(st -> auditar(asesor, ctx, "NO_ENCONTRADO", null));
                return respuesta(asesor, cobroId, "NO_ENCONTRADO", "NO_ENCONTRADO",
                        "Pago aún no encontrado. Puede deberse a retraso de la notificación, falta de internet o permisos del teléfono receptor. "
                                + "Consulta nuevamente en unos segundos.", null);
            }
            case VARIOS -> {
                tx.executeWithoutResult(st -> auditar(asesor, ctx, "VARIOS", null));
                return respuesta(asesor, cobroId, "VARIOS", "VARIOS",
                        "Hay más de una operación con ese monto y código. No se eligió ninguna automáticamente. Indica hace cuántos minutos "
                                + "se hizo el pago; si sigue sin resolverse, deja el cobro pendiente y pide revisión operativa.", null);
            }
            case RECEPTOR_NO_AUTORIZADO -> {
                tx.executeWithoutResult(st -> auditar(asesor, ctx, "RECEPTOR_NO_AUTORIZADO", null));
                return respuesta(asesor, cobroId, "RECEPTOR_NO_AUTORIZADO", "RECEPTOR_NO_AUTORIZADO",
                        "La operación encontrada no pertenece al receptor configurado para esta agencia. No se puede usar.", null);
            }
            case CONTRATO_INESPERADO -> {
                tx.executeWithoutResult(st -> auditar(asesor, ctx, "CONTRATO_INESPERADO", null));
                return respuesta(asesor, cobroId, "ERROR", Falla.CONTRATO_INESPERADO.name(),
                        "La respuesta del proveedor no es la esperada: no se aceptó ninguna operación. Pide revisión operativa.", null);
            }
            case ERROR -> {
                Resultado r = ev.origen();
                tx.executeWithoutResult(st -> auditar(asesor, ctx, r.falla().name(), null));
                return respuesta(asesor, cobroId, "ERROR", r.falla().name(), mensajeDeFalla(r), r.esperaSegundos());
            }
            default -> {
                return persistir(asesor, cobroId, ctx, ev.candidato(), monto, codigo);
            }
        }
    }

    private static String mensajeDeFalla(Resultado r) {
        return switch (r.falla()) {
            case SIN_CONFIGURACION -> "La verificación Yape de esta agencia no está configurada.";
            case CREDENCIAL_INVALIDA -> "La llave de NotiPagos no es válida. Avisa al administrador; no se simula ningún éxito.";
            case PLAN_SIN_PERMISO -> "El plan de NotiPagos está suspendido o no incluye esta consulta. Avisa al administrador.";
            case LIMITE -> "Límite de consultas alcanzado. Espera "
                    + (r.esperaSegundos() == null ? "unos segundos" : r.esperaSegundos() + " segundos") + " y consulta nuevamente.";
            case TIMEOUT -> "NotiPagos no respondió a tiempo. Lo ya verificado se conserva; consulta nuevamente.";
            case ERROR_HTTP, CONEXION -> "No se pudo consultar a NotiPagos ahora. Lo ya verificado se conserva; consulta nuevamente en un momento.";
            case RESPUESTA_INVALIDA, CONTRATO_INESPERADO -> "La respuesta del proveedor no es la esperada: no se aceptó ninguna operación.";
            case LOCAL_NO_AUTORIZADO -> "La llave no puede consultar el local configurado para esta agencia. Avisa al administrador.";
            case PETICION_INVALIDA -> "El proveedor rechazó la consulta. Revisa el monto y el código.";
        };
    }

    /**
     * Transacción corta y atómica: reserva la evidencia (la unicidad de PostgreSQL decide ante la concurrencia) y crea el
     * componente confirmado. Repetir la MISMA verificación sobre el mismo cobro devuelve lo ya persistido.
     */
    private VerificacionYape persistir(Perfil asesor, UUID cobroId, Contexto ctx, Candidato k, BigDecimal monto, String codigo) {
        record Salida(String resultado, String codigo, String mensaje, UUID evidenciaId) { }
        Salida salida = tx.execute(st -> {
            CobroFila cobro = pagos.bloquearCobro(cobroId)
                    .orElseThrow(() -> new PrestamoException(Codigo.COBRO_NO_ENCONTRADO, "El cobro indicado no existe."));
            if (!cobro.creadoPor().equals(asesor.getId()) || !"ABIERTO".equals(cobro.estado())) {
                throw new PrestamoException(Codigo.COBRO_CERRADO, "El cobro ya no admite nuevas operaciones.");
            }
            // El receptor de la agencia no debe haber cambiado durante la consulta.
            ReceptorFila actual = yape.receptorDeAgencia(ctx.prestamo().agenciaId()).orElse(null);
            if (actual == null || !actual.id().equals(ctx.receptor().id()) || !actual.activo()) {
                throw new PrestamoException(Codigo.YAPE_EVIDENCIA_INVALIDA, "El receptor de la agencia cambió durante la verificación. Consulta nuevamente.");
            }
            boolean real = ctx.modo() == Modo.REAL;
            String proveedor = real ? "NOTIPAGOS" : "SIMULACION";
            String negocio = k.negocioExternoId();
            Optional<UUID> nueva = yape.reservarEvidencia(proveedor, ctx.modo().name(), negocio, k.pagoExternoId(), k.hashUnico(),
                    ctx.receptor().id(), k.monto(), k.remitente(), k.codigoSeg(), k.fechaNotif(), k.recibidoAt(), asesor.getId(),
                    ctx.prestamo().agenciaId(), ctx.prestamo().id(), cobroId);
            if (nueva.isEmpty()) {
                Optional<EvidenciaFila> previa = yape.evidenciaPorIdentidad(proveedor, negocio, k.pagoExternoId())
                        .or(() -> yape.evidenciaPorHuella(proveedor, negocio, k.hashUnico()));
                boolean misma = previa.isPresent() && previa.get().cobroId().equals(cobroId)
                        && previa.get().monto().compareTo(monto) == 0 && previa.get().componenteId() != null;
                auditar(asesor, ctx, misma ? "REPETIDA" : "YA_UTILIZADA", previa.map(EvidenciaFila::id).orElse(null));
                return misma
                        ? new Salida("VERIFICADO", "VERIFICADO", "Esa operación ya estaba verificada en este cobro.", previa.get().id())
                        : new Salida("YA_UTILIZADO", "YA_UTILIZADO", "Esta operación ya fue utilizada en otro cobro y no puede aplicarse otra vez.", null);
            }
            String referencia = (real ? "NP-" : "") + k.pagoExternoId();
            yape.crearComponenteVerificado(cobroId, monto, referencia, !real, nueva.get(), asesor.getId());
            auditar(asesor, ctx, "VERIFICADO", nueva.get());
            return new Salida("VERIFICADO", "VERIFICADO",
                    "Verificado, pendiente de aplicar. Presiona «Confirmar pago» para registrar el abono.", nueva.get());
        });
        return respuesta(asesor, cobroId, salida.resultado(), salida.codigo(), salida.mensaje(), null);
    }

    private void auditar(Perfil asesor, Contexto ctx, String resultado, UUID evidenciaId) {
        yape.auditar(asesor.getId(), ctx.prestamo().agenciaId(), ctx.prestamo().id(), ctx.cobro().id(), ctx.receptor().id(),
                ctx.modo().name(), resultado, evidenciaId);
    }

    private VerificacionYape respuesta(Perfil asesor, UUID cobroId, String resultado, String codigo, String mensaje, Integer espera) {
        return new VerificacionYape(resultado, codigo, mensaje, espera, cobros.consultar(asesor, cobroId));
    }
}
