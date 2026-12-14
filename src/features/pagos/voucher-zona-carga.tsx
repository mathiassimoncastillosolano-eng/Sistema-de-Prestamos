import { Camera, CloudUpload, FileImage, FileText, Plus, ScanLine } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const FORMATOS = [{ i: FileImage, t: 'PNG' }, { i: FileImage, t: 'JPG' }, { i: FileText, t: 'PDF' }];
const MEDIOS = ['Yape', 'Plin', 'Apps de bancos', 'Transferencias a BCP', 'Depósitos', 'Vouchers impresos'];

/**
 * Zona para soltar o elegir una o varias capturas, o tomar una foto de un voucher impreso (en el celular abre la cámara).
 * Grande la primera vez; compacta cuando ya hay lecturas.
 */
export function ZonaCarga({ compacta, alElegir }: { compacta: boolean; alElegir: (archivos: File[]) => void }) {
  const [arrastrando, setArrastrando] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);
  const camara = useRef<HTMLInputElement>(null);
  const soltar = (e: DragEvent) => { e.preventDefault(); setArrastrando(false); alElegir(Array.from(e.dataTransfer.files)); };
  return (
    <section aria-label="Subir capturas de pago" onDragOver={(e) => { e.preventDefault(); setArrastrando(true); }} onDragLeave={() => setArrastrando(false)} onDrop={soltar}
      className={cn('voucher-noche relative mb-5 animate-rise overflow-hidden rounded-panel text-white shadow-pop transition-transform duration-200', arrastrando && 'scale-[1.01]')}>
      <div className={cn('m-2 flex rounded-[calc(var(--radius-panel,1rem)-0.25rem)] border border-dashed transition-colors',
        compacta ? 'flex-wrap items-center justify-between gap-3 px-5 py-3.5' : 'flex-col items-center px-6 py-8 text-center',
        arrastrando ? 'border-[#2fe0c8] bg-[#2fe0c8]/10' : 'border-white/20')}>
        {!compacta && (
          <span aria-hidden className="relative mb-3 grid size-16 place-items-center">
            <span className="voucher-pulso absolute inset-0 rounded-full border border-[#2fe0c8]/40" />
            <span className="absolute inset-2 rounded-full bg-[#2fe0c8]/10" />
            <span className="relative grid size-10 place-items-center rounded-xl bg-[#2fe0c8] text-[#0b1830] shadow-pop"><CloudUpload className="size-5" /></span>
          </span>
        )}
        <div>
          <h2 className={cn('font-semibold tracking-tight', compacta ? 'text-base' : 'text-lg')}>{arrastrando ? 'Suéltalas aquí' : compacta ? '¿El cliente hizo otro pago?' : 'Arrastra las capturas de pago del cliente'}</h2>
          <p className="mt-1 text-sm text-[#b9c9dc]">{compacta ? 'Agrega su captura o la foto del voucher: se suma al mismo pago' : 'Capturas, correos de confirmación o fotos de vouchers impresos · imagen o PDF de hasta 5 MB'}</p>
          {!compacta && (
            <ul aria-label="Medios admitidos" className="mt-3 flex flex-wrap justify-center gap-1.5">
              {MEDIOS.map((m) => <li key={m} className="rounded-full bg-[#2fe0c8]/15 px-2.5 py-0.5 text-xs font-semibold text-[#7ef0de]">{m}</li>)}
            </ul>
          )}
        </div>
        <div className={cn('flex items-center gap-3', compacta ? '' : 'mt-4 flex-col')}>
          <input ref={entrada} type="file" accept="image/png,image/jpeg,application/pdf" className="sr-only" multiple aria-label="Capturas de pago" onChange={(e) => { alElegir(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
          <input ref={camara} type="file" accept="image/*" capture="environment" className="sr-only" aria-label="Foto del voucher" onChange={(e) => { alElegir(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
          <div className="flex flex-wrap justify-center gap-2">
            <Button size={compacta ? 'md' : 'lg'} className="bg-[#2fe0c8] font-semibold text-[#0b1830] shadow-pop hover:bg-[#51d6c5]" onClick={() => entrada.current?.click()}>
              {compacta ? <Plus className="size-4" aria-hidden /> : <ScanLine className="size-4" aria-hidden />}Elegir capturas
            </Button>
            <Button size={compacta ? 'md' : 'lg'} variant="ghost" className="border border-white/25 text-white hover:bg-white/10" onClick={() => camara.current?.click()}>
              <Camera className="size-4" aria-hidden />Tomar foto
            </Button>
          </div>
          {!compacta && (
            <ul aria-label="Formatos admitidos" className="flex gap-2">
              {FORMATOS.map(({ i: Icono, t }) => (
                <li key={t} className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-xs text-[#d6e0ec]"><Icono className="size-3.5" aria-hidden />{t}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
