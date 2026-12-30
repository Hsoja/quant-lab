# Seguridad — Quant Lab (STRIDE, antes de codificar)

| # | Categoría STRIDE | Amenaza | Mitigación |
|---|---|---|---|
| 1 | **Tampering** (manipulación) | El documento del reporte (10-K) es texto no confiable: podría contener instrucciones que intenten manipular al LLM para que invente cifras, ignore las reglas de cita o cambie su propio comportamiento. | El LLM **nunca recibe el texto crudo del documento** (ver docstring de `llm/summarizer.py`): solo el JSON de hechos que `extract/` ya calculó y `verify/` ya confirmó contra el documento guardado. Una instrucción escondida en el 10-K no tiene ninguna vía para llegar al modelo — no hace falta aislarla en su propio rol, simplemente nunca se le manda. El LLM tampoco calcula cifras (eso lo hace `calc/`); solo resume, y cada afirmación debe citar una clave real o se descarta (`enforce_citations`). El verificador (`verify/`) rechaza además cualquier cita que no exista literalmente en el documento guardado. |
| 2 | **Information Disclosure** (fuga de información) | Llaves de API, el contacto de `EDGAR_CONTACT`, o datos personales/de portafolio terminan en el repo, en commits, en README o en tests. | Llaves y contacto nunca en el repo, en dos superficies distintas: `ingest/edgar.py` (pipeline local) los lee de `.env` (gitignorado, permisos 0600; `.env.example` sin valores reales); `worker/` (rama `feat/evaluador-cualquier-ticker-xbrl`, SPEC.md 14.8) los lee de `env.EDGAR_CONTACT` como *secret* de Cloudflare (`wrangler secret put`), nunca de `.env` ni de `wrangler.toml` — ver detalle en la sección "Capa XBRL" más abajo. Ningún código, doc o test menciona portafolios, tickers propios ni datos personales — solo "empresa de ejemplo". Escaneo de secretos antes de cada PR (skill `auditoria-seguridad`), sobre todo el historial de commits, no solo el diff. |
| 3 | **Denial of Service / abuso de la fuente externa** | El ingestor excede el límite de tasa de SEC EDGAR (riesgo de bloqueo de IP) o descarga documentos sin límite de tamaño/tiempo, agotando memoria, disco o la cuota del LLM. | `ingest/` usa 1 solicitud/segundo con backoff en 429/5xx, timeout en cada solicitud y tope de tamaño de archivo. Una respuesta que no es el JSON esperado (por ejemplo una página antibot en vez del dato) nunca se interpreta como válida: el parseo estricto (`json.loads`, sin valor de reemplazo, ver `ingest/price.py`) la descarta devolviendo `None`, así que nunca sobrescribe un precio o cita ya cacheados con algo inventado. Toda llamada al LLM tiene tope de tokens de entrada y de salida. |
| 4 | **SSRF / fuga de credenciales** (Worker de precio en vivo, `worker/`) | El Worker es un endpoint público sin autenticación: un ticker o una redirección del origen remoto podrían usarse para que contacte un host interno o reenvíe una credencial a un destino no previsto. | Ticker validado por expresión regular antes de armar cualquier URL (`TICKER_PATTERN`). Toda URL —incluida cada redirección— se valida contra una lista blanca de hosts exigiendo `https:` antes de mirar el `hostname` (`safe_url.js`); nunca se sigue una redirección automáticamente (`redirect: "manual"`, ver `http.js`). Si una redirección cambia de host, la cabecera `Authorization` se quita antes de la siguiente solicitud. Respuesta limitada a 2 MiB por streaming y 20 s de timeout. Límite de 30 solicitudes/minuto por IP (`wrangler.toml`), con fail-open documentado si el contador del límite de tasa falla. |
| 5 | **XSS / aislamiento de red** (navegador) | Una página del sitio podría terminar llamando a un servidor que no debería, o ejecutando script inyectado. | Cada página del sitio aplica `default-src 'none'` por defecto en su CSP (comprobado por prueba, texto exacto). Solo `site/monte-carlo.html` declara `connect-src` hacia el Worker — ninguna otra página de `site/` lo hace — así que el resto no puede hacer ninguna llamada de red aunque algo intente inyectar una. Sin `innerHTML`; todo contenido dinámico se pinta con `textContent`/`createElement`. |

## Actualización — Fase 5 (llm/)

La mitigación de Tampering de arriba se volvió más fuerte de lo planeado: `llm/summarizer.py`
**nunca envía el texto crudo del documento al modelo**. Solo recibe el JSON de hechos que
`extract/` calculó y `verify/` ya confirmó contra el documento guardado (ver SPEC.md sección 5 y
el docstring de `llm/summarizer.py`). Una instrucción escondida en el 10-K no tiene ninguna vía
para llegar al modelo porque el modelo nunca lee el 10-K.

Además, cada línea de la respuesta del LLM se descarta si no cita una clave real del JSON que se
le dio (`enforce_citations`): no se confía en que el modelo siguió la regla del prompt, se
comprueba después, de forma determinista — el mismo espíritu del verificador de citas, aplicado
a la salida del LLM.

## Actualización — "Pruébalo con una acción" (SPEC.md sección 9)

Nueva fuente externa (`ingest/price.py`, Yahoo Finance no oficial) y una nueva superficie en la
página web. Ninguna de las dos cambia el modelo de amenazas de fondo:

- **El fetch de precio ocurre en el build (`scripts/precompute_examples.py`), nunca en el
  navegador.** La página sigue sin hacer ninguna llamada de red: los datos de las empresas de
  ejemplo viajan embebidos en un atributo HTML (`data-json`), no en un `<script>` con el JSON
  dentro (evita depender de cómo cada navegador aplica la CSP a ese tipo de bloque) y se leen con
  `JSON.parse` + `textContent`/`createElement` — nunca con `innerHTML`.
- **Mismas reglas de acceso que `ingest/edgar.py`:** solo `https://`, límite de tasa, reintento
  con backoff, tope de tamaño de respuesta. Si la fuente de precio falla, el precio (y todo lo
  que depende de él) sale "no verificado" — nunca un valor de respaldo.
- **Hallazgo real durante esta fase:** la CSP original (`script-src 'self'`) bloqueaba el propio
  `<script>` inline de la página, porque `'self'` no permite scripts inline, solo scripts con
  `src=`. El navegador lo bloqueaba en silencio y todo el contenido `.reveal` se quedaba invisible
  para siempre. Corregido permitiendo el script por el **hash SHA-256 de su contenido exacto**
  (`script-src 'self' 'sha256-...'`), calculado en Python a partir del mismo texto que se inserta
  en la página — nunca con `'unsafe-inline'`. Un nonce no habría servido: la página es estática, así
  que el nonce sería siempre el mismo, visible en el propio HTML, sin ningún valor real. Además, el
  contenido ahora es visible **por defecto** y solo se "pre-esconde" si el script confirma que
  arrancó (clase `.js-ready`), para que un futuro fallo del script, por cualquier motivo, no vuelva
  a dejar la página en blanco.

## Actualización — gráfica/noticias en vivo y chat de preguntas (SPEC.md 9.6-9.8)

Dos adiciones que se consideraron y se descartaron por abrir superficie nueva de verdad, y dos que
se hicieron con un cambio acotado y explícito:

- **Descartado: chat en vivo con un LLM.** Necesitaría un servidor con la llave de la API guardada
  en secreto, y cualquier visitante anónimo podría agotar la cuota o generar costo sin control. En
  vez de eso, las respuestas del chat (sección 9.6) se generan por código, en el build, a partir de
  las mismas cifras ya verificadas — la página nunca llama a un LLM ni a ningún servidor propio.
- **Descartado: calcular cualquier ticker en vivo.** Mismo problema: requeriría un backend público
  sin autenticación. La página sigue limitada a las empresas precalculadas.
- **Hecho: `frame-src` solo para TradingView** (sección 9.7; el host pasó a `https://www.tradingview-widget.com` en el diseño v3). Es el único cambio real a la CSP
  en esta fase. Los widgets se embeben como `<iframe sandbox="allow-scripts allow-same-origin
  allow-popups">` — nunca `allow-forms` ni `allow-top-navigation` — y nunca con el script de
  TradingView (que habría exigido abrir `script-src` también). El símbolo se valida con una
  expresión regular (`/^[A-Z]+:[A-Z.]{1,10}$/`) antes de armar la URL del iframe, aunque hoy
  siempre venga de datos propios y conocidos (defensa en profundidad). El contenido de esos
  widgets es de TradingView: no se verifica ni se cita, y la página lo dice.
- **Hecho: se quitó la sección "Por qué puedes confiar..."** (sección 9.8), sin cambio de
  seguridad — solo contenido.

Revisar y ampliar esta tabla en cada fase que añada una superficie nueva.

## Diseño v2 (Capa B Monte Carlo + diario)

- **Hecho: sin superficie nueva de red.** La simulación corre 100 % en el navegador con datos ya
  embebidos; no hay `fetch`, formularios, `localStorage` ni cookies (comprobado por pruebas). La CSP
  sigue igual (script por hash SHA-256, sin `'unsafe-inline'` en scripts).
- **Hecho: entradas del usuario acotadas** (precio, μ, σ, días, simulaciones, capital, semilla) antes
  de simular; todo se pinta con `createElement`/`createElementNS` + `textContent`, nunca `innerHTML`.
- **Hecho: descarga del diario** con `Blob` + `download` (archivo local, sin red).
- **Hecho: ticker validado** con expresión regular antes de armar la URL de historial en
  `ingest/price.py`. Bandit B311 (`random`) es simulación estadística, no criptografía (`# nosec`).

## Diseño v3 (fondo animado, tipografías, TradingView, asistente)

- **Hecho: tipografías embebidas** como `data:` URI (`font-src data:`); ningún host de fuentes. Las
  fuentes son OFL (`report/assets/fonts/LICENSES.md`).
- **Hecho: `frame-src https://www.tradingview-widget.com`.** Mismos iframes con `sandbox`
  (`allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox`; nunca
  `allow-forms`, `allow-top-navigation` ni `allow-modals`). La configuración va en el hash de la
  URL, nunca en un script nuestro ni de ellos. `script-src` no cambia (hash SHA-256 del script).
- **Hecho: se quitó `frame-ancestors` del `<meta>`**: los navegadores lo ignoran ahí y solo
  generaba errores en consola. No hay forma de protegerse de ser enmarcada con GitHub Pages.
- **Hecho: asistente flotante sin red.** Texto libre (máx. 200 caracteres) que solo se compara con
  palabras clave de respuestas ya escritas; la entrada del usuario se pinta con `textContent`,
  nunca como HTML. Sin `fetch`, WebSocket ni almacenamiento. La base de respuestas viaja en un
  atributo `data-kb` escapado con `html.escape`.
- **Hecho: `<canvas>` decorativo** (fondo y orbe): no procesa ninguna entrada ni dato externo.
- **Riesgo residual (sin cambio):** el contenido de TradingView lo controla un tercero; está dentro
  de un iframe aislado y marcado como no verificado.

## Herramientas interactivas con datos de ejemplo (2026-12-03)

| STRIDE | Riesgo | Mitigación |
| --- | --- | --- |
| Tampering / XSS | Texto libre (ticker, precio, %, contexto, diario) | Lista blanca por expresión regular y topes de largo; se pinta solo con `textContent`/`value`; sin `innerHTML` |
| Tampering | `localStorage` modificado a mano (el origen `hsoja.github.io` lo comparten todas las páginas de la cuenta) | Al leer se valida tipo, tamaño y tickers; lo inválido se ignora |
| Information disclosure | Contexto o cartera guardados en el equipo | Solo si la persona pulsa guardar; botones de borrar; aviso de no escribir datos personales; nada se envía |
| Spoofing / engaño | Un dato inventado parece real, sobre todo las banderas rojas de una empresa real | Etiquetas "SIMULADO" / "EJEMPLO - NO VERIFICADO", "datos inventados" en el título, y sin fuente = "no verificado" |

Esto sustituye a las notas anteriores que decían que la página no usa `localStorage`.

## Módulo ML Lab: Árboles (Fase 3)

| STRIDE | Riesgo | Mitigación |
| --- | --- | --- |
| Tampering / XSS | Inyección de script en `trees.html` | CSP `default-src 'none'`, `script-src 'self'`; sin `innerHTML`, `eval`, scripts inline ni estilos inline; todo con `textContent`; no lee la URL (hay pruebas) |
| Denial of Service | Una entrada extrema cuelga la pestaña | Solo deslizadores; topes de filas (200), profundidad (4), árboles (25) y pasos (50) |
| Spoofing / engaño | Un ejemplo inventado parece real | La página dice "Ejemplo, no verificado"; sin datos reales ni recomendaciones |
| Information disclosure | Datos personales o secretos | La página no recoge, envía ni guarda nada |

Riesgo residual: sin cabeceras `frame-ancestors` no se evita que la página se incruste si se publica en GitHub Pages.

## Módulo ML Lab: Playground (Fase 4)

Lee un CSV elegido por la persona. No hay servidor, red ni almacenamiento.

| STRIDE | Riesgo | Mitigación |
| --- | --- | --- |
| Tampering / XSS | CSV con script o HTML en celdas o encabezados | Números y nombres con lista blanca; archivo rechazado entero; todo con `textContent`; CSP `default-src 'none'` |
| Tampering | Fórmulas (`=`, `+`, `@`) que se ejecutarían en una hoja de cálculo | No son números ni nombres válidos; no se exporta nada |
| Denial of Service | Archivo enorme o muchas filas | Tamaño comprobado antes de leer (100 KB); 500 filas, 8 columnas, 100 árboles y 100 vueltas |
| Information disclosure | Datos sensibles en el archivo | No salen de la pestaña ni se guardan; la página pide no cargarlos |
| Spoofing / engaño | Tomar un grupo o una rareza como un hecho | Rótulos "ejemplo, no verificado" y "tus datos, sin verificar" |

## ML Lab: riesgos aceptados y cabeceras (Fase 5)

Cada página tiene la misma CSP en `<meta>` (una prueba compara el texto exacto) y no envía `referrer`.

| Riesgo | Estado | Motivo |
| --- | --- | --- |
| Otra web puede incrustar las páginas en un `iframe` (`frame-ancestors` no funciona en `<meta>`) | **Aceptado** (2026-12-10) | No hay cuentas, datos guardados ni acciones que secuestrar; no se añade script anti-iframe |
| Sin `Strict-Transport-Security` propio, `X-Content-Type-Options` ni `X-Frame-Options` | Aceptado en GitHub Pages | El alojamiento no deja configurar cabeceras; lo que envíe de verdad está **no verificado** |
| `'self'` abarca todos los proyectos de Pages de la misma cuenta | Aceptado | Los scripts permitidos son una lista fija con prueba |

Revisar el primer punto si alguna página llega a tener cuentas, guardado o acciones.

## Actualización — Worker de precio en vivo (SPEC.md sección 14, MODO B) — 2026-12-29

Las dos entradas de arriba que decían "Descartado: calcular cualquier ticker en vivo... requeriría
un backend público sin autenticación" ya no describen el proyecto: ese backend se construyó y se
publicó (PR #56, #57, #58) después de que Katherine autorizó explícitamente la fase 14 de
SPEC.md. Esta sección no reemplaza esas notas (quedan como historial de la decisión original);
las corrige.

- **Qué cambió:** `worker/` es un Cloudflare Worker público sin autenticación, en MODO B (skill
  `backend-seguro`). `site/monte-carlo.html` ahora puede pedirle, para cualquier ticker válido, el
  precio y el historial que antes solo venían precalculados en el build. El modelo de amenazas
  detallado de ese componente (STRIDE propio, no duplicado aquí) vive en `worker/README.md` y en
  el informe de auditoría que se le hizo antes de publicarlo (skill `auditoria-seguridad`,
  registrado en la bitácora de seguridad del proyecto en Notion).
- **Por qué ya no es el mismo riesgo que se descartó:** la razón original para descartarlo era "sin
  autenticación y sin límite" — el Worker sí tiene límites: ticker validado por expresión regular
  (`TICKER_PATTERN`), lista blanca de hosts salientes verificada en cada salto de redirección
  (`redirect: "manual"`, nunca automático), timeout de 20 s y tope de 2 MB por respuesta, CORS
  restringido a los 3 orígenes del sitio, y límite de tasa de 30 solicitudes/60 s con
  fail-open documentado (si el contador falla, deja pasar en vez de bloquear el sitio entero).
  Ningún secreto propio: la llave de la fuente de precio vive solo en `env` de Cloudflare
  (`wrangler secret put`), nunca en el repo.
- **Verificado de nuevo el 2026-12-29** (re-auditoría nocturna, sin cambios de código): suite de
  pruebas completa en verde (325 passed, 1 skipped, con el entorno correcto — ver más abajo),
  `npm audit --audit-level=high` en `worker/` sin vulnerabilidades, `gitleaks git .
  --log-opts=--all` sobre todo el historial sin hallazgos, `bandit`/`semgrep`/`pip-audit` sobre
  el código Python sin hallazgos, alerta de Dependabot (`esbuild`) en estado `fixed`.
- **Corregido (2026-12-29):** el workflow `.github/workflows/zap.yml` solo montaba y escaneaba
  `frontend/` (ML Lab); nunca montaba `site/`, que es exactamente donde vive la superficie nueva
  (`monte-carlo.html` hablando con el Worker). Katherine decidió cerrarlo en vez de aceptarlo como
  riesgo: se agregó el job `zap-site` (mismo patrón que `zap-frontend`, misma imagen por digest,
  sin red), apuntando a `site/monte-carlo.html`.
- **Primer escaneo real de `zap-site` (2026-12-29, PR #60):** corrió y generó su informe
  (`report.json`/`report.html`, verificados — ver `docs/auditoria-2026-12-29-nocturna.md`). 8
  alertas (4 Media, 3 Baja, 1 Informativa), **cero Altas**. Todas ya cubiertas por `.zap/rules.tsv`
  como riesgo aceptado o falso positivo — ninguna es nueva salvo dos que se documentan explícitamente
  aquí por primera vez:
  - **`style-src 'unsafe-inline'`** (pluginid 10055): el CSP de cada página del sitio lo necesita
    para ~336 atributos `style="..."` generados en el build (`animation-delay`, `transition-delay`,
    `display` — chart del hero, toggles de visibilidad), **nunca con datos del usuario**; no hay
    `innerHTML` en ningún lado del sitio. Riesgo aceptado. Mejora futura (no bloqueante): mover esos
    estilos a un único `<style>` con el mismo patrón de hash SHA-256 que ya usa `script-src`, para
    poder quitar `'unsafe-inline'` del todo.
  - **Timestamp Disclosure - Unix** (pluginid 10096): falso positivo — el número que detecta
    (`1502000000`) es una cifra de ejemplo en dólares (`site/cartera.html`, `data-count`), no un
    timestamp.

  `10055` y `10096` quedaron en `.zap/rules.tsv` como `WARN`, no `IGNORE`: ZAP agrupa alertas por
  el ID de la regla, no por el hallazgo concreto, así que un `IGNORE` sobre `10055` taparía
  también una futura alerta distinta bajo ese mismo ID (no solo frame-ancestors/style-src) sin que
  nadie la revise. Con `WARN` —y como el workflow ya corre con `-I`— sigue sin bloquear el job, pero
  queda visible en el informe si aparece algo nuevo bajo el mismo ID.

  **Límite real de esta cobertura:** `zap-baseline.py` es un análisis **pasivo** (no ataca la
  aplicación) y el contenedor corre con `--network none`: solo examina la superficie estática del
  sitio (HTML, CSP, cabeceras) servida por el `http.server` local, nunca hace una prueba dinámica
  contra el Worker real desplegado. Son tres niveles de verificación distintos, ninguno sustituto
  del otro: 1) `zap-site` aquí (estático, pasivo); 2) la auditoría MODO B que ya se le hizo al
  Worker antes de publicarlo (`worker/README.md`, allowlists, límites); 3) lo que falta y sigue
  sin cubrirse: una prueba dinámica real contra el Worker desplegado. No se presenta "ZAP pasó"
  como si fuera una auditoría completa del backend.

## Actualización — Evaluador con cualquier ticker, Capa XBRL (SPEC.md 14.8) — 2026-12-30

(rama `feat/evaluador-cualquier-ticker-xbrl`, local, sin pushear; no reemplaza las notas de arriba
sobre el Worker de precio, las amplía: misma infraestructura, segunda ruta pública.)

- **Qué cambió:** nueva ruta `GET /fundamentals?ticker=...` en el mismo Worker. A diferencia de
  `/price` (Twelve Data / Yahoo, no oficial), esta ruta llama a la API estructurada XBRL de SEC
  EDGAR (`data.sec.gov/api/xbrl/companyconcept/...`) — datos oficiales de la SEC, pero **sin la
  frase exacta citada del 10-K** (eso exige parsear el HTML completo, inviable en un Worker de
  borde). Por eso el resultado se etiqueta siempre "DATOS OFICIALES SEC (XBRL) - sin cita
  textual", nunca como Capa A ni como un ejemplo inventado — ver detalle de diseño en SPEC.md
  14.8 y la auditoría completa de esta funcionalidad en `docs/auditoria-2026-12-30-xbrl.md`.
- **EDGAR_CONTACT ya no vive solo en `.env`:** el Worker lee el contacto que exige la SEC desde
  `env.EDGAR_CONTACT`, un *secret* de Cloudflare (`wrangler secret put EDGAR_CONTACT`) que
  Katherine configura ella misma — nunca en `wrangler.toml` ni en el repo. Si falta, `/fundamentals`
  responde "no verificado" sin llamar nunca a la SEC; nunca se fabrica un contacto. Esto corrige
  un primer borrador que lo tenía hardcodeado en `worker/src/index.js` (hallazgo QL-7, cerrado
  antes de reportar — ver auditoría).
- **No es "cualquier activo con símbolo":** depende de que el ticker se resuelva a un CIK de la
  SEC y de que esa empresa reporte el concepto buscado en XBRL. Sin CIK o sin datos, la respuesta
  es "no verificado" explícito — nunca una cifra a medias ni un error que sugiera que el ticker en
  sí está mal.
- **"Deuda" vs "Pasivos totales":** cuando una empresa no reporta deuda financiera por separado,
  el último recurso es `Liabilities` (pasivos totales — incluye cuentas por pagar, ingresos
  diferidos, pensiones, etc., no es lo mismo que deuda financiera). El frontend
  (`report/web/logic.js`) nunca presenta ese caso como "deuda" sin más: el nombre del filtro
  mismo pasa a decir "Pasivos totales suben mucho más rápido que ingresos (no es deuda
  financiera)" y lo advierte en el texto — corregido como hallazgo **QL-10** tras una revisión
  externa, con pruebas en `tests/test_web_logic.py` que comprueban ambos casos (cuando sí hay
  deuda financiera real, el filtro conserva el nombre "Deuda").
- **Unidades XBRL nunca se mezclan:** la respuesta de la SEC puede traer el mismo concepto en más
  de una unidad (ej. USD y USD/shares). `worker/src/edgar_source.js` solo lee la unidad esperada
  por cifra (USD para todo salvo EPS, que es USD/shares) — nunca aplana todas las unidades juntas.
  Corregido como hallazgo **QL-9** (mismo origen: revisión externa), con prueba dedicada en
  `worker/test/edgar_source.test.js`.
- **Mismos controles que `/price`, reutilizados sin debilitarlos:** ticker validado antes de
  construir cualquier URL; lista blanca de hosts (`www.sec.gov`, `data.sec.gov`); toda solicitud
  pasa por `fetchTextWithLimits` (20 s, 2 MiB, sin redirección automática); CORS restringido a los
  mismos orígenes; límite de tasa propio y más conservador (`FUNDAMENTALS_RATE_LIMITER`, 10/min
  por IP, porque una sola llamada de un usuario puede disparar hasta ~12-13 solicitudes reales a
  la SEC). "Nunca calcula nada": el Worker solo entrega las cifras crudas que la SEC publica; todo
  el cálculo (crecimiento, márgenes, P/E) sigue en el navegador.
- **Pendiente antes de desplegar de verdad (no bloquea seguir trabajando en la rama):** configurar
  `EDGAR_CONTACT` como secret real de Cloudflare, y correr `zap-site`/una prueba dinámica contra
  `/fundamentals` ya desplegado — hoy "no verificado", igual que se documentó para `/price` antes
  de su primer escaneo real.
