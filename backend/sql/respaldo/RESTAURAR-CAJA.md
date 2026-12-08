# Recuperación del respaldo de caja y reposiciones

El retiro de caja (`2026-12-08-retiro-caja-y-reposiciones.sql`) elimina siete tablas y tres funciones **exclusivas** de caja.
No toca `prestamos`, `cuotas`, `clientes`, `contratos_prestamo`, `perfiles` ni `agencias`.

## Dos copias de seguridad

1. **Archivo `caja-completo.dump`** (el fiel). Se genera ANTES de migrar con `respaldar-caja.sh`. Contiene el esquema y los
   datos con restricciones, índices y triggers.
2. **Instantánea dentro de la base** (`respaldo_caja_20261208`). La propia migración copia los datos (solo datos, sin
   restricciones ni triggers) antes de borrar, dentro de la misma transacción. Sirve como segunda línea si se perdiera el
   archivo; se elimina a mano cuando el equipo confirme que ya no hace falta (`drop schema respaldo_caja_20261208 cascade;`).

## Restaurar (solo si se decide volver atrás; la aplicación nueva NO usa estos objetos)

```bash
# 1. Funciones (los triggers del dump las necesitan):
psql "$CONEXION" -v ON_ERROR_STOP=1 -f respaldo-caja-<fecha>/caja-funciones.sql
# 2. Tablas con sus datos, restricciones, índices y triggers:
pg_restore --dbname="$CONEXION" --no-owner --single-transaction respaldo-caja-<fecha>/caja-completo.dump
```

Si prefieres comprobar antes en una base de pruebas: crea una base vacía con el esquema actual y ejecuta los mismos dos pasos.
Restaurar la base no reactiva la funcionalidad: el código de caja fue eliminado de la aplicación (ver historial de git).

## Verificación posterior a la restauración

```sql
select count(*) from public.cajas;
select count(*) from public.caja_movimientos;
select count(*) from public.reposiciones;
```
Los conteos deben coincidir con `SHA256SUMS`/el informe que se generó al respaldar (el script imprime las tablas del dump).
