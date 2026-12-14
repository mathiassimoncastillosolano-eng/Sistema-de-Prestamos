import * as Dialog from '@radix-ui/react-dialog';
import { Check, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

interface Props {
  abierto: boolean;
  icono: LucideIcon;
  titulo: string;
  detalle: string;
  importe: string;
  puntos: string[];
}

/** Recorre los puntos sin marcarlos como hechos: el servidor no informa avances y no se simulan. */
function Puntos({ puntos }: { puntos: string[] }) {
  const [turno, setTurno] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTurno((n) => n + 1), 900);
    return () => window.clearInterval(t);
  }, []);
  return (
    <ul className="mt-4 space-y-1.5 text-left">
      {puntos.map((p, i) => {
        const activo = turno % puntos.length === i;
        return (
          <li key={p} className={cn('flex items-center gap-2.5 rounded-control border px-3 py-2 text-xs transition-colors duration-500',
            activo ? 'border-[#2fe0c8]/60 bg-[#2fe0c8]/10 text-white' : 'border-white/10 text-[#b9c9dc]')}>
            <span aria-hidden className={cn('grid size-4 shrink-0 place-items-center rounded-full border transition-colors duration-500', activo ? 'border-[#2fe0c8] bg-[#2fe0c8] text-[#0b1830]' : 'border-white/25')}>
              {activo && <Check className="size-2.5" strokeWidth={4} />}
            </span>
            {p}
          </li>
        );
      })}
    </ul>
  );
}

/** Pantalla de espera mientras responde el servidor. No se puede cerrar: termina sola. */
export function PantallaProceso({ abierto, icono: Icono, titulo, detalle, importe, puntos }: Props) {
  return (
    <Dialog.Root open={abierto}>
      <Dialog.Portal>
        <Dialog.Overlay className="voucher-aparece fixed inset-0 z-50 bg-[#050d1c]/65 backdrop-blur-sm" />
        <Dialog.Content onEscapeKeyDown={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}
          className="voucher-noche voucher-aparece fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-panel border border-white/10 text-center text-white shadow-pop">
          <div role="status" className="px-6 py-6">
            <span aria-hidden className="relative mx-auto grid size-20 place-items-center">
              <span className="voucher-pulso absolute inset-0 rounded-full border border-[#2fe0c8]/40" />
              <span className="voucher-orbita absolute inset-1 rounded-full" />
              <span className="grid size-12 place-items-center rounded-2xl bg-[#2fe0c8] text-[#0b1830] shadow-pop"><Icono className="size-6" /></span>
            </span>
            <Dialog.Title className="mt-4 text-lg font-bold tracking-tight">{titulo}</Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-[#b9c9dc]">{detalle}</Dialog.Description>
            <p className="num mt-3 text-2xl font-bold tracking-tight text-[#2fe0c8]">{importe}</p>
            <Puntos puntos={puntos} />
          </div>
          <div aria-hidden className="voucher-barra h-1 bg-white/10" />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
