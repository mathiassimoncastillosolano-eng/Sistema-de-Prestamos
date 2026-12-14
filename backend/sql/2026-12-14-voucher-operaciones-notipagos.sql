-- =====================================================================================================================
-- PAGO CON VOUCHER VERIFICADO EN NOTIPAGOS
--
--  El asesor sube una o más capturas de Yape, la IA lee sus datos y el servidor comprueba en NotiPagos que cada operación
--  existe (monto, código de seguridad y fecha/hora con ±2 minutos). El pago se escribe SOLO cuando el asesor pulsa
--  «Asociar pago»: entonces se registra UN pago en el libro de pagos (pagos, pago_medios, pago_aplicaciones,
--  comprobantes_pago) y cada Yape queda en voucher_operaciones, que impide reutilizar la misma operación.
--
--  * APLICAR ANTES de desplegar el backend nuevo. Es aditiva y segura de repetir: no borra ni modifica filas.
--  * La limpieza de lo que quedó del cobro con NotiPagos va aparte: 2026-12-14-limpieza-notipagos-cobro.sql (DESPUÉS del
--    despliegue).
-- =====================================================================================================================

-- ------------------------------------------------------------------------------------------------ operaciones de voucher
create table if not exists public.voucher_operaciones (
    id                    uuid          primary key default gen_random_uuid(),
    -- Pago del libro al que pertenece y medio (YAPE / NOTIPAGOS) que lo respalda: una operación, un medio.
    pago_id               uuid          not null references public.pagos (id) on update no action on delete restrict,
    pago_medio_id         uuid          not null unique references public.pago_medios (id) on update no action on delete restrict,
    prestamo_id           uuid          not null references public.prestamos (id) on update no action on delete restrict,
    -- Identidad de la operación en NotiPagos.
    notipagos_id          text          not null,
    notipagos_hash        text,
    -- Datos de la captura, leídos por la IA y confirmados por NotiPagos.
    monto                 numeric(12,2) not null,
    moneda                text          not null default 'PEN',
    codigo_seguridad      text          not null,
    -- Fecha y hora que muestra la captura (Lima), al minuto.
    fecha_hora_operacion  timestamptz   not null,
    -- Fecha y hora con la que NotiPagos registró la notificación.
    fecha_notificacion    timestamptz,
    remitente             text,
    -- Parte del monto que se aplicó a la deuda. El resto (excedente) se devuelve al cliente: no se aplica de más.
    importe_aplicado      numeric(12,2) not null,
    excedente             numeric(12,2) generated always as (monto - importe_aplicado) stored,
    -- Huella SHA-256 de la captura (la imagen no se guarda) y lectura completa de la IA, en JSON.
    archivo_sha256        text          not null,
    lectura_ia            text          not null,
    registrado_por        uuid          not null references public.perfiles (id) on update no action on delete restrict,
    registrado_en         timestamptz   not null default now(),
    constraint voucher_operaciones_monto_ck     check (monto > 0),
    constraint voucher_operaciones_aplicado_ck  check (importe_aplicado > 0 and importe_aplicado <= monto),
    constraint voucher_operaciones_moneda_ck    check (moneda = 'PEN'),
    constraint voucher_operaciones_codigo_ck    check (codigo_seguridad ~ '^[0-9]{3}$'),
    constraint voucher_operaciones_minuto_ck    check (date_trunc('minute', fecha_hora_operacion) = fecha_hora_operacion),
    constraint voucher_operaciones_id_ck        check (length(btrim(notipagos_id)) > 0),
    constraint voucher_operaciones_sha_ck       check (archivo_sha256 ~ '^[0-9a-f]{64}$'),
    constraint voucher_operaciones_lectura_ck   check ((lectura_ia::jsonb) is not null)
);

-- UNA operación respalda UN solo pago, sin importar préstamo, agencia o asesor:
--   por su identidad en NotiPagos,
create unique index if not exists voucher_operaciones_notipagos_uq on public.voucher_operaciones (notipagos_id);
create unique index if not exists voucher_operaciones_hash_uq      on public.voucher_operaciones (notipagos_hash) where notipagos_hash is not null;
--   por sus datos visibles (monto + código de seguridad + fecha y hora),
create unique index if not exists voucher_operaciones_datos_uq     on public.voucher_operaciones (monto, codigo_seguridad, fecha_hora_operacion);
--   y por la misma captura.
create unique index if not exists voucher_operaciones_archivo_uq   on public.voucher_operaciones (archivo_sha256);
create index if not exists voucher_operaciones_prestamo_idx        on public.voucher_operaciones (prestamo_id, registrado_en desc);
create index if not exists voucher_operaciones_pago_idx            on public.voucher_operaciones (pago_id);

-- Igual que el resto del libro de pagos: solo inserción.
drop trigger if exists voucher_operaciones_inmutable_tg on public.voucher_operaciones;
create trigger voucher_operaciones_inmutable_tg before update or delete on public.voucher_operaciones
    for each row execute function public.pagos_solo_insercion();
drop trigger if exists voucher_operaciones_sin_truncate_tg on public.voucher_operaciones;
create trigger voucher_operaciones_sin_truncate_tg before truncate on public.voucher_operaciones
    for each statement execute function public.pagos_solo_insercion();

alter table public.voucher_operaciones enable row level security;

-- ------------------------------------------------------------------------------------------------ medios del pago
-- NOTIPAGOS ahora significa «Yape de un voucher verificado en NotiPagos». Ya no exige evidencia_id (esa columna era del
-- cobro con NotiPagos y se retira en la limpieza); el respaldo es la fila de voucher_operaciones.
alter table public.pago_medios drop constraint if exists pago_medios_procedencia_ck;
alter table public.pago_medios add constraint pago_medios_procedencia_ck check (
    procedencia in ('SIMULADA', 'PRESENCIAL', 'NOTIPAGOS', 'POS', 'MERCADOPAGO')
    and (procedencia <> 'NOTIPAGOS' or medio = 'YAPE')
    and (procedencia <> 'PRESENCIAL' or medio = 'EFECTIVO')
    and (medio <> 'TRANSFERENCIA' or procedencia = 'SIMULADA')
    and ((medio = 'TARJETA') = (procedencia = 'POS'))
    and ((medio = 'MERCADOPAGO') = (procedencia = 'MERCADOPAGO')));

-- ------------------------------------------------------------------------------------------------ comprobación
-- Debe devolver una fila por objeto, todas con «ok».
select 'tabla voucher_operaciones' as objeto,
       case when to_regclass('public.voucher_operaciones') is not null then 'ok' else 'FALTA' end as resultado
union all
select 'índice ' || i, case when to_regclass('public.' || i) is not null then 'ok' else 'FALTA' end
from unnest(array['voucher_operaciones_notipagos_uq', 'voucher_operaciones_hash_uq', 'voucher_operaciones_datos_uq',
                  'voucher_operaciones_archivo_uq']) as i
union all
select 'trigger voucher_operaciones_inmutable_tg',
       case when exists (select 1 from pg_trigger where tgname = 'voucher_operaciones_inmutable_tg') then 'ok' else 'FALTA' end;
