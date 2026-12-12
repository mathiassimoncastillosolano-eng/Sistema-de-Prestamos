import { useEffect, useState } from 'react';
import { BRAND } from '@/lib/config';

/* Símbolo «P» redibujado en vector para poder animarlo (la marca estática sigue saliendo de /public/brand). */
const PE = 'M72 72C72 46 90 30 116 30H286C398 30 472 104 472 207C472 311 396 386 290 386H156V440C156 458 144 470 126 470H72Z M156 114V304H290C345 304 382 265 382 208C382 152 345 114 290 114Z';
const ESTELA = 'M44 296C8 372 62 430 168 408C292 381 408 282 494 160C410 242 312 306 212 336C126 362 62 352 66 306C67 296 70 289 76 282C62 286 51 290 44 296Z';
const BARRAS = [{ x: 176, y: 228 }, { x: 240, y: 194 }, { x: 304, y: 156 }];

const MENSAJES = [
  { desde: 0, texto: 'Verificando tu sesión…' },
  { desde: 5, texto: 'Encendiendo el servidor…' },
  { desde: 18, texto: 'El primer arranque puede tardar un minuto.' },
  { desde: 40, texto: 'Ya casi está. Gracias por esperar.' }
];

/** Pantalla de arranque: se muestra mientras el servidor (que puede estar «frío») confirma si hay sesión. */
export function SplashMarca() {
  const [segundos, setSegundos] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  const mensaje = [...MENSAJES].reverse().find((m) => segundos >= m.desde)!.texto;

  return (
    <div role="status" aria-busy="true" aria-live="polite" className="splash">
      <div aria-hidden className="splash-aurora" />
      <div className="relative flex flex-col items-center px-6 text-center">
        <div className="splash-escena" aria-hidden>
          <svg viewBox="0 0 200 200" className="splash-orbita">
            <circle cx="100" cy="100" r="94" className="splash-pista" />
            <circle cx="100" cy="100" r="94" pathLength="1" className="splash-arco" />
          </svg>
          <svg viewBox="0 0 200 200" className="splash-orbita splash-orbita-2">
            <circle cx="100" cy="100" r="82" pathLength="1" className="splash-arco splash-arco-2" />
          </svg>
          <div className="splash-nucleo">
            <svg viewBox="0 0 520 500" className="splash-logo">
              <defs>
                <linearGradient id="sp-p" x1="0" y1="1" x2="1" y2="0">
                  <stop offset="0" stopColor="#1b5c93" /><stop offset=".55" stopColor="#1f86a8" /><stop offset="1" stopColor="#2fe0c8" />
                </linearGradient>
                <linearGradient id="sp-t" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0" stopColor="#00bfae" /><stop offset="1" stopColor="#6ff0dc" />
                </linearGradient>
              </defs>
              <path d={PE} fill="url(#sp-p)" fillRule="evenodd" className="splash-relleno" />
              <path d={PE} pathLength="1" className="splash-trazo" />
              <path d={PE} pathLength="1" className="splash-cometa" />
              {BARRAS.map((b, i) => (
                <rect key={b.x} x={b.x} y={b.y} width="50" height={300 - b.y} rx="9" fill="url(#sp-t)" className="splash-barra" style={{ animationDelay: `${1.2 + i * 0.16}s, ${2.6 + i * 0.18}s` }} />
              ))}
              <path d={ESTELA} fill="url(#sp-t)" stroke="#0b1830" strokeWidth="14" paintOrder="stroke" className="splash-estela" />
            </svg>
          </div>
        </div>

        <p className="splash-nombre">
          <span className="block text-sm font-medium tracking-[0.32em] text-[#51d6c5] uppercase">{BRAND.actividad}</span>
          <span className="mt-1 block text-4xl font-bold tracking-tight text-white">{BRAND.principal}</span>
        </p>
        <div aria-hidden className="mt-7 h-1 w-56 overflow-hidden rounded-full bg-white/10">
          <span className="splash-barrido block h-full w-1/3 rounded-full" />
        </div>
        <p key={mensaje} className="mt-4 min-h-5 animate-rise text-sm text-[#a9bdd4]">{mensaje}</p>
      </div>
    </div>
  );
}
