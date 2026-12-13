# Cambios pendientes en el backend

El rediseño de diciembre de 2026 tocó **solo el frontend**. Estos puntos necesitan backend y quedan a tu cargo.
Las rutas son relativas a `backend/src/main/java/com/nexora/backend/`.

## 1. Bloquear en el servidor los pagos de clientes extrajudiciales (prioritario)

Hoy el bloqueo es solo de interfaz (botones ocultos y pantallas bloqueadas). La API sigue aceptando el cobro y el
voucher si alguien llama directamente. Los préstamos nuevos sí están bloqueados (`PrestamoServicio`).

En `pagos/servicios`, validar en `CobroServicio` (`abrirORecuperar`, `agregarComponente`, `resolverComponente`,
`confirmar`), en `VoucherServicio` (`subir`, `confirmar`) y en `VerificacionYapeServicio`:

```java
if (EstadoCliente.EXTRAJUDICIAL.equals(estados.actualizar(prestamo.clienteId()))) {
    throw new PrestamoException(Codigo.CLIENTE_EXTRAJUDICIAL,
            "El cliente está en cobranza extrajudicial: no se admiten cobros ni vouchers.");
}
```

- `estados` es `EstadoClienteServicio` (inyectarlo en cada servicio).
- Crear `CLIENTE_EXTRAJUDICIAL` en `PrestamoException.Codigo` y devolverlo como 409 en `ManejadorErroresPrestamo`.
- Poner la validación **después** de resolver los reintentos idempotentes (un pago ya registrado debe seguir devolviéndose).
- Decidir qué pasa con un cobro que quedó ABIERTO con importes ya confirmados antes de que el cliente pasara a extrajudicial.

## 2. `clientes.estado` puede quedar desactualizado

Se recalcula a las 00:00 (`EstadoClienteServicio.actualizarCadaDia`), al registrar préstamos y al consultar clientes.
Si el servidor está dormido a medianoche, el cron no corre. El listado y el detalle de préstamos devuelven el valor
guardado. El frontend lo compensa (`src/features/loans/extrajudicial.tsx` deriva los 12 meses desde los vencimientos).

Recomendado: que `PrestamoConsultaServicio.listarCartera` y `detalle` calculen el estado al vuelo con
`EstadoCliente.de(...)` considerando **todos** los préstamos del cliente, o ejecutar `actualizarTodos()` al arrancar.

## 3. Pago con voucher: solo lectura con IA

La pantalla envía el archivo a `POST /api/prestamos/{id}/vouchers/lectura`; el servidor lo manda a OpenAI
(`OPENAI_API_KEY`, `OPENAI_MODEL`) y devuelve los datos. No escribe en la base ni en disco, no registra pagos y no
verifica que el dinero haya llegado. Las lecturas viven en la memoria del navegador hasta recargar o cerrar sesión.

Pendiente para más adelante:

- Verificar la operación y registrar el pago con una pasarela (por ejemplo, Mercado Pago).
- Los endpoints anteriores (`/api/prestamos/{id}/vouchers` y `/api/vouchers/{id}/...`) con lectura simulada siguen en el
  backend, pero la pantalla ya no los usa: retirarlos o adaptarlos al integrar la pasarela.

## 4. Opcional

«Todas las agencias» pide `GET /api/prestamos` una vez por sucursal y une los resultados
(`prestamosApi.listarTodasLasAgencias`). Un parámetro `agenciaId=todas` en `listarCartera` lo resolvería en una sola
petición; conviene si crece el número de sucursales.

`GET /api/prestamos` podría aceptar un filtro por situación extrajudicial. Hoy el navegador separa esas filas, lo que
basta mientras el listado llegue completo.
