import { useSyncExternalStore } from 'react';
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

let lecturas: readonly Lectura[] = [];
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

function pedir(l: Lectura) {
  pagosApi.leerVoucher(l.prestamoId, l.archivo)
    .then((datos) => actualizar(l.id, { estado: 'lista', datos }))
    .catch((e: unknown) => actualizar(l.id, { estado: 'error', error: e instanceof PrestamoApiError ? e : new PrestamoApiError('DESCONOCIDO', 'No se pudo leer el archivo.') }));
}

export const lecturasStore = {
  leer(prestamoId: string, archivo: File) {
    const l: Lectura = { id: `l${++siguiente}`, prestamoId, archivo, url: URL.createObjectURL?.(archivo) ?? null, leidaEn: new Date(), estado: 'leyendo' };
    publicar([l, ...lecturas]);
    pedir(l);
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
    publicar(lecturas.filter((l) => l.id !== id));
  },
  /** Quita todas las capturas de un préstamo (después de asociar su pago). */
  vaciar(prestamoId: string) {
    lecturas.filter((l) => l.prestamoId === prestamoId).forEach(liberar);
    publicar(lecturas.filter((l) => l.prestamoId !== prestamoId));
  },
  /** Las lecturas son de quien las hizo: al cerrar sesión o entrar otra persona se borran. */
  usarSesion(usuarioId: string | null) {
    if (usuarioId === dueno) return;
    dueno = usuarioId;
    lecturas.forEach(liberar);
    publicar([]);
  }
};

const suscribir = (o: () => void) => { oyentes.add(o); return () => { oyentes.delete(o); }; };
export const useLecturas = () => useSyncExternalStore(suscribir, () => lecturas);
