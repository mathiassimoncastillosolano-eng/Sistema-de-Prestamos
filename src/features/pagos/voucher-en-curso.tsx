import { Banknote, CalendarClock, Hash, KeyRound, Sparkles, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const BUSCANDO = [
  { i: Banknote, t: 'Monto y moneda' },
  { i: KeyRound, t: 'Código de seguridad' },
  { i: CalendarClock, t: 'Fecha y hora' },
  { i: Hash, t: 'Número de operación' },
  { i: UserRound, t: 'Quién envía y quién recibe' }
];

/** Espera de la lectura. Solo dice qué se está buscando: no simula avances que el servidor no informa. */
export function LecturaEnCurso({ desde }: { desde: Date }) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setAhora(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const segundos = Math.max(0, Math.floor((ahora - desde.getTime()) / 1000));
  return (
    <section role="status" aria-label="Leyendo captura" className="overflow-hidden rounded-panel border border-line bg-surface shadow-card">
      <div className="voucher-noche flex items-center gap-4 p-5 text-white sm:p-6">
        <span aria-hidden className="relative grid size-14 shrink-0 place-items-center">
          <span className="voucher-pulso absolute inset-0 rounded-2xl border border-[#2fe0c8]/50" />
          <span className="grid size-12 place-items-center rounded-2xl bg-[#2fe0c8] text-[#0b1830]"><Sparkles className="size-6" /></span>
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xl font-bold">Lectura inteligente en curso…</p>
          <p className="text-sm text-[#b9c9dc]">Estamos reconociendo los datos de tu captura. Puedes cambiar de pantalla.</p>
        </div>
        <p aria-hidden className="num text-2xl font-semibold text-[#2fe0c8]">{segundos}s</p>
      </div>
      <div aria-hidden className="voucher-barra h-1 bg-surface-2" />
      <div className="p-5 sm:p-6">
        <ul className="grid gap-2 sm:grid-cols-2">
          {BUSCANDO.map(({ i: Icono, t }, i) => (
            <li key={t} className={cn('flex items-center gap-3 rounded-card border px-3.5 py-3 text-sm transition-colors duration-500',
              segundos % BUSCANDO.length === i ? 'border-teal bg-teal-soft text-ink' : 'border-line text-ink-muted')}>
              <Icono className="size-4 shrink-0 text-teal-ink" aria-hidden />{t}
            </li>
          ))}
        </ul>
        <div aria-hidden className="mt-4 space-y-3"><Skeleton className="h-10 w-2/3" /><Skeleton className="h-24 w-full" /></div>
      </div>
    </section>
  );
}
