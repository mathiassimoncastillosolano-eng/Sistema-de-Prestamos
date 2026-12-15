-- =====================================================================================================================
-- EFECTIVO CON UN DECIMAL: REDONDEO A FAVOR DE LA EMPRESA
--
--  En efectivo no circulan monedas de 1 ni de 5 céntimos: lo recibido y lo cobrado van en múltiplos de S/ 0.10. Si lo que se
--  aplica a la deuda tiene céntimos (S/ 12.44), se cobra hacia arriba (S/ 12.50): la empresa nunca regala un céntimo. La
--  diferencia (S/ 0.06) es el redondeo: no amortiza la deuda ni es vuelto. Por eso:
--    * pago_medios.redondeo guarda esa diferencia (siempre 0 fuera del efectivo, y menor que S/ 0.10);
--    * el vuelto pasa a ser lo entregado menos lo aplicado y el redondeo.
--  El servidor exige además que el efectivo recibido sea múltiplo de S/ 0.10 (no la base, para no romper el backend anterior
--  durante el despliegue).
--
--  * APLICAR ANTES de desplegar el backend nuevo. Es aditiva y segura de repetir: no borra ni modifica filas; las que ya
--    existen quedan con redondeo 0 y siguen cumpliendo la restricción.
-- =====================================================================================================================

begin;

alter table public.pago_medios add column if not exists redondeo numeric(12,2) not null default 0;

alter table public.pago_medios drop constraint if exists pago_medios_vuelto_ck;
alter table public.pago_medios add constraint pago_medios_vuelto_ck check (
    redondeo >= 0 and redondeo < 0.10
    and importe_entregado >= importe_aplicado + redondeo
    and vuelto = importe_entregado - importe_aplicado - redondeo
    and (medio = 'EFECTIVO' or (vuelto = 0 and redondeo = 0)));

comment on column public.pago_medios.redondeo is
    'Efectivo cobrado de más para no dar céntimos sueltos (12.44 se cobra 12.50 → 0.06). A favor de la empresa: no amortiza ni es vuelto.';

commit;

-- ------------------------------------------------------------------------------------------------ comprobación
-- Debe devolver una fila por objeto, todas con «ok».
select 'columna pago_medios.redondeo' as objeto,
       case when exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'pago_medios' and column_name = 'redondeo')
            then 'ok' else 'FALTA' end as resultado
union all
select 'restricción pago_medios_vuelto_ck con redondeo',
       case when pg_get_constraintdef((select oid from pg_constraint where conname = 'pago_medios_vuelto_ck')) like '%redondeo%'
            then 'ok' else 'FALTA' end;
