-- =====================================================================================================================
-- PAGO CON TARJETA EN EL POS DE LA AGENCIA Y PAGO CON MERCADO PAGO
--
--  El cliente pasa su tarjeta por el POS (Izipay, Niubiz, etc.). El sistema no se conecta al POS: el asesor registra el
--  pago como medio TARJETA con el número de operación que imprime el voucher, y lo confirma cuando el voucher dice APROBADO.
--
--  Mercado Pago: el cliente escanea un QR con el monto ya puesto y paga con tarjeta o Yape. El pago entra como medio
--  MERCADOPAGO (procedencia MERCADOPAGO) con el id de pago de Mercado Pago como referencia, ya CONFIRMADO, porque solo se
--  guarda después de que la API de Mercado Pago responde «approved».
--
--  * Solo cambia CHECKs e índices: no borra ni modifica filas.
--  * Aplicar ANTES de desplegar el backend nuevo.
-- =====================================================================================================================

-- ---------------------------------------------------------------------------------------------- componentes del cobro
alter table public.cobro_componentes drop constraint if exists cobro_componentes_medio_ck;
alter table public.cobro_componentes add constraint cobro_componentes_medio_ck
    check (medio in ('YAPE', 'TRANSFERENCIA', 'TARJETA', 'MERCADOPAGO'));

alter table public.cobro_componentes drop constraint if exists cobro_componentes_procedencia_ck;
alter table public.cobro_componentes add constraint cobro_componentes_procedencia_ck check (
    procedencia in ('SIMULADA', 'NOTIPAGOS', 'POS', 'MERCADOPAGO')
    and (procedencia = 'SIMULADA') = simulado
    and (procedencia <> 'NOTIPAGOS' or (medio = 'YAPE' and evidencia_id is not null and estado = 'CONFIRMADO'))
    -- La tarjeta siempre viene del POS, y el POS solo cobra tarjetas.
    and ((medio = 'TARJETA') = (procedencia = 'POS'))
    -- Un pago de Mercado Pago solo existe aprobado por Mercado Pago.
    and ((medio = 'MERCADOPAGO') = (procedencia = 'MERCADOPAGO'))
    and (medio <> 'MERCADOPAGO' or estado = 'CONFIRMADO'));

-- Antes un número cancelado no se podía volver a escribir. Ahora solo cuenta si el componente sigue en espera o confirmado,
-- así el asesor puede corregir un importe mal digitado. El doble uso real lo sigue impidiendo pago_medios_referencia_uq.
drop index if exists public.cobro_componentes_referencia_uq;
create unique index cobro_componentes_referencia_uq on public.cobro_componentes (medio, referencia)
    where estado in ('EN_ESPERA', 'CONFIRMADO');

-- ---------------------------------------------------------------------------------------------- medios del pago
alter table public.pago_medios drop constraint if exists pago_medios_medio_ck;
alter table public.pago_medios add constraint pago_medios_medio_ck
    check (medio in ('EFECTIVO', 'YAPE', 'TRANSFERENCIA', 'TARJETA', 'MERCADOPAGO'));

alter table public.pago_medios drop constraint if exists pago_medios_procedencia_ck;
alter table public.pago_medios add constraint pago_medios_procedencia_ck check (
    procedencia in ('SIMULADA', 'PRESENCIAL', 'NOTIPAGOS', 'POS', 'MERCADOPAGO')
    and (procedencia <> 'NOTIPAGOS' or (medio = 'YAPE' and evidencia_id is not null))
    and (procedencia <> 'PRESENCIAL' or medio = 'EFECTIVO')
    and (medio <> 'TRANSFERENCIA' or procedencia = 'SIMULADA')
    and ((medio = 'TARJETA') = (procedencia = 'POS'))
    and ((medio = 'MERCADOPAGO') = (procedencia = 'MERCADOPAGO')));
