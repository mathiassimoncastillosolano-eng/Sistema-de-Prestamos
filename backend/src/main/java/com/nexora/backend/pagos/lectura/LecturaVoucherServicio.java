package com.nexora.backend.pagos.lectura;

import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PrestamoBase;
import com.nexora.backend.pagos.servicios.PagoServicio;
import com.nexora.backend.pagos.servicios.VoucherServicio;
import com.nexora.backend.prestamos.dominio.EstadoCliente;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import com.nexora.backend.prestamos.servicios.EstadoClienteServicio;
import com.nexora.backend.prestamos.servicios.PrestamoConsultaServicio;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * Lee un voucher con IA. SOLO consulta: no escribe en la base de datos ni en disco (por eso usa el cálculo de estado de
 * solo lectura y no {@code exigirNoExtrajudicial}, que guarda el estado). Tampoco abre una transacción: no se retiene una
 * conexión mientras responde la IA.
 */
@Service
public class LecturaVoucherServicio {

    private final PagoRepositorio pagosRepo;
    private final PrestamoConsultaServicio consultas;
    private final LectorVoucherOpenAI lector;

    public LecturaVoucherServicio(PagoRepositorio pagosRepo, PrestamoConsultaServicio consultas, LectorVoucherOpenAI lector) {
        this.pagosRepo = pagosRepo;
        this.consultas = consultas;
        this.lector = lector;
    }

    public LecturaVoucher leer(Perfil asesor, UUID prestamoId, byte[] contenido) {
        PrestamoBase prestamo = pagosRepo.prestamo(prestamoId)
                .orElseThrow(() -> new PrestamoException(Codigo.PRESTAMO_NO_ENCONTRADO, "El préstamo indicado no existe."));
        PagoServicio.exigirOperar(asesor, prestamo);
        if (EstadoCliente.EXTRAJUDICIAL.equals(consultas.estadoCliente(prestamo.clienteId()))) {
            throw EstadoClienteServicio.rechazoExtrajudicial();
        }
        if (contenido == null || contenido.length == 0) {
            throw new PrestamoException(Codigo.VOUCHER_ARCHIVO_INVALIDO, "El archivo está vacío.");
        }
        if (contenido.length > VoucherServicio.MAX_BYTES) {
            throw new PrestamoException(Codigo.VOUCHER_ARCHIVO_INVALIDO, "El archivo supera el máximo de 5 MB.");
        }
        VoucherServicio.Archivo tipo = VoucherServicio.detectar(contenido);
        if (tipo == null) {
            throw new PrestamoException(Codigo.VOUCHER_ARCHIVO_INVALIDO, "Formato no admitido: solo imágenes PNG o JPG, o PDF.");
        }
        return lector.leer(contenido, tipo.tipo());
    }
}
