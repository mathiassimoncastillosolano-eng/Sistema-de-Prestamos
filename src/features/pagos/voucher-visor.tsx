import { ExternalLink, FileText, Maximize2 } from 'lucide-react';
import { useState } from 'react';
import { Modal } from '@/components/ui/modal';
import type { Lectura } from '@/services/lecturas-store';

/** Vista del archivo original, con ampliación de imágenes; durante la lectura lo recorre un haz. */
export function VisorDocumento({ l }: { l: Lectura }) {
  const [ampliado, setAmpliado] = useState(false);
  const pdf = l.archivo.type === 'application/pdf';
  const imagen = l.url && !pdf ? l.url : null;
  return (
    <figure className="voucher-noche relative overflow-hidden rounded-panel shadow-pop">
      <div className="relative grid h-72 place-items-center p-4">
        {imagen
          ? (
            <button type="button" aria-label="Ampliar el voucher" onClick={() => setAmpliado(true)} className="group relative cursor-zoom-in">
              <img src={imagen} alt={`Voucher adjunto ${l.archivo.name}`} className="max-h-[15.5rem] max-w-full rounded-xl object-contain shadow-pop ring-1 ring-white/10 transition-transform duration-300 group-hover:scale-[1.02]" />
              <span aria-hidden className="absolute bottom-2 right-2 grid size-9 place-items-center rounded-lg bg-[#0b1830]/80 text-white opacity-0 backdrop-blur transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"><Maximize2 className="size-4" /></span>
            </button>
          )
          : <FileText className="size-16 text-white/40" aria-hidden />}
        {['left-3 top-3 border-l-2 border-t-2 rounded-tl-lg', 'right-3 top-3 border-r-2 border-t-2 rounded-tr-lg', 'bottom-3 left-3 border-b-2 border-l-2 rounded-bl-lg', 'bottom-3 right-3 border-b-2 border-r-2 rounded-br-lg'].map((c) => (
          <span key={c} aria-hidden className={`pointer-events-none absolute size-7 border-[#2fe0c8] ${c}`} />
        ))}
        {l.estado === 'leyendo' && <span aria-hidden className="voucher-haz" />}
      </div>
      <figcaption className="flex items-center justify-between gap-3 border-t border-white/10 px-4 py-3 text-xs text-[#b9c9dc]">
        <span className="min-w-0">
          <span className="block truncate font-medium text-white">{l.archivo.name}</span>
          <span className="num">{pdf ? 'PDF' : 'Imagen'} · {Math.max(1, Math.round(l.archivo.size / 1024))} KB</span>
        </span>
        {l.url && <a href={l.url} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#2fe0c8] hover:underline">Ver original<ExternalLink className="size-3.5" aria-hidden /></a>}
      </figcaption>
      {imagen && (
        <Modal open={ampliado} onOpenChange={setAmpliado} title="Voucher original" description={l.archivo.name} size="xl">
          <img src={imagen} alt={`Voucher ampliado ${l.archivo.name}`} className="mx-auto max-h-[70dvh] w-auto max-w-full rounded-xl" />
        </Modal>
      )}
    </figure>
  );
}
