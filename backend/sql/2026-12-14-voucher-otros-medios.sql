-- =====================================================================================================================
-- PAGO CON VOUCHER: OTROS MEDIOS ADEMÁS DE YAPE
--
--  El voucher acepta capturas de Plin, apps de bancos y transferencias, además de Yape. Esos pagos no tienen código de
--  seguridad: NotiPagos los confirma por monto, fecha y hora (±2 minutos) y el nombre de quien pagó. Por eso:
--    * voucher_operaciones.codigo_seguridad pasa a ser opcional (solo los Yape lo tienen);
--    * se guardan el n.º de operación y el medio o banco con que pagó el cliente, como se leen en la captura;
--    * el mismo n.º de operación con el mismo monto y minuto no puede respaldar dos pagos;
--    * un pago verificado en NotiPagos puede registrarse como YAPE o como TRANSFERENCIA (lo que recibió otro medio).
--
--  * Requiere 2026-12-14-voucher-operaciones-notipagos.sql.
--  * APLICAR ANTES de desplegar el backend nuevo. Es aditiva y segura de repetir: no borra ni modifica filas.
-- =====================================================================================================================

begin;

alter table public.voucher_operaciones alter column codigo_seguridad drop not null;
alter table public.voucher_operaciones add column if not exists numero_operacion text;
alter table public.voucher_operaciones add column if not exists medio_origen     text;

alter table public.voucher_operaciones drop constraint if exists voucher_operaciones_numero_ck;
alter table public.voucher_operaciones add constraint voucher_operaciones_numero_ck
    check (numero_operacion is null or (length(numero_operacion) between 1 and 40 and numero_operacion !~ '\s'));
alter table public.voucher_operaciones drop constraint if exists voucher_operaciones_medio_ck;
alter table public.voucher_operaciones add constraint voucher_operaciones_medio_ck
    check (medio_origen is null or length(btrim(medio_origen)) between 1 and 60);

comment on column public.voucher_operaciones.codigo_seguridad is 'Código de seguridad de 3 dígitos. Solo en los Yape.';
comment on column public.voucher_operaciones.numero_operacion is 'N.º de operación leído de la captura, sin espacios.';
comment on column public.voucher_operaciones.medio_origen     is 'App o banco con que pagó el cliente (Yape, Plin, Interbank…).';

create unique index if not exists voucher_operaciones_operacion_uq
    on public.voucher_operaciones (monto, numero_operacion, fecha_hora_operacion) where numero_operacion is not null;

alter table public.pago_medios drop constraint if exists pago_medios_procedencia_ck;
alter table public.pago_medios add constraint pago_medios_procedencia_ck check (
    procedencia in ('SIMULADA', 'PRESENCIAL', 'NOTIPAGOS', 'POS', 'MERCADOPAGO')
    and (procedencia <> 'NOTIPAGOS' or medio in ('YAPE', 'TRANSFERENCIA'))
    and (procedencia <> 'PRESENCIAL' or medio = 'EFECTIVO')
    and (medio <> 'TRANSFERENCIA' or procedencia in ('SIMULADA', 'NOTIPAGOS'))
    and ((medio = 'TARJETA') = (procedencia = 'POS'))
    and ((medio = 'MERCADOPAGO') = (procedencia = 'MERCADOPAGO')));

commit;

-- ------------------------------------------------------------------------------------------------ comprobación
-- Debe devolver una fila por objeto, todas con «ok».
select 'columna voucher_operaciones.' || c as objeto,
       case when exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'voucher_operaciones' and column_name = c)
            then 'ok' else 'FALTA' end as resultado
from unnest(array['numero_operacion', 'medio_origen']) as c
union all
select 'codigo_seguridad opcional',
       case when (select is_nullable from information_schema.columns where table_schema = 'public'
                   and table_name = 'voucher_operaciones' and column_name = 'codigo_seguridad') = 'YES' then 'ok' else 'FALTA' end
union all
select 'índice voucher_operaciones_operacion_uq',
       case when to_regclass('public.voucher_operaciones_operacion_uq') is not null then 'ok' else 'FALTA' end;
