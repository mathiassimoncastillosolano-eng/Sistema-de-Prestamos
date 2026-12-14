# Guía del dueño: verificación de Yape con NotiPagos

Alcance: app privada de trabajadores. El cliente paga desde su Yape; el asesor ingresa monto y código de 3 dígitos y el backend consulta evidencia a NotiPagos. No es pasarela, no hay webhooks ni cron. La transferencia sigue simulada. No es conciliación bancaria certificada.

## Variables (backend/.env, nunca en el navegador)
- YAPE_VERIFICATION_MODE = AUTO | SIMULADO | REAL (AUTO: sin config = simulado; config parcial = mal configurado; completa = real)
- NOTIPAGOS_BASE_URL (https obligatorio), NOTIPAGOS_API_KEY (vacía en el repo), NOTIPAGOS_API_KEY_<REF> por receptor
- NOTIPAGOS_LOOKBACK_MINUTES, NOTIPAGOS_CONNECT_TIMEOUT_MS, NOTIPAGOS_READ_TIMEOUT_MS, NOTIPAGOS_TIPO_YAPE (default yape, sin verificar con el proveedor)
El modo es estable por proceso: cambiarlo exige reiniciar. No hay fallback automático a simulación.

## Migración
`backend/sql/2026-12-09-yape-notipagos-evidencia-y-abonos.sql` (idempotente, aditiva). Aplicada en la base compartida. Política de mora vigente: PAUSA_MENSUAL_V1 (un abono que reduce la cuota pausa la mora hasta fin de mes). SIN_PAUSA_V2 queda desactivada con `vigente_desde = 2999-12-31` en `politicas_mora`.

## Puesta en marcha controlada
1. Respaldar la BD y aplicar la migración. 2. Configurar receptor por agencia (teléfono/titular) y la referencia de llave. 3. Piloto con una agencia y montos pequeños. 4. Rollback: poner YAPE_VERIFICATION_MODE=SIMULADO y reiniciar; las tablas nuevas son aditivas.

## Verificaciones externas pendientes antes de activar
- Valor real del filtro `tipo` para Yape y zona horaria de `fecha_notif`.
- Alcance de la llave por empresa/receptor y retención de evidencia del proveedor.
- Job de purga de `yape_auditoria` > 180 días.

## Estado de pruebas (honesto)
- Frontend: tsc limpio; vitest cobro/voucher/yape-abono pasan (no se corrió la suite completa tras los últimos cambios).
- Adaptador HTTP contra servidor controlado: 68 aserciones OK con javac. JUnits añadidos en backend/src/test pero NO ejecutados (Maven bloqueado aquí).
- SQL: garantías verificadas en PG16. Faltan pruebas de concurrencia sobre el servicio Spring real y compilar PagoControlador.
- Pendiente: esqueletos de carga, mejoras de modo claro y revisión visual.
