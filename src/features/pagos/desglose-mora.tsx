import { CalendarCheck, CalendarX, Hourglass } from 'lucide-react';
import { InfoFact, InfoPanel } from '@/components/data-display/info-fact';
import { Badge } from '@/components/ui/badge';
import { diasEntre, fecha } from '@/lib/dates';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { CuotaDeudaApi, TramoMoraApi } from '@/services/pagos-api';
import { Linea } from './piezas';

/** Cuotas con mora por cobrar hoy y con su desglose (un servidor anterior no envía los tramos). */
export function cuotasConMora(cuotas: CuotaDeudaApi[]) {
  return cuotas.filter((c) => !c.pagada && c.moraPendiente > 0 && (c.tramosMora?.length ?? 0) > 0);
}

/**
 * De dónde sale la mora que se cobra hoy, cuota por cuota, para que el asesor pueda responderle al cliente:
 * cuándo venció, qué día es hoy, cuántos días se cobraron y sobre qué saldo. El servidor calcula todo; aquí solo se muestra.
 */
export function DesgloseMora({ cuotas, hoy }: { cuotas: CuotaDeudaApi[]; hoy: string }) {
  const conMora = cuotasConMora(cuotas);
  if (conMora.length === 0) return null;
  return (
    <div className="space-y-4">
      <p className="rounded-control bg-surface-2/70 px-3 py-2 text-xs leading-relaxed text-ink-muted">
        <b className="font-semibold text-ink">Regla:</b> cada día se cobra el 1% sobre el saldo de la cuota más la mora pendiente
        (mora compuesta), desde el día siguiente al vencimiento. El día del pago no suma mora. Si el cliente abona parte de la
        cuota, la mora se detiene hasta fin de mes y el mes siguiente vuelve a correr sobre lo que quedó.
      </p>
      {conMora.map((c) => <MoraDeCuota key={c.numero} cuota={c} hoy={hoy} />)}
    </div>
  );
}

function MoraDeCuota({ cuota, hoy }: { cuota: CuotaDeudaApi; hoy: string }) {
  const tramos = cuota.tramosMora ?? [];
  const conCargo = tramos.filter((t) => !t.pausado);
  const diasCobrados = conCargo.reduce((a, t) => a + t.dias, 0);
  const diasAtraso = Math.max(0, diasEntre(hoy, cuota.vencimiento));
  const moraPagada = cuota.moraPagada ?? 0;
  return (
    <section aria-label={`Mora de la cuota ${cuota.numero}`} className="rounded-panel border border-line">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <p className="flex items-center gap-2 text-sm font-semibold text-ink">
          Cuota {cuota.numero}
          <Badge tone="danger">{diasAtraso} {diasAtraso === 1 ? 'día' : 'días'} de atraso</Badge>
        </p>
        <p className="text-sm text-ink-muted">Mora a cobrar hoy <b className="num font-semibold text-danger-ink">{money(cuota.moraPendiente)}</b></p>
      </header>
      <div className="space-y-4 p-4">
        <InfoPanel aria-label="Fechas de la mora" className="sm:grid-cols-3">
          <InfoFact icon={CalendarX} label="Venció" value={fecha(cuota.vencimiento)} helper="Fecha de pago pactada" />
          <InfoFact icon={CalendarCheck} label="Hoy" value={fecha(hoy)} helper="Fecha de este cobro" />
          <InfoFact icon={Hourglass} label="Días con mora" value={diasCobrados}
            helper={conCargo.length ? `Del ${fecha(conCargo[0].desde)} al ${fecha(conCargo[conCargo.length - 1].hasta)}` : undefined} />
        </InfoPanel>
        <TablaTramos tramos={tramos} />
        <dl className="divide-y divide-line">
          <Linea k="Mora generada" v={money(cuota.moraDevengada ?? cuota.moraPendiente)} />
          {moraPagada > 0 && <Linea k="Ya pagada en abonos anteriores" v={`− ${money(moraPagada)}`} />}
          <Linea k="Mora a cobrar hoy" v={money(cuota.moraPendiente)} fuerte />
        </dl>
      </div>
    </section>
  );
}

const periodo = (t: TramoMoraApi) => (t.desde === t.hasta ? fecha(t.desde) : `${fecha(t.desde)} – ${fecha(t.hasta)}`);

/** Cada tramo es un grupo de días con el mismo saldo: días × 1% del saldo = mora del tramo. */
function TablaTramos({ tramos }: { tramos: TramoMoraApi[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[34rem] border-collapse text-sm" aria-label="Cálculo de la mora por tramos">
        <thead className="text-left text-xs font-medium text-ink-muted">
          <tr>
            <th scope="col" className="py-2 pr-3">Período</th><th scope="col" className="px-3 text-right">Días</th>
            <th scope="col" className="px-3 text-right">Base al inicio</th><th scope="col" className="px-3 text-right">1.er día (1%)</th>
            <th scope="col" className="pl-3 text-right">Mora</th>
          </tr>
        </thead>
        <tbody>
          {tramos.map((t) => (
            <tr key={t.desde} className={cn('border-t border-line align-top', t.pausado && 'text-ink-muted')}>
              <td className="py-2 pr-3">
                <span className="num">{periodo(t)}</span>
                {t.pausado && <span className="block text-xs">Sin mora: abonó a la cuota</span>}
              </td>
              <td className="num px-3 py-2 text-right">{t.dias}</td>
              <td className="num px-3 py-2 text-right">{money(t.baseInicial)}</td>
              <td className="num px-3 py-2 text-right">{t.pausado ? '—' : money(t.primerCargo)}</td>
              <td className={cn('num py-2 pl-3 text-right', !t.pausado && 'font-medium text-ink')}>{money(t.mora)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
