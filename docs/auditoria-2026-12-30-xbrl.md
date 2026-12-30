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

## Qué se auditó

Un nuevo endpoint `GET /fundamentals?ticker=...` en el mismo Worker de Cloudflare que ya sirve
`/price` (14.3), que trae cifras oficiales de SEC EDGAR (API XBRL estructurada) para cualquier
ticker que no esté en la lista fija de ejemplos. Ver SPEC.md §14.8 para el diseño completo.

Archivos nuevos/modificados: `worker/src/edgar_source.js` (nuevo), `worker/src/index.js`,
`worker/wrangler.toml`, `worker/package.json`, `worker/test/edgar_source.test.js` (nuevo),
`report/web/logic.js`, `report/web/app.js`, `report/web/app.css`, `scripts/build_site.py`,
`tests/test_web_logic.py`, `tests/test_html_report.py`, `SPEC.md`.

## Resultados (herramienta por herramienta)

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
| — | — | `.env.example` | **No verificado** (ver tabla de herramientas arriba) — limitación del entorno de esta sesión, no un hallazgo de código. Excluido del commit. |
| — | — | OWASP ZAP contra `/fundamentals` | **Pendiente, no bloquea esta rama.** Nada está desplegado todavía; se debe correr antes de publicar de verdad, igual que se hizo para `/price`. |

## Riesgos residuales

- El tag `Liabilities` como último recurso para "deuda" (cuando ninguna empresa reporta un tag más
  específico) no es deuda en sentido estricto — está documentado en el propio código y en SPEC.md,
  y la respuesta siempre incluye qué `concepto` se usó realmente, así que nunca se presenta como más
  preciso de lo que es.
- La Capa XBRL nunca tiene la frase exacta citada del 10-K (por diseño, ver SPEC.md §14.8) — está
  etiquetada sin ambigüedad como "sin cita textual", nunca como Capa A.
- `EDGAR_CONTACT` sigue sin configurarse como secret real de Cloudflare (no se puede hacer desde
  esta sesión sin acceso a la cuenta de Cloudflare de Katherine) — pendiente antes de desplegar.

## Veredicto

🟡 **Aprobado con riesgos** — sin secretos expuestos en el código final (el único hallazgo, QL-7, se
corrigió antes de este reporte), sin pruebas fallando, sin hallazgos altos en ningún escáner. Quedan
dos pendientes explícitos antes de desplegar de verdad (no antes de que Katherine revise el código):
correr ZAP contra el endpoint ya desplegado, y que ella configure `EDGAR_CONTACT` como secret real
de Cloudflare. Nada de esto se fusiona ni se despliega en esta sesión — queda en la rama
`feat/evaluador-cualquier-ticker-xbrl`, sin empujar, para que Katherine decida.
