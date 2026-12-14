package com.nexora.backend.pagos.voucher;

import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.lectura.LectorVoucherOpenAI;
import com.nexora.backend.pagos.lectura.LecturaVoucher;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PrestamoBase;
import com.nexora.backend.pagos.servicios.PagoServicio;
import com.nexora.backend.pagos.voucher.VoucherDtos.LecturaSellada;
import com.nexora.backend.prestamos.dominio.EstadoCliente;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import com.nexora.backend.prestamos.servicios.EstadoClienteServicio;
import com.nexora.backend.prestamos.servicios.PrestamoConsultaServicio;
import java.time.Clock;
import java.time.Duration;
import java.time.ZoneId;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * Lee una captura con IA y sella lo leído. SOLO consulta: no escribe en la base de datos ni en disco (por eso usa el cálculo de
 * estado de solo lectura y no {@code exigirNoExtrajudicial}, que guarda el estado). Tampoco abre una transacción: no se retiene
 * una conexión mientras responde la IA. La imagen no se guarda: solo su huella SHA-256 viaja en el sello.
 */
@Service
public class LecturaVoucherServicio {

    /** Tiempo para verificar una captura después de leerla. */
    static final Duration VIGENCIA = Duration.ofMinutes(30);
    private static final ZoneId LIMA = ZoneId.of("America/Lima");

    private final PagoRepositorio pagosRepo;
    private final PrestamoConsultaServicio consultas;
    private final LectorVoucherOpenAI lector;
    private final FirmaVoucher firma;
    private final Clock reloj;
    private final VoucherOperacionRepositorio operaciones;

    public LecturaVoucherServicio(PagoRepositorio pagosRepo, PrestamoConsultaServicio consultas, LectorVoucherOpenAI lector,
                                  FirmaVoucher firma, Clock reloj,
                                  VoucherOperacionRepositorio operaciones) {
        this.pagosRepo = pagosRepo;
        this.consultas = consultas;
        this.lector = lector;
        this.firma = firma;
        this.reloj = reloj;
        this.operaciones = operaciones;
    }

    public LecturaSellada leer(Perfil asesor, UUID prestamoId, byte[] contenido) {
        PrestamoBase prestamo = pagosRepo.prestamo(prestamoId)
                .orElseThrow(() -> new PrestamoException(Codigo.PRESTAMO_NO_ENCONTRADO, "El préstamo indicado no existe."));
        PagoServicio.exigirOperar(asesor, prestamo);
        if (EstadoCliente.EXTRAJUDICIAL.equals(consultas.estadoCliente(prestamo.clienteId()))) {
            throw EstadoClienteServicio.rechazoExtrajudicial();
        }
        String tipo = ArchivoVoucher.tipoValidado(contenido);
        String huella = ArchivoVoucher.sha256(contenido);
        // El mismo archivo (aunque cambie de nombre) no se vuelve a leer: se rechaza al instante.
        operaciones.usoPorArchivo(huella).ifPresent(comprobante -> {
            throw repetida("Esta captura ya respalda el pago " + comprobante + ": no se puede usar otra vez.");
        });
        LecturaVoucher lectura = lector.leer(contenido, tipo);
        exigirOperacionNueva(lectura);
        String sello = firma.sellar(new Sellos.Lectura(Sellos.LECTURA, reloj.millis() + VIGENCIA.toMillis(), prestamoId, asesor.getId(),
                huella, lectura));
        return new LecturaSellada(lectura, huella, RevisionLectura.faltantes(lectura), sello);
    }

    /**
     * Otra foto o copia del mismo pago: coinciden monto, fecha, hora y el código de seguridad (Yape) o el n.º de operación
     * (otros medios).
     */
    private void exigirOperacionNueva(LecturaVoucher l) {
        if (!RevisionLectura.faltantes(l).isEmpty()) {
            return;
        }
        String codigo = RevisionLectura.esYape(l) ? RevisionLectura.codigo(l) : null;
        String numero = codigo == null ? RevisionLectura.numeroOperacion(l) : null;
        if (codigo == null && numero == null) {
            return;
        }
        operaciones.usoExistente(null, null, RevisionLectura.monto(l), codigo, numero,
                RevisionLectura.fechaHora(l).atZone(LIMA).toOffsetDateTime(), null).ifPresent(comprobante -> {
            throw repetida("Los datos de esta captura son los de un pago que ya respalda el pago " + comprobante
                    + ": es la misma evidencia.");
        });
    }

    private static PrestamoException repetida(String mensaje) {
        return new PrestamoException(Codigo.VOUCHER_DUPLICADO, mensaje);
    }
}
