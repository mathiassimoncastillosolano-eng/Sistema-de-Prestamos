import { CopyX, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { lecturasStore, type Rechazo } from '@/services/lecturas-store';

/** Aviso inmediato de que una captura se canceló por ser la misma evidencia. */
export function EvidenciaRepetida({ rechazos }: { rechazos: Rechazo[] }) {
  const cerrar = () => rechazos.forEach((r) => lecturasStore.descartarRechazo(r.id));
  return (
    <Modal open={rechazos.length > 0} onOpenChange={(abierto) => { if (!abierto) cerrar(); }} title="No se puede subir: es la misma evidencia"
      description="La captura repetida se quitó. El resto de tu lista no cambió."
      footer={<Button variant="primary" onClick={cerrar}>Entendido</Button>}>
      <ul className="space-y-3">
        {rechazos.map((r) => (
          <li key={r.id} className="rounded-card border border-danger/30 bg-danger-soft p-3.5">
            <div className="flex items-start gap-3">
              <span aria-hidden className="grid size-10 shrink-0 animate-pop place-items-center rounded-xl bg-danger text-white"><CopyX className="size-5" /></span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-danger-ink"><FileText className="size-4 shrink-0" aria-hidden /><span className="truncate">{r.archivo}</span></p>
                <p className="mt-0.5 text-sm text-ink">{r.motivo}</p>
                {r.coincidencias.length > 0 && (
                  <ul aria-label="Datos que coinciden" className="mt-2 flex flex-wrap gap-1.5">
                    {r.coincidencias.map((c) => <li key={c} className="num rounded-full border border-danger/30 bg-surface px-2.5 py-0.5 text-xs font-medium text-danger-ink">{c}</li>)}
                  </ul>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
