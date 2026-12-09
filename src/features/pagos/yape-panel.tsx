import qrcode from 'qrcode-generator';
import { CircleCheck, Loader2, Plus, Search, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NumericInput } from '@/components/ui/numeric-input';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { CobroApi, ComponenteApi, ResultadoVerificacion, VerificacionYapeApi, YapeReceptorApi } from '@/services/pagos-api';
import { QrDemo } from './piezas';

/** QR real: solo se dibuja el texto que el servidor entregó desde la configuración autorizada del receptor. */
function QrReal({ texto }: { texto: string }) {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(texto);
    q.make();
    return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }, [texto]);
  return <div role="img" aria-label="Código QR del receptor de la agencia" className="size-36 shrink-0 rounded-control border border-line bg-white p-1 [&_svg]:size-full" dangerouslySetInnerHTML={{ __html: svg }} />;
}

const TONO: Record<ResultadoVerificacion, 'ok' | 'aviso' | 'error'> = {
  VERIFICADO: 'ok', NO_ENCONTRADO: 'aviso', VARIOS: 'aviso', EN_CURSO: 'aviso', RECEPTOR_NO_AUTORIZADO: 'error', YA_UTILIZADO: 'error', ERROR: 'error'
};

export function EtiquetaProcedencia({ c }: { c: ComponenteApi }) {
  const real = c.procedencia === 'NOTIPAGOS';
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium', real ? 'border-success/40 bg-success-soft text-success-ink' : 'border-warning/40 bg-warning-soft text-warning-ink')}>
      {real ? <ShieldCheck className="size-3" aria-hidden /> : null}{real ? 'Evidencia NotiPagos' : 'Simulado'}
    </span>
  );
}

/**
 * Yape: el cliente paga desde su app; el asesor ingresa el MONTO realmente transferido y los 3 dígitos del comprobante. El
 * servidor consulta (bajo demanda) y devuelve un candidato o un motivo. Verificar NO aplica a la deuda: deja la operación como
 * «verificada, pendiente de aplicar». Cada Yape es una operación independiente (monto, código, identidad).
 */
export function PanelYape({ info, cobro, falta, ocupado, onVerificar }: {
  info: YapeReceptorApi | null; cobro: CobroApi; falta: number; ocupado: boolean;
  onVerificar: (s: { monto: number; codigo: string; minutosAprox?: number }) => Promise<VerificacionYapeApi>;
}) {
  const [monto, setMonto] = useState<number>(NaN);
  const [codigo, setCodigo] = useState('');
  const [minutos, setMinutos] = useState('');
  const [consultando, setConsultando] = useState(false);
  const [resp, setResp] = useState<{ resultado: ResultadoVerificacion; mensaje: string; espera: number | null } | null>(null);
  const [formAbierto, setFormAbierto] = useState(false);
  const enCurso = useRef(false);
  const verificados = cobro.componentes.filter((c) => c.medio === 'YAPE' && c.estado === 'CONFIRMADO' && c.evidencia);
  const mostrarForm = verificados.length === 0 || formAbierto;
  const codigoValido = /^[0-9]{3}$/.test(codigo);
  const montoValido = Number.isFinite(monto) && monto > 0;
  const puedeVerificar = !!info?.puedeVerificar && codigoValido && montoValido && !consultando && !ocupado;

  const verificar = async () => {
    if (enCurso.current || !puedeVerificar) return;
    enCurso.current = true;
    setConsultando(true);
    try {
      const r = await onVerificar({ monto: Math.round(monto * 100) / 100, codigo, minutosAprox: minutos ? Number(minutos) : undefined });
      setResp({ resultado: r.resultado, mensaje: r.mensaje, espera: r.esperaSegundos });
      if (r.resultado === 'VERIFICADO') { setMonto(NaN); setCodigo(''); setMinutos(''); setFormAbierto(false); }
    } catch (e) {
      setResp({ resultado: 'ERROR', mensaje: e instanceof Error ? e.message : 'No se pudo verificar. Tus datos se conservaron: inténtalo de nuevo.', espera: null });
    } finally {
      enCurso.current = false;
      setConsultando(false);
    }
  };

  if (!info) return <p className="text-sm text-ink-muted" aria-live="polite">Cargando el receptor Yape de la agencia…</p>;
  const simulado = info.modo === 'SIMULADO';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-4">
        {info.qrTexto && (info.qrReal ? <QrReal texto={info.qrTexto} /> : <QrDemo semilla={info.qrTexto} />)}
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold text-ink">{info.receptor ?? 'Sin receptor asignado'}</p>
          {info.titularConfigurado && <p className="text-ink-muted">Titular configurado: <b className="font-medium text-ink">{info.titularConfigurado}</b></p>}
          <p className={cn('mt-1 text-xs', simulado || info.modo === 'MAL_CONFIGURADO' ? 'text-warning-ink' : 'text-ink-muted')}>{info.aviso}</p>
          {simulado && <p className="mt-1 inline-block rounded-full border border-warning/40 bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning-ink">QR DEMO · no recibe dinero</p>}
        </div>
      </div>

      {verificados.length > 0 && (
        <ul className="divide-y divide-line rounded-control border border-success/40 bg-success-soft/40" aria-label="Yapes verificados">
          {verificados.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-sm font-semibold text-ink"><CircleCheck className="size-4 text-success-ink" aria-hidden />Verificado, pendiente de aplicar <EtiquetaProcedencia c={c} /></p>
                <p className="text-xs text-ink-muted">
                  {c.evidencia?.remitente ? <>Remitente informado: {c.evidencia.remitente} (puede ser parcial) · </> : null}
                  {c.evidencia?.fechaNotif ? <>Notificación: {new Date(c.evidencia.fechaNotif).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })} (hora informada por el proveedor)</> : 'Sin hora informada'}
                </p>
              </div>
              <p className="num text-base font-semibold text-ink">{money(c.importe)}</p>
            </li>
          ))}
        </ul>
      )}

      {mostrarForm ? (
        <div className="rounded-control border border-line bg-surface-2/40 p-3.5">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full sm:w-44">
              <Field label="Monto transferido" hint="Lo que realmente pagó (puede ser menos que la cuota).">
                <NumericInput value={monto} onValueChange={setMonto} decimals={2} maxIntegerDigits={6} prefix="S/" placeholder="0.00" />
              </Field>
            </div>
            <div className="w-28">
              <Field label="Código del comprobante" hint="3 dígitos">
                <Input value={codigo} inputMode="numeric" autoComplete="off" maxLength={3} placeholder="000" aria-label="Código de seguridad de 3 dígitos"
                  onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 3))} className="num tracking-widest" />
              </Field>
            </div>
            {resp?.resultado === 'VARIOS' && (
              <div className="w-36">
                <Field label="Hace cuántos minutos" hint="Opcional, para acotar">
                  <Input value={minutos} inputMode="numeric" maxLength={2} placeholder="5" onChange={(e) => setMinutos(e.target.value.replace(/\D/g, '').slice(0, 2))} />
                </Field>
              </div>
            )}
            <Button variant="primary" disabled={!puedeVerificar} onClick={() => void verificar()}>
              {consultando ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Search className="size-4" aria-hidden />}
              {resp && resp.resultado !== 'VERIFICADO' ? 'Consultar nuevamente' : 'Verificar Yape'}
            </Button>
            {falta > 0 && verificados.length > 0 && <Button size="sm" variant="ghost" onClick={() => setMonto(falta)}>Usar lo que falta ({money(falta)})</Button>}
          </div>
          <p className="mt-2 text-xs text-ink-muted">No pidas clave, PIN, códigos de aprobación ni datos de tarjeta. El código de 3 dígitos sale del comprobante del cliente; no es una contraseña.</p>
        </div>
      ) : (
        <Button size="sm" onClick={() => setFormAbierto(true)}><Plus className="size-4" aria-hidden />Agregar otro Yape</Button>
      )}

      <div aria-live="polite" className="min-h-0">
        {resp && (
          <p role={TONO[resp.resultado] === 'error' ? 'alert' : 'status'}
            className={cn('flex items-start gap-2 rounded-control border px-3 py-2 text-sm',
              TONO[resp.resultado] === 'ok' ? 'border-success/40 bg-success-soft text-success-ink' : TONO[resp.resultado] === 'aviso' ? 'border-warning/40 bg-warning-soft text-warning-ink' : 'border-danger/40 bg-danger-soft text-danger-ink')}>
            <TriangleAlert className={cn('mt-0.5 size-4 shrink-0', TONO[resp.resultado] === 'ok' && 'hidden')} aria-hidden /><span>{resp.mensaje}</span>
          </p>
        )}
      </div>
    </div>
  );
}
