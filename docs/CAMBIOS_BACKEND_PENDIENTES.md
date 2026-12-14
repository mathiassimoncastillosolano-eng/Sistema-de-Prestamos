# Cambios pendientes en el backend

El rediseño de diciembre de 2026 tocó **solo el frontend**. Estos puntos necesitan backend y quedan a tu cargo.
Las rutas son relativas a `backend/src/main/java/com/nexora/backend/`.

## Ya resueltos

- Bloqueo en el servidor de los pagos de clientes extrajudiciales (cobro, Yape y voucher): error 409 `CLIENTE_EXTRAJUDICIAL`.
- Estado del cliente al día: el listado y el detalle de préstamos lo calculan al vuelo y el servidor recalcula todos al arrancar.
- El cliente extrajudicial lo es para siempre (`clientes.extrajudicial_desde`).

- Pago con voucher: lectura con IA, verificación en NotiPagos y asociación del pago
  (`/api/prestamos/{id}/vouchers/lectura`, `/verificacion` y `/asociacion`). Ver `docs/GUIA_YAPE_NOTIPAGOS.md`.
  Los endpoints antiguos de vouchers y de Yape en el cobro se retiraron.

## 1. Opcional

«Todas las agencias» pide `GET /api/prestamos` una vez por sucursal y une los resultados
(`prestamosApi.listarTodasLasAgencias`). Un parámetro `agenciaId=todas` en `listarCartera` lo resolvería en una sola
petición; conviene si crece el número de sucursales.

`GET /api/prestamos` podría aceptar un filtro por situación extrajudicial. Hoy el navegador separa esas filas, lo que
basta mientras el listado llegue completo.
