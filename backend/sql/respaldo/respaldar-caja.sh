#!/usr/bin/env bash
# =====================================================================================================================
# RESPALDO previo al retiro de caja y reposiciones (migración 2026-12-08-retiro-caja-y-reposiciones.sql).
#
#  * Solo LEE la base: pg_dump no modifica nada.
#  * Genera dos archivos en ./respaldo-caja-<fecha>/ :
#      caja-completo.dump   formato custom de pg_dump: esquema + datos de las 7 tablas exclusivas de caja, con sus
#                           restricciones, índices, triggers y datos. Es el respaldo FIEL y el que se usa para restaurar.
#      caja-funciones.sql   definición de las 3 funciones exclusivas de caja (por si hay que recrearlas a mano).
#  * Este respaldo NO forma parte de la aplicación: la aplicación ya no usa ninguno de estos objetos.
#
# Uso (PGPASSWORD o ~/.pgpass para la clave; la URL es la de la conexión directa, no la del pooler transaccional):
#   export PGPASSWORD='...'
#   ./respaldar-caja.sh "host=db.PROYECTO.supabase.co port=5432 dbname=postgres user=postgres sslmode=require"
# =====================================================================================================================
set -euo pipefail

CONEXION="${1:?Indica la cadena de conexión: ./respaldar-caja.sh \"host=... port=5432 dbname=postgres user=postgres sslmode=require\"}"
DESTINO="respaldo-caja-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$DESTINO"

TABLAS=(caja_auditoria caja_movimientos cajas hermes_verificaciones reposicion_incidencias reposicion_recepciones reposiciones)
ARGS=()
for t in "${TABLAS[@]}"; do ARGS+=(--table="public.$t"); done

pg_dump "$CONEXION" --format=custom --no-owner --no-privileges "${ARGS[@]}" --file="$DESTINO/caja-completo.dump"

psql "$CONEXION" -At -v ON_ERROR_STOP=1 -c "
  select pg_get_functiondef(p.oid) || ';'
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('caja_solo_insercion', 'caja_movimientos_aplicar', 'cajas_proteger_saldo')
  order by p.proname" > "$DESTINO/caja-funciones.sql"

# Comprobación: el respaldo se puede leer y contiene las 7 tablas.
pg_restore --list "$DESTINO/caja-completo.dump" | grep -c "TABLE public" | xargs echo "Tablas en el respaldo (se esperan 7):"
sha256sum "$DESTINO"/* > "$DESTINO/SHA256SUMS"
echo "Respaldo generado en $DESTINO/"
