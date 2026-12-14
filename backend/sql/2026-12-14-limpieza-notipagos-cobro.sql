-- =====================================================================================================================
-- LIMPIEZA: RESTOS DEL COBRO CON NOTIPAGOS Y DEL VOUCHER SIMULADO
--
--  Al principio el cobro presencial verificaba los Yape con NotiPagos (receptores por agencia, evidencias reservadas,
--  auditoría y casos de simulación) y el voucher se guardaba en disco con una lectura simulada. Hoy el cobro presencial usa
--  Mercado Pago y el voucher usa voucher_operaciones. Este script retira lo que ya no se usa.
--
--  * APLICAR DESPUÉS de desplegar el backend nuevo (el anterior todavía lee algunas de estas columnas).
--  * Respaldo antes de aplicarlo (Supabase → Database → Backups, o pg_dump).
--  * PROTEGE EL HISTORIAL: si encuentra operaciones reales que dependan de algo, NO lo borra; lo deja y avisa con un
--    NOTICE. Repetirlo es seguro.
--  * Todo va en una transacción: o se aplica completo o no se aplica nada.
-- =====================================================================================================================

begin;

do $$
declare
    v_evidencias       bigint := 0;
    v_medios_evidencia bigint := 0;
    v_comp_evidencia   bigint := 0;
    v_comp_notipagos   bigint := 0;
    v_vouchers         bigint := 0;
begin
    if to_regclass('public.yape_evidencias') is not null then
        execute 'select count(*) from public.yape_evidencias' into v_evidencias;
    end if;
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'pago_medios' and column_name = 'evidencia_id') then
        execute 'select count(*) from public.pago_medios where evidencia_id is not null' into v_medios_evidencia;
    end if;
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'cobro_componentes' and column_name = 'evidencia_id') then
        execute 'select count(*) from public.cobro_componentes where evidencia_id is not null' into v_comp_evidencia;
    end if;
    select count(*) into v_comp_notipagos from public.cobro_componentes where procedencia = 'NOTIPAGOS';
    if to_regclass('public.vouchers') is not null then
        execute 'select count(*) from public.vouchers' into v_vouchers;
    end if;

    raise notice 'Encontrado: % evidencias NotiPagos, % medios de pago con evidencia, % componentes con evidencia, % componentes NOTIPAGOS, % vouchers simulados.',
        v_evidencias, v_medios_evidencia, v_comp_evidencia, v_comp_notipagos, v_vouchers;

    -- ------------------------------------------------------------------------------------------ casos de simulación
    -- Solo los usaba el simulador del cobro con NotiPagos. No contienen dinero.
    drop table if exists public.yape_simulacion_fixtures;

    -- ------------------------------------------------------------------------------------------ evidencias del cobro
    if v_evidencias = 0 and v_medios_evidencia = 0 and v_comp_evidencia = 0 and v_comp_notipagos = 0 then
        -- Columnas que apuntaban a las evidencias (primero los CHECK que las mencionan).
        alter table public.cobro_componentes drop constraint if exists cobro_componentes_procedencia_ck;
        drop index if exists public.cobro_componentes_evidencia_uq;
        alter table public.cobro_componentes drop column if exists evidencia_id;
        alter table public.cobro_componentes add constraint cobro_componentes_procedencia_ck check (
            procedencia in ('SIMULADA', 'POS', 'MERCADOPAGO')
            and (procedencia = 'SIMULADA') = simulado
            and ((medio = 'TARJETA') = (procedencia = 'POS'))
            and ((medio = 'MERCADOPAGO') = (procedencia = 'MERCADOPAGO'))
            and (medio <> 'MERCADOPAGO' or estado = 'CONFIRMADO'));

        drop index if exists public.pago_medios_evidencia_uq;
        alter table public.pago_medios drop column if exists evidencia_id;

        -- Evidencias, su auditoría y sus funciones.
        drop table if exists public.yape_auditoria;
        drop table if exists public.yape_evidencias;
        drop function if exists public.yape_evidencias_proteger();
        drop function if exists public.yape_evidencia_consumo_coherente();

        -- Receptores por agencia (el QR del cobro ahora lo genera Mercado Pago).
        drop table if exists public.agencia_receptores;
        drop table if exists public.yape_receptores;
        raise notice 'Retirados: evidencias, auditoría, receptores y columnas evidencia_id del cobro con NotiPagos.';
    else
        raise notice 'SE CONSERVAN las evidencias, receptores y columnas evidencia_id: hay pagos reales del cobro con NotiPagos que dependen de ellos.';
    end if;

    -- ------------------------------------------------------------------------------------------ voucher simulado
    -- La tabla vouchers guardaba la ruta del archivo en el disco del servidor (que Render borra en cada despliegue) y una
    -- lectura SIMULADA. El voucher verificado vive ahora en voucher_operaciones.
    if v_vouchers = 0 then
        drop table if exists public.vouchers;
        raise notice 'Retirada: tabla vouchers (voucher simulado).';
    else
        raise notice 'SE CONSERVA la tabla vouchers: tiene % filas del voucher simulado (historial).', v_vouchers;
    end if;
end;
$$;

commit;

-- ------------------------------------------------------------------------------------------------ comprobación
-- Lo que sigue existiendo de lo anterior. Si todo se retiró, cada fila dice «retirado».
select o as objeto, case when to_regclass('public.' || o) is null then 'retirado' else 'se conserva' end as resultado
from unnest(array['yape_simulacion_fixtures', 'yape_auditoria', 'yape_evidencias', 'agencia_receptores', 'yape_receptores',
                  'vouchers']) as o
union all
select 'pago_medios.evidencia_id',
       case when exists (select 1 from information_schema.columns where table_schema = 'public'
                         and table_name = 'pago_medios' and column_name = 'evidencia_id') then 'se conserva' else 'retirado' end
union all
select 'cobro_componentes.evidencia_id',
       case when exists (select 1 from information_schema.columns where table_schema = 'public'
                         and table_name = 'cobro_componentes' and column_name = 'evidencia_id') then 'se conserva' else 'retirado' end;
