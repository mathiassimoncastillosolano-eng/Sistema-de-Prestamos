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

    private final PagoRepositorio pagosRepo;
    private final PrestamoConsultaServicio consultas;
    private final LectorVoucherOpenAI lector;
    private final FirmaVoucher firma;
    private final Clock reloj;

    public LecturaVoucherServicio(PagoRepositorio pagosRepo, PrestamoConsultaServicio consultas, LectorVoucherOpenAI lector,
                                  FirmaVoucher firma, Clock reloj) {
        this.pagosRepo = pagosRepo;
        this.consultas = consultas;
        this.lector = lector;
        this.firma = firma;
        this.reloj = reloj;
    }

    public LecturaSellada leer(Perfil asesor, UUID prestamoId, byte[] contenido) {
        PrestamoBase prestamo = pagosRepo.prestamo(prestamoId)
                .orElseThrow(() -> new PrestamoException(Codigo.PRESTAMO_NO_ENCONTRADO, "El préstamo indicado no existe."));
        PagoServicio.exigirOperar(asesor, prestamo);
        if (EstadoCliente.EXTRAJUDICIAL.equals(consultas.estadoCliente(prestamo.clienteId()))) {
            throw EstadoClienteServicio.rechazoExtrajudicial();
        }
        String tipo = ArchivoVoucher.tipoValidado(contenido);
        LecturaVoucher lectura = lector.leer(contenido, tipo);
        String huella = ArchivoVoucher.sha256(contenido);
        String sello = firma.sellar(new Sellos.Lectura(Sellos.LECTURA, reloj.millis() + VIGENCIA.toMillis(), prestamoId, asesor.getId(),
                huella, lectura));
        return new LecturaSellada(lectura, huella, RevisionLectura.faltantes(lectura), sello);
    }
}
