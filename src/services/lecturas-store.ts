import { useSyncExternalStore } from 'react';
import { bytesDe, coincidencias, mismosBytes } from './duplicados';
import { pagosApi, type LecturaSelladaApi } from './pagos-api';
import { PrestamoApiError } from './prestamos-api';

/*
 * Capturas de vouchers y su lectura SOLO EN MEMORIA: sobreviven al cambiar de pantalla y se pierden al recargar la página o
 * cambiar de usuario. No usar localStorage ni sessionStorage: son datos personales y el requisito es no guardarlos.
 */
export interface Lectura {
  id: string;
  prestamoId: string;
  archivo: File;
  url: string | null;
  leidaEn: Date;
  estado: 'leyendo' | 'lista' | 'error';
  datos?: LecturaSelladaApi;
  error?: PrestamoApiError;
}

/** Captura que se canceló al subirla por ser la misma evidencia que otra. */
export interface Rechazo {
  id: string;
  prestamoId: string;
  archivo: string;
  motivo: string;
  coincidencias: string[];
}

let lecturas: readonly Lectura[] = [];
let rechazos: readonly Rechazo[] = [];
const contenidos = new Map<string, Promise<Uint8Array>>();
let dueno: string | null = null;
let siguiente = 0;
const oyentes = new Set<() => void>();

function publicar(nuevas: readonly Lectura[]) {
  lecturas = nuevas;
  oyentes.forEach((o) => o());
}
const liberar = (l: Lectura) => { if (l.url) URL.revokeObjectURL?.(l.url); };

/** Si la lectura ya se quitó (o cambió el usuario), la respuesta que llega tarde se descarta. */
const actualizar = (id: string, cambios: Partial<Lectura>) => publicar(lecturas.map((l) => (l.id === id ? { ...l, ...cambios } : l)));

const orden = (l: Lectura) => Number(l.id.slice(1));
const vigente = (id: string) => lecturas.some((l) => l.id === id);

function rechazar(l: Lectura, motivo: string, coincidencias: string[] = []) {
  if (!vigente(l.id)) return;
  rechazos = [...rechazos, { id: l.id, prestamoId: l.prestamoId, archivo: l.archivo.name, motivo, coincidencias }];
  liberar(l);
  contenidos.delete(l.id);
  publicar(lecturas.filter((x) => x.id !== l.id));
}

/** Primer filtro: el mismo archivo, aunque sea una copia con otro nombre, no llega a leerse. */
async function revisarArchivo(l: Lectura) {
  const propio = await contenidos.get(l.id)!;
  for (const otra of lecturas.filter((x) => x.prestamoId === l.prestamoId && orden(x) < orden(l))) {
    const contenido = await contenidos.get(otra.id);
    if (contenido && mismosBytes(propio, contenido)) {
      rechazar(l, `Es el mismo archivo que «${otra.archivo.name}», que ya está en la lista.`);
      return;
    }
  }
  if (vigente(l.id)) pedir(l);
}

function pedir(l: Lectura) {
  pagosApi.leerVoucher(l.prestamoId, l.archivo)
    .then((datos) => { actualizar(l.id, { estado: 'lista', datos }); revisarDatos(l.id); })
    .catch((e: unknown) => {
      const error = e instanceof PrestamoApiError ? e : new PrestamoApiError('DESCONOCIDO', 'No se pudo leer el archivo.');
      // Ya respalda un pago registrado: no se queda en la lista.
      if (error.codigo === 'VOUCHER_DUPLICADO') rechazar(l, error.message);
      else actualizar(l.id, { estado: 'error', error });
    });
}

/** Segundo filtro: otra foto del mismo pago. Se conserva la que se subió primero. */
function revisarDatos(id: string) {
  const nueva = lecturas.find((l) => l.id === id);
  if (!nueva?.datos) return;
  for (const otra of lecturas) {
    if (otra.id === id || otra.prestamoId !== nueva.prestamoId || !otra.datos) continue;
    const iguales = coincidencias(nueva.datos.lectura, otra.datos.lectura);
    if (!iguales) continue;
    const [primera, segunda] = orden(otra) < orden(nueva) ? [otra, nueva] : [nueva, otra];
    rechazar(segunda, `Sus datos son los mismos que los de «${primera.archivo.name}»: es la misma operación.`, iguales);
    return;
  }
}

export const lecturasStore = {
  leer(prestamoId: string, archivo: File) {
    const l: Lectura = { id: `l${++siguiente}`, prestamoId, archivo, url: URL.createObjectURL?.(archivo) ?? null, leidaEn: new Date(), estado: 'leyendo' };
    contenidos.set(l.id, bytesDe(archivo));
    publicar([l, ...lecturas]);
    revisarArchivo(l).catch(() => pedir(l));
    return l.id;
  },
  reintentar(id: string) {
    const l = lecturas.find((x) => x.id === id);
    if (!l) return;
    actualizar(id, { estado: 'leyendo', error: undefined });
    pedir(l);
  },
  quitar(id: string) {
    lecturas.filter((l) => l.id === id).forEach(liberar);
    contenidos.delete(id);
    publicar(lecturas.filter((l) => l.id !== id));
  },
  descartarRechazo(id: string) {
    rechazos = rechazos.filter((r) => r.id !== id);
    publicar([...lecturas]);
  },
  /** Quita todas las capturas de un préstamo (después de asociar su pago). */
  vaciar(prestamoId: string) {
    lecturas.filter((l) => l.prestamoId === prestamoId).forEach((l) => { liberar(l); contenidos.delete(l.id); });
    rechazos = rechazos.filter((r) => r.prestamoId !== prestamoId);
    publicar(lecturas.filter((l) => l.prestamoId !== prestamoId));
  },
  /** Las lecturas son de quien las hizo: al cerrar sesión o entrar otra persona se borran. */
  usarSesion(usuarioId: string | null) {
    if (usuarioId === dueno) return;
    dueno = usuarioId;
    lecturas.forEach(liberar);
    contenidos.clear();
    rechazos = [];
    publicar([]);
  }
};

const suscribir = (o: () => void) => { oyentes.add(o); return () => { oyentes.delete(o); }; };
export const useLecturas = () => useSyncExternalStore(suscribir, () => lecturas);
export const useRechazos = () => useSyncExternalStore(suscribir, () => rechazos);
