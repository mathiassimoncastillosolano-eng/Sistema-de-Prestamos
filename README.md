# Préstamos Castillo · Tecnología para la Gestión Crediticia

Registro y consulta de préstamos: dashboard, clientes (DNI · RUC 10 · RUC 20), solicitudes, préstamos con cronograma, consulta del cronograma dentro de cada préstamo y PDF.

> **Alcance: este sistema NO realiza ni registra pagos.** No existe tabla de pagos: nada en la interfaz ni en los servicios marca una cuota como pagada. Una cuota solo figura PAGADA si así está guardada en la base de datos; el sistema no la cambia.

> **Préstamos y cuotas (módulos reales).** Listado, detalle, cronograma, simulación, registro y PDF de préstamos usan el backend y PostgreSQL (`/api/prestamos`). Los estados del préstamo son solo **Vigente / En mora / Cancelado** y los de cuota **PENDIENTE / PAGADA / VENCIDA** (los CHECK de la BD). Se derivan al leer, en un único punto (`EvaluadorCartera`), de la fecha de hoy en Lima y de los vencimientos guardados: la lectura nunca escribe. Una cuota es VENCIDA si su fecha ya pasó y no está PAGADA; un préstamo está En mora si tiene alguna VENCIDA y Cancelado si todas son PAGADA. No hay solicitudes, aprobaciones ni rechazos: registrar un préstamo lo crea Vigente.

> **Alcance real vs. ficticio.** Son reales: autenticación, clientes, dashboard y **préstamos/cuotas**. Siguen en datos ficticios del navegador (`localStorage`) solo piezas ajenas a esta remasterización, como el centro de notificaciones (`components/layout/notifications.tsx`). La ficha de cliente lista sus préstamos desde la API, pero conserva su propia tabla (con icono de ojo), que no se tocó.

## Ejecutar

Requisitos: Node 20+, Java 17+ y una base PostgreSQL (Supabase) con el esquema de `perfiles/agencias/ubicaciones`.

```bash
# 1) Backend (puerto 8080). Copia backend/.env.example a backend/.env y rellénalo (no se versiona).
cd backend
set -a; source .env; set +a          # o define las variables en tu IDE
SESSION_COOKIE_SECURE=false ./mvnw spring-boot:run   # false SOLO en local sobre http

# 2) Frontend (http://localhost:5173; /api hace proxy al backend)
cd ..
npm install
npm run dev
npm run build      # tsc -b + vite build
npm run typecheck
npm test           # Vitest
```

### Crear un usuario para entrar
`perfiles.clave_hash` debe contener un hash **BCrypt**. Con `backend/db/crear-perfil-ejemplo.sql` (pgcrypto) se crea un perfil pasando la clave como variable de psql, sin escribirla en ningún archivo.

### Autenticación y seguridad
- `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`. La sesión es una cookie **HttpOnly** (`NEXORA_SESION`) emitida por el servidor; el navegador no guarda tokens (ni `localStorage`).
- CSRF por doble envío (cookie `XSRF-TOKEN` → cabecera `X-XSRF-TOKEN`). Bloqueo temporal tras 5 intentos fallidos por correo.
- En **cada** petición autenticada el servidor relee el perfil: si se desactiva, cambia de rol o su agencia deja de ser válida, la sesión se revoca. El rol sale siempre de la base de datos.
- Roles `asesor` y `gerencia` (valores exactos de la BD). Permisos en `src/lib/permissions.ts`; guards por URL en `src/app/App.tsx`.

### Despliegue
- **Vercel (frontend):** edita `vercel.json` y sustituye `REEMPLAZA-CON-LA-URL-DE-TU-BACKEND` por la URL HTTPS del backend; así `/api` es del mismo origen y la cookie es de primera parte. No hay variables de entorno en el frontend.
- **Pago con voucher:** el backend necesita `OPENAI_API_KEY` y `OPENAI_MODEL` (un modelo que admita imágenes, PDF y salidas estructuradas) para leer las capturas, y `NOTIPAGOS_API_KEY` para verificarlas. Sin ellas la pantalla avisa que falta configurar. Las capturas se envían a OpenAI y el sistema no las guarda. Detalle en `docs/GUIA_YAPE_NOTIPAGOS.md`.
- **Backend:** variables `SUPABASE_DB_URL`, `SUPABASE_DB_USER`, `SUPABASE_DB_PASSWORD` (y opcionales documentadas en `backend/.env.example`). `SESSION_COOKIE_SECURE` debe quedar en `true` en producción. Las sesiones viven en memoria: una sola instancia (con varias, usar Spring Session JDBC).

## Stack

React 19 · TypeScript (strict) · Vite · Tailwind CSS v4 · Radix UI (Dialog, Dropdown, Tooltip, Tabs, RadioGroup) · Lucide · Motion · Recharts · TanStack Table **v8** · React Hook Form + Zod · date-fns · Vitest + Testing Library.

Notas de decisión:
- Los componentes de `components/ui` están escritos a mano **al estilo de shadcn/ui** sobre Radix + `class-variance-authority`; no se ejecutó el CLI de shadcn. Son tuyos: se editan directamente.
- TanStack Table se fijó en **v8**: es la API estable y documentada; la v9 es otra API.
- Rutas con `HashRouter` (`#/clientes/C001`) para poder servirse como estático sin configurar el servidor. Las URL antiguas (`#cliente/C001`) ya no existen.

## Estructura

```
src/
  app/              App, rutas (carga diferida por pantalla), proveedores
  components/ui/    design system: button, field, modal, sheet, tabs, toast, stepper…
  components/layout/ shell, sidebar, header (título de sección y fecha), notificaciones
  components/data-display/  DataTable, StatusBadge (préstamo/cliente), AnimatedNumber, tooltips de gráficos…
  features/         dashboard · clients · loans · installments · auth
  lib/              config · finance · analytics · selectors · validation · format · dates · motion · pdf
  services/         store (estado + persistencia) · actions (escrituras) · identity (consulta simulada) · storage
  mocks/seed.ts     datos de demostración
  styles/index.css  tokens de diseño (claro/oscuro), impresión, movimiento reducido
tests/              finanzas, semilla, acciones, analíticas, UI (+ fixtures golden del código original)
legacy/             prototipo original (HTML/CSS/JS), solo referencia y para regenerar los fixtures
docs/AUDITORIA.md   auditoría del proyecto original y registro de cambios
```

Separación de responsabilidades: las reglas financieras viven **solo** en `lib/finance.ts`; los esquemas Zod (`lib/validation.ts`) delegan en ellas; las escrituras pasan por `services/actions.ts`, que revalida siempre; los componentes solo presentan.

## Reglas financieras (conservadas)

Mínimo S/ 1,000 · límite S/ 10,000 de capital pendiente por cliente en toda la empresa · TEA 30 % · plazo 1–60 meses · sin cobro inicial. Las reglas viven en el backend y llegan al frontend por `GET /api/prestamos/condiciones`; ya no se duplican en el navegador.

### Fórmula única y fechas

- `CalculadoraCronograma` (backend) es la **única** fórmula: sistema francés con cuotas iguales, **TEM = (1 + TEA)^(1/12) − 1**, interés = saldo × TEM, redondeo a 2 decimales y última cuota que cierra el saldo en 0.00. La simulación, el registro, el detalle y el PDF muestran exactamente lo que ella produce; el navegador no calcula cuotas.
- **Fecha de desembolso** = fecha actual de Lima (`America/Lima`), calculada por el servidor y no editable. El **día del desembolso cuenta como día 1**: la cuota *k* vence en `desembolso + 30·k − 1` días, calculado siempre desde la fecha original (sin encadenar), con 30 días entre cuotas. **Primera cuota** = desembolso + 29 días. Ejemplo: desembolso 19-oct-2026 → 17-nov-2026, 17-dic-2026, 16-ene-2027. Los préstamos registrados antes de este cambio conservan las fechas con que se guardaron.
- Al registrar, el cliente envía la fecha y el total que revisó; si el servidor calcula otra cosa (por ejemplo, cambió el día), responde **409 `CONDICIONES_DESACTUALIZADAS`** y no guarda nada.
- El registro es **atómico** (préstamo + cuotas en una transacción) y el botón bloquea el doble envío.

### API de préstamos (requiere sesión; CSRF en POST)

| Método y ruta | Uso |
|---|---|
| `GET /api/prestamos/condiciones` | Reglas vigentes, fecha de desembolso y de primera cuota |
| `POST /api/prestamos/simulacion` `{capital, plazoMeses}` | Cronograma que se guardaría hoy. **No persiste nada** |
| `GET /api/prestamos` | Listado del alcance de la sesión (gerencia: todos; asesor: su agencia) con estado y saldos derivados |
| `GET /api/prestamos?clienteId=…` | Préstamos de un cliente (ficha de cliente) |
| `GET /api/prestamos/{id}` | Detalle: cabecera (incl. código y celular del cliente), KPI, cuotas con estado y historial |
| `POST /api/prestamos` | Registro atómico (acepta `fechaDesembolsoEsperada` y `totalContractualEsperado`) |

### Historial, saldos y límites del esquema

- El **historial administrativo** muestra solo eventos reales que se pueden reconstruir de las tablas existentes (alta del préstamo con su asesor y fecha); no hay tabla de auditoría ni se inventan eventos.
- **Capital pendiente** = capital de las cuotas no PAGADAS; **pendiente contractual** = importe de esas cuotas. Bajan con los abonos confirmados (`pago_aplicaciones`) o si la cuota está guardada como PAGADA.
- «Solo mis préstamos» filtra por el dato real `propio` (el asesor del préstamo es la persona en sesión).


## PDF

Hay dos documentos, generados en el navegador con jsPDF + autotable (carga diferida), con los datos que entrega el servidor: (1) **Simulación de cronograma de cuotas**, marcada «SIMULACIÓN NO REGISTRADA» y **sin código de préstamo**, desde la revisión previa al registro; (2) **Ficha y cronograma del préstamo** (`PR-{número}`), desde el detalle, con los datos persistidos y el estado de cada cuota. A4, cabecera de tabla repetida, filas sin partir, totales, hora de generación en Lima y «Página X de Y». Son informativos; no afirman validez legal. **No existe envío por correo ni mensajería**: «Mensaje para el cliente» solo prepara texto para copiar.

**Cronogramas paginados:** la simulación (modal), la confirmación y el detalle del préstamo usan el mismo `ScheduleTable` con paginación en el navegador (10 por página, selector 10/20/30, «Mostrando cuotas 11–20 de 60»). Solo se pagina lo visible: los totales y el PDF usan siempre el cronograma completo y la numeración de cuotas no se reinicia. Cambiar de cronograma vuelve a la primera página. La lógica pura está en `paginar()` y `paginasVisibles()` (`features/loans/loan-utils.ts`).

**Pruebas:** `./mvnw test` (en `backend/`) cubre la fórmula, las fechas (fin de mes, año bisiesto, Lima vs. UTC), el evaluador de estados, la consulta por alcance y el registro; `npm test` cubre la interfaz de Préstamos contra un servidor falso (`tests/prestamos-ui.test.tsx`) y el PDF (`tests/pdf-cronograma.test.ts`).

### ⚠ Discrepancia abierta (decisión de negocio pendiente)

El documento de requisitos plantea S/ 1,000 a 12 meses con total **S/ 1,300**. Con TEA 30 %, cuotas iguales y tasa mensual efectiva, el cálculo da **S/ 1,149.43** (cuota S/ 95.79). *Nota:* el README original afirmaba "unos S/ 1,163"; ese número tampoco coincide con el código. **No se modificó ninguna tasa ni fórmula**; la discrepancia está documentada en `config.ts` y en una prueba. Para resolverla basta decidir la fórmula y cambiar `CFG.tea` o `generarCronograma`.

## Diseño

Tokens en `src/styles/index.css` (paleta de marca: azul noche `#0B172A`, azul corporativo `#12365A`, turquesa `#00BFAE` y turquesa claro `#51D6C5`, con tonos de texto ajustados para contraste; ver «Identidad de marca»). Colores de estado con significado único: verde = al día, ámbar = atención, rojo = vencido, azul = informativo, gris = inactivo. El tema se aplica antes de pintar (script en `index.html`) y se persiste. Movimiento: 150–350 ms, sin rebotes, `MotionConfig reducedMotion="user"` + regla CSS global.

## Identidad de marca (Préstamos Castillo)

- **Nombre:** Préstamos Castillo (con tilde). Se compone en tipografía en dos niveles: «Préstamos» (descriptor de la actividad, peso medio, turquesa) sobre «Castillo» (nombre principal, peso 650, tono de texto o blanco). Todo vive en `BRAND` (`src/lib/config.ts`: `nombre`, `actividad`, `principal`, `archivo`, `descriptor`); no escribas el nombre a mano en componentes.
- **Logo:** el símbolo «P» original, sin modificar. `brand/perucred-icon.png` (símbolo sobre tile blanco; menú lateral y pantallas de sesión), `brand/perucred-symbol.png` (símbolo con fondo transparente; inicio de sesión) y los favicons. `brand/perucred-logo.png` y `brand/logo-perucred-transparente.png` llevan impresa la denominación anterior: se conservan como archivo histórico y ya no se muestran.
- **Dónde se usa:** `BrandLockup` (símbolo + nombre) en tres tamaños: `sm` menú lateral, `md` pantallas de sesión, `lg` inicio de sesión. Con el menú minimizado solo se muestra el símbolo (`BrandMark`). Todo se dibuja en `src/components/layout/brand-mark.tsx`.
- **Documentos:** el PDF del cronograma usa `BRAND.nombre` en encabezado y pie, y se descarga como `Prestamos-Castillo-<código>-cronograma.pdf`.
- **Colores:** el turquesa puro `#00BFAE` no alcanza contraste AA como texto sobre blanco; en modo claro el texto turquesa usa `--teal-ink` y los rellenos turquesa llevan texto azul noche (`--on-teal`).
- **Identificadores técnicos que conservan el nombre anterior a propósito** (cambiarlos rompería sesiones, datos guardados o el despliegue): paquete Java `com.nexora.backend`, cookie `NEXORA_SESION`, propiedades `nexora.seguridad.*`, atributo de sesión `nexora.perfil`, claves de localStorage `nexora-db-v5` / `nx-tema` / `nx-side`, y el nombre del paquete npm `nexora-finance`.

## Deuda consolidada DNI ↔ RUC 10, perfil financiero y contrato (2026-10-25)

### Consolidación del límite de S/ 10,000
- **Grupo crediticio**: un cliente DNI y todos los clientes `RUC 10` cuyo `dni_titular` es ese DNI (el RUC 10 parte de su `dni_titular`). Un `RUC 20` **no** se consolida con nadie: solo guarda `representante_dni` y un representante no es necesariamente propietario. La definición vive en un único sitio (`GrupoCrediticioSql`).
- **Cálculo** (misma fórmula de siempre): capital de las cuotas no PAGADA de los préstamos no Cancelados de todo el grupo, cada préstamo una sola vez. Ejemplo: empresa vinculada con S/ 8,000 pendientes → capacidad de la persona S/ 2,000; S/ 3,000 se rechaza y S/ 2,000 se acepta.
- **Concurrencia**: al registrar, se bloquean las filas de todo el grupo en orden de `id` (`FOR UPDATE`) antes de leer la deuda. Dos registros del mismo grupo se serializan aunque lleguen por el DNI y por el RUC; grupos distintos no se esperan; sin interbloqueos.
- Sigue pendiente: el estado MOROSO/EXTRAJUDICIAL del cliente se calcula por cliente, no por grupo.

### Perfil financiero (`GET /api/prestamos/perfil-financiero?clienteId=`)
Deuda consolidada (propia/vinculada), cuotas pendientes/vencidas/pagadas, límite y capacidad disponible, entidades vinculadas y sus préstamos. Los contadores de cuotas y los préstamos de un vinculado de **otra agencia** solo los ve la gerencia; el capital pendiente de cada vinculado sí se informa porque explica el límite del cliente consultado.

### Contrato del préstamo
- `POST /api/prestamos/contrato-preliminar`: **borrador** (mismas validaciones y mismo cronograma que el registro; no escribe nada). La confirmación lo regenera cuando cambia cualquier condición y no deja registrar sin borrador vigente.
- Al registrar, el servidor guarda en la **misma transacción** el contrato definitivo en `contratos_prestamo` (versión 1): instantánea JSON + huella SHA-256, solo inserción (triggers), RLS activado. Si falla, no se registra el préstamo.
- `GET /api/prestamos/{id}/contrato`: gerencia ve todos; el asesor solo los de su agencia. Los préstamos anteriores a esta función responden `CONTRATO_NO_DISPONIBLE`: **no se fabrica un contrato retroactivo**.
- El PDF se dibuja en el navegador desde la instantánea (nunca se recalcula); no se guardan PDFs ni hay enlaces públicos. Lista/detalle: «Descargar cronograma PDF», «Ver contrato» y «Descargar contrato PDF» son documentos independientes.
- **Lo que el contrato NO inventa**: mora, penalidades, comisiones, pagos anticipados, garantías, causales de resolución y jurisdicción figuran en un apartado «Aspectos no definidos» para revisión legal. Prevé firma **manuscrita**; no afirma firma electrónica. Datos del prestamista (RUC, domicilio, representante) vienen de `CONTRATO_PRESTAMISTA_*` (ver `backend/.env.example`); sin configurar, se declaran no definidos.

### Navegación
El menú del asesor empieza por **Préstamos** y esa es su pantalla de entrada tras el login (`rutaInicio`).

### Despliegue (orden)
1. Revisa con `backend/sql/verificar-esquema.sql` (solo lectura) y haz respaldo.
2. Ejecuta `backend/sql/2026-10-25-contratos-y-consolidacion.sql` (idempotente, sin cambios destructivos) **antes** de desplegar el backend: sin la tabla, registrar un préstamo falla.
3. Despliega backend y frontend. 4. Configura `CONTRATO_PRESTAMISTA_*`.

### Discrepancias entre «ESTRUCTURA Y RELACIONES - BD.docx» y el código
El documento no lista `clientes.estado` (el código la usa), ni índices, triggers o procedimientos; tampoco tiene las posiciones 8 y 12 de `clientes`. No se asumió nada: `verificar-esquema.sql` lo comprueba contra la base real.

### Qué se verificó (2026-10-25)
- Frontend: `tsc` sin errores, **182 pruebas Vitest pasan** (base: 144), `vite build` correcto.
- SQL contra PostgreSQL 16 local: migración idempotente, restricciones e inmutabilidad, grupo (DNI/RUC 10/RUC 20), concurrencia y consultas del repositorio de contratos.
- Dominio Java (`DeudaConsolidada`, `ContratoPrestamo`, cálculo): 11 pruebas ejecutadas con un ejecutor mínimo de JUnit.
- **NO ejecutado**: el backend Spring completo, JUnit/Mockito (`PrestamoServicioTest` actualizado y nuevas pruebas de servicio) y `RegistroConcurrentePostgresTest`: no hubo acceso a Maven Central. Ejecuta `mvn test` (y la prueba de concurrencia con `PRUEBA_PG_URL`) antes de desplegar. Hubo además una revisión independiente del código Java sin compilar; sus hallazgos se corrigieron.
- Observación: `GET /api/prestamos/{id}` (detalle) no comprueba la agencia del asesor; el contrato sí.

## Qué se verificó (y qué no)

Verificado: `tsc` estricto sin errores; `vite build` correcto; **82 pruebas Vitest** pasan; PDF de 1, 12 y 60 cuotas generados y revisados visualmente (60 cuotas = 3 páginas); descarga real del PDF en Chromium; recorrido manual automatizado con Playwright/Chromium (escritorio 1440, tableta 820, móvil 390) de: login, alta de cliente, solicitudes con bloqueo por límite/mínimo/plazo, pago, referencia duplicada, cancelación anticipada, búsqueda por teclado, ordenación/paginación/filtros, tema persistente, restaurar datos, persistencia al recargar, drawer móvil; 0 errores de consola y 0 desbordes horizontales en las 7 pantallas × 3 tamaños.

**No verificado:** Firefox/Safari y dispositivos reales (solo Chromium); lectores de pantalla; auditoría automática de accesibilidad (se siguieron prácticas —etiquetas, foco, roles, `aria-live`, foco en modales— y se calcularon los contrastes de los pares principales, pero no se pasó axe/Lighthouse); la vista de impresión se implementó con CSS `@media print` y no se revisó visualmente. Las pruebas de navegador fueron ejecuciones ad hoc, no forman parte del repositorio (sí lo son las de Vitest).

## Cambios en los datos de demostración

Se conservan los 15 clientes y 16 préstamos originales (mismos ID e importes). Se añaden 9 clientes y 12 préstamos (incl. una cancelación anticipada) para probar filtros, paginación y gráficos. Se corrigió que algunos clientes figuraran dados de alta *después* de su primer desembolso. La actividad reciente ahora se **deriva** de los registros (las horas son sintéticas). La clave de almacenamiento pasa a `nexora-db-v4`; no se migran datos de la versión anterior.

## Pendiente / siguientes pasos sugeridos

Resolver la discrepancia de la TEA; módulo real de registro y conciliación de pagos (cuando exista, podrá volver a mostrarse un estado por cuota; el resumen por préstamo, el dashboard y las notificaciones aún derivan «vencidas» solo de las fechas); backend real (sustituir `services/store.ts` y `actions.ts` por llamadas a API, y autenticación/autorización de servidor); el chunk de gráficos pesa ~400 kB (115 kB gzip) y se carga solo en el dashboard; añadir pruebas E2E al repositorio (Playwright).

## Cobranza simulada, fecha del préstamo y retiro de caja (2026-12-08)

Sistema **interno de uso exclusivo del personal** (sin portal de clientes, sin pasarela, sin dinero real, sin OCR ni OpenAI). Los cobros son **simulados** —así se marca en pantalla, registros y comprobantes— pero los saldos de los préstamos **sí se persisten** de verdad.

### Qué cambió
- **Caja y reposiciones: eliminadas por completo** (pantallas, rutas, servicios, repositorios, reglas, pruebas y objetos exclusivos de la base). Registrar un préstamo ya no consulta saldo, no bloquea ni genera reposiciones. Siguen vigentes las reglas independientes: límite de endeudamiento, capital mínimo, tasa y plazos.
- **Fecha del préstamo seleccionable y obligatoria** (pasada, presente o futura). Se usa igual en simulación, cronograma, borrador y contrato, registro, detalle y documentos; el backend no la reemplaza por «hoy». `fecha_desembolso` guarda la fecha elegida y `creado_en` la marca real del sistema. La cuota *k* vence en *fecha + 30·k − 1* días. Un préstamo de hace 4 meses se evalúa contra la fecha de hoy en Lima (cuotas vencidas y mora); uno futuro no genera mora.
- **Cartera con filtros visibles**: por defecto la sucursal del asesor, todos sus asesores, «Solo mis préstamos» apagado, período editable y la opción «Todos los préstamos». Muestra vigentes con vencimiento en el mes más **todos** los morosos; la línea de estado dice «N de M» para que no haya filtros ocultos. Cualquier trabajador **consulta** otras sucursales; **solo el asesor de la sucursal del préstamo puede operar** (cobrar, voucher, registrar); gerencia consulta sin modificar.
- **Señales** (semana lunes–domingo, America/Lima): negro = cuota pagada por completo; rojo = vencida con saldo; amarillo = vence hoy; verde = vence esta semana; neutro = el resto. La prioridad del préstamo es negro > rojo > amarillo > verde > neutro. Un abono parcial no vuelve negra la cuota. Cada señal lleva icono y texto (nunca solo color). El estado judicial es una etiqueta aparte: solo existe «Extrajudicial» (regla de 1 año ya existente) o «Sin proceso»; **nunca se inventa «Judicial»**.
- **Cobro** (`/prestamos/:id/cobro`): cuota completa, abono parcial o varias cuotas; efectivo + Yape + transferencia en cualquier orden; en efectivo se separa lo aplicado, lo recibido y el vuelto (aplicar 75, recibir 100, vuelto 25; los 100 no amortizan). Yape/transferencia simulados: QR de demostración sin destino real, referencia ficticia `SIM-…`, estados en espera / confirmado / fallido / cancelado. Lo que está en espera **no** se aplica; un cobro con componentes ya confirmados se retoma tras recargar. Doble clic, reintentos y cobros concurrentes se protegen con clave de idempotencia, bloqueo de la fila del préstamo y unicidad de referencias.
- **Pago con voucher** (`/prestamos/:id/voucher`): una o varias capturas de Yape (PNG/JPG/PDF ≤ 5 MB, validadas por firma de bytes, no se guardan) que la IA lee sin que el asesor pueda editarlas. «Verificar con NotiPagos» confirma cada operación por monto, código de seguridad y fecha y hora (±2 min) y que no respalde otro pago; luego muestra deuda con mora, lo aplicado por cuota, cuotas cubiertas, deuda restante y excedente. Solo «Asociar pago» registra. La **fecha efectiva** es la del Yape más reciente, no la del registro.
- **Comprobante** PDF por cada pago confirmado: número único (`CP-000001`…), emisor, cliente, préstamo y cuotas, sucursal y trabajador, fecha efectiva y de registro, medios, referencias simuladas, aplicación mora→cuota por cuota, total aplicado, vuelto, saldo y marca «operación simulada». Se guarda como JSON inmutable con huella SHA-256 y el PDF se reconstruye desde él: la reimpresión conserva número y datos. No es boleta, factura ni documento SUNAT. Si falla el PDF, el pago queda y se puede volver a generar.

### Regla de mora (académica/simulada; no validada para cobranza real)
- 1 % diario **compuesto** sobre el **saldo pendiente de cada cuota vencida** (capital + interés contractual) **más la mora acumulada aún no pagada**. Ejemplo: cuota 200 → 2.00, 2.02, 2.04… Empieza el día siguiente al vencimiento. La mora que un pago ya cubrió deja de generar mora.
- Un pago cubre **primero la mora devengada** y luego la cuota. Si reduce el saldo de la cuota, **no se generan nuevos cargos de esa cuota hasta fin del mes calendario**; se reactiva el día 1 del mes siguiente. La pausa no borra la mora ya devengada y no afecta a otras cuotas. Un pago solo de mora no pausa. Pagar cuota y mora completas la deja pagada.
- Ejemplo obligatorio (probado): cuota 200, 5 días de atraso (mora 10.20), pago 100 → 10.20 a mora, 89.80 a cuota, saldo 110.20, pausa el resto del mes; el mes siguiente vuelve a capitalizar: 1.10, 1.11, 1.12…
- **Redondeo:** cargo del día = `round HALF_UP a 2 decimales` de 1 % × (saldo de la cuota + mora pendiente) al cierre de ese día; ese cargo redondeado entra en la base del día siguiente. Para el corte se usa la fecha efectiva del pago (el día del pago no genera cargo sobre lo pagado). Todo se **recalcula desde obligaciones, pagos y periodos de pausa**; no se re-suman cargos al abrir una pantalla.

### Migraciones y estado real
| Archivo | Qué hace | Estado |
|---|---|---|
| `backend/sql/respaldo/respaldar-caja.sh` + `RESTAURAR-CAJA.md` | Respaldo recuperable de caja/reposiciones y procedimiento de restauración | Probado en una base local de prueba |
| `backend/sql/2026-12-08-retiro-caja-y-reposiciones.sql` | Retira los objetos exclusivos de caja en una transacción, en orden, **sin CASCADE**, copiándolos antes al esquema `respaldo_caja_20261208` | Probado en una base local de prueba; **NO aplicado a la base real** |
| `backend/sql/2026-12-08-pagos-vouchers-y-comprobantes.sql` | Crea cobros, componentes, pagos, medios, aplicaciones, vouchers y comprobantes (solo-inserción, RLS) | Probado en una base local de prueba; **NO aplicado a la base real** |
| `backend/sql/2026-12-14-voucher-operaciones-notipagos.sql` | Crea `voucher_operaciones` (Yape verificados en NotiPagos, solo inserción, sin duplicados) | Probado en PostgreSQL local; aplicar **antes** del despliegue |
| `backend/sql/2026-12-14-voucher-otros-medios.sql` | Código de seguridad opcional, n.º de operación y medio del cliente (Plin, bancos) | Probado en PostgreSQL local; aplicar **antes** del despliegue |
| `backend/sql/2026-12-15-voucher-constancias-bancarias.sql` | Transferencias y depósitos a la cuenta BCP validados con la constancia (`verificacion`, `cuenta_destino`, `beneficiario`, procedencia `CONSTANCIA`) | Probado en PostgreSQL local; aplicar **antes** del despliegue, después de la anterior |
| `backend/sql/2026-12-16-efectivo-redondeo.sql` | Efectivo con un decimal: `pago_medios.redondeo` (lo cobrado de más para no dar céntimos, a favor de la empresa) y vuelto = entregado − aplicado − redondeo | Probado en PostgreSQL local; aplicar **antes** del despliegue |
| `backend/sql/2026-12-14-limpieza-notipagos-cobro.sql` | Retira evidencias/receptores de Yape del cobro, fixtures y la tabla `vouchers` antigua si no tienen datos | Probado en PostgreSQL local; aplicar **después** del despliegue |
| `backend/sql/2026-10-26-caja-y-reposiciones.sql` | Migración **histórica** que creó la caja; se conserva solo para reconstruir bases antiguas. No ejecutar en bases nuevas | Histórica |

Orden para una base real: 1) `respaldar-caja.sh`; 2) revisar el respaldo; 3) retiro de caja; 4) pagos/vouchers/comprobantes. Rollback: ver `RESTAURAR-CAJA.md`.

### Pruebas
- Frontend: `npm test` (Vitest), `npx tsc -b`, `npm run build`. Cubren fecha/simulación, filtros de cartera, señales con texto, cobro (efectivo con vuelto, Yape pendiente bloquea, doble clic), voucher (leer y verificar no registran; solo «Asociar pago»; capturas no verificadas bloquean) y PDF del comprobante.
- Backend: `./mvnw test` (con `PRUEBA_PG_URL`/`PRUEBA_PG_USER` para las de PostgreSQL). Dominio de mora/aplicación/validador/comprobante verificado con 29 pruebas JUnit.
- **Limitación honesta:** en el entorno de desarrollo no se pudo descargar Maven Central, por lo que la **capa Spring (servicios, repositorios, controladores y sus pruebas) no se compiló aquí**. Ejecuta `./mvnw test` antes de desplegar.

### Limitaciones y decisiones pendientes
- No existe en la base un dato de proceso judicial: solo se distingue Extrajudicial / Sin proceso.
- Se **rechaza** un pago con fecha efectiva anterior a otro ya aplicado a las mismas cuotas (evita reescribir la historia); si se necesita, hay que definir un procedimiento de reproceso.
- El Dashboard sigue leyendo `cuotas.estado` y no refleja abonos parciales.
- El voucher se verifica contra las notificaciones de NotiPagos de la cuenta Yape de la empresa: un Yape que NotiPagos no recibió no se puede asociar.
- Las notificaciones y la cartera no son en tiempo real.
