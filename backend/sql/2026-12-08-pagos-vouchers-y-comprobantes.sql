-- =====================================================================================================================
-- PAGOS, ABONOS, COBROS DIGITALES SIMULADOS, VOUCHERS Y COMPROBANTES (etapa académica y simulada: NO se mueve dinero real).
--
--  * SOLO ADITIVA: crea tablas, índices, funciones y triggers nuevos. No modifica ni borra datos existentes.
--    No cambia el esquema de public.cuotas ni de public.prestamos: el estado PAGADA/Cancelado lo siguen fijando los
--    triggers existentes (tg_cuotas_orden, tg_cuotas_sincronizar, tg_prestamos_bloqueo).
--  * Segura de ejecutar más de una vez.
--  * Orden: aplícala DESPUÉS de 2026-12-08-retiro-caja-y-reposiciones.sql y ANTES de desplegar el backend nuevo.
--
--  Modelo (la verdad financiera son los PAGOS; nada se recalcula "sumando cargos cada vez que se mira una pantalla"):
--    pagos                una fila por pago/abono CONFIRMADO. Solo inserción.
--    pago_medios          cómo se pagó (efectivo / Yape simulado / transferencia simulada), con el vuelto del efectivo.
--    pago_aplicaciones    a qué cuota fue cada sol y si fue MORA o CUOTA (mora primero). Incluye la fotografía del saldo
--                         antes/después y la fecha hasta la que se pausa la mora (fin de mes) cuando el abono redujo la cuota.
--    cobros / cobro_componentes   cobro en curso: los componentes digitales (Yape, transferencia) se confirman UNO a UNO y
--                         quedan guardados; si uno falla, los confirmados no se pierden. Hasta que se confirma el cobro
--                         completo, NADA de esto toca la deuda.
--    vouchers             archivo real adjunto (ruta + SHA-256) y la lectura SIMULADA que el asesor revisó.
--    comprobantes_pago    instantánea inmutable (JSON + huella) del comprobante de cada pago; el PDF se reconstruye de ahí.
-- =====================================================================================================================

-- ------------------------------------------------------------------------------------------------ cobros en curso
create table if not exists public.cobros (
    id            uuid        primary key default gen_random_uuid(),
    prestamo_id   uuid        not null references public.prestamos (id) on update no action on delete restr
    
    ict,
    creado_por    uuid        not null references public.perfiles (id) on update no action on delete restrict,
    creado_en     timestamptz not null default now(),
    estado        text        not null default 'ABIERTO',
    pago_id       uuid,
    constraint cobros_estado_ck check (estado in ('ABIERTO', 'CONFIRMADO', 'CANCELADO')),
    constraint cobros_pago_ck   check ((estado = 'CONFIRMADO') = (pago_id is not null))
);
-- Un cobro abierto por préstamo y asesor: reabrir la pantalla recupera lo ya confirmado.
create unique index if not exists cobros_uno_abierto_uq on public.cobros (prestamo_id, creado_por) where estado = 'ABIERTO';
create index if not exists cobros_prestamo_idx on public.cobros (prestamo_id, creado_en desc);

create table if not exists public.cobro_componentes (
    id             uuid          primary key default gen_random_uuid(),
    cobro_id       uuid          not null references public.cobros (id) on update no action on delete restrict,
    medio          text          not null,
    importe        numeric(12,2) not null,
    referencia     text          not null,
    estado         text          not null default 'EN_ESPERA',
    simulado       boolean       not null default true,
    creado_en      timestamptz   not null default now(),
    resuelto_en    timestamptz,
    resuelto_por   uuid          references public.perfiles (id) on update no action on delete restrict,
    constraint cobro_componentes_medio_ck    check (medio in ('YAPE', 'TRANSFERENCIA')),
    constraint cobro_componentes_importe_ck  check (importe > 0),
    constraint cobro_componentes_estado_ck   check (estado in ('EN_ESPERA', 'CONFIRMADO', 'CANCELADO', 'FALLIDO')),
    constraint cobro_componentes_simulado_ck check (simulado),
    constraint cobro_componentes_resuelto_ck check ((estado = 'EN_ESPERA') = (resuelto_en is null))
);
create unique index if not exists cobro_componentes_referencia_uq on public.cobro_componentes (medio, referencia);
create index if not exists cobro_componentes_cobro_idx on public.cobro_componentes (cobro_id, creado_en);

-- ------------------------------------------------------------------------------------------------ pagos
create table if not exists public.pagos (
    id                  uuid          primary key default gen_random_uuid(),
    numero              bigint        generated always as identity (start with 1),
    prestamo_id         uuid          not null references public.prestamos (id) on update no action on delete restrict,
    agencia_id          uuid          not null references public.agencias (id) on update no action on delete restrict,
    registrado_por      uuid          not null references public.perfiles (id) on update no action on delete restrict,
    origen              text          not null,
    -- Fecha EFECTIVA del pago (declarada y confirmada por el asesor): de ella dependen la mora y el vencimiento.
    fecha_efectiva      date          not null,
    -- Fecha y hora REALES en que el sistema registró el pago (la pone el servidor, el usuario no la controla).
    registrado_en       timestamptz   not null default now(),
    importe_aplicado    numeric(12,2) not null,
    importe_mora        numeric(12,2) not null default 0,
    importe_cuota       numeric(12,2) not null default 0,
    efectivo_entregado  numeric(12,2) not null default 0,
    vuelto              numeric(12,2) not null default 0,
    simulado            boolean       not null default true,
    clave_idempotencia  text          not null,
    observaciones       text,
    constraint pagos_origen_ck        check (origen in ('COBRO', 'VOUCHER')),
    constraint pagos_importe_ck       check (importe_aplicado > 0),
    constraint pagos_reparto_ck       check (importe_mora >= 0 and importe_cuota >= 0
                                             and importe_mora + importe_cuota = importe_aplicado),
    constraint pagos_vuelto_ck        check (efectivo_entregado >= 0 and vuelto >= 0),
    constraint pagos_simulado_ck      check (simulado),   -- etapa simulada: ningún pago real
    constraint pagos_clave_ck         check (length(btrim(clave_idempotencia)) >= 8),
    constraint pagos_clave_uq         unique (prestamo_id, clave_idempotencia)
);
create index if not exists pagos_prestamo_idx on public.pagos (prestamo_id, fecha_efectiva, numero);
create index if not exists pagos_agencia_idx  on public.pagos (agencia_id, registrado_en desc);

do $$
begin
    if not exists (select 1 from pg_constraint where conname = 'cobros_pago_fk' and conrelid = 'public.cobros'::regclass) then
        alter table public.cobros add constraint cobros_pago_fk foreign key (pago_id)
            references public.pagos (id) on update no action on delete restrict;
    end if;
end;
$$;
create unique index if not exists cobros_pago_uq on public.cobros (pago_id) where pago_id is not null;

create table if not exists public.pago_medios (
    id                uuid          primary key default gen_random_uuid(),
    pago_id           uuid          not null references public.pagos (id) on update no action on delete restrict,
    medio             text          not null,
    importe_aplicado  numeric(12,2) not null,
    importe_entregado numeric(12,2) not null,
    vuelto            numeric(12,2) not null default 0,
    referencia        text,
    componente_id     uuid          references public.cobro_componentes (id) on update no action on delete restrict,
    constraint pago_medios_medio_ck     check (medio in ('EFECTIVO', 'YAPE', 'TRANSFERENCIA')),
    constraint pago_medios_importe_ck   check (importe_aplicado > 0),
    -- Lo entregado menos lo aplicado es el vuelto; el vuelto solo existe en efectivo.
    constraint pago_medios_vuelto_ck    check (importe_entregado >= importe_aplicado
                                               and vuelto = importe_entregado - importe_aplicado
                                               and (medio = 'EFECTIVO' or vuelto = 0)),
    constraint pago_medios_referencia_ck check (medio = 'EFECTIVO' or (referencia is not null and length(btrim(referencia)) > 0))
);
create index if not exists pago_medios_pago_idx on public.pago_medios (pago_id);
-- Una referencia de operación digital solo puede respaldar UN pago confirmado (sin doble contabilización).
create unique index if not exists pago_medios_referencia_uq on public.pago_medios (medio, referencia) where medio <> 'EFECTIVO';
create unique index if not exists pago_medios_componente_uq on public.pago_medios (componente_id) where componente_id is not null;

create table if not exists public.pago_aplicaciones (
    pago_id                 uuid          not null references public.pagos (id) on update no action on delete restrict,
    prestamo_id             uuid          not null,
    cuota_numero            integer       not null,
    fecha_efectiva          date          not null,
    mora_pendiente_antes    numeric(12,2) not null,
    saldo_cuota_antes       numeric(12,2) not null,
    a_mora                  numeric(12,2) not null,
    a_cuota                 numeric(12,2) not null,
    mora_pendiente_despues  numeric(12,2) not null,
    saldo_cuota_despues     numeric(12,2) not null,
    -- Si el abono redujo la cuota sin cancelarla: último día (inclusive) sin nuevos cargos de mora; el siguiente mes se reactiva.
    suspendida_hasta        date,
    primary key (pago_id, cuota_numero),
    constraint pago_aplicaciones_cuota_fk foreign key (prestamo_id, cuota_numero)
        references public.cuotas (prestamo_id, numero) on update no action on delete restrict,
    constraint pago_aplicaciones_importes_ck check (a_mora >= 0 and a_cuota >= 0 and a_mora + a_cuota > 0),
    constraint pago_aplicaciones_mora_ck     check (mora_pendiente_despues = mora_pendiente_antes - a_mora and a_mora <= mora_pendiente_antes),
    constraint pago_aplicaciones_cuota_ck    check (saldo_cuota_despues = saldo_cuota_antes - a_cuota and saldo_cuota_despues >= 0),
    constraint pago_aplicaciones_pausa_ck    check (suspendida_hasta is null
                                                    or (a_cuota > 0 and saldo_cuota_despues > 0 and suspendida_hasta >= fecha_efectiva))
);
create index if not exists pago_aplicaciones_cuota_idx on public.pago_aplicaciones (prestamo_id, cuota_numero, fecha_efectiva);

-- ------------------------------------------------------------------------------------------------ vouchers
create table if not exists public.vouchers (
    id                  uuid          primary key default gen_random_uuid(),
    prestamo_id         uuid          not null references public.prestamos (id) on update no action on delete restrict,
    subido_por          uuid          not null references public.perfiles (id) on update no action on delete restrict,
    subido_en           timestamptz   not null default now(),
    archivo_nombre      text          not null,
    content_type        text          not null,
    tamano_bytes        bigint        not null,
    sha256              text          not null,
    ruta_almacenamiento text          not null,
    -- Lectura SIMULADA (no es OCR ni verificación): lo que la pantalla propuso. Estructura compatible con una futura respuesta JSON.
    extraccion          text          not null,
    -- Lo que el asesor revisó, corrigió y confirmó.
    datos_confirmados   text,
    estado              text          not null default 'SUBIDO',
    pago_id             uuid          references public.pagos (id) on update no action on delete restrict,
    constraint vouchers_tipo_ck     check (content_type in ('image/png', 'image/jpeg', 'application/pdf')),
    constraint vouchers_tamano_ck   check (tamano_bytes > 0 and tamano_bytes <= 5242880),
    constraint vouchers_sha_ck      check (sha256 ~ '^[0-9a-f]{64}$'),
    constraint vouchers_estado_ck   check (estado in ('SUBIDO', 'CONFIRMADO', 'DESCARTADO')),
    constraint vouchers_pago_ck     check ((estado = 'CONFIRMADO') = (pago_id is not null)),
    constraint vouchers_json_ck     check ((extraccion::jsonb) is not null and (datos_confirmados is null or (datos_confirmados::jsonb) is not null))
);
create index if not exists vouchers_prestamo_idx on public.vouchers (prestamo_id, subido_en desc);
-- El mismo archivo no puede respaldar dos pagos confirmados.
create unique index if not exists vouchers_archivo_confirmado_uq on public.vouchers (sha256) where estado = 'CONFIRMADO';
create unique index if not exists vouchers_pago_uq on public.vouchers (pago_id) where pago_id is not null;

-- ------------------------------------------------------------------------------------------------ comprobantes
create table if not exists public.comprobantes_pago (
    id              uuid        primary key default gen_random_uuid(),
    numero          bigint      generated always as identity (start with 1),
    pago_id         uuid        not null unique references public.pagos (id) on update no action on delete restrict,
    plantilla_version text      not null,
    datos           text        not null,
    huella_sha256   text        not null,
    generado_por    uuid        not null references public.perfiles (id) on update no action on delete restrict,
    generado_en     timestamptz not null default now(),
    constraint comprobantes_plantilla_ck check (length(btrim(plantilla_version)) > 0),
    constraint comprobantes_json_ck      check ((datos::jsonb) is not null),
    constraint comprobantes_huella_ck    check (huella_sha256 ~ '^[0-9a-f]{64}$'),
    constraint comprobantes_huella_coincide_ck check (huella_sha256 = encode(sha256(convert_to(datos, 'UTF8')), 'hex'))
);

-- ------------------------------------------------------------------------------------------------ inmutabilidad
create or replace function public.pagos_solo_insercion() returns trigger
language plpgsql as $$
begin
    raise exception '% es de solo inserción: no se permite % sobre un registro confirmado. Para corregir, se registra una operación nueva.',
        tg_table_name, tg_op using errcode = '23001';
end;
$$;

do $$
declare
    t text;
begin
    foreach t in array array['pagos', 'pago_medios', 'pago_aplicaciones', 'comprobantes_pago']
    loop
        execute format('drop trigger if exists %I on public.%I', t || '_inmutable_tg', t);
        execute format('create trigger %I before update or delete on public.%I for each row execute function public.pagos_solo_insercion()',
                       t || '_inmutable_tg', t);
        execute format('drop trigger if exists %I on public.%I', t || '_sin_truncate_tg', t);
        execute format('create trigger %I before truncate on public.%I for each statement execute function public.pagos_solo_insercion()',
                       t || '_sin_truncate_tg', t);
    end loop;
end;
$$;

-- Un componente digital CONFIRMADO ya no cambia (solo un EN_ESPERA se resuelve una vez).
create or replace function public.cobro_componentes_proteger() returns trigger
language plpgsql as $$
begin
    if tg_op = 'DELETE' then
        raise exception 'Un componente de cobro no se elimina.' using errcode = '23001';
    end if;
    if old.estado <> 'EN_ESPERA' then
        raise exception 'El componente % ya está % y no puede cambiar.', old.id, old.estado using errcode = '23001';
    end if;
    if new.importe <> old.importe or new.medio <> old.medio or new.referencia <> old.referencia or new.cobro_id <> old.cobro_id then
        raise exception 'Importe, medio y referencia de un componente no se modifican.' using errcode = '23001';
    end if;
    return new;
end;
$$;
drop trigger if exists cobro_componentes_proteger_tg on public.cobro_componentes;
create trigger cobro_componentes_proteger_tg before update or delete on public.cobro_componentes
    for each row execute function public.cobro_componentes_proteger();

-- Datos personales y financieros: sin políticas RLS, el acceso por la API pública de Supabase queda denegado.
alter table public.cobros              enable row level security;
alter table public.cobro_componentes   enable row level security;
alter table public.pagos               enable row level security;
alter table public.pago_medios         enable row level security;
alter table public.pago_aplicaciones   enable row level security;
alter table public.vouchers            enable row level security;
alter table public.comprobantes_pago   enable row level security;
