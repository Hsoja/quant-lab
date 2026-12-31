# Arquitectura — Quant Lab

Mapa de qué hace cada parte del repo, cómo se conectan, qué corre dónde y cómo probar cada pieza
por separado. No repite reglas de seguridad (eso vive en `docs/SECURITY.md`) ni el diseño detallado
de cada fase (eso vive en `SPEC.md`) — este archivo es el punto de entrada para orientarse antes de
leer cualquiera de los dos.

## Tres sistemas independientes en un solo repo

Quant Lab es un monorepo con **tres productos que no se llaman entre sí**: comparten convenciones
(Python + pytest, JS sin build, misma skill de seguridad) pero ninguno depende del código de otro
en tiempo de ejecución.

| Sistema | Qué es | Se conecta con |
| --- | --- | --- |
| **Quant Lab** (el producto principal) | Reportes con citas verificables + sitio multipágina (`site/`) | `worker/` (precio en vivo y XBRL) |
| **ML Lab** (`frontend/` + `backend-python/`) | Laboratorio educativo de modelos de ML, en español | Nada más — ni siquiera entre sí en tiempo de ejecución (son dos implementaciones paralelas del mismo modelo, una en JS y otra en Python, para comparar resultados) |
| **`worker/`** | Único backend del repo: un Cloudflare Worker | Lo consume `site/monte-carlo.html` desde el navegador (desplegado); `site/evaluar.html` lo hará también, rama `feat/evaluador-cualquier-ticker-xbrl`, sin fusionar |

Si vienes a trabajar en uno, normalmente no necesitas tocar los otros dos.

## 1. Quant Lab — flujo de datos verificados (Capa A)

```
ingest/  →  extract/  →  verify/  →  calc/  →  llm/  →  report/  →  site/ o examples/
(descarga)  (cifras)     (cita      (ratios,  (resumen   (página     (publicado)
                          existe     FCF, etc)  con IA,    HTML
                          de verdad)            opcional)  autocontenida)
```

- **`ingest/`** (`edgar.py`, `price.py`, `local.py`, `safe_url.py`): descarga el 10-K más reciente
  de SEC EDGAR (o lee uno ya descargado con `--archivo`) y, por separado, un precio de Yahoo
  Finance para la valoración experimental. Guarda el documento original con su hash — todo el
  pipeline trata ese documento como dato, nunca como instrucción (ver `docs/SECURITY.md` #1).
- **`extract/`** (`facts.py`, `ixbrl.py`, `working_capital.py`): saca cifras estructuradas del
  documento (ingresos, utilidad, flujo de caja...) probando varios tags XBRL candidatos en orden,
  igual patrón que usa después `worker/src/edgar_source.js` para la Capa XBRL en vivo.
- **`verify/`** (`verifier.py`): confirma que la frase citada para cada cifra existe **literalmente**
  en el documento guardado. Si no, la cifra se descarta y queda "no verificada" — nunca se inventa
  un número para rellenar.
- **`calc/`**: toda la matemática (FCF, CAGR, bonos, cópulas, GARCH, HAR, Monte Carlo, cartera,
  riesgo, valoración, `evaluate.py` para las reglas PASA/NO PASA). No descarga nada ni decide qué
  mostrar — recibe números ya extraídos y verificados.
- **`llm/`** (`summarizer.py`, fase 5, opcional): resumen con Claude. **Nunca recibe el texto crudo
  del 10-K** — solo el JSON de cifras que `extract/`+`verify/` ya confirmaron. Cada frase que
  devuelve se descarta si no cita una clave real del JSON (`enforce_citations`).
- **`report/`**: arma la página final.
  - `report.py`: versión Markdown.
  - `html_report.py` + `page_kit.py` + `sections.py` + `redesign/` (plantilla, CSS, assets):
    versión HTML autocontenida (una sola página, sin backend). Concatena, en este orden, los 6
    archivos de `report/web/`: `logic.js` (lógica pura, sin DOM — incluye `QL.evaluate` y
    `QL.evaluateLive`), `risk.js`, `eval.js`, `app.js`, `risk_ui.js`, `eval_ui.js` (UI/DOM), más
    `app.css`, dentro de su único `<script>`/`<style>`. Por eso **`report/web/*.js` y `app.css`
    son la fuente real** de toda la lógica interactiva (Evaluador, Monte Carlo, red flags,
    diario); `site/lab-app.js` y `site/quant.css` son **archivos generados** por
    `scripts/build_site.py` — nunca se editan a mano.
- **Salida, dos formas:**
  - `python cli.py TICKER` → `output/report.md` + `output/report.html` (para cualquier empresa).
  - `scripts/build_page.py` → regenera `examples/reporte_ejemplo.html` sin red, desde
    `examples/spgi_report.json` (los datos ya citados de la empresa de ejemplo, SPGI).
  - `scripts/build_site.py` → toma esa misma plantilla y la **parte** en las páginas de `site/`
    (una página por sección: Evaluar, Monitor, Monte Carlo, Cartera...) — mismo HTML, mismos `id`,
    mismo script compartido; cada página solo muestra sus propias secciones.
  - `scripts/precompute_examples.py` → corre a mano, con red real, para generar
    `examples/companies.json` (las ~17 empresas precalculadas del Evaluador/Monte Carlo).

## 2. `worker/` — el único backend (Cloudflare Worker)

Dos rutas, ambas públicas, sin autenticación, sin login de usuario:

| Ruta | Para qué | Fuente externa | Estado |
| --- | --- | --- | --- |
| `GET /price?ticker=...` | Precio y cierres diarios en vivo para `site/monte-carlo.html` | Twelve Data (respaldo: Yahoo Finance) — **no oficial** | Desplegado |
| `GET /fundamentals?ticker=...` | Cifras oficiales para el Evaluador, cualquier empresa con datos en SEC EDGAR | API XBRL estructurada de la SEC (`data.sec.gov`) — oficial, sin cita textual | Auditado, **sin desplegar**, rama `feat/evaluador-cualquier-ticker-xbrl` |

**Controles contra abuso, ya implementados en las dos rutas** (no solo planeados — código en
`worker/src/index.js`/`price_source.js`/`edgar_source.js`, verificado línea por línea el
2026-12-30 tras una revisión externa que, al leer solo esta página sin el detalle de abajo, los
dio por ausentes):

| Control | Cómo |
| --- | --- |
| Validación de ticker | Expresión regular (`TICKER_PATTERN`) antes de construir cualquier URL — nunca se interpola algo sin validar |
| Caché en el borde (Cloudflare Cache API) | `/price`: 5 min si hay dato, 60 s si falló. `/fundamentals`: 6 h si hay dato, 60 s si falló. Lista de tickers de la SEC: 24 h |
| Límite de tasa | Nativo de Cloudflare (binding `ratelimits`, no solo lógica de la app): `PRICE_RATE_LIMITER` 30/min por IP, `FUNDAMENTALS_RATE_LIMITER` 10/min por IP (más conservador porque una sola consulta puede disparar ~12 llamadas reales a la SEC) |
| CORS | Lista fija de orígenes permitidos (`ALLOWED_ORIGINS`) — nunca `*` |
| Lista blanca de hosts salientes | Solo los hosts documentados por ruta (Twelve Data/Yahoo para `/price`; `www.sec.gov`/`data.sec.gov` para `/fundamentals`), revalidada en cada redirección (`redirect: "manual"`, nunca automática) |

Principio fijo de las dos rutas: **"nunca calcula nada"**. El Worker solo entrega números crudos;
todo el cálculo (Monte Carlo, crecimiento, márgenes, las reglas del Evaluador) corre en el
navegador, en `report/web/logic.js` / `app.js` (la misma fuente que arriba). Detalle completo de
cada ruta, sus controles y su modelo de amenazas: `worker/README.md`, `SPEC.md` secciones 14.3 y
14.8, `docs/SECURITY.md`.

## 3. ML Lab — módulo aparte (`frontend/` + `backend-python/`)

Laboratorio educativo de modelos (neurona, árboles, K-Means, Isolation Forest...), con **datos
siempre inventados y etiquetados "ejemplo, no verificado"** — no es parte del producto de reportes
verificados y no comparte datos reales con él.

- `frontend/`: HTML/CSS/JS estático, sin build, sin red. Se abre `frontend/index.html` directo en
  el navegador.
- `backend-python/`: los mismos modelos escritos en Python puro (sin NumPy salvo neurona y
  fórmulas), para comprobar que JS y Python dan el mismo resultado — es un banco de pruebas
  paralelo, no un servidor que el frontend llame en tiempo real.

**No está publicado todavía** (ni en `cf-pages` ni en `gh-pages`) — ver README.md, sección "ML Lab
module".

## Qué corre dónde

| Dónde | Qué |
| --- | --- |
| **Local / CI** (nunca en producción) | Todo `ingest/`, `extract/`, `calc/`, `verify/`, `llm/`, `cli.py`, los `scripts/*.py`, toda la suite de `pytest`. Nadie fuera del equipo ejecuta este código. |
| **Cloudflare Workers** | Solo `worker/` — el único servidor público del proyecto. Se despliega a mano con `wrangler deploy` dentro de `worker/`, nunca automáticamente desde un push a `main`. |
| **Cloudflare Pages** (rama `cf-pages`, **no** `main`) | `site/` — el sitio multipágina de Quant Lab. Copiar `site/` ahí y pushear es un paso manual aparte; fusionar a `main` nunca publica nada por sí solo (SPEC.md 14.7). |
| **GitHub Pages** (rama `gh-pages`, **no** `main`) | `examples/reporte_ejemplo.html`, copiado como `index.html` — la demo de una sola página en `hsoja.github.io/quant-lab`. |
| **Sin publicar** | `frontend/` + `backend-python/` (ML Lab). Se abre solo localmente. |
| **El navegador de quien visita el sitio** | Todo el cálculo de `report/web/logic.js`/`app.js`: Monte Carlo, Evaluador, red flags, el asistente de respuestas preparadas. En lo ya publicado, ninguna página hace una llamada de red salvo `monte-carlo.html`, y solo al Worker (CSP `connect-src` restringido, ver `docs/SECURITY.md`); `evaluar.html` se suma a esa lista solo cuando se fusione la rama de la Capa XBRL. |

## Dependencias y pruebas por subsistema

| Subsistema | Dependencias | Cómo probarlo |
| --- | --- | --- |
| Pipeline principal (`ingest/`…`report/`) | `requirements.txt` (runtime), `requirements-dev.txt` (bandit/pip-audit/semgrep), `requirements-ci.lock` (versiones fijas de CI) | `pytest tests/` desde la raíz (sin red real; `RUN_NETWORK_TESTS=1 pytest -m network` para probar contra EDGAR de verdad — ver nota abajo sobre por qué no usar `pytest` a secas) |
| `report/web/*.js` (lógica del navegador) | Ninguna (JS puro, sin framework) | `pytest tests/test_web_logic.py` — corre el JS en un subproceso de Node y compara resultados |
| `worker/` | `wrangler` (solo dependencia, dev) — el Worker en sí no tiene dependencias de runtime | `cd worker && npm test` (sin red; 4 suites: `price_source`, `safe_url`, `http`, `edgar_source`) |
| `frontend/` (ML Lab, JS) | Ninguna | No se corren solos: `pytest backend-python/tests` los invoca por `subprocess` (`node frontend/js/*.test.js` y comparaciones directas Python↔JS) para comprobar que ambas implementaciones dan el mismo resultado. Se saltan automáticamente (`skipif`) si no hay `node` instalado. |
| `backend-python/` (ML Lab, Python) | `backend-python/requirements.txt` (NumPy, solo para neurona/fórmulas) | `pytest backend-python/tests` (requiere `pip install -r backend-python/requirements.txt`; si falta NumPy, falla en la colección — no es un error del código) |

El pipeline principal y el de `backend-python/` **no comparten un solo `pytest` run por defecto**
(dependencias distintas) — correrlos juntos desde la raíz con `python -m pytest` sin más falla si
NumPy no está instalado; usar `pytest tests/` y `pytest backend-python/tests` por separado, o
instalar ambos `requirements.txt` primero.

## Dónde seguir leyendo

- **Qué se decidió y por qué, fase por fase:** `SPEC.md` (el documento más largo y más autoritativo
  del repo — este archivo es un mapa, no un reemplazo).
- **Modelo de amenazas de cada componente:** `docs/SECURITY.md`.
- **Resultados de auditorías fechadas:** `docs/auditoria-*.md`, resumen público en
  `SECURITY_REPORT.md`.
- **Decisiones de producto/diseño fuera de seguridad:** `docs/decisiones.md`.
- **El Worker en detalle:** `worker/README.md`.
