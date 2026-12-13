package com.nexora.backend.pagos.servicios;

import com.nexora.backend.autenticacion.entidades.Perfil;
import com.nexora.backend.pagos.dominio.ComprobantePago.VoucherDatos;
import com.nexora.backend.pagos.dominio.JsonSimple;
import com.nexora.backend.pagos.dominio.ValidadorVoucher;
import com.nexora.backend.pagos.dominio.ValidadorVoucher.Datos;
import com.nexora.backend.pagos.dominio.ValidadorVoucher.Esperado;
import com.nexora.backend.pagos.dominio.ValidadorVoucher.Problema;
import com.nexora.backend.pagos.dto.PagoDtos.PagoRegistrado;
import com.nexora.backend.pagos.dto.PagoDtos.SolicitudConfirmarVoucher;
import com.nexora.backend.pagos.dto.PagoDtos.VoucherRespuesta;
import com.nexora.backend.pagos.repositorios.PagoRepositorio;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.ClienteBase;
import com.nexora.backend.pagos.repositorios.PagoRepositorio.PrestamoBase;
import com.nexora.backend.pagos.repositorios.VoucherRepositorio;
import com.nexora.backend.pagos.repositorios.VoucherRepositorio.VoucherFila;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import com.nexora.backend.prestamos.servicios.EstadoClienteServicio;
import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * «Registrar pago con voucher» (SIMULADO). Subir el archivo y la lectura simulada NO registran nada: el pago solo existe
 * cuando el asesor revisa/corrige los datos y pulsa «Confirmar pago». No hay OCR ni verificación con ningún banco.
 */
@Service
public class VoucherServicio {

    public static final long MAX_BYTES = 5L * 1024 * 1024;
    private static final DateTimeFormatter ISO = DateTimeFormatter.ISO_OFFSET_DATE_TIME;
    private static final ZoneId LIMA = ZoneId.of("America/Lima");

    private final VoucherRepositorio vouchers;
    private final PagoRepositorio pagosRepo;
    private final PagoServicio pagos;
    private final EstadoClienteServicio estados;
    private final Clock reloj;
    private final Path base;

    public VoucherServicio(VoucherRepositorio vouchers, PagoRepositorio pagosRepo, PagoServicio pagos,
                           EstadoClienteServicio estados, Clock reloj,
                           @Value("${nexora.almacenamiento.vouchers:./almacenamiento/vouchers}") String directorio) {
        this.vouchers = vouchers;
        this.pagosRepo = pagosRepo;
        this.pagos = pagos;
        this.estados = estados;
        this.reloj = reloj;
        this.base = Path.of(directorio).toAbsolutePath().normalize();
    }

    public record Archivo(String tipo, String extension) { }

    /** Tipo real por firma (magic bytes); el nombre y el Content-Type declarados por el navegador no se creen. */
    public static Archivo detectar(byte[] b) {
        if (b.length >= 8 && (b[0] & 0xFF) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G' && b[4] == 0x0D && b[5] == 0x0A) {
            return new Archivo("image/png", "png");
        }
        if (b.length >= 3 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF) {
            return new Archivo("image/jpeg", "jpg");
        }
        if (b.length >= 5 && b[0] == '%' && b[1] == 'P' && b[2] == 'D' && b[3] == 'F' && b[4] == '-') {
            return new Archivo("application/pdf", "pdf");
        }
        return null;
    }

    @Transactional
    public VoucherRespuesta subir(Perfil asesor, UUID prestamoId, String nombreOriginal, byte[] contenido) {
        PrestamoBase prestamo = pagosRepo.prestamo(prestamoId)
                .orElseThrow(() -> new PrestamoException(Codigo.PRESTAMO_NO_ENCONTRADO, "El préstamo indicado no existe."));
        PagoServicio.exigirOperar(asesor, prestamo);
        // Antes de guardar nada en disco: a un cliente extrajudicial no se le reciben vouchers.
        estados.exigirNoExtrajudicial(prestamo.clienteId());
        if (contenido == null || contenido.length == 0) {
            throw new PrestamoException(Codigo.VOUCHER_ARCHIVO_INVALIDO, "El archivo está vacío.");
        }
        if (contenido.length > MAX_BYTES) {
            throw new PrestamoException(Codigo.VOUCHER_ARCHIVO_INVALIDO, "El archivo supera el máximo de 5 MB.");
        }
        Archivo tipo = detectar(contenido);
        if (tipo == null) {
            throw new PrestamoException(Codigo.VOUCHER_ARCHIVO_INVALIDO, "Formato no admitido: solo imágenes PNG o JPG, o PDF.");
        }
        String sha = sha256(contenido);
        UUID id = UUID.randomUUID();
        Path carpeta = base.resolve(prestamoId.toString());
        Path destino = carpeta.resolve(id + "." + tipo.extension()).normalize();
        if (!destino.startsWith(base)) {
            throw new PrestamoException(Codigo.VOUCHER_ARCHIVO_INVALIDO, "Ruta de almacenamiento no válida.");
        }
        try {
            Files.createDirectories(carpeta);
            Files.write(destino, contenido);
        } catch (IOException e) {
            throw new IllegalStateException("No se pudo guardar el archivo del voucher.", e);
        }
        ClienteBase cliente = pagosRepo.cliente(prestamo.clienteId()).orElseThrow();
        String nombre = limpiarNombre(nombreOriginal, tipo.extension());
        VoucherFila f = vouchers.insertar(id, prestamoId, asesor.getId(), nombre, tipo.tipo(), contenido.length, sha,
                base.relativize(destino).toString().replace('\\', '/'), lecturaSimulada(sha, cliente, prestamo));
        return aRespuesta(f);
    }

    /** Propuesta DETERMINISTA derivada de la huella del archivo: estructura compatible con una extracción futura. */
    static String lecturaSimulada(String sha, ClienteBase cliente, PrestamoBase prestamo) {
        int semilla = Integer.parseInt(sha.substring(0, 6), 16);
        BigDecimal monto = BigDecimal.valueOf(50L + (semilla % 30) * 10L).setScale(2);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("version", 1);
        m.put("origen", "SIMULADO");
        m.put("aviso", "Lectura simulada de demostración: no es OCR ni una verificación. Revísala y corrígela.");
        m.put("titularOrigen", cliente.nombre());
        m.put("destinatario", "Préstamos Castillo - " + prestamo.agenciaNombre());
        m.put("fechaHoraOperacion", null);
        m.put("monto", monto);
        m.put("moneda", "PEN");
        m.put("numeroOperacion", "SIM-" + sha.substring(0, 8).toUpperCase());
        m.put("medioPago", "YAPE");
        return JsonSimple.escribir(m);
    }

    @Transactional(readOnly = true)
    public VoucherRespuesta obtener(Perfil perfil, UUID id) {
        exigirSesion(perfil);
        return aRespuesta(vouchers.porId(id).orElseThrow(this::noExiste));
    }

    @Transactional(readOnly = true)
    public List<VoucherRespuesta> deUnPrestamo(Perfil perfil, UUID prestamoId) {
        exigirSesion(perfil);
        return vouchers.deUnPrestamo(prestamoId).stream().map(this::aRespuesta).toList();
    }

    /** Archivo original; lectura abierta a cualquier trabajador autenticado (misma política que consultar el préstamo). */
    @Transactional(readOnly = true)
    public Resource archivo(Perfil perfil, UUID id) {
        exigirSesion(perfil);
        VoucherFila f = vouchers.porId(id).orElseThrow(this::noExiste);
        Path ruta = base.resolve(f.ruta()).normalize();
        if (!ruta.startsWith(base) || !Files.isRegularFile(ruta)) {
            throw noExiste();
        }
        return new FileSystemResource(ruta);
    }

    public String contentType(Perfil perfil, UUID id) {
        exigirSesion(perfil);
        return vouchers.porId(id).orElseThrow(this::noExiste).contentType();
    }

    @Transactional
    public VoucherRespuesta descartar(Perfil asesor, UUID id) {
        VoucherFila f = vouchers.bloquear(id).orElseThrow(this::noExiste);
        PagoServicio.exigirOperar(asesor, pagosRepo.prestamo(f.prestamoId()).orElseThrow());
        if (!"SUBIDO".equals(f.estado())) {
            throw new PrestamoException(Codigo.VOUCHER_YA_PROCESADO, "El voucher ya está " + f.estado() + ".");
        }
        vouchers.descartar(id);
        return aRespuesta(vouchers.porId(id).orElseThrow());
    }

    @Transactional
    public PagoRegistrado confirmar(Perfil asesor, UUID id, SolicitudConfirmarVoucher s) {
        VoucherFila v = vouchers.bloquear(id).orElseThrow(this::noExiste);
        PrestamoBase prestamo = pagosRepo.prestamo(v.prestamoId()).orElseThrow();
        PagoServicio.exigirOperar(asesor, prestamo);
        if (s == null) {
            throw new PrestamoException(Codigo.DATOS_INVALIDOS, "Falta el cuerpo de la solicitud.");
        }
        if ("CONFIRMADO".equals(v.estado())) {
            // Reintento con la misma clave: devuelve el pago ya registrado.
            return pagos.registrar(new PagoServicio.Orden(v.prestamoId(), asesor, "VOUCHER", LocalDate.now(reloj), null,
                    BigDecimal.ONE, List.of(), s.claveIdempotencia(), null, null));
        }
        if (!"SUBIDO".equals(v.estado())) {
            throw new PrestamoException(Codigo.VOUCHER_YA_PROCESADO, "El voucher ya está " + v.estado() + ".");
        }
        // Después del reintento idempotente: un voucher ya confirmado se sigue devolviendo; uno pendiente ya no se aplica.
        estados.exigirNoExtrajudicial(prestamo.clienteId());
        if (vouchers.archivoYaConfirmado(v.sha256())) {
            throw new PrestamoException(Codigo.VOUCHER_DUPLICADO, "Este mismo archivo ya respaldó otro pago confirmado.");
        }
        LocalDateTime fechaHora = parsearFechaHora(s.fechaHoraOperacion());
        ClienteBase cliente = pagosRepo.cliente(prestamo.clienteId()).orElseThrow();
        Datos datos = new Datos(s.titularOrigen(), s.destinatario(), fechaHora, s.fechaEfectiva(), s.monto(), s.moneda(),
                s.numeroOperacion(), s.medioPago());
        List<Problema> problemas = ValidadorVoucher.validar(datos, new Esperado(cliente.nombre(), cliente.representante(),
                prestamo.agenciaNombre(), prestamo.fechaPrestamo(), LocalDate.now(reloj)));
        if (s.fechaHoraOperacion() != null && !s.fechaHoraOperacion().isBlank() && fechaHora == null) {
            problemas = new java.util.ArrayList<>(problemas);
            problemas.add(new Problema("fechaHoraOperacion", "La fecha y hora no tienen un formato válido (aaaa-mm-ddThh:mm)."));
        }
        if (!problemas.isEmpty()) {
            Map<String, Object> detalle = new LinkedHashMap<>();
            for (Problema p : problemas) {
                detalle.putIfAbsent(p.campo(), p.mensaje());
            }
            throw new PrestamoException(Codigo.VOUCHER_DATOS_INCONSISTENTES,
                    "Los datos del voucher no permiten confirmar el pago: " + problemas.get(0).mensaje(), detalle);
        }
        String referencia = s.numeroOperacion().trim();
        BigDecimal monto = s.monto().setScale(2);
        PagoRegistrado r = pagos.registrar(new PagoServicio.Orden(prestamo.id(), asesor, "VOUCHER", s.fechaEfectiva(), s.hastaCuota(),
                monto, List.of(new PagoServicio.Medio(s.medioPago(), monto, monto, referencia, null)), s.claveIdempotencia(),
                new VoucherDatos(v.archivoNombre(), s.titularOrigen().trim(), s.destinatario().trim(), s.fechaHoraOperacion(), referencia),
                "Pago con voucher (simulado)"));
        Map<String, Object> conf = new LinkedHashMap<>();
        conf.put("titularOrigen", s.titularOrigen().trim());
        conf.put("destinatario", s.destinatario().trim());
        conf.put("fechaHoraOperacion", s.fechaHoraOperacion());
        conf.put("fechaEfectiva", s.fechaEfectiva());
        conf.put("monto", monto);
        conf.put("moneda", "PEN");
        conf.put("numeroOperacion", referencia);
        conf.put("medioPago", s.medioPago());
        conf.put("declaradoPor", asesor.getId().toString());
        vouchers.confirmar(id, JsonSimple.escribir(conf), r.pagoId());
        return r;
    }

    // ------------------------------------------------------------------------------------------------ apoyo

    private VoucherRespuesta aRespuesta(VoucherFila f) {
        return new VoucherRespuesta(f.id(), f.prestamoId(), f.archivoNombre(), f.contentType(), f.tamanoBytes(),
                f.subidoEn().atZoneSameInstant(LIMA).toOffsetDateTime().withNano(0).format(ISO), f.estado(), f.pagoId(),
                f.extraccion(), f.datosConfirmados(), true);
    }

    private PrestamoException noExiste() {
        return new PrestamoException(Codigo.VOUCHER_NO_ENCONTRADO, "El voucher indicado no existe.");
    }

    private static void exigirSesion(Perfil perfil) {
        if (perfil == null) {
            throw new PrestamoException(Codigo.SIN_PERMISO, "No se pudo identificar al usuario de la sesión.");
        }
    }

    private static LocalDateTime parsearFechaHora(String texto) {
        if (texto == null || texto.isBlank()) {
            return null;
        }
        try {
            return LocalDateTime.parse(texto.trim());
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    private static String limpiarNombre(String original, String extension) {
        String n = original == null ? "" : original.replaceAll("[^\\p{L}\\p{N} ._-]", "_").trim();
        if (n.isEmpty() || n.length() > 120) {
            n = "voucher." + extension;
        }
        return n;
    }

    private static String sha256(byte[] b) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(b));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
