import { DefinitionList } from '@/components/data-display/definition-list';
import { StatusBadge } from '@/components/data-display/status-badge';
import { SenalBadge } from './senal';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { fecha } from '@/lib/dates';
import { money } from '@/lib/format';
import type { FilaCronograma } from './loan-utils';

interface Props {
  cuota: FilaCronograma | null;
  totalCuotas: number;
  onClose: () => void;
}

/**
 * Detalle de una cuota con datos reales del servidor: pagado, mora pendiente y lo que se debe hoy. Los pagos se ven en el historial.
 */
export function CuotaDialog({ cuota, totalCuotas, onClose }: Props) {
  return (
    <Modal open={!!cuota} onOpenChange={(o) => { if (!o) onClose(); }} size="sm"
      title={cuota ? `Cuota ${cuota.numero} de ${totalCuotas}` : 'Cuota'} description={cuota ? `Vence el ${fecha(cuota.fechaVencimiento)}` : undefined}
      footer={<Button variant="secondary" onClick={onClose}>Cerrar</Button>}>
      {cuota && (
        <DefinitionList items={[
          { label: 'Estado', value: cuota.senal ? <SenalBadge senal={cuota.senal} tipo="cuota" /> : cuota.estado ? <StatusBadge estado={cuota.estado} /> : '—' },
          { label: 'Capital', value: money(cuota.capital) },
          { label: 'Interés', value: money(cuota.interes) },
          { label: 'Importe de la cuota', value: money(cuota.importeCuota), strong: true },
          { label: 'Saldo de capital tras la cuota', value: money(cuota.saldo) },
          { label: 'Pagado a la cuota', value: money(cuota.pagadoCuota ?? 0) },
          { label: 'Importe pendiente', value: money(cuota.importePendiente ?? 0) },
          { label: 'Mora pendiente', value: money(cuota.moraPendiente ?? 0) },
          { label: 'Debe hoy (cuota + mora)', value: money(cuota.totalPendiente ?? cuota.importePendiente ?? 0), strong: true },
          ...(cuota.pausaMoraHasta ? [{ label: 'Sin nueva mora hasta', value: fecha(cuota.pausaMoraHasta) }] : []),
          ...(cuota.estado === 'VENCIDA' ? [{ label: 'Días de atraso', value: `${cuota.diasAtraso ?? 0}` }] : []),
        ]} />
      )}
    </Modal>
  );
}
