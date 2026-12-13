# Cambios pendientes en el backend

El rediseño de diciembre de 2026 tocó **solo el frontend**. Estos puntos necesitan backend y quedan a tu cargo.
Las rutas son relativas a `backend/src/main/java/com/nexora/backend/`.

## Ya resueltos

- Bloqueo en el servidor de los pagos de clientes extrajudiciales (cobro, Yape y voucher): error 409 `CLIENTE_EXTRAJUDICIAL`.
- Estado del cliente al día: el listado y el detalle de préstamos lo calculan al vuelo y el servidor recalcula todos al arrancar.
- El cliente extrajudicial lo es para siempre (`clientes.extrajudicial_desde`).

## 1. Pago con voucher: solo lectura con IA

La pantalla envía el archivo a `POST /api/prestamos/{id}/vouchers/lectura`; el servidor lo manda a OpenAI
(`OPENAI_API_KEY`, `OPENAI_MODEL`) y devuelve los datos. No escribe en la base ni en disco, no registra pagos y no
verifica que el dinero haya llegado. Las lecturas viven en la memoria del navegador hasta recargar o cerrar sesión.

Pendiente para más adelante:

- Verificar la operación y registrar el pago con una pasarela (por ejemplo, Mercado Pago).
- Los endpoints anteriores (`/api/prestamos/{id}/vouchers` y `/api/vouchers/{id}/...`) con lectura simulada siguen en el
  backend, pero la pantalla ya no los usa: retirarlos o adaptarlos al integrar la pasarela.

## 2. Opcional

«Todas las agencias» pide `GET /api/prestamos` una vez por sucursal y une los resultados
(`prestamosApi.listarTodasLasAgencias`). Un parámetro `agenciaId=todas` en `listarCartera` lo resolvería en una sola
petición; conviene si crece el número de sucursales.

`GET /api/prestamos` podría aceptar un filtro por situación extrajudicial. Hoy el navegador separa esas filas, lo que
basta mientras el listado llegue completo.
