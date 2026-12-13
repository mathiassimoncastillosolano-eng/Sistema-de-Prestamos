-- =====================================================================================================================
-- YAPE VERIFICADO CON NOTIPAGOS BAJO DEMANDA, ABONOS PARCIALES Y POLÍTICA DE MORA V2
--
--  * INCREMENTAL Y SEGURA DE REPETIR. No borra ni reescribe datos existentes: los pagos, aplicaciones y comprobantes ya
--    emitidos conservan su política (PAUSA_MENSUAL_V1) y su fotografía original.
--  * Orden: aplícala DESPUÉS de 2026-12-08-pagos-vouchers-y-comprobantes.sql y ANTES de desplegar el backend nuevo.
--  * NO toca vouchers (tabla ni lógica).
--  * Respaldo recomendado antes de aplicarla: pg_dump -Fc -t public.pagos -t public.pago_medios -t public.pago_aplicaciones
--    -t public.cobros -t public.cobro_componentes -t public.comprobantes_pago (esta migración solo AÑADE columnas/tablas y
--    sustituye dos CHECK de simulación; no hay paso destructivo).
--
--  Modelo nuevo:
--    yape_receptores         receptor interno (QR y titular configurados) → negocio/local externo → referencia de credencial.
--    agencia_receptores      agencia interna → receptor. Varias agencias pueden compartir receptor (receptor compartido).
--    yape_evidencias         evidencia seleccionada de una notificación (NO es un volcado de pagos): una fila por operación que un
--                            asesor intenta incorporar. Unicidad GLOBAL por (proveedor, negocio externo, id de pago) y por
--                            (proveedor, negocio externo, huella): ninguna otra agencia, préstamo, asesor o navegador la reutiliza.
--    yape_auditoria          intentos de verificación (sin código ni remitente) para trazabilidad y límite coordinado.
--    yape_simulacion_fixtures  casos deterministas del adaptador SIMULADO.
--    politicas_mora          versión de política de mora y fecha de vigencia explícita para operaciones nuevas.
-- =====================================================================================================================

-- ------------------------------------------------------------------------------------------------ política de mora
create table if not exists public.politicas_mora (
    codigo         text primary key,
    descripcion    text not null,
    vigente_desde  date not null,
    pausa_mensual  boolean not null
);
insert into public.politicas_mora (codigo, descripcion, vigente_desde, pausa_mensual) values
    ('PAUSA_MENSUAL_V1', 'Histórica: un abono que reduce la cuota pausa el devengo hasta fin de mes.', date '2000-01-01', true),
    -- DECISIÓN DE NEGOCIO: la regla vigente es PAUSA_MENSUAL_V1. SIN_PAUSA_V2 queda desactivada con una fecha lejana
    -- (igual que en la base compartida). Para activarla, cambiar vigente_desde en politicas_mora.
    ('SIN_PAUSA_V2', 'Vigente: un abono parcial reduce la base desde su fecha efectiva y el saldo vencido sigue devengando 1 % diario.', date '2999-12-31', false)
on conflict (codigo) do nothing;

alter table public.pagos             add column if not exists politica_mora text not null default 'PAUSA_MENSUAL_V1' references public.politicas_mora (codigo);
alter table public.pago_aplicaciones add column if not exists politica_mora text not null default 'PAUSA_MENSUAL_V1' references public.politicas_mora (codigo);

-- Con la política V2 nunca hay pausa: lo impone la base (sin tocar las filas históricas).
alter table public.pago_aplicaciones drop constraint if exists pago_aplicaciones_politica_pausa_ck;
alter table public.pago_aplicaciones add constraint pago_aplicaciones_politica_pausa_ck
    check (politica_mora = 'PAUSA_MENSUAL_V1' or suspendida_hasta is null) not valid;
alter table public.pago_aplicaciones validate constraint pago_aplicaciones_politica_pausa_ck;

-- ------------------------------------------------------------------------------------------------ receptores
create table if not exists public.yape_receptores (
    id                  uuid        primary key default gen_random_uuid(),
    codigo              text        not null unique,
    nombre              text        not null,
    -- Nombre del titular según NUESTRA configuración. No es prueba de titularidad civil ni lo valida el proveedor.
    titular_configurado text,
    proveedor           text        not null default 'NOTIPAGOS',
    -- Identificador del local/negocio en el proveedor (empresa_id). Nulo mientras el receptor solo opere en simulación.
    negocio_externo_id  text,
    -- NOMBRE de la referencia de secreto (variable de entorno del servidor). Nunca la llave.
    credencial_ref      text,
    -- Texto del QR del receptor, cargado desde una fuente autorizada (la app Yape del titular). Nulo ⇒ solo QR demo.
    qr_texto            text,
    modo_permitido      text        not null default 'SIMULADO',
    activo              boolean     not null default true,
    creado_en           timestamptz not null default now(),
    constraint yape_receptores_proveedor_ck check (proveedor in ('NOTIPAGOS')),
    constraint yape_receptores_modo_ck      check (modo_permitido in ('SIMULADO', 'REAL')),
    constraint yape_receptores_real_ck      check (modo_permitido = 'SIMULADO'
                                                   or (negocio_externo_id is not null and credencial_ref is not null
                                                       and qr_texto is not null and titular_configurado is not null))
);
-- La identidad externa de un local no puede pertenecer a dos receptores internos.
create unique index if not exists yape_receptores_identidad_uq on public.yape_receptores (proveedor, negocio_externo_id)
    where negocio_externo_id is not null;

create table if not exists public.agencia_receptores (
    agencia_id   uuid primary key references public.agencias (id) on update no action on delete restrict,
    receptor_id  uuid not null    references public.yape_receptores (id) on update no action on delete restrict
);
create index if not exists agencia_receptores_receptor_idx on public.agencia_receptores (receptor_id);

-- ------------------------------------------------------------------------------------------------ evidencias
create table if not exists public.yape_evidencias (
    id                  uuid          primary key default gen_random_uuid(),
    -- NOTIPAGOS (real) o SIMULACION (fixtures): una evidencia simulada JAMÁS puede hacerse pasar por real.
    proveedor           text          not null,
    modo                text          not null,
    negocio_externo_id  text          not null,
    pago_externo_id     text          not null,
    hash_unico          text,
    receptor_id         uuid          not null references public.yape_receptores (id) on update no action on delete restrict,
    monto               numeric(12,2) not null,
    moneda              text          not null default 'PEN',
    -- Remitente tal como lo entrega el proveedor (puede ser parcial). Mostrar solo al asesor que la reservó.
    remitente_visible   text,
    codigo_seg          text          not null,
    fecha_notif         timestamptz,
    recibido_at         timestamptz,
    estado              text          not null default 'RESERVADA',
    reservada_por       uuid          not null references public.perfiles (id) on update no action on delete restrict,
    reservada_en        timestamptz   not null default now(),
    agencia_id          uuid          not null references public.agencias (id) on update no action on delete restrict,
    prestamo_id         uuid          not null references public.prestamos (id) on update no action on delete restrict,
    cobro_id            uuid          not null references public.cobros (id) on update no action on delete restrict,
    componente_id       uuid          unique references public.cobro_componentes (id) on update no action on delete restrict,
    pago_id             uuid          unique references public.pagos (id) on update no action on delete restrict,
    consumida_en        timestamptz,
    constraint yape_evidencias_proveedor_ck check (proveedor in ('NOTIPAGOS', 'SIMULACION')),
    constraint yape_evidencias_modo_ck      check ((modo = 'REAL') = (proveedor = 'NOTIPAGOS') and modo in ('REAL', 'SIMULADO')),
    constraint yape_evidencias_monto_ck     check (monto > 0),
    constraint yape_evidencias_moneda_ck    check (moneda = 'PEN'),
    constraint yape_evidencias_codigo_ck    check (codigo_seg ~ '^[0-9]{3}$'),
    constraint yape_evidencias_estado_ck    check (estado in ('RESERVADA', 'CONSUMIDA')),
    constraint yape_evidencias_consumo_ck   check ((estado = 'CONSUMIDA') = (pago_id is not null and consumida_en is not null))
);
-- IDENTIDAD EXTERNA: sin préstamo, agencia ni asesor en la clave → no se puede aplicar el mismo ingreso en otro lugar.
create unique index if not exists yape_evidencias_identidad_uq on public.yape_evidencias (proveedor, negocio_externo_id, pago_externo_id);
create unique index if not exists yape_evidencias_huella_uq    on public.yape_evidencias (proveedor, negocio_externo_id, hash_unico) where hash_unico is not null;
create index if not exists yape_evidencias_cobro_idx on public.yape_evidencias (cobro_id);

-- Una evidencia solo cambia RESERVADA → CONSUMIDA (una vez). Nada más se modifica y nunca se borra.
create or replace function public.yape_evidencias_proteger() returns trigger
language plpgsql as $$
begin
    if tg_op = 'DELETE' then
        raise exception 'Una evidencia de pago no se elimina.' using errcode = '23001';
    end if;
    if old.estado = 'CONSUMIDA' then
        raise exception 'La evidencia % ya fue consumida y no puede cambiar.', old.id using errcode = '23001';
    end if;
    if new.proveedor <> old.proveedor or new.modo <> old.modo or new.negocio_externo_id <> old.negocio_externo_id
       or new.pago_externo_id <> old.pago_externo_id or new.monto <> old.monto or new.codigo_seg <> old.codigo_seg
       or new.cobro_id <> old.cobro_id or new.prestamo_id <> old.prestamo_id or new.receptor_id <> old.receptor_id
       or new.hash_unico is distinct from old.hash_unico then
        raise exception 'La identidad, el importe y el vínculo de una evidencia no se modifican.' using errcode = '23001';
    end if;
    return new;
end;
$$;
drop trigger if exists yape_evidencias_proteger_tg on public.yape_evidencias;
create trigger yape_evidencias_proteger_tg before update or delete on public.yape_evidencias
    for each row execute function public.yape_evidencias_proteger();

-- ------------------------------------------------------------------------------------------------ componentes: procedencia
alter table public.cobro_componentes add column if not exists procedencia text not null default 'SIMULADA';
alter table public.cobro_componentes add column if not exists evidencia_id uuid references public.yape_evidencias (id) on update no action on delete restrict;

alter table public.cobro_componentes drop constraint if exists cobro_componentes_simulado_ck;
alter table public.cobro_componentes drop constraint if exists cobro_componentes_procedencia_ck;
alter table public.cobro_componentes add constraint cobro_componentes_procedencia_ck check (
    procedencia in ('SIMULADA', 'NOTIPAGOS')
    and (procedencia = 'SIMULADA') = simulado
    -- Un Yape REAL solo existe confirmado y respaldado por una evidencia: ningún "éxito" real sin evidencia.
    and (procedencia = 'SIMULADA' or (medio = 'YAPE' and evidencia_id is not null and estado = 'CONFIRMADO')));
create unique index if not exists cobro_componentes_evidencia_uq on public.cobro_componentes (evidencia_id) where evidencia_id is not null;

-- ------------------------------------------------------------------------------------------------ medios del pago: procedencia
alter table public.pago_medios add column if not exists procedencia text not null default 'SIMULADA';
alter table public.pago_medios add column if not exists evidencia_id uuid references public.yape_evidencias (id) on update no action on delete restrict;
alter table public.pago_medios drop constraint if exists pago_medios_procedencia_ck;
alter table public.pago_medios add constraint pago_medios_procedencia_ck check (
    procedencia in ('SIMULADA', 'PRESENCIAL', 'NOTIPAGOS')
    and (procedencia <> 'NOTIPAGOS' or (medio = 'YAPE' and evidencia_id is not null))
    and (procedencia <> 'PRESENCIAL' or medio = 'EFECTIVO')
    and (medio <> 'TRANSFERENCIA' or procedencia = 'SIMULADA'));
create unique index if not exists pago_medios_evidencia_uq on public.pago_medios (evidencia_id) where evidencia_id is not null;

-- pagos.simulado: antes un CHECK obligaba simulado=true. Ahora se DERIVA: un pago es simulado si contiene algún medio
-- simulado. Se comprueba al cerrar la transacción (los medios se insertan después del pago).
alter table public.pagos drop constraint if exists pagos_simulado_ck;
create or replace function public.pagos_simulado_coherente() returns trigger
language plpgsql as $$
declare
    hay_simulado boolean;
    hay_medios   boolean;
begin
    select coalesce(bool_or(procedencia = 'SIMULADA'), false), count(*) > 0
      into hay_simulado, hay_medios
      from public.pago_medios where pago_id = new.id;
    if not hay_medios then
        raise exception 'El pago % no tiene medios registrados.', new.id using errcode = '23514';
    end if;
    if new.simulado is distinct from hay_simulado then
        raise exception 'El pago % declara simulado=% pero sus medios indican simulado=%.', new.id, new.simulado, hay_simulado
            using errcode = '23514';
    end if;
    return null;
end;
$$;
drop trigger if exists pagos_simulado_coherente_tg on public.pagos;
create constraint trigger pagos_simulado_coherente_tg after insert on public.pagos
    deferrable initially deferred for each row execute function public.pagos_simulado_coherente();

-- Una evidencia solo se consume enlazada al pago que la lleva como medio (misma transacción).
create or replace function public.yape_evidencia_consumo_coherente() returns trigger
language plpgsql as $$
begin
    if new.estado = 'CONSUMIDA' and not exists (
        select 1 from public.pago_medios m where m.pago_id = new.pago_id and m.evidencia_id = new.id) then
        raise exception 'La evidencia % se marcó consumida sin un medio de pago que la respalde.', new.id using errcode = '23514';
    end if;
    return null;
end;
$$;
drop trigger if exists yape_evidencia_consumo_coherente_tg on public.yape_evidencias;
create constraint trigger yape_evidencia_consumo_coherente_tg after update of estado on public.yape_evidencias
    deferrable initially deferred for each row execute function public.yape_evidencia_consumo_coherente();

-- ------------------------------------------------------------------------------------------------ auditoría mínima
create table if not exists public.yape_auditoria (
    id            bigint generated always as identity primary key,
    ocurrido_en   timestamptz not null default now(),
    perfil_id     uuid        not null references public.perfiles (id) on update no action on delete restrict,
    agencia_id    uuid        not null references public.agencias (id) on update no action on delete restrict,
    prestamo_id   uuid        not null references public.prestamos (id) on update no action on delete restrict,
    cobro_id      uuid        references public.cobros (id) on update no action on delete restrict,
    receptor_id   uuid        references public.yape_receptores (id) on update no action on delete restrict,
    modo          text        not null,
    resultado     text        not null,
    evidencia_id  uuid        references public.yape_evidencias (id) on update no action on delete restrict,
    -- Sin código de seguridad, sin remitente, sin payloads.
    constraint yape_auditoria_modo_ck check (modo in ('SIMULADO', 'REAL'))
);
create index if not exists yape_auditoria_perfil_idx   on public.yape_auditoria (perfil_id, ocurrido_en desc);
create index if not exists yape_auditoria_receptor_idx on public.yape_auditoria (receptor_id, ocurrido_en desc);
-- Retención: purgar con un trabajo operativo las filas con ocurrido_en < now() - interval '180 days' (ver documentación).

-- ------------------------------------------------------------------------------------------------ fixtures del simulador
create table if not exists public.yape_simulacion_fixtures (
    id               uuid          primary key default gen_random_uuid(),
    escenario        text          not null,
    receptor_codigo  text          not null,
    pago_externo_id  text          not null unique,
    hash_unico       text          not null unique,
    monto            numeric(12,2) not null,
    codigo_seg       text          not null,
    remitente        text,
    minutos_atras    integer       not null default 1,
    -- Si no es nulo, consultar este caso devuelve ese error en lugar de datos (timeout, límite, autenticación…).
    error_simulado   text,
    espera_segundos  integer,
    constraint yape_fixtures_codigo_ck check (codigo_seg ~ '^[0-9]{3}$'),
    constraint yape_fixtures_error_ck  check (error_simulado is null or error_simulado in ('TIMEOUT', 'LIMITE', 'AUTENTICACION', 'PLAN', 'RESPUESTA_INVALIDA'))
);
create index if not exists yape_fixtures_busqueda_idx on public.yape_simulacion_fixtures (monto, codigo_seg);

insert into public.yape_simulacion_fixtures (escenario, receptor_codigo, pago_externo_id, hash_unico, monto, codigo_seg, remitente, minutos_atras, error_simulado, espera_segundos) values
    ('ENCONTRADO',        'SIM-RECEPTOR', 'SIM-PAGO-0001', 'sim-hash-0001', 15.00,  '482', 'Maria L. Q.',   2,  null, null),
    ('ENCONTRADO',        'SIM-RECEPTOR', 'SIM-PAGO-0002', 'sim-hash-0002', 135.00, '071', 'Maria L. Q.',   3,  null, null),
    ('ENCONTRADO',        'SIM-RECEPTOR', 'SIM-PAGO-0003', 'sim-hash-0003', 30.00,  '905', 'Jorge P. R.',   1,  null, null),
    ('ENCONTRADO',        'SIM-RECEPTOR', 'SIM-PAGO-0004', 'sim-hash-0004', 120.00, '318', 'Jorge P. R.',   4,  null, null),
    ('VARIAS_COINCIDEN',  'SIM-RECEPTOR', 'SIM-PAGO-0010', 'sim-hash-0010', 50.00,  '123', 'Rosa M. C.',    3,  null, null),
    ('VARIAS_COINCIDEN',  'SIM-RECEPTOR', 'SIM-PAGO-0011', 'sim-hash-0011', 50.00,  '123', 'Luis A. T.',    9,  null, null),
    ('CUENTA_INCORRECTA', 'SIM-OTRO',     'SIM-PAGO-0020', 'sim-hash-0020', 25.00,  '456', 'Ana S. V.',     2,  null, null),
    ('RETRASO',           'SIM-RECEPTOR', 'SIM-PAGO-0030', 'sim-hash-0030', 40.00,  '777', 'Pedro H. G.',   40, null, null),
    ('ERROR_TIMEOUT',     'SIM-RECEPTOR', 'SIM-PAGO-0091', 'sim-hash-0091', 91.01,  '901', null,            1,  'TIMEOUT', null),
    ('ERROR_LIMITE',      'SIM-RECEPTOR', 'SIM-PAGO-0092', 'sim-hash-0092', 91.02,  '902', null,            1,  'LIMITE', 30),
    ('ERROR_AUTENTICACION','SIM-RECEPTOR','SIM-PAGO-0093', 'sim-hash-0093', 91.03,  '903', null,            1,  'AUTENTICACION', null)
on conflict (pago_externo_id) do nothing;

-- Receptor de demostración y vínculo a TODAS las agencias existentes que aún no tengan receptor (receptor compartido de
-- simulación). Para operar en real se crean receptores reales y se reasignan las agencias (ver guía del propietario).
insert into public.yape_receptores (codigo, nombre, titular_configurado, modo_permitido)
values ('SIM-RECEPTOR', 'Receptor de demostración (simulación)', null, 'SIMULADO')
on conflict (codigo) do nothing;
insert into public.agencia_receptores (agencia_id, receptor_id)
select a.id, r.id from public.agencias a cross join public.yape_receptores r
where r.codigo = 'SIM-RECEPTOR' and not exists (select 1 from public.agencia_receptores x where x.agencia_id = a.id);

-- ------------------------------------------------------------------------------------------------ seguridad
alter table public.politicas_mora           enable row level security;
alter table public.yape_receptores          enable row level security;
alter table public.agencia_receptores       enable row level security;
alter table public.yape_evidencias          enable row level security;
alter table public.yape_auditoria           enable row level security;
alter table public.yape_simulacion_fixtures enable row level security;
