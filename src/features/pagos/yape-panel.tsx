import qrcode from 'qrcode-generator';
import { CircleCheck, Loader2, Plus, QrCode, Search, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { NumericInput } from '@/components/ui/numeric-input';
import { money } from '@/lib/format';
import { esRechazoExtrajudicial } from '@/features/loans/extrajudicial';
import { cn } from '@/lib/utils';
import type { CobroApi, ComponenteApi, ResultadoVerificacion, VerificacionYapeApi, YapeReceptorApi } from '@/services/pagos-api';

/** QR real: solo se dibuja el texto que el servidor entregó desde la configuración autorizada del receptor. */
export function QrReal({ texto, className }: { texto: string; className?: string }) {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(texto);
    q.make();
    return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }, [texto]);
  return <div role="img" aria-label="Código QR del receptor de la agencia" className={cn('size-64 max-w-full shrink-0 rounded-control border border-line bg-white p-2 [&_svg]:size-full', className)} dangerouslySetInnerHTML={{ __html: svg }} />;
}

const TONO: Record<ResultadoVerificacion, 'ok' | 'aviso' | 'error'> = {
  VERIFICADO: 'ok', NO_ENCONTRADO: 'aviso', VARIOS: 'aviso', EN_CURSO: 'aviso', RECEPTOR_NO_AUTORIZADO: 'error', YA_UTILIZADO: 'error', ERROR: 'error'
};

export function EtiquetaProcedencia({ c }: { c: ComponenteApi }) {
  if (c.procedencia === 'MERCADOPAGO') {
    return <span className="inline-flex items-center gap-1 rounded-full border border-success/40 bg-success-soft px-2 py-0.5 text-xs font-medium text-success-ink"><ShieldCheck className="size-3" aria-hidden />Aprobado por Mercado Pago</span>;
  }
  if (c.procedencia === 'POS') {
    return <span className="inline-flex items-center rounded-full border border-line px-2 py-0.5 text-xs font-medium text-ink-muted">POS de la agencia</span>;
  }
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
export function PanelYape({ info, cobro, maximo, ocupado, onVerificar }: {
  info: YapeReceptorApi | null; cobro: CobroApi; maximo?: number; ocupado: boolean;
  onVerificar: (s: { monto: number; codigo: string; minutosAprox?: number }) => Promise<VerificacionYapeApi>;
}) {
  const [monto, setMonto] = useState<number>(NaN);
  const [codigo, setCodigo] = useState('');
  const [minutos, setMinutos] = useState('');
  const [consultando, setConsultando] = useState(false);
  const [resp, setResp] = useState<{ resultado: ResultadoVerificacion; mensaje: string; espera: number | null } | null>(null);
  const [formAbierto, setFormAbierto] = useState(false);
  const [verQr, setVerQr] = useState(false);
  const enCurso = useRef(false);
  const verificados = cobro.componentes.filter((c) => c.medio === 'YAPE' && c.estado === 'CONFIRMADO' && c.evidencia);
  const mostrarForm = verificados.length === 0 || formAbierto;
  const codigoValido = /^[0-9]{3}$/.test(codigo);
  const montoValido = Number.isFinite(monto) && monto > 0;
  const excedeMaximo = montoValido && maximo !== undefined && monto > maximo + 0.004;
  const puedeVerificar = !!info?.puedeVerificar && codigoValido && montoValido && !excedeMaximo && !consultando && !ocupado;

  const verificar = async () => {
    if (enCurso.current || !puedeVerificar) return;
    enCurso.current = true;
    setConsultando(true);
    try {
      const r = await onVerificar({ monto: Math.round(monto * 100) / 100, codigo, minutosAprox: minutos ? Number(minutos) : undefined });
      setResp({ resultado: r.resultado, mensaje: r.mensaje, espera: r.esperaSegundos });
      if (r.resultado === 'VERIFICADO') { setMonto(NaN); setCodigo(''); setMinutos(''); setFormAbierto(false); }
    } catch (e) {
      // Cliente extrajudicial: no es un fallo de la verificación; la pantalla de cobro lo reemplaza por el aviso formal.
      if (esRechazoExtrajudicial(e)) return;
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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-surface-2/40 px-4 py-3">
        <div className="min-w-0">
          <p className="text-xs text-ink-muted">Receptor Yape</p>
          <p className="truncate text-sm font-semibold text-ink">{info.receptor ?? 'Sin receptor asignado'}{info.titularConfigurado && <span className="font-normal text-ink-muted"> · {info.titularConfigurado}</span>}</p>
        </div>
        <Button size="sm" onClick={() => setVerQr(true)}><QrCode className="size-4" aria-hidden />Visualizar QR de pago</Button>
      </div>
      <Modal open={verQr} onOpenChange={setVerQr} size="sm" title="QR de pago Yape" description={info.receptor ?? undefined}>
        <div className="flex flex-col items-center gap-3 pb-2">
          {info.qrReal && info.qrTexto ? <QrReal texto={info.qrTexto} /> : simulado ? <img src="/yape-qr.jpg" alt="Código QR de Yape" className="max-h-[60dvh] w-auto max-w-full rounded-control" /> : <p className="py-6 text-sm text-ink-muted">Esta agencia no tiene un QR configurado.</p>}
          {simulado && <p className="text-center text-xs text-warning-ink">Modo simulado: un pago hecho con este QR no se verifica ni se registra en el sistema.</p>}
        </div>
      </Modal>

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
        <div className="rounded-control border border-line bg-surface-2/40 p-4">
          <div className={cn('grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_auto]', resp?.resultado === 'VARIOS' && 'sm:grid-cols-[minmax(0,1fr)_12rem_10rem_auto]')}>
            <Field label="Monto transferido" error={excedeMaximo ? `Supera lo que falta (${money(maximo ?? 0)}).` : undefined}>
              <NumericInput value={monto} onValueChange={setMonto} decimals={2} maxIntegerDigits={6} prefix="S/" placeholder="0.00" />
            </Field>
            <Field label="Código del comprobante">
              <Input value={codigo} inputMode="numeric" autoComplete="off" maxLength={3} placeholder="000" aria-label="Código de seguridad de 3 dígitos"
                onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 3))} className="num tracking-widest" />
            </Field>
            {resp?.resultado === 'VARIOS' && (
              <Field label="Hace cuántos minutos" optional>
                <Input value={minutos} inputMode="numeric" maxLength={2} placeholder="5" onChange={(e) => setMinutos(e.target.value.replace(/\D/g, '').slice(0, 2))} />
              </Field>
            )}
            <Button variant="primary" className="w-full sm:w-auto" disabled={!puedeVerificar} onClick={() => void verificar()}>
              {consultando ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Search className="size-4" aria-hidden />}
              {resp && resp.resultado !== 'VERIFICADO' ? 'Consultar nuevamente' : 'Verificar Yape'}
            </Button>
          </div>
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
