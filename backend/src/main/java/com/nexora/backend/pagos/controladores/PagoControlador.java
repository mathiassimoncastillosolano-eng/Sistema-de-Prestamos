package com.nexora.backend.pagos.controladores;

import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.lectura.LecturaVoucher;
import com.nexora.backend.pagos.lectura.LecturaVoucherServicio;
import com.nexora.backend.pagos.dto.PagoDtos.CobroRespuesta;
import com.nexora.backend.pagos.dto.PagoDtos.ComprobanteRespuesta;
import com.nexora.backend.pagos.dto.PagoDtos.PagoListado;
import com.nexora.backend.pagos.dto.PagoDtos.PagoRegistrado;
import com.nexora.backend.pagos.dto.PagoDtos.SolicitudComponente;
import com.nexora.backend.pagos.dto.PagoDtos.SolicitudConfirmarCobro;
import com.nexora.backend.pagos.dto.PagoDtos.SolicitudConfirmarVoucher;
import com.nexora.backend.pagos.dto.PagoDtos.SolicitudVerificarYape;
import com.nexora.backend.pagos.dto.PagoDtos.VerificacionYape;
import com.nexora.backend.pagos.dto.PagoDtos.YapeReceptorVista;
import com.nexora.backend.pagos.dto.PagoDtos.VistaPrevia;
import com.nexora.backend.pagos.dto.PagoDtos.VoucherRespuesta;
import com.nexora.backend.pagos.servicios.CobroServicio;
import com.nexora.backend.pagos.servicios.PagoServicio;
import com.nexora.backend.pagos.servicios.VoucherServicio;
import com.nexora.backend.pagos.yape.VerificacionYapeServicio;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/**
 * Pagos SIMULADOS de préstamos: vista previa, cobro combinado, voucher y comprobantes. La autenticación y el CSRF los
 * resuelve la cadena de seguridad; los permisos de escritura (asesor de la sucursal del préstamo) los aplican los servicios.
 */
@RestController
@RequestMapping("/api")
public class PagoControlador {

    private static final String ATRIBUTO_PERFIL = "nexora.perfil";

    private final PagoServicio pagos;
    private final CobroServicio cobros;
    private final VoucherServicio vouchers;
    private final VerificacionYapeServicio yape;
    private final LecturaVoucherServicio lecturas;

    public PagoControlador(PagoServicio pagos, CobroServicio cobros, VoucherServicio vouchers, VerificacionYapeServicio yape,
                          LecturaVoucherServicio lecturas) {
        this.pagos = pagos;
        this.cobros = cobros;
        this.vouchers = vouchers;
        this.yape = yape;
        this.lecturas = lecturas;
    }

    @GetMapping("/prestamos/{id}/pagos/vista-previa")
    public VistaPrevia vistaPrevia(HttpServletRequest request, @PathVariable UUID id,
                                   @RequestParam(required = false) Integer hastaCuota,
                                   @RequestParam(required = false) BigDecimal importe,
                                   @RequestParam(required = false) LocalDate fecha) {
        return pagos.previsualizar(perfilDe(request), id, hastaCuota, importe, fecha);
    }

    @GetMapping("/prestamos/{id}/pagos")
    public List<PagoListado> listar(HttpServletRequest request, @PathVariable UUID id) {
        return pagos.listar(perfilDe(request), id);
    }

    @GetMapping("/pagos/{pagoId}/comprobante")
    public ComprobanteRespuesta comprobante(HttpServletRequest request, @PathVariable UUID pagoId) {
        return pagos.comprobante(perfilDe(request), pagoId);
    }

    // ---- cobro combinado

    @PostMapping("/prestamos/{id}/cobros")
    public CobroRespuesta abrirCobro(HttpServletRequest request, @PathVariable UUID id) {
        return cobros.abrirORecuperar(perfilDe(request), id);
    }

    @GetMapping("/cobros/{cobroId}")
    public CobroRespuesta cobro(HttpServletRequest request, @PathVariable UUID cobroId) {
        return cobros.consultar(perfilDe(request), cobroId);
    }

    @PostMapping("/cobros/{cobroId}/componentes")
    public ResponseEntity<CobroRespuesta> agregarComponente(HttpServletRequest request, @PathVariable UUID cobroId,
                                                            @RequestBody SolicitudComponente solicitud) {
        return ResponseEntity.status(HttpStatus.CREATED).body(cobros.agregarComponente(perfilDe(request), cobroId, solicitud));
    }

    /** Cuerpo: {"resultado":"CONFIRMADO"|"CANCELADO"|"FALLIDO"}. «CONFIRMADO» es la acción explícita «simular confirmación». */
    @PostMapping("/cobros/{cobroId}/componentes/{componenteId}/resolver")
    public CobroRespuesta resolver(HttpServletRequest request, @PathVariable UUID cobroId, @PathVariable UUID componenteId,
                                   @RequestBody Map<String, String> cuerpo) {
        return cobros.resolverComponente(perfilDe(request), cobroId, componenteId, cuerpo == null ? null : cuerpo.get("resultado"));
    }

    /** Receptor, QR (demo o real) y modo de verificación Yape para el préstamo. Autorizado por agencia. */
    @GetMapping("/prestamos/{id}/yape")
    public YapeReceptorVista yapeReceptor(HttpServletRequest request, @PathVariable UUID id) {
        return yape.receptor(perfilDe(request), id);
    }

    /**
     * Verifica UN Yape con el monto realmente transferido y el código de 3 dígitos. Es POST (con CSRF): monto y código nunca
     * viajan en una URL. Verificar NO aplica a la deuda; eso ocurre solo en /confirmar.
     */
    @PostMapping("/cobros/{cobroId}/yape/verificar")
    public VerificacionYape verificarYape(HttpServletRequest request, @PathVariable UUID cobroId,
                                          @RequestBody SolicitudVerificarYape solicitud) {
        return yape.verificar(perfilDe(request), cobroId, solicitud);
    }

    @PostMapping("/cobros/{cobroId}/cancelar")
    public CobroRespuesta cancelar(HttpServletRequest request, @PathVariable UUID cobroId) {
        return cobros.cancelar(perfilDe(request), cobroId);
    }

    @PostMapping("/cobros/{cobroId}/confirmar")
    public PagoRegistrado confirmar(HttpServletRequest request, @PathVariable UUID cobroId,
                                    @RequestBody SolicitudConfirmarCobro solicitud) {
        return cobros.confirmar(perfilDe(request), cobroId, solicitud);
    }

    // ---- voucher

    @PostMapping(path = "/prestamos/{id}/vouchers", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<VoucherRespuesta> subir(HttpServletRequest request, @PathVariable UUID id,
                                                  @RequestPart("archivo") MultipartFile archivo) throws IOException {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(vouchers.subir(perfilDe(request), id, archivo.getOriginalFilename(), archivo.getBytes()));
    }

    /** Lee el archivo con IA y devuelve sus datos. No guarda nada ni registra pagos. */
    @PostMapping(path = "/prestamos/{id}/vouchers/lectura", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public LecturaVoucher leer(HttpServletRequest request, @PathVariable UUID id,
                               @RequestPart("archivo") MultipartFile archivo) throws IOException {
        return lecturas.leer(perfilDe(request), id, archivo.getBytes());
    }

    @GetMapping("/prestamos/{id}/vouchers")
    public List<VoucherRespuesta> vouchersDe(HttpServletRequest request, @PathVariable UUID id) {
        return vouchers.deUnPrestamo(perfilDe(request), id);
    }

    @GetMapping("/vouchers/{voucherId}")
    public VoucherRespuesta voucher(HttpServletRequest request, @PathVariable UUID voucherId) {
        return vouchers.obtener(perfilDe(request), voucherId);
    }

    @GetMapping("/vouchers/{voucherId}/archivo")
    public ResponseEntity<Resource> archivo(HttpServletRequest request, @PathVariable UUID voucherId) {
        Perfil perfil = perfilDe(request);
        Resource recurso = vouchers.archivo(perfil, voucherId);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(vouchers.contentType(perfil, voucherId)))
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"voucher\"")
                .header("X-Content-Type-Options", "nosniff")
                .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                .body(recurso);
    }

    @PostMapping("/vouchers/{voucherId}/confirmar")
    public PagoRegistrado confirmarVoucher(HttpServletRequest request, @PathVariable UUID voucherId,
                                           @RequestBody SolicitudConfirmarVoucher solicitud) {
        return vouchers.confirmar(perfilDe(request), voucherId, solicitud);
    }

    @PostMapping("/vouchers/{voucherId}/descartar")
    public VoucherRespuesta descartar(HttpServletRequest request, @PathVariable UUID voucherId) {
        return vouchers.descartar(perfilDe(request), voucherId);
    }

    private static Perfil perfilDe(HttpServletRequest request) {
        Object atributo = request.getAttribute(ATRIBUTO_PERFIL);
        if (!(atributo instanceof Perfil perfil)) {
            throw new PrestamoException(PrestamoException.Codigo.SIN_PERMISO, "No se pudo identificar al usuario de la sesión.", Map.of());
        }
        return perfil;
    }
}
