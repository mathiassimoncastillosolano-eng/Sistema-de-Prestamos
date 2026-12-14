-- =====================================================================================================================
-- PAGO CON VOUCHER: TRANSFERENCIAS Y DEPÓSITOS A LA CUENTA BCP
--
--  NotiPagos solo notifica los pagos que llegan al Yape o Plin de la empresa. Una transferencia (BCP a BCP o interbancaria
--  con CCI) o un depósito en agente o ventanilla a la cuenta BCP se valida con la propia constancia: cuenta de destino,
--  beneficiario, n.º de operación, monto, fecha y hora. Por eso:
--    * voucher_operaciones.notipagos_id pasa a ser opcional: solo lo tienen las operaciones verificadas en NotiPagos;
--    * voucher_operaciones.verificacion dice cómo se comprobó: NOTIPAGOS o CONSTANCIA (esta exige n.º de operación);
--    * se guardan la cuenta de destino que coincidió (cuenta BCP o CCI) y el beneficiario que muestra la constancia;
--    * pago_medios admite la procedencia CONSTANCIA, siempre como TRANSFERENCIA.
--  La misma operación no puede respaldar dos pagos: lo sigue impidiendo voucher_operaciones_operacion_uq (monto + n.º de
--  operación + minuto), y la misma imagen, voucher_operaciones_archivo_uq.
--
--  * Requiere 2026-12-14-voucher-operaciones-notipagos.sql y 2026-12-14-voucher-otros-medios.sql (en ese orden).
--  * APLICAR ANTES de desplegar el backend nuevo. Es aditiva y segura de repetir: no borra ni modifica filas. Las filas que
--    ya existen quedan como verificacion = 'NOTIPAGOS'.
-- =====================================================================================================================

begin;

alter table public.voucher_operaciones alter column notipagos_id drop not null;
alter table public.voucher_operaciones add column if not exists verificacion   text not null default 'NOTIPAGOS';
alter table public.voucher_operaciones add column if not exists cuenta_destino text;
alter table public.voucher_operaciones add column if not exists beneficiario   text;

alter table public.voucher_operaciones drop constraint if exists voucher_operaciones_id_ck;
alter table public.voucher_operaciones add constraint voucher_operaciones_id_ck
    check (notipagos_id is null or length(btrim(notipagos_id)) > 0);
alter table public.voucher_operaciones drop constraint if exists voucher_operaciones_verificacion_ck;
alter table public.voucher_operaciones add constraint voucher_operaciones_verificacion_ck check (
    verificacion in ('NOTIPAGOS', 'CONSTANCIA')
    and ((verificacion = 'NOTIPAGOS') = (notipagos_id is not null))
    and (verificacion <> 'CONSTANCIA' or (numero_operacion is not null and cuenta_destino is not null)));
alter table public.voucher_operaciones drop constraint if exists voucher_operaciones_cuenta_ck;
alter table public.voucher_operaciones add constraint voucher_operaciones_cuenta_ck
    check (cuenta_destino is null or length(btrim(cuenta_destino)) between 1 and 40);
alter table public.voucher_operaciones drop constraint if exists voucher_operaciones_beneficiario_ck;
alter table public.voucher_operaciones add constraint voucher_operaciones_beneficiario_ck
    check (beneficiario is null or length(btrim(beneficiario)) between 1 and 120);

comment on column public.voucher_operaciones.notipagos_id   is 'Id de la operación en NotiPagos. Solo si verificacion = NOTIPAGOS.';
comment on column public.voucher_operaciones.verificacion   is 'NOTIPAGOS: Yape o Plin confirmado en NotiPagos. CONSTANCIA: transferencia o depósito a la cuenta BCP validado con la constancia.';
comment on column public.voucher_operaciones.cuenta_destino is 'Cuenta de la empresa que coincidió con la constancia: «BCP …» o «CCI …».';
comment on column public.voucher_operaciones.beneficiario   is 'Beneficiario o destinatario que muestra la captura, como se lee.';

alter table public.pago_medios drop constraint if exists pago_medios_procedencia_ck;
alter table public.pago_medios add constraint pago_medios_procedencia_ck check (
    procedencia in ('SIMULADA', 'PRESENCIAL', 'NOTIPAGOS', 'CONSTANCIA', 'POS', 'MERCADOPAGO')
    and (procedencia <> 'NOTIPAGOS' or medio in ('YAPE', 'TRANSFERENCIA'))
    and (procedencia <> 'CONSTANCIA' or medio = 'TRANSFERENCIA')
    and (procedencia <> 'PRESENCIAL' or medio = 'EFECTIVO')
    and (medio <> 'TRANSFERENCIA' or procedencia in ('SIMULADA', 'NOTIPAGOS', 'CONSTANCIA'))
    and ((medio = 'TARJETA') = (procedencia = 'POS'))
    and ((medio = 'MERCADOPAGO') = (procedencia = 'MERCADOPAGO')));

commit;

-- ------------------------------------------------------------------------------------------------ comprobación
-- Debe devolver una fila por objeto, todas con «ok».
select 'columna voucher_operaciones.' || c as objeto,
       case when exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'voucher_operaciones' and column_name = c)
            then 'ok' else 'FALTA' end as resultado
from unnest(array['verificacion', 'cuenta_destino', 'beneficiario', 'numero_operacion', 'medio_origen']) as c
union all
select 'notipagos_id opcional',
       case when (select is_nullable from information_schema.columns where table_schema = 'public'
                   and table_name = 'voucher_operaciones' and column_name = 'notipagos_id') = 'YES' then 'ok' else 'FALTA' end
union all
select 'restricción voucher_operaciones_verificacion_ck',
       case when exists (select 1 from pg_constraint where conname = 'voucher_operaciones_verificacion_ck') then 'ok' else 'FALTA' end
union all
select 'pago_medios admite CONSTANCIA',
       case when pg_get_constraintdef((select oid from pg_constraint where conname = 'pago_medios_procedencia_ck')) like '%CONSTANCIA%'
            then 'ok' else 'FALTA' end;
