-- =====================================================================================================================
-- CLIENTE EXTRAJUDICIAL PARA SIEMPRE
--
--  * Regla del negocio: un cliente que pasa a cobranza extrajudicial NUNCA deja de serlo, aunque pague toda su deuda.
--    El estado se calcula con las cuotas, que no tienen memoria: esta columna guarda la fecha en que pasó a extrajudicial
--    para que el sistema la recuerde.
--  * La llena el backend (primera cuota impaga + 1 año) al recalcular el estado; una vez puesta no se borra.
--  * INCREMENTAL Y SEGURA DE REPETIR: solo AÑADE una columna vacía. No borra ni modifica datos existentes.
--  * Orden: aplícala ANTES de arrancar o desplegar el backend nuevo. La clase Cliente mapea esta columna y el backend
--    valida el esquema al arrancar (spring.jpa.hibernate.ddl-auto=validate): sin la columna, no arranca.
-- =====================================================================================================================

alter table public.clientes add column if not exists extrajudicial_desde date;

comment on column public.clientes.extrajudicial_desde is
  'Fecha en que el cliente pasó a cobranza extrajudicial. Una vez puesta no se borra: el cliente nunca deja de ser extrajudicial.';
