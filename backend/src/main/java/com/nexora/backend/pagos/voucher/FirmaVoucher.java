package com.nexora.backend.pagos.voucher;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.Base64;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Sella con HMAC-SHA256 lo que el servidor ya comprobó (lo que leyó la IA, lo que confirmó NotiPagos) para que el navegador lo
 * devuelva en el paso siguiente SIN poder cambiarlo: el monto y los datos del Yape no son editables.
 *
 * <p>La llave es aleatoria y vive solo en memoria de este proceso: no se configura ni se guarda. Si el servidor se reinicia,
 * los sellos pendientes dejan de valer y el asesor vuelve a leer las capturas (nada se había registrado todavía).
 */
@Component
public class FirmaVoucher {

    private static final Base64.Encoder B64 = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder D64 = Base64.getUrlDecoder();

    private final ObjectMapper json = new ObjectMapper()
            .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);
    private final byte[] llave;
    private final Clock reloj;

    @Autowired
    public FirmaVoucher(Clock reloj) {
        this(reloj, aleatoria());
    }

    FirmaVoucher(Clock reloj, byte[] llave) {
        this.reloj = reloj;
        this.llave = llave.clone();
    }

    private static byte[] aleatoria() {
        byte[] b = new byte[32];
        new SecureRandom().nextBytes(b);
        return b;
    }

    /** Contenido sellado: tipo (para no confundir sellos de distintos pasos) y caducidad (epoch en milisegundos). */
    public interface Sellable {
        String tipo();

        long vence();
    }

    public String sellar(Sellable contenido) {
        try {
            String cuerpo = B64.encodeToString(json.writeValueAsBytes(contenido));
            return cuerpo + "." + B64.encodeToString(hmac(cuerpo));
        } catch (IOException e) {
            throw new IllegalStateException("No se pudo sellar el contenido.", e);
        }
    }

    /**
     * @throws PrestamoException VOUCHER_SELLO_INVALIDO si el sello fue alterado o es de otro paso, VOUCHER_VERIFICACION_VENCIDA si caducó
     */
    public <T extends Sellable> T abrir(String sello, Class<T> clase, String tipoEsperado) {
        if (sello == null) {
            throw invalido();
        }
        int punto = sello.indexOf('.');
        if (punto <= 0 || punto != sello.lastIndexOf('.')) {
            throw invalido();
        }
        String cuerpo = sello.substring(0, punto);
        byte[] firma;
        try {
            firma = D64.decode(sello.substring(punto + 1));
        } catch (IllegalArgumentException e) {
            throw invalido();
        }
        if (!MessageDigest.isEqual(firma, hmac(cuerpo))) {
            throw invalido();
        }
        T t;
        try {
            t = json.readValue(D64.decode(cuerpo), clase);
        } catch (IOException | IllegalArgumentException e) {
            throw invalido();
        }
        if (!tipoEsperado.equals(t.tipo())) {
            throw invalido();
        }
        if (reloj.millis() >= t.vence()) {
            throw new PrestamoException(Codigo.VOUCHER_VERIFICACION_VENCIDA,
                    "Pasó demasiado tiempo desde la lectura o la verificación. Vuelve a subir las capturas y verifica otra vez.");
        }
        return t;
    }

    private byte[] hmac(String cuerpo) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(llave, "HmacSHA256"));
            return mac.doFinal(cuerpo.getBytes(StandardCharsets.US_ASCII));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static PrestamoException invalido() {
        return new PrestamoException(Codigo.VOUCHER_SELLO_INVALIDO,
                "Los datos del voucher no son los que leyó o verificó el sistema. Vuelve a subir las capturas.");
    }
}
