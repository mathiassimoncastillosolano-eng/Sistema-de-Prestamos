import qrcode from 'qrcode-generator';
import { useMemo } from 'react';
import { cn } from '@/lib/utils';

/** QR real: solo se dibuja el texto que entregó el servidor (por ejemplo, el link de pago de Mercado Pago). */
export function QrReal({ texto, className }: { texto: string; className?: string }) {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(texto);
    q.make();
    return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }, [texto]);
  return <div role="img" aria-label="Código QR de pago" className={cn('size-64 max-w-full shrink-0 rounded-control border border-line bg-white p-2 [&_svg]:size-full', className)} dangerouslySetInnerHTML={{ __html: svg }} />;
}
