/*
 * Fotos de vouchers impresos tomadas con el celular: suelen pesar más de 5 MB y medir más de lo que la lectura necesita.
 * Se reducen a JPEG en el navegador antes de subirlas. Las capturas livianas no se tocan, para que la misma captura dé
 * siempre la misma huella (así se reconoce si alguien la vuelve a subir).
 */

/** Por encima de este peso se reduce la foto. */
export const PESO_REDUCIR = 3 * 1024 * 1024;
/** Lado mayor de la foto reducida: suficiente para leer un voucher. */
const LADO_MAXIMO = 2400;

const esImagen = (f: File) => f.type === 'image/jpeg' || f.type === 'image/png' || f.type === 'image/webp';

/** Devuelve la foto reducida a JPEG si pesa más de {@link PESO_REDUCIR}; si no (o si el navegador no puede), el archivo tal cual. */
export async function prepararFoto(f: File): Promise<File> {
  if (!esImagen(f) || f.size <= PESO_REDUCIR || typeof createImageBitmap !== 'function') return f;
  try {
    const imagen = await createImageBitmap(f, { imageOrientation: 'from-image' });
    const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height));
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.round(imagen.width * escala);
    lienzo.height = Math.round(imagen.height * escala);
    const ctx = lienzo.getContext('2d');
    if (!ctx) return f;
    ctx.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
    imagen.close();
    const blob = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, 'image/jpeg', 0.86));
    if (!blob) return f;
    const nombre = f.name.replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], nombre, { type: 'image/jpeg', lastModified: f.lastModified });
  } catch {
    return f;
  }
}
