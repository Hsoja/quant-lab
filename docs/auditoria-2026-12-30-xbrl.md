# Auditoría — Capa XBRL del Evaluador (SPEC.md §14.8) — 2026-12-30

Katherine pidió que el Evaluador acepte cualquier ticker (no solo los 17 de la lista fija),
conectando con otra API, y que yo implementara todo automáticamente mientras estaba fuera una
hora, sin preguntarle nada, dejando el trabajo en una rama **sin empujar y sin PR**. Este archivo
documenta la auditoría de seguridad de ese trabajo antes de que ella lo revise.

Rama: `feat/evaluador-cualquier-ticker-xbrl` (local, no empujada a GitHub, sin PR). No se fusiona ni
se despliega nada en esta sesión.

**Revisión independiente añadida:** además de esta auditoría (hecha por quien escribió el código,
en la misma sesión), se pidió una segunda opinión a un subagente `reviewer` de solo lectura, sin
acceso a esta conversación ni a los resultados de los escáneres de abajo — solo al código fuente.
Confirmó de forma independiente, leyendo el código directamente (no confiando en este reporte): la
lista blanca de hosts con comparación exacta de hostname y revalidación en redirecciones, que el
ticker nunca se interpola en URLs hacia la SEC y que el CIK sí interpolado está saneado
numéricamente, que `evaluateLive` nunca rellena con 0 ni mezcla la capa "xbrl" con "A" o "ejemplo",
y que no queda ningún contacto hardcodeado en el código fuente. También señaló, honestamente, que
sin `Bash` no pudo re-ejecutar los escáneres (pytest, npm test/audit, gitleaks, bandit, semgrep,
pip-audit) — esos resultados siguen siendo los de esta auditoría, no una confirmación doble. Encontró
un hallazgo propio, de severidad baja (QL-8, ver tabla de hallazgos), que ya se corrigió.

**Actualización (2026-12-30, después del primer veredicto):** Katherine pidió una revisión externa
adicional de esta misma rama antes de aprobarla. Esa revisión encontró dos problemas reales nuevos,
no detectados por esta auditoría ni por el subagente `reviewer`: **QL-9** (la respuesta XBRL de la
SEC puede traer el mismo concepto en más de una unidad, y `parseConceptEntries` las aplanaba todas
juntas) y **QL-10** (cuando el dato de "deuda" en realidad venía de `Liabilities`, el Evaluador lo
presentaba como "Deuda" sin distinguirlo claramente de pasivos totales). También señaló que
`docs/SECURITY.md` ya no describía correctamente dónde vive `EDGAR_CONTACT`, y que la promesa
"cualquier ticker" necesitaba precisarse. Los cuatro puntos se corrigieron en el commit `76aeeb2`
(ver tabla de hallazgos abajo) — verificado de nuevo: 332 passed/1 skipped, 4/4 suites del worker,
gitleaks sin hallazgos.

**Segunda ronda (mismo día, al seguir con más mejoras de la lista de la revisión externa):** al
revisar línea por línea la combinación de cifras en `QL.evaluateLive`, encontré **QL-11**: el
margen, el flujo de caja frente a utilidad y las dos diferencias de crecimiento (cuentas por
cobrar y deuda vs. ingresos) combinaban dos conceptos XBRL distintos sin comprobar que su periodo
fiscal más reciente fuera el mismo — exactamente el riesgo de "no combinar periodos incompatibles"
que la revisión externa había señalado en su checklist de pruebas, sin que yo lo hubiera cubierto
todavía. Corregido en esta misma ronda (ver tabla de hallazgos). También se agregó cobertura de
prueba explícita para 10-K/A (ya se excluían por diseño, pero no había prueba dedicada) y para
tickers duplicados en el archivo de la SEC.

**Tercera ronda (mismo día, revisión de un programador senior sobre esta misma rama ya
corregida):** encontró el trabajo "bien acotado" y dio 4 puntos, tres operativos (confirmar
`.env.example` en limpio, configurar `EDGAR_CONTACT` como secret real, correr ZAP contra
`/fundamentals` ya desplegado) que siguen siendo de Katherine — ninguno se puede hacer desde esta
sesión (el primero, por el mismo bloqueo del sandbox ya documentado; los otros dos, porque dependen
de la cuenta de Cloudflare de Katherine y de un despliegue real, respectivamente) — y uno de código:
**QL-14**, ver tabla de hallazgos. El cuarto punto (alinear la tabla de resultados con el estado
final una vez desplegado y con ZAP en verde) queda explícitamente pendiente de ese despliegue, no
de esta revisión; no se adelanta aquí para no afirmar un estado que todavía no existe.

## Qué se auditó

Un nuevo endpoint `GET /fundamentals?ticker=...` en el mismo Worker de Cloudflare que ya sirve
`/price` (14.3), que trae cifras oficiales de SEC EDGAR (API XBRL estructurada) para cualquier
ticker que no esté en la lista fija de ejemplos. Ver SPEC.md §14.8 para el diseño completo.

Archivos nuevos/modificados: `worker/src/edgar_source.js` (nuevo), `worker/src/index.js`,
`worker/wrangler.toml`, `worker/package.json`, `worker/test/edgar_source.test.js` (nuevo),
`report/web/logic.js`, `report/web/app.js`, `report/web/app.css`, `scripts/build_site.py`,
`tests/test_web_logic.py`, `tests/test_html_report.py`, `SPEC.md`.

## Resultados (herramienta por herramienta)

> **Nota (QL-13):** los números de `pytest` en esta tabla y en "Actualización"/"Segunda ronda"
> abajo son el conteo real en el momento de cada ronda (330 → 332 → 335 → 336), no un error — pero
> si solo quieres el estado final de la rama, ese está en "Verificación final" al final de este
> documento (336 passed, 1 skipped), no aquí.

| Herramienta | Resultado |
| --- | --- |
| `pytest -q --ignore=backend-python` (`.venv`, Python 3.13) | ✅ **330 passed, 1 skipped** (incluye 5 pruebas nuevas de `QL.evaluateLive`) |
| `npm test` (worker/) | ✅ 4 suites: `price_source`, `safe_url`, `http`, `edgar_source` — todas OK |
| `npm audit --audit-level=high` (worker/) | ✅ 0 vulnerabilidades |
| `gitleaks git . --log-opts=--all --redact=100` | ✅ 180 commits escaneados, sin hallazgos |
| `gitleaks dir` (worker/, report/, tests/, SPEC.md — árbol de trabajo sin commitear) | ✅ sin hallazgos |
| `bandit -r calc extract ingest llm report verify scripts cli.py --severity-level medium` | ✅ sin hallazgos |
| `semgrep scan --config p/python --config p/javascript` | ✅ 219 reglas sobre `worker/` (9 archivos, incluidos los 2 nuevos) y el resto del repo — 0 hallazgos |
| `pip-audit -r requirements.txt` | ✅ sin vulnerabilidades conocidas |
| OWASP ZAP | **No verificado — no aplica todavía.** Nada de esta rama está desplegado (ni pusheado); ZAP necesita una URL real. Pendiente antes de desplegar `/fundamentals` de verdad, igual que se hizo para `/price` en PR #60. |
| `.env.example` (diff contra `main`) | **No verificado.** El sandbox de esta sesión bloquea la lectura de archivos `.env*` (regla de seguridad del propio entorno, no de este proyecto) — `git diff --stat` reporta 12 líneas borradas y 0 añadidas, pero eso es consistente con que el sandbox ve el archivo como vacío, no con un cambio real: yo no toqué este archivo. Se excluye explícitamente del commit de esta rama; Katherine puede confirmar con `git diff main -- .env.example` en su propia terminal. |

## Revisión anti-puertas traseras (manual, línea por línea)

- **Rutas nuevas:** una sola, `GET /fundamentals`, documentada en SPEC.md §14.8 y autorizada por
  Katherine (opción A, confirmada explícitamente).
- **Credenciales fijas:** ninguna. El contacto que exige la SEC (`EDGAR_USER_AGENT`) se removió del
  código fuente durante esta misma auditoría (ver hallazgo QL-7 abajo) y ahora se lee de
  `env.EDGAR_CONTACT`, un secret de Cloudflare que Katherine configura ella misma
  (`wrangler secret put EDGAR_CONTACT`) — nunca en `wrangler.toml` ni en ningún archivo versionado.
  Si falta, el endpoint responde "no verificado" sin llamar a la SEC, nunca con un contacto
  inventado.
- **`eval`/`exec`/`pickle`/deserialización insegura:** ninguno. Todo el parseo nuevo es
  `JSON.parse` con `try/catch` (`edgar_source.js`), igual que el resto del Worker.
- **Llamadas a dominios no documentados:** solo `www.sec.gov` y `data.sec.gov`
  (`EDGAR_HOSTS`), validados contra lista blanca en cada `fetchTextWithLimits` — nunca un `fetch`
  directo sin pasar por ese cliente. `worker/src/http.js` y `worker/src/safe_url.js` (los límites de
  tamaño/tiempo y el seguimiento seguro de redirecciones) **no se tocaron** — se reutilizan tal cual.
- **Dependencias nuevas:** ninguna (el Worker sigue sin dependencias de runtime).
- **Cambios en CI:** ninguno.
- **Logs nuevos:** solo `console.warn` con el nombre/mensaje de error de la Cache API, igual patrón
  que el código existente — nunca un ticker, IP o dato de usuario.
- **Campos que el servidor acepta del cliente:** solo `ticker` (query string, GET), validado con la
  misma expresión regular que `/price` **antes** de llegar a cualquier código nuevo
  (`normalizeTicker` en `handleRequest`, compartido entre ambas rutas). Sin cuerpo, sin JSON del
  cliente, nada que se interprete como rol, precio o aprobación.
- **CORS:** la nueva ruta reutiliza exactamente `corsHeaders`/`ALLOWED_ORIGINS` — no se relajó para
  esta ruta.
- **Inyección hacia la URL de la SEC:** el CIK que se interpola en `COMPANY_CONCEPT_URL` pasa por
  `isFiniteNumber(Number(...))` y `Math.trunc` antes de convertirse a texto (`parseCik`) — nunca es
  el texto crudo de una respuesta. El "concepto" (tag us-gaap) interpolado en esa misma URL viene
  siempre de listas fijas en el código (`FIGURE_CONCEPT_CANDIDATES`), nunca de datos externos ni del
  ticker. Sin inyección posible.
- **XSS en el frontend:** `report/web/app.js` sigue sin usar `innerHTML` en ningún punto (confirmado
  con `grep`); la ruta en vivo reutiliza `renderEvaluatorResult`, la misma función de pintado basada
  en nodos de texto que ya usa la ruta de ejemplos.
- **Rate limiting:** nuevo binding `FUNDAMENTALS_RATE_LIMITER`, más conservador que
  `PRICE_RATE_LIMITER` (10/min vs. 30/min), justificado en el código y en SPEC.md porque una sola
  consulta puede disparar varias llamadas reales a la SEC.
- **Caché:** vía Cloudflare Cache API, mismo patrón ya auditado para `/price` (clave fija por
  ticker, TTL corto en fallo).

## Pruebas de abuso

El endpoint es `GET` puro, sin formulario, sin sesión, sin campos de cliente más allá del ticker ya
validado — no aplica la mayoría de la sección 3 de la skill (sin rol, sin IDs, sin subida de
archivos). Casos relevantes sí probados:
- Ticker inválido / vacío → rechazado antes de tocar el código nuevo (mismo regex que `/price`,
  cubierto por las pruebas existentes del Worker).
- Ticker válido pero inexistente en la SEC → `no_verificado: true`, nunca un error distinto que
  revele si el ticker "casi" existe.
- Fuente parcialmente disponible (ej. una cifra no reportada) → esa cifra queda `null`, el resto
  sigue — cubierto por `test_evaluate_live_missing_source_is_not_verified_and_never_zero`.
- 429 por exceso de solicitudes: mismo mecanismo ya probado para `/price`, reutilizado tal cual.

## Hallazgos

| ID | Severidad | Archivo | Estado |
| --- | --- | --- | --- |
| QL-7 | 🟡 Media (cerrado en esta misma rama) | `worker/src/index.js` | **Corregido durante esta auditoría, antes de reportar.** El primer borrador tenía un correo de ejemplo del dominio del proyecto hardcodeado en `EDGAR_USER_AGENT`, en el código fuente. `tests/test_privacy.py::test_no_personal_data_in_tracked_files` lo detectó al correr la suite completa. Se corrigió moviendo el contacto a `env.EDGAR_CONTACT` (secret de Cloudflare, nunca en el repo), con una función `edgarUserAgent(env)` que, si falta, hace que `/fundamentals` responda "no verificado" sin llamar nunca a la SEC. Verificado: la suite completa vuelve a pasar; ningún archivo versionado contiene ya ese correo (confirmado por la misma prueba de privacidad, que no permite valores reales de ese tipo ni siquiera citados como ejemplo). |
| QL-8 | 🔵 Baja (cerrado) | `worker/src/index.js` | **Encontrado por el subagente `reviewer` independiente, corregido de inmediato.** Cuando `/fundamentals` no podía verificar nada (sin CIK, o falta `EDGAR_CONTACT`), el cuerpo de la respuesta igual ponía `oficial: true`. No era explotable — el frontend (`evaluateLive`) corta antes de leer ese campo si `no_verificado` es `true` — pero era una inconsistencia en el contrato de la API para cualquier consumidor futuro que no revisara `no_verificado` primero. Corregido: `oficial` ahora es `false` en ambos casos (`!noVerificado` en la respuesta normal, `false` en la respuesta temprana sin contacto configurado). Verificado: `npm test` (worker) sigue en verde tras el cambio. |
| QL-9 | 🟡 Media (cerrado, commit `76aeeb2`) | `worker/src/edgar_source.js` | **Encontrado por revisión externa, corregido de inmediato.** `parseConceptEntries` aplanaba todas las unidades de la respuesta `companyconcept` de la SEC juntas (ej. USD y USD/shares bajo el mismo concepto), sin garantizar que no se mezclaran. Corregido: ahora solo lee la unidad esperada por cifra (`FIGURE_UNITS`: USD para todo salvo `eps_diluted`, que es USD/shares); si la unidad esperada no viene en la respuesta, esa cifra queda sin datos, nunca se usa otra unidad como reemplazo. Prueba dedicada en `worker/test/edgar_source.test.js`. Verificado: `npm test` (worker) en verde. |
| QL-10 | 🟡 Media (cerrado, commit `76aeeb2`) | `report/web/logic.js` | **Encontrado por revisión externa, corregido de inmediato.** Cuando el dato de "deuda" venía en realidad de `Liabilities` (pasivos totales, último recurso de `edgar_source.js` cuando la empresa no reporta deuda financiera por separado), el filtro del Evaluador se seguía llamando "Deuda sube mucho más rápido que ingresos" — el concepto real solo aparecía entre paréntesis en la fuente, fácil de pasar por alto. Corregido: el nombre del filtro mismo ahora dice "Pasivos totales suben mucho más rápido que ingresos (no es deuda financiera)" cuando ese es el caso, y mantiene "Deuda..." sin cambio cuando el dato sí es deuda financiera real. Dos pruebas nuevas en `tests/test_web_logic.py` cubren ambos casos. |
| QL-11 | 🟡 Media (cerrado, segunda ronda) | `report/web/logic.js` | **Encontrado al seguir el checklist de pruebas de la revisión externa ("no combinar periodos incompatibles").** El margen neto, el flujo de caja frente a utilidad, y las diferencias de crecimiento de cuentas por cobrar y deuda vs. ingresos combinaban dos conceptos XBRL distintos (ej. ingresos y utilidad neta) sin comprobar que su periodo fiscal más reciente fuera el mismo — si un concepto se reportó en un filing distinto al de otro, se habría mezclado un año con otro sin aviso. Corregido: dos funciones nuevas (`latestPeriodsAlign`, `growthPeriodsAlign`) exigen que las fechas de fin de periodo coincidan antes de combinar cualquier par de cifras; si no coinciden, ese filtro queda "no verificado" en vez de calcular algo con fechas mezcladas. Tres pruebas nuevas en `tests/test_web_logic.py`. |
| QL-12 | 🔵 Baja (cerrado, commit `9db54be`) | `README.md` | **Encontrado por una tercera revisión externa** (alcance: solo `SECURITY_REPORT.md`, `README.md`, `ARCHITECTURE.md`, sin leer el código). README.md citaba "SECURITY_REPORT.md, finding QL-5" para el piso de Python 3.9+. Ninguna parte de la cita era correcta: `SECURITY_REPORT.md` no tiene tabla de hallazgos (apunta a `docs/` por diseño), y el QL-5 real (`docs/auditoria-2026-12-29-nocturna.md`) es sobre cobertura de ZAP en CI, sin relación con Python. Esa misma auditoría marca el tema de Python 3.8 como "No es un hallazgo — descartado". Corregido: la razón real (pytest/anyio ya no soportan 3.8), sin cita falsa. La misma revisión señaló que README.md parecía contradecir su propia CSP ("no external scripts") al mencionar el ticker de TradingView sin aclarar que entra por una excepción `frame-src` como `<iframe sandbox>` — ya aclarado en el mismo commit. El "riesgo medio-alto" que esa revisión reportó sobre el Worker (sin caché, sin rate limiting, sin validación de ticker, CORS abierto) resultó ser un artefacto de alcance: los cuatro controles ya existen en el código (`TICKER_PATTERN`, caché vía Cache API, `PRICE_RATE_LIMITER`/`FUNDAMENTALS_RATE_LIMITER`, `ALLOWED_ORIGINS`) — esa revisión no leyó `worker/src/index.js` ni `worker/README.md`. Sin cambio de código ahí; se agregó un resumen de esos controles directamente en `ARCHITECTURE.md` para que no vuelva a pasar desapercibido. |
| QL-13 | 🔴 Media-Alta (cerrado, commit `2f64cf2`) | `worker/src/http.js`, `worker/src/index.js` | **Encontrado por una cuarta revisión externa** (meta-revisión del propio reporte de auditoría). Un 429 de la SEC (límite de tasa) se trataba igual que "este tag no existe" en `fetchTextWithLimits`/`fetchFigureForConcepts`: se seguía probando el siguiente candidato (hasta 6 más por cifra, agravando el límite de tasa ya aplicado), y si todas las cifras terminaban en `null` por esto, ese "no verificado" se cacheaba 60 s y se servía a cualquiera que preguntara por ese ticker en esa ventana — un límite de tasa transitorio se disfrazaba de "la empresa no reporta este dato". Corregido: nueva clase `RateLimitedError` (subclase de `FetchLimitError`, así que el código que solo conoce el tipo genérico lo sigue atrapando) para un 429 específicamente; `fetchFigureForConcepts` y `resolveCik` ahora la propagan de inmediato en vez de probar más candidatos o devolver `null`; `/fundamentals` responde `503 { retryable: true }` sin cachear nada en ese caso. Prueba dedicada en `worker/test/http.test.js` (confirma que un 429 lanza `RateLimitedError`, no `FetchLimitError` genérico). La misma revisión señaló otros dos puntos que resultaron ya estar cubiertos en el código (caché de 24 h + rate limiter + caché negativo de 60 s para `company_tickers.json`; filtro de duración de periodo 340-386 días en `latestTwoAnnualValues` para años fiscales irregulares) — no era un hallazgo real, solo alcance (no leyó `worker/src/edgar_source.js` ni `worker/src/index.js`). También propuso reemplazar las ~12 llamadas por una sola a `companyfacts`: evaluado y descartado por ahora — ese endpoint suele pesar varios MB para empresas grandes, más que `MAX_RESPONSE_BYTES` (2 MB) del Worker, así que cambiarlo haría fallar justo a las empresas más consultadas; queda documentado como mejora futura, no implementada. |
| QL-14 | 🟢 Mejora de disponibilidad/observabilidad (cerrado) | `worker/src/http.js`, `worker/src/index.js` | **Sugerido por la tercera revisión externa (programador senior).** El manejo de 429 de QL-13 (responder 503 de inmediato, sin cachear) quedaba documentado como "correcto pero mejorable": absorbía cero picos transitorios de la propia SEC. Agregado: (1) `fetchTextWithLimits` acepta un parámetro opcional `retryOn429Ms` — si la fuente responde 429, espera ese tiempo y reintenta la misma URL **una sola vez** antes de lanzar `RateLimitedError`; sin este parámetro (el caso de `/price`, que no lo pide) el comportamiento no cambia. Las dos llamadas a EDGAR en `index.js` (lista de tickers y cada candidato de cifra) ahora lo piden, con 400 ms de espera. (2) Si el reintento también falla, antes de responder 503 se emite `console.info(JSON.stringify({ event: "edgar_rate_limited", status: 503 }))` — sin ticker ni IP — visible en Cloudflare Logs. Tres pruebas nuevas en `worker/test/http.test.js`: el reintento recupera un 429→200, sin el parámetro un 429 sigue sin reintentarse (no cambia /price), y con el parámetro dos 429 seguidos siguen propagando `RateLimitedError` (un solo reintento, no un bucle). Verificado: `npm test` (worker, 4/4 suites), `npm audit` (0), `gitleaks dir worker/` (sin hallazgos), `semgrep p/javascript` sobre los 3 archivos tocados (0 hallazgos), `pytest tests/` (335 passed, 1 skipped, 1 bloqueado por el mismo límite del sandbox sobre `.env.example` que ya documentaba QL anterior — no es una regresión de este cambio, que no tocó ningún archivo Python). |
| — | — | `.env.example` | **No verificado** (ver tabla de herramientas arriba) — limitación del entorno de esta sesión, no un hallazgo de código. Excluido del commit. |
| — | — | OWASP ZAP contra `/fundamentals` | **Pendiente, no bloquea esta rama.** Nada está desplegado todavía; se debe correr antes de publicar de verdad, igual que se hizo para `/price`. |

## Verificación final (2026-12-30, antes de que Katherine revise)

Re-corrida completa de la puerta de seguridad sobre el estado final de la rama, incluyendo los
cambios de QL-12: `pytest tests/` (335 passed, 1 skipped), `npm test` del Worker (4 suites: OK),
`gitleaks dir .` (sin hallazgos), `pip-audit -r requirements.txt` (sin vulnerabilidades conocidas),
`bandit` nivel medio+ (sin hallazgos), `semgrep` con los sets `p/python` y `p/javascript` (219
reglas, 40 archivos, 0 hallazgos). Revisión manual línea por línea del diff completo
`main...feat/evaluador-cualquier-ticker-xbrl` (17 archivos, sin contar `site/` generado): sin
rutas nuevas sin documentar, sin credenciales fijas, sin `eval`/`exec`, sin llamadas a hosts no
documentados, sin dependencias nuevas, sin cambios de CI.

Además, una segunda revisión independiente (subagente `reviewer`, leyendo el código directamente
en vez de confiar en que "ya se revisó") confirmó sin hallazgos nuevos: ningún host no documentado,
el ticker siempre pasa por `TICKER_PATTERN` antes de construir cualquier URL, el CIK se sanea
numéricamente (`Math.trunc(Number(...))`) sin interpolar texto crudo de la SEC, la etiqueta XBRL
nunca se mezcla con Capa A, `oficial` sigue siendo `false` quien corresponda (QL-8 sigue cerrado), y
la corrección de QL-11 es completa para las cuatro combinaciones (margen, flujo de caja, cuentas por
cobrar, deuda) — señaló un matiz de cobertura de pruebas, no de seguridad: solo tres de las cuatro
tenían test dedicado de desalineación. Cerrado: test agregado para deuda vs. ingresos
(`tests/test_web_logic.py`, commit `d56f839`). 336 passed, 1 skipped (era 335).

## Riesgos residuales

- El tag `Liabilities` como último recurso para "deuda" (cuando ninguna empresa reporta un tag más
  específico) no es deuda en sentido estricto. Tras QL-10, esto ya no depende de que alguien lea la
  letra chica: el propio nombre del filtro que ve la persona dice "pasivos totales... no es deuda
  financiera" cuando ese es el caso. Queda como riesgo residual solo en el sentido de que sigue
  siendo el mejor dato disponible cuando la empresa no separa su deuda financiera — nunca se oculta
  cuál es.
- La Capa XBRL nunca tiene la frase exacta citada del 10-K (por diseño, ver SPEC.md §14.8) — está
  etiquetada sin ambigüedad como "sin cita textual", nunca como Capa A.
- `EDGAR_CONTACT` sigue sin configurarse como secret real de Cloudflare (no se puede hacer desde
  esta sesión sin acceso a la cuenta de Cloudflare de Katherine) — pendiente antes de desplegar.
- **Aceptado a propósito, no corregido:** solo se prueban tags estándar de la taxonomía `us-gaap`;
  una empresa que reporte una cifra solo bajo su propia extensión de taxonomía no aparecerá (la
  cifra queda `null`, nunca un error engañoso) — documentado en SPEC.md §14.8. (El otro punto
  aceptado anteriormente, el manejo de 429, ya no es un riesgo residual: se corrigió como QL-13.)
- Reintento con backoff ante un 429 ya no es un riesgo residual: implementado como QL-14 (un solo
  reintento, 400 ms, solo para EDGAR). Un segundo 429 seguido del reintento sigue respondiendo 503
  de inmediato, igual que antes.

## Veredicto

🟡 **Aprobado con riesgos** — sin secretos expuestos en el código final, sin pruebas fallando (fuera
del límite ya documentado del sandbox sobre `.env.example`), sin hallazgos altos en ningún escáner.
Ocho hallazgos/mejoras en total entre esta auditoría, el subagente `reviewer` y cinco rondas de
revisión externa (QL-7 a QL-14), los ocho **cerrados** antes de este veredicto, con prueba o
verificación dedicada cada uno. Quedan dos pendientes explícitos antes de desplegar de verdad (no
antes de que Katherine revise el código): correr ZAP contra el endpoint ya desplegado, y que ella
configure `EDGAR_CONTACT` como secret real de Cloudflare — más un tercero puramente documental:
actualizar la tabla de resultados de este archivo con el estado final una vez que ambos ocurran.
Nada de esto se fusiona ni se despliega en esta sesión — queda en la rama
`feat/evaluador-cualquier-ticker-xbrl`, sin empujar y sin PR, para que Katherine decida.
