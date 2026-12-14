package com.nexora.backend.pagos.voucher;

import com.nexora.backend.prestamos.excepciones.PrestamoException;
import com.nexora.backend.prestamos.excepciones.PrestamoException.Codigo;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

/** Validación del archivo de una captura: tamaño y tipo real por firma (el nombre y el Content-Type del navegador no se creen). */
final class ArchivoVoucher {

    static final long MAX_BYTES = 5L * 1024 * 1024;

    private ArchivoVoucher() {
    }

    /** @return image/png, image/jpeg o application/pdf */
    static String tipoValidado(byte[] b) {
        if (b == null || b.length == 0) {
            throw new PrestamoException(Codigo.VOUCHER_ARCHIVO_INVALIDO, "El archivo está vacío.");
        }
        if (b.length > MAX_BYTES) {
            throw new PrestamoException(Codigo.VOUCHER_ARCHIVO_INVALIDO, "El archivo supera el máximo de 5 MB.");
        }
        String tipo = detectar(b);
        if (tipo == null) {
            throw new PrestamoException(Codigo.VOUCHER_ARCHIVO_INVALIDO, "Formato no admitido: solo imágenes PNG o JPG, o PDF.");
        }
        return tipo;
    }

    static String detectar(byte[] b) {
        if (b.length >= 8 && (b[0] & 0xFF) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G' && b[4] == 0x0D && b[5] == 0x0A) {
            return "image/png";
        }
        if (b.length >= 3 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF) {
            return "image/jpeg";
        }
        if (b.length >= 5 && b[0] == '%' && b[1] == 'P' && b[2] == 'D' && b[3] == 'F' && b[4] == '-') {
            return "application/pdf";
        }
        return null;
    }

    static String sha256(byte[] b) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(b));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
