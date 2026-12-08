-- =====================================================================================================================
-- RETIRO COMPLETO de caja del asesor y reposiciones (decisión del proyecto: el asesor ya no depende de caja para
-- registrar préstamos).
--
--  ANTES DE EJECUTAR:
--    1. Ejecuta backend/sql/respaldo/respaldar-caja.sh y conserva la carpeta que genera (ver RESTAURAR-CAJA.md).
--    2. Despliega el backend nuevo (el anterior inserta en caja_movimientos al registrar préstamos y fallaría).
--
--  ALCANCE (todo explícito, sin CASCADE):
--    Tablas  : caja_auditoria, caja_movimientos, reposicion_incidencias, reposicion_recepciones, reposiciones,
--              hermes_verificaciones, cajas
--    Funciones: caja_movimientos_aplicar(), cajas_proteger_saldo(), caja_solo_insercion()
--    Se llevan consigo sus índices, restricciones y triggers propios (pertenecen a esas tablas).
--    NO se toca: prestamos, cuotas, clientes, contratos_prestamo, perfiles, agencias, ubicaciones ni sus triggers
--    (tg_cuotas_*, tg_prestamos_bloqueo, sp_sincronizar_estado_prestamo).
--
--  SEGURIDAD:
--    * Una sola transacción: o se retira todo o no cambia nada.
--    * Verifica antes que NINGÚN objeto ajeno a caja dependa de los que se van a borrar (claves foráneas, vistas,
--      triggers o funciones de otras tablas). Si encuentra alguno, aborta y lo nombra.
--    * Copia los datos a un esquema de respaldo dentro de la base (segunda línea tras el pg_dump).
--    * Idempotente: si los objetos ya no existen, no hace nada.
-- =====================================================================================================================
begin;

-- ---- 0. ¿Hay algo que retirar? ---------------------------------------------------------------------------------------
do $$
declare
    v_tablas text[] := array['caja_auditoria', 'caja_movimientos', 'reposicion_incidencias', 'reposicion_recepciones',
                             'reposiciones', 'hermes_verificaciones', 'cajas'];
    v_existentes text[];
    v_dependiente record;
begin
    select coalesce(array_agg(c.relname), '{}') into v_existentes
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relname = any (v_tablas);

    -- ---- 1. Dependencias ajenas a caja ------------------------------------------------------------------------------
    -- a) Claves foráneas de tablas que NO son de caja hacia tablas de caja.
    for v_dependiente in
        select cr.relname as tabla_origen, k.conname, ct.relname as tabla_destino
        from pg_constraint k
        join pg_class cr on cr.oid = k.conrelid
        join pg_class ct on ct.oid = k.confrelid
        join pg_namespace n on n.oid = ct.relnamespace
        where k.contype = 'f' and n.nspname = 'public' and ct.relname = any (v_tablas)
          and not (cr.relname = any (v_tablas))
    loop
        raise exception 'ABORTADO: la tabla ajena a caja % tiene la clave foránea % hacia %. Resuélvelo antes de retirar caja.',
            v_dependiente.tabla_origen, v_dependiente.conname, v_dependiente.tabla_destino;
    end loop;

    -- b) Vistas o reglas que lean tablas de caja.
    for v_dependiente in
        select distinct v.relname as vista, t.relname as tabla
        from pg_rewrite r
        join pg_class v on v.oid = r.ev_class
        join pg_depend d on d.objid = r.oid and d.classid = 'pg_rewrite'::regclass
        join pg_class t on t.oid = d.refobjid and d.refclassid = 'pg_class'::regclass
        join pg_namespace n on n.oid = t.relnamespace
        where n.nspname = 'public' and t.relname = any (v_tablas) and v.relname <> t.relname
          and not (v.relname = any (v_tablas))
    loop
        raise exception 'ABORTADO: la vista % depende de la tabla de caja %.', v_dependiente.vista, v_dependiente.tabla;
    end loop;

    -- c) Triggers de tablas AJENAS a caja que ejecuten funciones de caja.
    for v_dependiente in
        select c.relname as tabla, g.tgname, p.proname
        from pg_trigger g
        join pg_class c on c.oid = g.tgrelid
        join pg_proc p on p.oid = g.tgfoid
        join pg_namespace n on n.oid = p.pronamespace
        where not g.tgisinternal and n.nspname = 'public'
          and p.proname in ('caja_movimientos_aplicar', 'cajas_proteger_saldo', 'caja_solo_insercion')
          and not (c.relname = any (v_tablas))
    loop
        raise exception 'ABORTADO: el trigger % de la tabla ajena % usa la función de caja %.',
            v_dependiente.tgname, v_dependiente.tabla, v_dependiente.proname;
    end loop;

    -- d) Funciones propias de otros módulos que mencionen tablas de caja en su cuerpo.
    for v_dependiente in
        select p.proname, t as tabla
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        cross join unnest(v_tablas) as t
        where n.nspname = 'public' and p.prokind = 'f'
          and p.proname not in ('caja_movimientos_aplicar', 'cajas_proteger_saldo', 'caja_solo_insercion')
          and p.prosrc ~* ('\m' || t || '\M')
    loop
        raise exception 'ABORTADO: la función % menciona la tabla de caja %.', v_dependiente.proname, v_dependiente.tabla;
    end loop;

    if cardinality(v_existentes) = 0 then
        raise notice 'No hay tablas de caja: nada que retirar.';
    else
        raise notice 'Se retirarán: %', v_existentes;
    end if;
end;
$$;

-- ---- 2. Instantánea de datos dentro de la base (segunda línea de respaldo; no forma parte de la aplicación) ---------------
-- Solo datos, sin restricciones ni triggers. El respaldo fiel es el pg_dump previo. Se borra con:
--   drop schema respaldo_caja_20261208 cascade;
create schema if not exists respaldo_caja_20261208;
revoke all on schema respaldo_caja_20261208 from public;

do $$
declare
    t text;
begin
    foreach t in array array['cajas', 'hermes_verificaciones', 'reposiciones', 'reposicion_recepciones',
                              'reposicion_incidencias', 'caja_movimientos', 'caja_auditoria']
    loop
        if to_regclass('public.' || t) is not null
           and to_regclass('respaldo_caja_20261208.' || t) is null then
            execute format('create table respaldo_caja_20261208.%I as table public.%I', t, t);
        end if;
    end loop;
end;
$$;

-- ---- 3. Retiro ordenado (hijas antes que padres; la FK circular reposiciones <-> hermes se rompe primero) ----------------
-- Los triggers de solo inserción impiden DELETE/UPDATE, pero DROP TABLE no los dispara.
alter table if exists public.reposiciones drop constraint if exists reposiciones_hermes_fk;

-- hermes_verificaciones apunta a reposiciones y ya nadie apunta a hermes_verificaciones: puede ir primero.
drop table if exists public.hermes_verificaciones;
drop table if exists public.caja_auditoria;
drop table if exists public.caja_movimientos;
drop table if exists public.reposicion_incidencias;
drop table if exists public.reposicion_recepciones;
drop table if exists public.reposiciones;
drop table if exists public.cajas;

-- ---- 4. Funciones exclusivas de caja (sus triggers ya desaparecieron con las tablas) ------------------------------------
drop function if exists public.caja_movimientos_aplicar();
drop function if exists public.cajas_proteger_saldo();
drop function if exists public.caja_solo_insercion();

-- ---- 5. Verificación final (aborta y revierte todo si algo de caja sigue o si faltara algo compartido) ----------------------
do $$
declare
    v_restos text;
begin
    select string_agg(c.relname, ', ') into v_restos
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname in ('caja_auditoria', 'caja_movimientos', 'reposicion_incidencias', 'reposicion_recepciones',
                        'reposiciones', 'hermes_verificaciones', 'cajas');
    if v_restos is not null then
        raise exception 'Quedan tablas de caja: %', v_restos;
    end if;

    if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = 'public'
                 and p.proname in ('caja_movimientos_aplicar', 'cajas_proteger_saldo', 'caja_solo_insercion')) then
        raise exception 'Quedan funciones de caja.';
    end if;

    -- Lo compartido sigue intacto.
    if to_regclass('public.prestamos') is null or to_regclass('public.cuotas') is null
       or to_regclass('public.clientes') is null or to_regclass('public.contratos_prestamo') is null
       or to_regclass('public.perfiles') is null or to_regclass('public.agencias') is null then
        raise exception 'Falta una tabla compartida: la migración no debe continuar.';
    end if;
    if to_regprocedure('public.sp_sincronizar_estado_prestamo(uuid)') is null
       or to_regprocedure('public.tg_cuotas_orden()') is null then
        raise exception 'Faltan funciones compartidas de cuotas.';
    end if;
end;
$$;

commit;
