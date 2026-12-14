# Guía del dueño: pago con voucher verificado en NotiPagos (Yape, Plin, bancos)

Alcance: app privada de trabajadores. **NotiPagos se usa solo en el pago con voucher.** El cobro presencial con Yape
abre el QR de Mercado Pago; la transferencia sigue igual.

## Flujo

1. El asesor abre «Pago con voucher» en el préstamo y sube una o varias capturas de pago: **Yape, Plin, apps de bancos
   o transferencias** (PNG, JPG o PDF, máx. 5 MB).
2. La IA (OpenAI, desde el servidor) lee cada captura: monto, medio, fecha y hora, quién pagó, n.º de operación y, en un
   Yape, el código de seguridad. El servidor sella lo leído: el asesor no puede editarlo. Si algo se leyó mal, se sube
   otra captura. Si el archivo no es una constancia de pago, se avisa y no se puede verificar.
3. «Verificar con NotiPagos» busca cada operación por **monto y fecha y hora (±2 minutos)**:
   - **Yape:** además por su código de seguridad de 3 dígitos, que lo identifica.
   - **Plin, bancos, transferencias** (sin código): se consulta solo por monto en todos los medios de NotiPagos. Si se
     conoce el nombre de quien pagó, debe coincidir con el remitente que informa NotiPagos (que suele venir abreviado,
     «Maria L. Q.»). Si aun así hay varios pagos posibles, la captura queda como «Varias coincidencias» y no se asocia:
     hay que subir una captura donde se lea el nombre completo.
   - En todos los casos se comprueba que la operación no respalde ya otro pago. Un pago de hace más de 24 horas se
     rechaza sin dar detalles.
4. La pantalla muestra el total abonado, la deuda actual con mora (a la fecha del pago más reciente), lo que se aplica
   por cuota, las cuotas cubiertas (por ejemplo, 1.5), la deuda restante y el excedente a devolver.
5. **Solo «Asociar pago» escribe en la base:** un pago (`pagos`, origen `VOUCHER`), un medio Yape por operación
   (`pago_medios`, procedencia `NOTIPAGOS`: medio `YAPE` si llegó al Yape de la empresa, `TRANSFERENCIA` si lo recibió
   otro medio) y una fila por operación en `voucher_operaciones`, con el medio con que pagó el cliente. Las imágenes no se
   guardan: solo los datos leídos y la huella SHA-256 del archivo.

La misma operación no puede respaldar dos pagos: lo impiden los índices únicos de `voucher_operaciones` (id de
NotiPagos, hash, monto + código + minuto, monto + n.º de operación + minuto, y huella de la captura) y de `pago_medios`
(referencia).

## Variables en Render (nunca en el navegador)

| Variable | Uso |
|---|---|
| `NOTIPAGOS_API_KEY` | Llave de consulta de NotiPagos. Obligatoria para verificar. |
| `NOTIPAGOS_EMPRESA_ID` | Opcional: solo si la llave abarca varias empresas. |
| `NOTIPAGOS_BASE_URL`, `NOTIPAGOS_TIPO_YAPE`, `NOTIPAGOS_CONNECT_TIMEOUT_MS`, `NOTIPAGOS_READ_TIMEOUT_MS` | Opcionales; tienen valores por defecto. |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | Lectura de las capturas con IA. |

Sin `NOTIPAGOS_API_KEY` la pantalla avisa que la verificación no está configurada (`NOTIPAGOS_NO_CONFIGURADO`).
Ya no se usan `YAPE_VERIFICATION_MODE`, `NOTIPAGOS_API_KEY_<REF>`, `NOTIPAGOS_LOOKBACK_MINUTES` ni `VOUCHERS_DIR`.

## Base de datos

1. **Antes del despliegue:** `backend/sql/2026-12-14-voucher-operaciones-notipagos.sql` (crea `voucher_operaciones`
   y permite medios Yape con procedencia `NOTIPAGOS`). Es aditivo y se puede ejecutar más de una vez.
   Luego `backend/sql/2026-12-14-voucher-otros-medios.sql` (código de seguridad opcional, n.º de operación y medio del
   cliente, y transferencias verificadas en NotiPagos). También antes del despliegue y se puede repetir.
2. **Después del despliegue:** `backend/sql/2026-12-14-limpieza-notipagos-cobro.sql` (retira las tablas de evidencias
   y receptores de Yape del cobro, los fixtures de simulación y la tabla `vouchers` antigua). Corre en una sola
   transacción y conserva lo que todavía tenga datos que respaldar; al final muestra qué retiró y qué conservó.

Ambos scripts se probaron sobre PostgreSQL con el esquema de las migraciones anteriores: re-ejecución, restricciones
(código de 3 dígitos, aplicado ≤ monto, solo inserción, NotiPagos solo con Yape), duplicados y la salvaguarda de la
limpieza con evidencias antiguas.
