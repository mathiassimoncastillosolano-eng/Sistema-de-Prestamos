# Guía del dueño: pago con voucher (Yape y Plin en NotiPagos; transferencias y depósitos a la cuenta BCP)

Alcance: app privada de trabajadores. **NotiPagos se usa solo en el pago con voucher.** El cobro presencial con Yape
abre el QR de Mercado Pago; la transferencia sigue igual.

## Flujo

1. El asesor abre «Pago con voucher» en el préstamo y sube una o varias capturas de pago: **Yape, Plin, apps de bancos,
   transferencias, depósitos o correos de confirmación** (PNG, JPG o PDF, máx. 5 MB). Con «Tomar foto» fotografía un
   **voucher impreso** (depósito en agente o ventanilla, transferencia o captura impresa); las fotos de más de 3 MB se
   reducen en el navegador antes de subirlas.
2. La IA (OpenAI, desde el servidor) lee cada captura: monto, medio, fecha y hora, quién pagó, n.º de operación y, en un
   Yape, el código de seguridad. El servidor sella lo leído: el asesor no puede editarlo. Si algo se leyó mal, se sube
   otra captura. Si el archivo no es una constancia de pago, se avisa y no se puede verificar.
3. «Verificar pagos» decide, según **a dónde fue el pago**, cómo se comprueba:
   - **A una cuenta bancaria** (BCP → BCP a la cuenta `570-03703691-0-55`, interbancaria al CCI
     `002-570-103703691055-03`, o depósito en agente o ventanilla): se valida con la propia constancia, sin NotiPagos.
     La cuenta de destino debe coincidir con la cuenta BCP o el CCI de la empresa (se aceptan dígitos ocultos: se comparan
     los visibles, al menos 4), el beneficiario visible debe ser compatible con el titular (Lucas Leonardo Muñoz Wong,
     aunque venga abreviado o con el nombre del banco), se exige el n.º de operación y la fecha no puede ser futura (no hay
     antigüedad máxima). La operación no puede haber respaldado otro pago (monto + n.º de operación + minuto, y la huella
     de la imagen). Si la cuenta o el beneficiario no son los de la empresa: «Otro destinatario».
   - **A Yape o Plin**, aunque se haya enviado desde la app de un banco (por ejemplo «Yapear a celular» del BCP): se
     confirma en NotiPagos. Antes se revisa la captura: si el nombre visible del destinatario no es compatible con el
     titular o los dígitos visibles del celular no son los del 968 330 483, se rechaza como «Otro destinatario» sin
     consultar NotiPagos. Si la captura no muestra destinatario, decide NotiPagos.

   En NotiPagos se busca cada operación por **monto y fecha y hora (±2 minutos)**:
   - **Yape:** además por su código de seguridad de 3 dígitos, que lo identifica.
   - **Plin y yapeos desde un banco** (sin código): se consulta solo por monto en todos los medios de NotiPagos. Si se
     conoce el nombre de quien pagó, debe coincidir con el remitente que informa NotiPagos (que suele venir abreviado,
     «Maria L. Q.»). Si aun así hay varios pagos posibles, la captura queda como «Varias coincidencias» y no se asocia:
     hay que subir una captura donde se lea el nombre completo.
   - En todos los casos se comprueba que la operación no respalde ya otro pago. Un pago a Yape o Plin de hace más de 24
     horas se rechaza sin dar detalles.
4. La pantalla muestra el total abonado, la deuda actual con mora (a la fecha del pago más reciente), lo que se aplica
   por cuota, las cuotas cubiertas (por ejemplo, 1.5), la deuda restante y el excedente a devolver.
5. **Solo «Asociar pago» escribe en la base:** un pago (`pagos`, origen `VOUCHER`), un medio por operación
   (`pago_medios`: procedencia `NOTIPAGOS` con medio `YAPE` o `TRANSFERENCIA`, o procedencia `CONSTANCIA` con medio
   `TRANSFERENCIA` para las transferencias y depósitos a la cuenta BCP) y una fila por operación en
   `voucher_operaciones`, con el medio con que pagó el cliente, cómo se verificó (`verificacion`), la cuenta de la
   empresa que coincidió (`cuenta_destino`) y el beneficiario leído. Las imágenes no se
   guardan: solo los datos leídos y la huella SHA-256 del archivo.

La misma operación no puede respaldar dos pagos: lo impiden los índices únicos de `voucher_operaciones` (id de
NotiPagos, hash, monto + código + minuto, monto + n.º de operación + minuto, y huella de la captura) y de `pago_medios`
(referencia).

## Medios de pago para el cliente (PDF)

En el detalle del préstamo y en «Pago con voucher», **«Medios de pago PDF»** descarga una hoja para enviar al cliente:
Yape y Plin (968 330 483) con sus QR, la cuenta BCP y el CCI, el titular y lo que toca pagar (próxima cuota y monto
vencido). Los QR se redibujan como vectores desde el contenido exacto de los QR oficiales (`src/lib/medios-cobro.ts`,
con su CRC EMVCo): se leen igual que los originales pero nítidos a cualquier tamaño. Los datos de cobro están escritos en
el código: `src/lib/medios-cobro.ts` (frontend) y `CuentasEmpresa.java` (backend), que deben coincidir.

## Variables en Render (nunca en el navegador)

| Variable | Uso |
|---|---|
| `NOTIPAGOS_API_KEY` | Llave de consulta de NotiPagos. Obligatoria para verificar. |
| `NOTIPAGOS_EMPRESA_ID` | Opcional: solo si la llave abarca varias empresas. |
| `NOTIPAGOS_BASE_URL`, `NOTIPAGOS_TIPO_YAPE`, `NOTIPAGOS_CONNECT_TIMEOUT_MS`, `NOTIPAGOS_READ_TIMEOUT_MS` | Opcionales; tienen valores por defecto. |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | Lectura de las capturas con IA. |

Sin `NOTIPAGOS_API_KEY` la pantalla avisa que la verificación no está configurada (`NOTIPAGOS_NO_CONFIGURADO`) solo si
hay capturas de Yape o Plin: las transferencias y depósitos a la cuenta BCP se validan igual.
Ya no se usan `YAPE_VERIFICATION_MODE`, `NOTIPAGOS_API_KEY_<REF>`, `NOTIPAGOS_LOOKBACK_MINUTES` ni `VOUCHERS_DIR`.

## Base de datos

1. **Antes del despliegue:** `backend/sql/2026-12-14-voucher-operaciones-notipagos.sql` (crea `voucher_operaciones`
   y permite medios Yape con procedencia `NOTIPAGOS`). Es aditivo y se puede ejecutar más de una vez.
   Luego `backend/sql/2026-12-14-voucher-otros-medios.sql` (código de seguridad opcional, n.º de operación y medio del
   cliente, y transferencias verificadas en NotiPagos). También antes del despliegue y se puede repetir.
   Después `backend/sql/2026-12-15-voucher-constancias-bancarias.sql` (transferencias y depósitos a la cuenta BCP
   validados con la constancia: `notipagos_id` opcional, `verificacion`, `cuenta_destino`, `beneficiario` y procedencia
   `CONSTANCIA`). Antes del despliegue; aditivo y se puede repetir.
2. **Después del despliegue:** `backend/sql/2026-12-14-limpieza-notipagos-cobro.sql` (retira las tablas de evidencias
   y receptores de Yape del cobro, los fixtures de simulación y la tabla `vouchers` antigua). Corre en una sola
   transacción y conserva lo que todavía tenga datos que respaldar; al final muestra qué retiró y qué conservó.

Ambos scripts se probaron sobre PostgreSQL con el esquema de las migraciones anteriores: re-ejecución, restricciones
(código de 3 dígitos, aplicado ≤ monto, solo inserción, NotiPagos solo con Yape), duplicados y la salvaguarda de la
limpieza con evidencias antiguas.
