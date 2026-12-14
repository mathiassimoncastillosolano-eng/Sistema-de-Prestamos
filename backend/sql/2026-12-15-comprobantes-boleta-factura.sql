-- =====================================================================================================================
-- COMPROBANTES: BOLETA Y FACTURA CON SERIE Y CORRELATIVO
--
--  Cada pago genera, en la misma transacción, una boleta (cliente con DNI) o una factura (cliente con RUC 10 o RUC 20):
--    * serie de 4 caracteres que empieza con B (boleta) o F (factura): B001 y F001;
--    * correlativo propio de cada serie, desde 1 y de hasta 8 dígitos (B001-00000001);
--    * el contador de cada serie vive en comprobante_series y se bloquea por fila: dos pagos simultáneos no repiten número.
--  Los comprobantes anteriores (CP-000001…) quedan como están: sus columnas nuevas quedan vacías.
--
--  * Requiere 2026-12-08-pagos-vouchers-y-comprobantes.sql.
--  * APLICAR ANTES de desplegar el backend nuevo. Es aditiva y segura de repetir: no borra ni modifica filas.
-- =====================================================================================================================

begin;

-- 1. Tipo, serie y correlativo de cada comprobante (vacíos en los comprobantes antiguos).
alter table public.comprobantes_pago add column if not exists tipo_comprobante text;
alter table public.comprobantes_pago add column if not exists serie            text;
alter table public.comprobantes_pago add column if not exists correlativo      integer;

alter table public.comprobantes_pago drop constraint if exists comprobantes_tipo_serie_ck;
alter table public.comprobantes_pago add constraint comprobantes_tipo_serie_ck check (
    (tipo_comprobante is null and serie is null and correlativo is null)
    or (tipo_comprobante = 'BOLETA'  and serie ~ '^B[A-Z0-9]{3}$' and correlativo between 1 and 99999999)
    or (tipo_comprobante = 'FACTURA' and serie ~ '^F[A-Z0-9]{3}$' and correlativo between 1 and 99999999)
);

create unique index if not exists comprobantes_serie_correlativo_uq
    on public.comprobantes_pago (serie, correlativo) where serie is not null;

comment on column public.comprobantes_pago.tipo_comprobante is 'BOLETA (cliente con DNI) o FACTURA (cliente con RUC). Vacío en los comprobantes antiguos.';
comment on column public.comprobantes_pago.serie            is 'Serie de 4 caracteres: B001 para boletas, F001 para facturas.';
comment on column public.comprobantes_pago.correlativo      is 'Número dentro de la serie, desde 1 (se muestra con 8 dígitos: B001-00000001).';

-- 2. Contador de cada serie: el último correlativo emitido.
create table if not exists public.comprobante_series (
    serie              text    primary key,
    tipo_comprobante   text    not null,
    ultimo_correlativo integer not null default 0,
    constraint comprobante_series_tipo_ck check (
        (tipo_comprobante = 'BOLETA' and serie ~ '^B[A-Z0-9]{3}$') or (tipo_comprobante = 'FACTURA' and serie ~ '^F[A-Z0-9]{3}$')),
    constraint comprobante_series_correlativo_ck check (ultimo_correlativo between 0 and 99999999)
);

insert into public.comprobante_series (serie, tipo_comprobante) values ('B001', 'BOLETA'), ('F001', 'FACTURA')
on conflict (serie) do nothing;

comment on table public.comprobante_series is 'Último correlativo emitido por serie. El backend lo incrementa dentro de la transacción del pago.';

-- Sin políticas RLS: el acceso por la API pública de Supabase queda denegado (igual que el resto de pagos).
alter table public.comprobante_series enable row level security;

commit;

-- Verificación (debe devolver B001 y F001 con último correlativo 0, y las 3 columnas nuevas):
-- select * from public.comprobante_series order by serie;
-- select column_name from information_schema.columns
--  where table_schema = 'public' and table_name = 'comprobantes_pago' and column_name in ('tipo_comprobante', 'serie', 'correlativo');
