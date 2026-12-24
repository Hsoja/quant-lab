# Reporte de seguridad — Quant Lab

Última auditoría: **2026-11-18**, antes de la primera publicación del repo (privado). Corresponde
a la skill `auditoria-seguridad`. Las amenazas STRIDE por fase viven en
[`docs/SECURITY.md`](docs/SECURITY.md); este documento es el resultado de correr los escáneres y
revisar el diff.

## Veredicto

🟢 **Aprobado.** Sin hallazgos altos ni medios abiertos. Un hallazgo medio se encontró y se
corrigió en la misma sesión (ver tabla).

## 1. Resultados por herramienta

| Herramienta | Resultado | Detalle |
| --- | --- | --- |
| `pytest` | ✅ Correcto | 50 pruebas pasan, 1 se salta (red real, opt-in con `RUN_NETWORK_TESTS=1`). |
| `bandit` (`--severity-level medium`) | ✅ Correcto | 1 hallazgo medio encontrado y corregido (ver QL-1). 125 hallazgos bajos (`B101`, uso de `assert`) son todos en `tests/`: no aplica, es el patrón normal de pytest. |
| `pip-audit` | ✅ Correcto | 0 vulnerabilidades conocidas tras actualizar `requirements.txt` (ver QL-2, QL-3, QL-4). |
| `semgrep` (`p/python`) | ✅ Correcto | 151 reglas, 0 hallazgos en los 15 archivos de código. |
| `gitleaks` (todo el historial) | ✅ Correcto | 4 commits escaneados, 0 secretos encontrados. |
| Revisión manual del diff | ✅ Correcto | Ver sección 3. |
| Escaneo de datos personales | ✅ Correcto | Búsqueda de nombre, apellidos, usuario de GitHub, banco, ciudad y correos en todo el repo (código, docs, ejemplos): sin resultados. |
| DAST / cabeceras de despliegue | ⚪ No aplica | No hay servidor desplegado: el reporte web es un archivo HTML estático, sin backend. |

## 2. Hallazgos

| ID | Severidad | Archivo | Corrección | Estado |
| --- | --- | --- | --- | --- |
| QL-1 | Media (CWE-22, bandit B310) | `ingest/edgar.py` | `_get()` descargaba cualquier esquema de URL (`urllib.request.urlopen` sigue `file://`, `ftp://`, etc. si se le da la oportunidad). Se agregó una validación explícita: solo `https://`, antes de abrir la conexión. Prueba nueva: `test_get_rejects_non_https_scheme`. | Corregido |
| QL-2 | Media (CVE-2025-71176) | `requirements.txt` (`pytest` 8.3.5) | DoS/escalada local por el patrón de nombre de `/tmp/pytest-of-{user}` en UNIX. Solo afecta el entorno de desarrollo (pytest nunca corre en producción). Corregido subiendo el mínimo a `pytest>=9.0.3`. Requirió recrear el entorno virtual con Python 3.13 (pytest 9 no soporta 3.8). | Corregido |
| QL-3 | Media (CVE-2026-28684) | `requirements.txt` (`python-dotenv` 1.0.1) | `set_key()`/`unset_key()` pueden seguir symlinks al reescribir `.env`. El proyecto solo usa `load_dotenv()` (lectura), nunca esas funciones, así que no era explotable aquí — se corrigió de todos modos subiendo el mínimo a `python-dotenv>=1.2.2`. | Corregido |
| QL-4 | Media (CVE-2026-63374, CVE-2026-64847) | `requirements.txt` (`anyio` 4.5.2, dependencia transitiva de `anthropic`) | Validación de certificado en dominios IDN y bloqueo de un pool de procesos por `stderr` sin drenar. El proyecto no usa dominios internacionalizados ni pools de procesos propios; se fijó `anyio>=4.14.2` como mínimo directo para no depender de cuándo `anthropic` suba su propio piso. | Corregido |
| QL-5 | Informativa | Entorno de desarrollo | El `.venv` original usaba Python 3.8.10 (fin de soporte), que bloqueaba las versiones parchadas de QL-2/3/4 (no existen builds para 3.8). Se recreó `.venv` con Python 3.13 (disponible vía Homebrew, sin tocar el `pyenv` global del sistema, que sigue en 3.8.10 para otros proyectos). | Aceptado (acción: usar Python ≥3.9 para este proyecto en adelante) |

## 3. Revisión manual del diff (ver también `docs/SECURITY.md`)

- **Rutas de red:** solo `www.sec.gov` y `data.sec.gov`, ambas documentadas en `SPEC.md` sección 3. Ningún otro dominio.
- **Credenciales/tokens fijos:** ninguno (`EDGAR_CONTACT` y `ANTHROPIC_API_KEY` solo por variable de entorno, `.env.example` sin valores reales).
- **`eval`/`exec`/`pickle`/`shell=True`/`yaml.load`:** ninguno en el código (la única coincidencia es un literal de texto dentro de una prueba que confirma que esos patrones *no* aparecen en el HTML generado).
- **Dependencias nuevas:** `pytest`, `python-dotenv`, `anthropic`, `anyio` — nombres exactos (sin typosquatting), paquetes de PyPI ampliamente usados y mantenidos, licencias permisivas (MIT, BSD-3-Clause, Apache-2.0).
- **CI:** no existe todavía (no se ha publicado el repo). Queda pendiente para cuando se configure.
- **Logs:** `cli.py` solo imprime rutas de archivos locales; sin datos personales ni secretos.
- **Binarios o archivos generados sin origen:** ninguno. `examples/reporte_ejemplo.{md,html}` se generan por código (`report/report.py`, `report/html_report.py`) a partir de datos públicos de una empresa de ejemplo.
- **`.gitignore`:** agrega `salida/`, `data/raw/`, `.venv/`, `.env` — todo revisado, sin exclusiones sospechosas.

## 4. Riesgos residuales y lo que no se verificó

- El resumen con LLM (`llm/summarizer.py`, fase 5) no se probó contra la API real de Anthropic en esta sesión (sin `ANTHROPIC_API_KEY` disponible en el entorno). Se validó con un cliente simulado que respeta el mismo contrato (`client.messages.create`, bloques `TextBlock`). **No verificado** contra la API real.
- No hay CI configurado todavía: los escáneres se corrieron manualmente en esta sesión, no en cada cambio futuro.
- El acceso real a SEC EDGAR (ingest/) sí se validó en vivo varias veces en sesiones anteriores (ver `SPEC.md` sección 3 e historial).

## 5. Historial

- 2026-11-18 — v1. Primera auditoría, antes de publicar el repo. Veredicto 🟢 Aprobado.
- 2026-11-18 — v1.1. Auditoría del diseño v3 de la página (fondo animado, tipografías embebidas,
  widgets de TradingView, asistente flotante). Veredicto 🟢 Aprobado, con lo siguiente.
  - **Pruebas:** `pytest` en verde (91 pasan, 1 omitida de red), con pruebas nuevas para fuentes
    `data:`, CSP, widgets, asistente y base de respuestas.
  - **bandit:** 0 hallazgos altos; 1 medio (`B310`, `ingest/price.py:71`) que **ya existía** y no
    se tocó en este cambio. **Pendiente** revisar que esa URL se valide como `https://`, igual que
    se hizo en QL-1 para `ingest/edgar.py`.
  - **Secretos:** búsqueda manual sin valores: ninguna llave real; solo una clave falsa en
    `tests/test_llm_summarizer.py`. No hay `.env`, llaves, bases de datos ni binarios sin origen.
    Los únicos binarios nuevos son 4 fuentes `.woff2` (OFL, origen en
    `report/assets/fonts/LICENSES.md`). **No se corrió gitleaks** (no está instalado en este entorno).
  - **Revisión del script de la página:** sin `innerHTML`, `eval`, `new Function`,
    `document.write`, `fetch`, XHR, WebSocket ni almacenamiento. Las únicas URLs son el espacio de
    nombres SVG y `https://www.tradingview-widget.com`. El asistente no usa red y pinta con
    `textContent`.
  - **CSP:** `frame-src` pasa a `https://www.tradingview-widget.com`, nuevo `font-src data:`, y se
    quitó `frame-ancestors` (ignorado en `<meta>`). `script-src` sigue por hash SHA-256.
  - **No verificado:** el comportamiento de los widgets dentro del iframe `sandbox` de la página
    publicada (cada widget se abrió por separado en un navegador y cargó; la página completa se
    probó en Chrome sin acceso a TradingView).

## 2026-12-02 · Rediseño híbrido (solo presentación)

| Herramienta | Resultado |
| --- | --- |
| pytest | 96 pasan, 1 omitida (red) |
| bandit (report/, severidad media o más) | sin hallazgos |
| pip-audit (requirements.txt) | sin vulnerabilidades conocidas |
| gitleaks (historial y árbol) | sin secretos |
| semgrep p/python | no verificado (registro no accesible desde la sesión) |
| Chromium 320/390/1280 px | sin desborde horizontal ni errores de consola; widgets de TradingView bloqueados en la prueba (no verificados) |

La CSP mantiene la misma política; solo cambia el hash del script. Sin `innerHTML`, `eval` ni llamadas de red nuevas.
Pendiente (privacidad): hay commits ya publicados con un correo personal como autor.

## 2026-12-03 · Seguimiento: semgrep completo, B310 de `ingest/price.py` y correo de commits

| Herramienta | Resultado |
| --- | --- |
| `pytest` | 96 pasan, 1 omitida (red) |
| `bandit` (repo completo, sin excluir `ingest/`) | 0 hallazgos (antes: 1 medio pre-existente, `B310` en `ingest/price.py:71`, ver abajo) |
| `pip-audit` (`requirements.txt`) | sin vulnerabilidades conocidas |
| `semgrep` (`--config auto`, 307 reglas) | 0 hallazgos (sí se pudo ejecutar en esta sesión; antes de la corrección de abajo marcaba 2 hallazgos "blocking" en `ingest/edgar.py:103` e `ingest/price.py:71`, regla `python.lang.security.audit.dynamic-urllib-use-detected`) |
| `gitleaks` | sin secretos |

- **B310 de `ingest/price.py:71` resuelto:** ya tenía la validación `if not url.startswith("https://"): raise ...` (igual que `ingest/edgar.py`, QL-1), pero le faltaba el comentario `# nosec B310` que silencia a bandit. Se agregó ese comentario, igual que ya tenía `edgar.py`. Era un hallazgo real de bandit pero no una vulnerabilidad explotable: el esquema ya se valida en tiempo de ejecución antes de abrir la conexión.
- **semgrep:** en la sesión del 2026-12-02 el registro de reglas no fue accesible (ver tabla de arriba, fila de esa fecha). En esta sesión sí se pudo descargar y correr (`--config auto`, 307 reglas sobre 64 archivos). Encontró 2 hallazgos "blocking" de la misma clase que B310 (uso de `urllib.request.urlopen` con una URL dinámica) en `ingest/edgar.py:103` e `ingest/price.py:71` — bandit no los repite porque su `# nosec` no es la misma sintaxis que semgrep. Ambas líneas ya validan el esquema `https://` antes de abrir la conexión, así que se agregó `# nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected` junto al `# nosec B310` existente, en vez de ignorar el hallazgo sin documentarlo.
- **Correo personal en commits (privacidad):** no se reescribió el historial (los commits publicados con un correo personal como autor quedan igual; reescribir historia público-publicado requeriría forzar el push y romper cualquier clon o PR existente). Se corrigió hacia adelante: `git config --global user.email` y el `user.email` local del clon de trabajo quedaron en `168010747+Hsoja@users.noreply.github.com` (la misma dirección noreply que ya usan los commits recientes de `Hsoja`), para que los próximos commits no vuelvan a exponer el correo personal.

## Auditoría 2026-12-03 — herramientas interactivas (rama feat/capas-evaluador-modulos-cartera)

Veredicto: 🟡 **Aprobado con riesgos** (pendientes de aceptación por la dueña).

| Herramienta | Resultado |
| --- | --- |
| pytest | Correcto: 116 pasan, 1 omitida (red) |
| bandit (medio o más, sin tests) | Correcto, sin hallazgos |
| pip-audit (requirements.txt) | Correcto, sin vulnerabilidades conocidas |
| gitleaks detect (historial disponible, clon superficial/ramas descargadas) | no leaks found |
| semgrep | **No verificado**: el registro de reglas no es accesible desde esta sesión |
| Navegador (Chromium 1280 px y 375 px) | Correcto: sin errores de consola, sin desbordes, cargas XSS se ven como texto |
| Diff: red, dependencias, rutas, bypass | Sin llamadas de red nuevas, sin dependencias nuevas, sin `innerHTML`/`eval`/`fetch` |

Riesgos residuales: `localStorage` compartido por todo el origen `hsoja.github.io` (solo datos de ejemplo y una nota,
validados al leer); banderas rojas inventadas junto a nombres de empresas reales (mitigado con etiquetas);
cifras citadas de SPGI y AAPL reutilizadas de ejecuciones anteriores del pipeline, no re-verificadas contra EDGAR hoy;
TradingView y Pages sin `frame-ancestors` (ya aceptados antes). Celular físico y DAST: no verificados.

## 2026-12-08 · Hero animado, buscador con sugerencias y contadores

Veredicto: 🟡 aprobado con riesgos (ninguno nuevo; quedan los ya documentados).

| Verificación | Resultado |
| --- | --- |
| `pytest` | 120 pasan, 1 omitida (red real) |
| `pip-audit`, `bandit` (medio o más) | Sin hallazgos |
| `semgrep` (`p/python`, `p/javascript`) | 0 hallazgos |
| `gitleaks` (directorio e historial descargado) | Sin secretos |
| Diff | Sin `innerHTML`, `eval`, red, URLs ni almacenamiento nuevos; sin dependencias |
| Chromium 1280 y 375 px | SPGI, AAPL, BTC, ticker desconocido y teclado, sin errores |
| No verificado | Celular físico, lector de pantalla, Safari, DAST |

## 2026-12-08 (noche) · Revisión de la página: PR #10 y copia en vivo (`gh-pages` 84d7031)

Veredicto: 🟡 aprobado con riesgos. Sin hallazgos altos.

| Verificación | Resultado |
| --- | --- |
| Inyección en 27 campos y datos guardados alterados (ambas versiones) | Nada se ejecutó |
| CSP | Bloquea scripts añadidos, `fetch` e imágenes externas |
| Tráfico | Solo dominios de TradingView; sin envíos con cuerpo ni cookies propias en la prueba |
| `gitleaks` (44 commits), `semgrep`, `bandit`, `pip-audit` de producción | Sin hallazgos |
| `pip-audit` de desarrollo | Avisos en `mcp` y `wcmatch` (herramientas de escaneo, no van en la página) |

| ID | Severidad | Hallazgo | Estado |
| --- | --- | --- | --- |
| QL-P1 | Baja | La página se puede enmarcar (GitHub Pages no envía `frame-ancestors`) | Abierto |
| QL-P2 | Baja (privacidad) | Sin política de privacidad; TradingView recibe la visita | Abierto |
| QL-P3 | Baja (privacidad) | Commits antiguos con un correo que no es `noreply` | Abierto |

No verificado: cabeceras y TLS del sitio publicado, DAST (OWASP ZAP), alertas de GitHub, celular físico.

## 2026-12-08 · Refuerzo y publicación en `gh-pages` (pedido de la dueña)

Veredicto: 🟡 aprobado con riesgos. Versión anterior publicada: `84d7031`.

| Cambio | Resultado |
| --- | --- |
| QL-P1 marcos | Corregido con script: dentro de otra página no se muestra la app |
| QL-P2 privacidad | Aviso (borrador) y TradingView solo con clic: 0 peticiones externas al entrar |
| CSP | Sin `'self'`, `img-src 'none'`, `require-trusted-types-for 'script'` |
| Pruebas | 121 pasan, 1 omitida; Chromium 1280 y 375 px; inyección sin ejecución |
| Escáneres | `pip-audit`, `bandit`, `semgrep`, `gitleaks` sin hallazgos |

Abierto: QL-P3 (correo en commits antiguos). No verificado: OWASP ZAP, cabeceras y TLS, celular físico, Safari.

## 2026-12-09 — Verificador V2 (rama feat/verificador-v2, primer paso)

Cambio: compuerta en `verify/verifier.py` (fuente, sección, frase, link oficial y número) antes de dibujar cualquier cifra del reporte.

| Herramienta | Resultado |
| --- | --- |
| pytest | 135 pasan, 1 omitida (red real) |
| bandit (severidad media o más) | sin hallazgos |
| semgrep (p/python, p/javascript) | 0 hallazgos |
| pip-audit (requirements.txt) | sin vulnerabilidades conocidas |
| gitleaks (historial y directorio) | sin secretos |
| Chromium 375 px | sin desborde, sin errores, 0 peticiones al cargar |

Revisión del diff: único enlace externo nuevo, `https://www.sec.gov/Archives/...` (armado con un id validado por regex). Sin dependencias nuevas, rutas, llamadas de red ni `innerHTML`/`eval`.

Riesgos y no verificado: la sección es una etiqueta de `extract/` y no se comprueba contra el documento; la página de ejemplo no reabre el 10-K; celular físico, Safari, lector de pantalla y OWASP ZAP sin probar; lista de 27 puntos pendiente antes de publicar. Veredicto: 🟡.

## 2026-12-09 — Evaluador, sección contra el documento y CAGR (MODO A)

Cambios: el evaluador responde INCOMPLETO si falta un dato o es de ejemplo; una cifra solo sale
VERIFICADO si el título de sección se encuentra en el documento original; `cli.py --update-example`
recupera las citas por año y el CAGR. Veredicto: 🟡 aprobado con riesgos para PR en borrador.

| Herramienta | Resultado |
| --- | --- |
| pytest | 144 pasan, 1 omitida (red real) |
| bandit (severidad media o más) | sin hallazgos |
| semgrep (p/python, p/javascript) | 0 hallazgos |
| pip-audit (requirements.txt) | sin vulnerabilidades conocidas |
| pip-audit (requirements-dev.txt) | 6 avisos en `mcp` 1.29.0 y `wcmatch` 8.5.2, fijados por `semgrep` 1.189.0 |
| gitleaks (historial y directorio) | sin secretos |
| Chromium 375 px | sin desborde, sin errores, 0 peticiones al cargar |

Revisión del diff (hecha por quien escribió el código, no independiente): sin llamadas de red,
rutas, dependencias ni `innerHTML`/`eval` nuevos.

Abierto: avisos del escáner (QL-D1, solo desarrollo, sin versión corregida compatible); correo en
commits antiguos (QL-P3). No verificado: la detección de secciones sobre un 10-K real (la SEC está
bloqueada en este entorno); hasta correr `--update-example`, la página de ejemplo muestra todas las
cifras como NO VERIFICADO. Tampoco OWASP ZAP, cabeceras en vivo, celular físico, Safari.

Adenda (mismo día): `--archivo` lee un 10-K ya descargado, sin API, correo ni red. Entrada nueva
validada: tamaño máximo, etiquetas iXBRL, empresa y tipo del documento, link solo de `www.sec.gov`
(no se abre). 151 pruebas pasan, 1 omitida. El número de presentación del link no se puede comprobar
dentro del archivo. Sin probar con un 10-K real.

Adenda 2 (mismo día): probado con el 10-K real de SPGI (`--archivo`). 17 sellos VERIFICADO o
CALCULADO y 2 NO VERIFICADO (variación de capital de trabajo y FCF, que el documento no permite
calcular). Un archivo traducido por el navegador ahora se rechaza. Notas largas: la sección solo se
acepta si la nota siguiente aparece después de la cifra. 155 pruebas pasan, 1 omitida. Esto cierra el
pendiente "detección de secciones sin probar sobre un 10-K real" de arriba, para este documento.

### Lista de 27 puntos

[x] 01 - Autenticación → N/A (MODO A)
[x] 02 - Llaves fuera del navegador → sin llaves en JS ni HTML | Probado: SÍ | Evidencia: gitleaks dir e historial
[x] 03 - Control de dueño → N/A (MODO A)
[x] 04 - HTTPS → nada sale por http:// | Probado: SÍ | Evidencia: grep y test_get_rejects_non_https_scheme
[x] 05 - Contraseñas → N/A (MODO A)
[x] 06 - Validación → entradas inválidas no se calculan | Probado: SÍ | Evidencia: test_invalid_input_is_not_calculated
[x] 07 - XSS → se muestra como texto | Probado: SÍ | Evidencia: test_html_report_escapes_xss_*
[x] 08 - Registro y alertas → N/A (MODO A)
[x] 09 - Rutas de admin → N/A (MODO A)
[x] 10 - Consultas parametrizadas → N/A (MODO A)
[x] 11 - Variables de entorno → solo en .env ignorado por Git | Probado: SÍ | Evidencia: .gitignore, .env.example, gitleaks
[x] 12 - Límite de peticiones → N/A (MODO A)
[x] 13 - CORS → N/A (MODO A)
[ ] 14 - Cabeceras → CSP por meta y guardia anti-marco | Probado: NO | Evidencia: GitHub Pages no permite X-Frame-Options; HSTS y nosniff en vivo no verificados (M)
[x] 15 - Cookies → N/A (MODO A)
[x] 16 - CSRF → N/A (MODO A)
[x] 17 - Recuperación → N/A (MODO A)
[x] 18 - Archivos subidos → N/A (MODO A)
[x] 19 - Precios → N/A (MODO A)
[x] 20 - Debug → N/A (MODO A)
[ ] 21 - Dependencias → sin vulnerabilidades en las del proyecto | Probado: NO | Evidencia: avisos en dependencias de semgrep (M)
[x] 22 - Paquetes sin uso → ninguno | Probado: SÍ | Evidencia: imports (anthropic solo en llm/summarizer.py)
[x] 23 - Archivos expuestos → no se publican | Probado: SÍ | Evidencia: git ls-tree origin/gh-pages (.gitignore, README.md, index.html); 404 en vivo no sondeado
[x] 24 - Historial de Git → sin secretos | Probado: SÍ | Evidencia: gitleaks git --log-opts=--all
[x] 25 - Llave comprometida → N/A (no hay llaves en el proyecto ni hallazgos)
[x] 26 - Revisión a fondo → áreas y diff revisados | Probado: SÍ | Evidencia: git diff
[x] 27 - Pruebas e informe → este informe | Probado: SÍ | Evidencia: pytest

Probado SÍ: 10 · NO: 2 · NO VERIFICADO: 0 · N/A: 15 (suma 27). Los dos NO son de severidad media.

## 2026-12-09 — Auditoría previa a publicar `283bc62` · Veredicto 🟡 (publicación en espera)

Sin hallazgos altos ni críticos: 155 pruebas pasan (1 omitida); bandit, semgrep, pip-audit del
proyecto y gitleaks (historial) sin hallazgos; inyección en 28 campos sin ejecución a 375 y 1280 px;
0 peticiones al cargar; guardia anti-marco funciona; sin correos, rutas ni llaves en la página; en
vivo `/.env`, `/.git/config`, `.env.backup` y `db.sql` dan 404 y HSTS está presente.

Pendiente de aceptación de la dueña (no se cumplen): `X-Frame-Options` y `nosniff` (GitHub Pages no
permite cabeceras); avisos en `mcp`/`wcmatch` (solo desarrollo); OWASP ZAP, Safari y celular físico
sin probar. Ya existente: 2 commits públicos antiguos con correo que no es noreply (QL-P3).

## 2026-12-09 — Limpieza del historial y publicación (pedido de la dueña) · 🟡

Se reescribió el historial de las 13 ramas para quitar un correo personal de 2 commits y de versiones
antiguas de este informe. El contenido de cada rama es idéntico al anterior. Sin contraseñas ni
llaves en el historial (solo un valor falso de prueba). Publicado en `gh-pages` (`30760ef`); la
página en vivo coincide byte por byte y pasó la prueba de inyección. QL-P3 queda corregido en las
ramas; **abierto**: GitHub conserva los commits viejos por SHA y en las referencias de PR #1–#3 y
anteriores hasta que GitHub Support los purgue. La dueña aceptó publicar con los puntos pendientes.

## ML Lab (módulo)

Auditoría del **2026-12-10** en la rama `feat/ml-lab-module`, al importar `Hsoja/ml-lab@5c509d7`.
Frontend estático y modelos NumPy locales; sin servidor. Solo usa números ilustrativos inventados.

| Herramienta | Resultado | Detalle |
| --- | --- | --- |
| `pytest tests` | ✅ Correcto | 155 pasan, 1 se salta (red real). Medido tras fusionar con la cadena de herramientas; al importar el módulo eran 91, igual que `main` entonces. |
| `pytest backend-python/tests` | ✅ Correcto | 88 pasan. |
| Node (`neuron.test.js`, `formulas.test.js`) | ✅ Correcto | Ambos pasan. |
| `bandit` (`backend-python`, sin pruebas) | ✅ Correcto | 143 líneas, 0 hallazgos. |
| `bandit` (todo el repo, sin pruebas) | ✅ Correcto | 3864 líneas, 0 hallazgos tras fusionar con la cadena. `B310` quedó resuelto ahí con `# nosec B310` y su motivo (entrada del 2026-12-03); en total hay 4 avisos silenciados con `# nosec`. |
| `pip-audit` (ambos `requirements.txt`) | ✅ Correcto | Sin vulnerabilidades conocidas. |
| `gitleaks` (todo el historial, `--log-opts=--all`) | ✅ Correcto | Sin fugas. |
| Datos personales y rutas locales | 🟡 Con una nota | Sin coincidencias en los archivos del módulo. Tras fusionar con la cadena hay dos menciones anteriores al módulo, fuera de él, comunicadas a quien mantiene el repo. |
| `semgrep` | ⚪ No verificado | No se instaló ni se corrió en este cambio. |

**No verificado:** revisión en navegador y celular de las páginas desde su nueva ubicación,
Firefox, Safari y GitHub Pages (el módulo no está desplegado). La CSP va por `<meta>`, así que no hay
`frame-ancestors`, HSTS ni `nosniff`.

**Riesgo residual:** `pytest` sin argumentos recoge también `backend-python/tests`; sin
`backend-python/requirements.txt` instalado fallaría al importar `numpy` (deducido, no probado).

## ML Lab: Fase 3, Árboles (2026-12-10)

Rama `feat/ml-fase-3-arboles`, MODO A. Datos inventados, marcados "ejemplo, no verificado".

| Herramienta | Resultado | Detalle |
| --- | --- | --- |
| `pytest tests` | ✅ Correcto | 155 pasan, 1 se salta (red real). |
| `pytest backend-python/tests` | ✅ Correcto | 180 pasan, incluidas la paridad Python/JavaScript y la del documento con el código. |
| Node (`neuron`, `formulas`, `trees`) | ✅ Correcto | Los tres pasan. |
| `bandit` (Quant Lab y `backend-python`, sin pruebas) | ✅ Correcto | 0 hallazgos medios o altos. |
| `pip-audit` (ambos `requirements.txt`) | ✅ Correcto | Sin vulnerabilidades conocidas. |
| `gitleaks` (todo el historial) | ✅ Correcto | Sin fugas. |
| Rutas, correos y nombre en las líneas nuevas | ✅ Correcto | Sin coincidencias. |
| Chrome headless, apertura local, `trees.html` | ✅ Correcto | El script corre bajo la CSP, sin mensajes en consola; revisado a 1100 px y 375 px. |
| `semgrep`, OWASP ZAP | ⚪ No verificado | No instalados. |

**No verificado:** mover los deslizadores a mano en un navegador, recorrido con teclado, celular real,
Firefox, Safari, GitHub Pages y cabeceras HTTP. La lista de 27 puntos no se repasó en esta fase.

**Riesgos residuales:** la página puede incrustarse en otro sitio si se publica; `'self'` permitiría
otro script del mismo origen (mitigado con la lista fija de scripts).

## ML Lab: Fase 4, Playground (2026-12-10)

Rama `feat/ml-fase-4-playground`, MODO A. Sin API ni servicios externos en el módulo; sin cambios en `llm/`, `requirements` ni CI.

| Herramienta | Resultado | Detalle |
| --- | --- | --- |
| `pytest tests` | ✅ Correcto | 155 pasan, 1 se salta (red real). |
| `pytest backend-python/tests` | ✅ Correcto | 314 pasan: topes, paridad Python/JavaScript y documento contra código. |
| Node (`neuron`, `formulas`, `trees`, `playground`) | ✅ Correcto | Los cuatro pasan. |
| `bandit` | ✅ Correcto | 0 hallazgos medios o altos. |
| `pip-audit` (ambos `requirements.txt`) | ✅ Correcto | Sin vulnerabilidades conocidas. |
| `gitleaks` (todo el historial) | ✅ Correcto | Sin fugas. |
| Chrome headless, apertura local | ✅ Correcto | Archivos válidos (también con BOM, CRLF y `__proto__`) y hostiles (script e `img` en celda o encabezado, `=` `+` `@`, binario, 8 MB, 501 filas): rechazados sin ejecutar nada; sin mensajes en consola ni peticiones fuera de `file://`; controles probados con teclado; 1100 px y 375 px sin desborde. |
| Cifras alteradas a propósito | ✅ Correcto | Documento, datos, constantes y los 28 topes hacen fallar las pruebas. |
| `semgrep`, OWASP ZAP | ⚪ No verificado | No instalados. |

**Hallazgo corregido:** subir el tope de bytes en JavaScript no hacía fallar ninguna prueba; ahora los topes se prueban con números literales.

**No verificado:** celular real, Firefox, Safari, GitHub Pages, cabeceras HTTP, lector de pantalla,
selección manual de un archivo con el ratón y la lista de 27 puntos.

**Riesgos residuales:** la página puede incrustarse en otro sitio si se publica; con pocas filas la puntuación
de rareza es inestable; en un CSV de 2 columnas una coma decimal (`1,5`) no se puede distinguir de dos valores.

## ML Lab: Fase 5, revisión de toda la app (2026-12-10, MODO A)

Rama `feat/ml-fase-5-pulido`. No se publicó nada ni se tocó `gh-pages`. Se aplican los puntos de MODO A.

| # | Control (severidad) | Probado | Evidencia o motivo |
| --- | --- | --- | --- |
| 01 | Autenticación en servidor (C) | N/A | No hay servidor ni cuentas |
| 02 | Llaves fuera del navegador (C) | SÍ | `gitleaks` en todo el historial, incluida `gh-pages`; sin claves en `frontend/`; `llm/` las lee del entorno |
| 03 | Control de dueño (C) | N/A | No hay datos por usuario |
| 04 | HTTPS (A) | SÍ | `test_get_rejects_non_https_scheme`, `test_fetch_price_chart_rejects_non_https_scheme`, `test_no_forbidden_apis` |
| 05 | Contraseñas (C) | N/A | No hay contraseñas |
| 06 | Validación (A) | SÍ | `test_inputs`, `test_dataset`, `test_kmeans`, `test_isolation`, `test_web_logic`, `test_local` |
| 07 | XSS (A) | SÍ | Pruebas de escape en `test_html_report`; CSV hostiles en Chrome headless |
| 08 | Registro y alertas (M) | N/A | No hay inicio de sesión |
| 09 | Rutas de administración (C) | N/A | No hay rutas |
| 10 | Consultas parametrizadas (C) | N/A | No hay base de datos |
| 11 | Variables de entorno (C) | SÍ | Solo `.env.example` versionado; ningún prefijo `PUBLIC_` |
| 12 | Límite de peticiones (M) | N/A | No hay servidor |
| 13 | CORS (A) | N/A | No hay servidor |
| 14 | Cabeceras (M) | **NO VERIFICADO** | CSP exacta probada en cada página (`test_pages`); HSTS, `nosniff` y `X-Frame-Options` dependen del alojamiento |
| 15 | Cookies (A) | N/A | No hay cookies |
| 16 | CSRF (A) | N/A | No hay formularios que envíen |
| 17 | Recuperación de contraseña (A) | N/A | No hay cuentas |
| 18 | Archivos subidos (A) | N/A | Nada se sube; el CSV local se valida en el punto 06 |
| 19 | Precios en el servidor (C) | N/A | No hay pagos |
| 20 | Debug apagado (A) | N/A | No hay servidor |
| 21 | Dependencias vulnerables (M) | SÍ | `pip-audit` en ambos `requirements.txt` |
| 22 | Paquetes sin uso (M) | SÍ | `anyio` no se importa directamente: es un piso de versión de una dependencia de `anthropic`, justificado en QL-4 y comentado en `requirements.txt` |
| 23 | Archivos expuestos (A) | **NO VERIFICADO** | `gh-pages` solo tiene 3 archivos, sin `.env`; no se pidió ninguna URL pública |
| 24 | Historial de Git (C) | SÍ | `gitleaks git . --log-opts=--all`, sin hallazgos |
| 25 | Llave comprometida (C) | **NO VERIFICADO** | No se conoce ningún incidente en este repo; no hay revocación que demostrar |
| 26 | Revisión a fondo (A) | **SÍ, con alcance declarado (aceptado por Hsoja el 2026-12-20)** | Núcleo de Quant Lab leído línea por línea (`ingest/`, `extract/`, `verify/`, `calc/`, `llm/`, `cli.py`) y barrido de todas las interpolaciones de `report/html_report.py`; hallazgos F2-1..F2-4 y F3-1..F3-3. No leído línea por línea: el script y el CSS incrustados en `html_report.py`, cubiertos por CodeQL, `semgrep` y las pruebas que prohíben `innerHTML`, `eval` y `fetch` |
| 27 | Pruebas e informe (A) | SÍ | Esta sección |

**Conteo:** Probado SÍ: 9 · NO: 0 · NO VERIFICADO: 4 · N/A: 14 (total 27).

Según la lista, los puntos 23, 25 y 26 (severidad C o A) **bloquean publicar** hasta cerrarlos o aceptarlos.

### Pulido y accesibilidad

- **Corregido:** `fit_line` y `mse` devolvían `nan`/`inf` con números enormes; etiquetas del gráfico del playground de unos 9 px a 375 px; tablas con desplazamiento sin acceso por teclado; solo 2 páginas comparaban la CSP completa; el README decía que todos los modelos usaban NumPy.
- **Chrome y Edge headless, las 5 páginas a 375 px:** sin desborde, texto de gráficos de al menos 11 px, todos los controles alcanzables con tabulador, con foco visible y nombre, sin animaciones con movimiento reducido, sin mensajes en consola ni peticiones externas.
- **Contraste** calculado desde el CSS (`test_pages`): texto ≥ 4.5 y foco ≥ 3.
- **No verificado:** celular real, Safari, Firefox, lector de pantalla, GitHub Pages, enlaces externos, `semgrep` y OWASP ZAP.
- **Riesgo aceptado:** las páginas se pueden incrustar en un `iframe` (ver `docs/SECURITY.md`).

## Auditoría del 2026-12-16 (Fase 1)

Veredicto: 🟡 aprobado con riesgos. Sin hallazgos altos ni secretos en lo revisado.

| Herramienta | Resultado sobre `main` |
|---|---|
| `gitleaks` (historial, 84 commits) | ✅ 0 |
| `semgrep` | ✅ 0; 2 avisos B310 al ignorar supresiones |
| `pip-audit` (producción) | ✅ Sin vulnerabilidades conocidas |
| `pip-audit` (`requirements-dev.txt`) | ⚠️ 6 avisos en `mcp` y `wcmatch` |
| `pytest` | ✅ 155 (1 omitida) y 406 |

| ID | Severidad | Hallazgo | Corrección | Estado |
|---|---|---|---|---|
| F1-1 | Media | El ruleset de `main` no exige el CI | Exigir `test` y `secrets` | Resuelto: `test` y `secrets` son checks obligatorios |
| F1-2 | Baja | Redirecciones sin revalidar en precio y EDGAR | `ingest/safe_url.py` y lista blanca | Resuelto en el PR #22 |
| F1-3 | Baja | Dependencias de CI sin versión fija; imagen sin digest | Lock con hashes y `@sha256` | Resuelto en el PR #23 |
| F1-4 | Baja | `mcp` y `wcmatch` (solo desarrollo, vía `semgrep`) | Depende de una versión nueva de `semgrep` | Abierto |

**Actualización (2026-12-18):** F1-1, F1-2 y F1-3 resueltos (checks obligatorios, PR #22 y PR #23). En Windows con Python 3.13: `pytest` 171 (1 omitida) y 406, pruebas de Node, `bandit`, `pip-audit` y `gitleaks` sin hallazgos. F1-4 sigue abierto.

**No verificado:** Secret scanning y Push protection, OWASP ZAP, Safari, celular real, API real de Anthropic, descarga real desde EDGAR con la lista blanca.

## Preparación para colaboradores (2026-12-17)

**No cambia nada hoy.** Con una sola persona no hay efecto; está listo para el día en que entre la primera. La regla activa sigue siendo `proteger-main` (PR obligatorio sin aprobaciones, checks `test` y `secrets`, sin force push ni borrado, sin excepciones).

| Archivo | Para qué sirve |
| --- | --- |
| `docs/rulesets/main-con-colaboradores.json` | Regla endurecida de `main`: 1 aprobación, aprobaciones obsoletas descartadas al subir commits, revisión del dueño del código, el último que sube no aprueba su propio PR, conversaciones resueltas, solo merge commit, commits firmados, checks al día con `main`. |
| `docs/rulesets/etiquetas.json` | Etiquetas de versión sin borrado, sin reescritura y firmadas. |
| `.github/CODEOWNERS` | Dueño de cada zona sensible (CI, `ingest`, `verify`, `llm`, `extract`, requirements, este informe). |

**Cómo activarlo (cuando haya un segundo mantenedor):**
1. Dar al colaborador el rol mínimo (Triage o Write, nunca Admin); quien no sea de confianza contribuye por fork y PR.
2. Settings → Rules → Rulesets → New → Import a ruleset, y cargar los dos JSON. Revisar el resultado antes de activarlo y dejar la regla vieja activa hasta comprobar que las nuevas funcionan.
3. Firmar los commits (llave SSH propia, también la tuya) antes de activar `required_signatures`; si no, no se podrá fusionar.
4. Comprobar que `test` y `secrets` siguen siendo los nombres de los checks.

**Advertencias:** `require_code_owner_review` y `require_last_push_approval` bloquean a una dueña única, porque nadie puede aprobar su propio PR. No activarlos sin un segundo mantenedor. Un ruleset sin bypass tampoco deja que el administrador se salte las reglas.

**NO VERIFICADO:** los JSON no se importaron en GitHub (no se activó nada), y su formato se comparó solo con el ruleset activo leído por API. Falta probarlo con una cuenta de colaborador.

**Dependabot y `anthropic` (2026-12-17):** se ignoran las subidas de versión de `anthropic` en `.github/dependabot.yml` mientras no se use ninguna API (el módulo `llm/` está inactivo). No afecta a las alertas ni a las actualizaciones de seguridad de GitHub. Al decidir usar la API: quitar la excepción, subir el mínimo a una versión probada y repetir `pip-audit` y las pruebas de `llm/`.

## Escáneres en el CI (2026-12-19)

**Estado (2026-12-19): los cuatro escáneres se ejecutaron en GitHub.** Ninguno es check obligatorio todavía.

- **CodeQL:** ejecutado en Python y JavaScript; 11 alertas, todas propuestas para cierre con motivo (tabla más abajo).
- **`semgrep`:** ejecutado, 0 hallazgos.
- **`dependency-review`:** ejecutado en el PR, sin cambios de dependencias que revisar.
- **ZAP baseline sobre `frontend/`:** sin red, 5 páginas, `FAIL-NEW` 0, `PASS` 55, `IGNORE` 3 y `WARN-NEW` 4 (10027, 10036, 10055, 10109), ahora aceptadas en `.zap/rules.tsv` con motivo.
- **Aún no verificado:** ZAP sobre `examples/reporte_ejemplo.html` (no se escanea todavía), cabeceras reales en GitHub Pages, revisión en navegador real, celular y lector de pantalla.

| Escáner | Cuándo | ¿Bloquea su job? |
|---|---|---|
| CodeQL (`python`, `javascript-typescript`) | PR y push a `main`, semanal | Solo si falla el análisis |
| `dependency-review` (severidad alta, lista de licencias) | PR | Sí |
| `semgrep` (`p/python`, `p/javascript`, sin métricas) | PR y push a `main` | Sí |
| OWASP ZAP baseline sobre `frontend/`, sin red | PR, semanal | No |

- Acciones fijadas por SHA e imágenes por digest. Dependabot actualiza las acciones; los digests de imágenes se suben a mano.
- El job de CodeQL tiene `security-events: write` para publicar resultados; en PR de un fork GitHub entrega el token de solo lectura.
- Aceptadas en `.zap/rules.tsv` por el punto 14 (GitHub Pages no permite cabeceras): anti-marco, `nosniff`, HSTS y CSP por cabecera.
- F1-4 sigue **abierto**: el CI usa `semgrep` en contenedor, fuera de `requirements-ci.lock`, pero `requirements-dev.txt` lo mantiene.
- Desactivar un escáner: Actions, elegir el workflow, *Disable workflow*.

### Alertas de CodeQL (rama `main`, 2026-12-19)

Estado: **Propuesto: cerrar con motivo; pendiente de que Hsoja las cierre en GitHub.**

| # | Regla | Archivo:línea | Severidad | Motivo propuesto | Explicación |
|---|---|---|---|---|---|
| 1 | Bad HTML filtering regexp | `tests/test_html_report.py:179` | Alta | Used in tests | Regex sobre HTML propio del proyecto, solo en pruebas. |
| 2 | Bad HTML filtering regexp | `tests/test_html_report.py:206` | Alta | Used in tests | Regex sobre HTML propio del proyecto, solo en pruebas. |
| 3 | Bad HTML filtering regexp | `tests/test_html_report.py:314` | Alta | Used in tests | Regex sobre HTML propio del proyecto, solo en pruebas. |
| 4 | Bad HTML filtering regexp | `tests/test_html_report.py:403` | Alta | Used in tests | Regex sobre HTML propio del proyecto, solo en pruebas. |
| 5 | Bad HTML filtering regexp | `backend-python/tests/test_neuron.py:103` | Alta | Used in tests | Regex sobre HTML propio del proyecto, solo en pruebas. |
| 6 | Bad HTML filtering regexp | `backend-python/tests/test_neuron.py:128` | Alta | Used in tests | Regex sobre HTML propio del proyecto, solo en pruebas. |
| 7 | Incomplete URL substring sanitization | `tests/test_html_report.py:120` | Alta | Used in tests | Comprobación de enlaces permitidos sobre HTML generado, solo en pruebas. |
| 8 | Incomplete URL substring sanitization | `tests/test_html_report.py:123` | Alta | Used in tests | Comprobación de enlaces permitidos sobre HTML generado, solo en pruebas. |
| 9 | Overly permissive regular expression range | `backend-python/models/dataset.py:19` | Media | False positive | El rango es un filtro intencional de caracteres de control. |
| 10 | DOM text reinterpreted as HTML | `report/web/app.js:60` | Alta | False positive | `href` solo se asigna si la URL empieza por `https://www.sec.gov/`. |
| 11 | DOM text reinterpreted as HTML | `examples/reporte_ejemplo.html:2297` | Alta | False positive | Copia generada de `app.js`: misma condición del prefijo `https://www.sec.gov/`. |

## Revisión del núcleo de Quant Lab (punto 26, avance parcial, 2026-12-19)

**Leído línea por línea:** `ingest/safe_url.py`, `ingest/edgar.py`, `ingest/price.py`, `ingest/local.py`, `cli.py`, `llm/summarizer.py`, y la parte de `verify/verifier.py` que usa expresiones regulares y URL. **Revisado solo por patrones y pruebas dirigidas:** escape de salida en `report/` (`html.escape` con `quote=True`, datos en un atributo `data-json`), divisiones y dominios en `calc/`, y ausencia de `eval`, `exec`, `pickle`, `shell=True`, `os.system` y `subprocess` en todo el núcleo. **No leído línea por línea:** `extract/facts.py`, `extract/ixbrl.py`, `report/html_report.py` (1840 líneas) y la lógica de `calc/fcf.py`. Por eso el punto 26 sigue **NO VERIFICADO**.

**Comprobado y correcto**
- Lista blanca de URL: se probaron 8 casos (esquema `http`, credenciales en la URL, otro dominio, subdominio parecido, puerto distinto, mayúsculas, barra invertida); solo pasan `https` y el host permitido. Las redirecciones se validan una por una.
- Topes de tamaño y tiempo en todas las descargas, límite de tasa y reintentos con espera creciente.
- El analizador de HTML es `html.parser` de la biblioteca estándar: no hay XML externo ni entidades externas.
- El módulo `llm/` no se importa desde ninguna parte; la llave solo se lee del entorno y no se simula un resultado si falta.
- Ticker validado (`[A-Z]{1,5}`) antes de construir rutas; `.env` está en `.gitignore`.

| ID | Severidad | Dónde | Hallazgo | Corrección | Estado |
|---|---|---|---|---|---|
| F2-1 | Baja | `verify/verifier.py:39` (`_LAST_NUMBER`) | Retroceso cuadrático con espacios en blanco largos: 50 000 espacios tardan unos 14 s. En el flujo normal el texto ya viene con los espacios colapsados, pero una cita guardada en un JSON modificado sí podría llegar así | Colapsar espacios y limitar el largo de `frase_exacta` antes de aplicar la expresión, con una prueba | Corregido |
| F2-2 | Media (latente: el módulo no está activo) | `llm/summarizer.py` (`enforce_citations`) | Descarta las líneas sin clave de cita válida, pero **no comprueba los números**: una línea con una cifra inventada y una clave real sobreviviría | Antes de activar el LLM, exigir que cada número de la línea coincida con el valor de la clave citada, con pruebas | Abierto; **bloquea activar el LLM** |
| F2-3 | Baja | `report/report.py` (tabla de Markdown) | `frase_exacta` y `nota` se escriben en una celda sin escapar `\|` ni saltos de línea: una cita con `\|` rompe la tabla o puede inyectar formato al abrir el `.md` en un visor | Escapar `\|`, saltos de línea y corchetes en las celdas, con una prueba | Corregido |
| F2-4 | Informativa | `ingest/edgar.py` | `EDGAR_CONTACT` va en el User-Agent que se envía a la SEC (lo exige la SEC) | Usar un contacto dedicado, no personal; no pegarlo en capturas ni registros | Aceptado |

### Segunda parte de la revisión del núcleo (2026-12-20)

**Leído línea por línea:** `extract/ixbrl.py`, `extract/facts.py`, `calc/fcf.py` y las compuertas de `verify/verifier.py` (`check_stored`, `gate_cagr`, `gate_fcf`, `verify_all`). **Barrido sistemático:** cada interpolación `{...}` de `report/html_report.py` desde la línea 1030: todo texto que viene de un documento pasa por `_esc` o viaja como JSON dentro de un atributo escapado (`data-json`) que el navegador muestra con `textContent`. **No leído línea por línea:** el script y el CSS incrustados en `html_report.py`.

**Comprobado y correcto:** las compuertas impiden mostrar una cifra sin frase, sección y número verificados; `FCF` y `CAGR` devuelven "no verificado" si falta un componente; el analizador usa `html.parser` (sin XML externo); las expresiones `_STATEMENT_RE` y `_NOTE_RE` tardan milisegundos con entradas hostiles.

Probado con entradas hostiles (los tres casos se reprodujeron):

| ID | Severidad | Dónde | Hallazgo | Corrección | Estado |
|---|---|---|---|---|---|
| F3-1 | Baja | `extract/ixbrl.py` (`scale`) | Un `scale` no numérico (`abc`) rompe todo el análisis con `ValueError`, y uno enorme (400) da `OverflowError`. El documento proviene de la SEC o de un archivo local elegido por la usuaria, así que el efecto es un fallo y no una cifra falsa | Validar `scale` en un rango razonable (por ejemplo −12 a 12) y tratar el hecho como ilegible | Corregido |
| F3-2 | Baja | `extract/ixbrl.py` (`to_number`) | `float()` acepta `nan`, `inf`, `1e500` y `1_000`; un texto vacío devuelve `0.0`, lo que contradice la regla de no rellenar con 0. Lo atenúa el verificador, que exige que la frase termine en dígitos y que el número coincida | Aceptar solo el formato numérico esperado; texto vacío → `None`; solo los guiones de cero (`-`, `—`, `–`) → `0.0` | Corregido |
| F3-3 | Baja | `calc/fcf.py` (`compute_revenue_cagr`) | Una fecha mal formada da `ValueError` y un intervalo de un día con crecimiento grande da `OverflowError`, sin capturar. Falla y no muestra una cifra falsa | Capturar los dos errores y devolver "no verificado" | Corregido |

**Limitación (F3-2):** `to_number` rechaza `.5`, `1.` y `+5` (también `-50`, porque en iXBRL el signo llega en el atributo `sign`). En esos casos la cifra queda "no verificado".

## Capital de trabajo (FCF)

| ID | Severidad | Dónde | Hallazgo | Corrección | Estado |
|---|---|---|---|---|---|
| F4-1 | Media | `extract/facts.py` | Tags parciales (`IncreaseDecreaseInOperatingAssets`, `…Liabilities`, `…OtherOperatingCapitalNet`) se aceptaban como variación total de capital de trabajo, y el de pasivos con el signo invertido: podía salir un FCF falso | Solo `IncreaseDecreaseInOperatingCapital` cuenta como línea agregada | Corregido |

**Limitaciones del ΔWK derivado y del FCF:**

- Solo probado con un 10-K real (SPGI, ejercicio 2025). Otros formatos o tags dan "no verificado".
- La línea de impuestos por pagar entra en ΔWK y mezcla efectivo con el gasto devengado de la fórmula.
- Una línea del bloque impresa como "—" no se puede citar con número, así que el total sale "no verificado".
- `examples/companies.json` y los ejemplos del evaluador siguen sin FCF (se generan con red).
- El ejemplo (`examples/spgi_report.json` y `reporte_ejemplo.*`) no se regeneró: se hará después con el documento exacto de la SEC.
- FCF simplificado (SPEC.md 4.5). No es consejo financiero.

**Comprobación con un 10-K real (2026-12-20).** Documento: 10-K de SPGI, ejercicio terminado el 2025-12-31 (accession 0000064040-26-000013), guardado desde el navegador en una carpeta fuera del repositorio. Sus bytes no coinciden con la huella del ejemplo publicado, así que **no se usó para regenerar `examples/`**; solo para comparar el comportamiento del código.

- Versión anterior (`61bcc49`) frente a la actual: ninguna cifra cambió; solo cuatro hechos `xsi:nil` vacíos pasaron de 0.0 a "sin valor".
- Con la actual: 9 cifras verificadas; EBITDA y EPS derivados; CAGR de ingresos 10.77 %.
- ΔWK derivado = 432 millones (723 − 291, suma de 7 líneas citadas) y FCF = 5 623 millones (7 657 − 1 407 − 195 − 432), con la fórmula simplificada de SPEC.md 4.5.
- No verificado: el mismo cálculo sobre el documento descargado de la SEC por la CLI. El intento del 2026-12-20 recibió HTTP 403 ("Request Rate Threshold Exceeded") dos veces; se reintentará más tarde.

## Núcleo de riesgo y cartera (2026-12-22)

Alcance: `calc/risk.py`, `calc/portfolio.py`, `calc/har.py`, `calc/copula.py` y
`tests/test_risk_portfolio.py`. Solo cálculo en Python: sin red, sin archivos, sin
dependencias nuevas y sin cambios en la página.

Entradas acotadas (cantidad de puntos y de activos, NaN, infinitos, precios <= 0).

No implementado o no verificado:
- HAR contra GARCH: hecho en `calc/garch.py` (rejilla aproximada, solo Python; la página no lo muestra). También se añadió `calc/bonds.py`.
- Ningún cálculo se probó con datos reales de mercado, solo con series sintéticas.
- La comparación de carteras no incluye comisiones, impuestos ni deslizamiento.
- Falta la versión de la página (JavaScript), la alerta de la copula y la sección educativa.

## Evaluador P/E forward y página de riesgo y cartera (2026-12-22)

Alcance: `report/web/logic.js` (P/E forward), `report/web/risk.js` y `report/web/risk_ui.js` (puerto a JavaScript de
`calc/risk.py`, `calc/portfolio.py`, `calc/har.py`, `calc/copula.py`), `report/sections.py`, `report/html_report.py`,
`report/web/app.css` y `examples/reporte_ejemplo.html` (regenerado).

**Controles**
- Sin `innerHTML`, `eval`, `fetch` ni almacenamiento en el código nuevo (todo con `createElement`/`textContent`); una prueba con DOM simulado lo ejercita.
- Entradas validadas: EPS (solo números, 6 enteros y 4 decimales; vacío, texto, NaN, infinito y ≤ 0 dan "no verificado"), series (formato estricto, solo positivos, hasta 5 series, 1500 precios, 60 000 caracteres, nombres con lista blanca), tasa libre de riesgo (0 a 50).
- CSP sin cambios de fondo: el hash SHA-256 del script se recalcula solo a partir del script completo (incluye `risk.js` y `risk_ui.js`); `examples/reporte_ejemplo.html` se regeneró. Sin `'unsafe-inline'` en scripts.
- Sin dependencias nuevas, sin red desde la página, sin secretos ni datos personales. El EPS forward es ESTIMACIÓN escrita por la persona; nunca VERIFICADO. Sin consejos de compra o venta.
- Paridad: `tests/test_risk_parity.py` compara JavaScript con Python (tolerancia relativa 1e-8) en Sharpe, Sortino, caída máxima, HRP/Markowitz/peso igual, HAR, cópula y distribución t. La caché de `t_ppf` en JS no cambia los valores.

**Resultados (2026-12-22)**
- `pytest -q tests`: 257 pasan, 1 omitida. `pytest -q backend-python/tests`: 406 pasan (línea base antes de los cambios: 205 + 1 omitida y 406).
- bandit (`--severity-level medium`): sin hallazgos. pip-audit (`requirements.txt`): sin vulnerabilidades conocidas.
- semgrep (`p/default` y `p/python` + `p/javascript`, sobre `report` y `calc`): 0 hallazgos.
- gitleaks sobre todo el historial (111 commits): sin fugas.

**No verificado / pendiente**
- La página **no se probó en un navegador real**: el navegador no alcanzó el servidor local (conexión rechazada). Solo se probó con Node y un DOM simulado. Las CSP y Trusted Types en Chrome, Firefox y Safari quedan sin verificar.
- semgrep se corrió sobre `report` y `calc`, no sobre todo el repositorio; no se corrió ZAP ni CodeQL (los ejecuta CI).
- HAR sigue sin compararse contra GARCH. Nada se probó con datos reales de mercado, solo series de ejemplo inventadas y sintéticas.
- La cartera no incluye comisiones, impuestos ni deslizamiento; solo posiciones largas.
- HAR sin máximos y mínimos usa retorno² del cierre como aproximación (rotulado en la página); no es Parkinson.
- El EPS trailing de ejemplo es inventado (EJEMPLO - NO VERIFICADO); no hay EPS citado de un 10-K en `examples/companies.json`.
- Riesgo residual existente, no introducido aquí: `app.js` ya usa `localStorage` para la cartera y las notas (anterior a este trabajo); no se tocó.
- Falta la alerta de la cópula en el evaluador y la sección educativa mencionadas en la nota del núcleo.

## Lista de 27 puntos sobre main 4dae045 (2026-12-22, MODO A)

| # | Control | Probado | Evidencia |
| --- | --- | --- | --- |
| 02 | Llaves fuera del navegador (C) | SÍ | búsqueda de patrones de llaves sin resultados |
| 04 | HTTPS (A) | SÍ | sin `http://` en código de red ni en la página; 0 peticiones al abrirla y calcular |
| 06 | Validación (A) | SÍ | Chromium: -3, NaN y etiquetas rechazados en EPS, series, banda y tasa |
| 07 | XSS (A) | SÍ | Chromium: 0 elementos inyectados, 0 diálogos |
| 11 | Variables de entorno (C) | SÍ | `.env.example` sin valores publicados; la página no usa variables |
| 14 | Cabeceras (M) | NO VERIFICADO | CSP por `<meta>` presente; HSTS, X-Frame-Options y nosniff no los controla este repo en GitHub Pages |
| 21 | Dependencias (M) | SÍ | pip-audit sin vulnerabilidades en ambos archivos |
| 22 | Paquetes sin uso (M) | SÍ | sin dependencias nuevas; `anyio` justificado en QL-4 |
| 23 | Archivos expuestos (A) | SÍ | `.env`, `.env.backup`, `db.sql`, `.git/config` dan 404 en el sitio actual |
| 24 | Historial de Git (C) | SÍ | gitleaks, 112 commits, sin hallazgos |
| 26 | Revisión a fondo (A) | SÍ | revisado el código nuevo de la página; sin APIs de red ni de HTML crudo |
| 27 | Pruebas e informe (A) | SÍ | 267 pasan y 1 omitida; ML Lab 406; este informe |
| 01, 03, 05, 08, 09, 10, 12, 13, 15, 16, 17, 18, 19, 20 | Solo backend | N/A | MODO A |
| 25 | Llave comprometida (C) | N/A | la página no usa llaves |

Conteo: SÍ 11, NO 0, NO VERIFICADO 1 (14, medio), N/A 15.

Fuera de la lista y sin verificar: celular físico, Safari, Firefox, ZAP sobre el sitio
publicado y datos reales de mercado.

## GARCH, bonos y alerta de diversificación en la página

Sin APIs, sin red, sin almacenamiento nuevo. Entradas de bonos validadas por texto y rango; todo se pinta con `textContent`.

- Probado: pytest, bandit, semgrep, pip-audit, gitleaks y Chromium a 375 y 1280 px (sin errores, sin peticiones de red, sin desbordamiento, `<img onerror>` rechazado).
- Umbral de la alerta: λ_L ≥ 25 %. Es una elección del proyecto, no una norma; el manual solo dice «alto».
- La alerta trata todas las series pegadas como posiciones grandes (la sección no pide pesos).
- Abierto (bajo, solo herramientas de desarrollo): pip-audit marca CVE-2026-132276 y CVE-2026-141598 (lentitud por patrones) en wcmatch 8.5.2, que instala semgrep. La página no lo usa.
- No verificado: celular físico, Safari, Firefox, ZAP y datos reales de mercado.

## Alerta de diversificación: modelo o datos (2026-12-22)

La alerta solo miraba λ_L (modelo). Un par podía caer junto el 25% de los peores días sin aviso. Ahora avisa si
λ_L **o** "caen juntos" llega a 25%, dice cuál de los dos y muestra cuántos días malos hay. Cambio de cálculo en
`calc/copula.py`, `report/web/risk.js` y `risk_ui.js`; sin red, dependencias ni entradas nuevas.
Riesgo residual: con pocos días malos puede haber avisos por casualidad. No verificado con datos reales.

## Gráficas de riesgo en la página (2026-12-22)

Mapa de correlación antes y después de ordenar, dendrograma, HAR contra lo ocurrido y puntos de la cópula (primer par).
SVG creado con `createElementNS`/`textContent`: sin `innerHTML`, estilos en línea nuevos, red ni dependencias; CSP sin cambios.
El árbol se calcula con el mismo código que ordena HRP (paridad Python/JS probada). Probado en Chromium a 375 y 1280 px.
No verificado: datos reales, celular físico, Safari, Firefox, ZAP, lector de pantalla.

## Volatilidad, VaR/CVaR, Beta y sección Aprender (2026-12-22)

Cálculos nuevos en `calc/risk.py` y su copia en `risk.js` (paridad probada). VaR/CVaR históricos al 95% de un día,
mínimo 100 retornos; Beta contra la primera serie pegada. La sección Aprender es HTML fijo, sin entradas. El
rebalanceador dice "Subir/Bajar" en vez de "Comprar/Vender". Sin red ni dependencias nuevas.

## Evaluar por tipo de activo (2026-12-22)

`calc/evaluate.py`, `report/web/eval.js` (paridad probada) y `eval_ui.js`. Seis tipos: acción, ETF, bono, cripto, divisa y seguro.
Entradas: número con formato estricto, listas de precios con el mismo lector de Riesgo, opciones cerradas; la fuente es texto
libre que solo se muestra con `textContent`. Nada se guarda ni se envía. Umbrales elegidos para el proyecto, no normas.
No verificado: que los umbrales sirvan para decidir; datos reales; celular físico, Safari, Firefox, ZAP.

## Aportaciones en Monte Carlo y etiqueta en Evaluar (2026-12-22)

Monte Carlo admite aportación mensual (cada 21 días de mercado), validada de 0 a 100 millones; las probabilidades y el
VaR se miden contra todo lo puesto. Sin aportación el resultado es el mismo de antes. Los resultados de "Evaluar por
tipo" llevan la etiqueta ESTIMACIÓN. Sin red ni dependencias nuevas.

## Auditoría antes de fusionar a main (2026-12-23)

| Herramienta | Resultado |
| --- | --- |
| pytest (`tests/` y `backend-python/tests/`) | correcto: 316 pasan, 1 omitida; 406 pasan |
| bandit (medium) y semgrep p/python + p/javascript | sin hallazgos |
| gitleaks, todo el historial | sin hallazgos |
| pip-audit `requirements.txt` y `requirements-ci.lock` | sin hallazgos |
| pip-audit `requirements-dev.txt` | 7 avisos en 2 paquetes (ver QL-DEV-1) |
| ZAP 2.17.1 (spider + escaneo activo, copia local; SHA-256 del paquete comprobado) | 0 altos; 4 medios, 3 bajos, 1 informativo |
| Precios reales (plotly/datasets: `stockdata.csv`, `finance-charts-apple.csv`) | volatilidad, VaR, CVaR, Beta y caída iguales a un cálculo aparte con numpy |
| Chromium, Firefox, WebKit, iPhone 13 y Pixel 7 emulados | mismos resultados; sin desbordes, errores propios ni peticiones externas |

Revisión del diff contra `main`: sin APIs prohibidas, credenciales, red ni dependencias nuevas, sin cambios en CI
(hecha por el mismo autor; no es independiente).

Hallazgos:

| ID | Severidad | Detalle | Estado |
| --- | --- | --- | --- |
| QL-DEV-1 | Baja para este proyecto (el aviso más alto es CVSS 7.5, CVE-2026-115563) | `mcp` 1.29.0 y `wcmatch` 8.5.2 llegan con `semgrep`, que fija esas versiones. Solo herramienta de escaneo: no va en la página y no usamos el cliente MCP. | Abierto; ya estaba en `main`; pendiente de que la dueña lo acepte |
| QL-HDR-1 | Media | GitHub Pages no permite enviar CSP por cabecera, `frame-ancestors`, `X-Frame-Options` ni `nosniff`. Hay CSP por meta y script anti-iframe. | Abierto (límite del alojamiento); ya estaba publicado |
| QL-CSS-1 | Media | La CSP permite estilos en línea (`style-src 'unsafe-inline'`). Los scripts van por hash. | Abierto; ya estaba publicado |
| QL-HAR-1 | Calidad | Con datos reales de AAPL, HAR ganaba en RMSE y perdía en MAE, y la página solo decía que ganaba. | Corregido y probado |

Falsos positivos de ZAP: la marca de tiempo es una constante numérica; el comentario es texto en español; la versión
de servidor es la del servidor local de prueba.

Sin verificar: celular físico, Safari real de Apple (se probó su motor, WebKit), lector de pantalla. Las reglas de
"Evaluar" no se probaron con estados financieros reales. La página supone precios **diarios**: con datos semanales o
mensuales las cifras anualizadas salen mal y no avisa.

Veredicto: 🟡 aprobado con riesgos (ninguno alto en lo que se publica).

## Lista de 27 puntos (2026-12-23, MODO A)

N/A por no haber servidor: 01, 03, 05, 08, 09, 10, 12, 13, 15, 16, 17, 18, 19, 20.

| # | Control | Probado | Evidencia |
| --- | --- | --- | --- |
| 02 | Llaves fuera del navegador (C) | SÍ | búsqueda de patrones en la página: 0 |
| 04 | HTTPS (A) | SÍ | el sitio redirige http a https |
| 06 | Validación de entradas (A) | SÍ | `tests/test_evaluate.py`, `tests/test_risk_parity.py` |
| 07 | XSS (A) | SÍ | texto con HTML en el navegador: 0 elementos inyectados |
| 11 | Variables de entorno (C) | SÍ | la página no usa ninguna |
| 14 | Cabeceras (M) | NO | QL-HDR-1 |
| 21 | Dependencias (M) | NO | la app sin hallazgos; herramientas de desarrollo con QL-DEV-1 |
| 22 | Paquetes sin uso (M) | SÍ | `dotenv` y `anthropic` se importan; `anyio` es un piso de versión |
| 23 | Archivos expuestos (A) | SÍ | `.env`, `.env.backup`, `db.sql`, `.git/config` dan 404 |
| 24 | Historial de Git (C) | SÍ | gitleaks sin hallazgos |
| 25 | Llave comprometida (C) | N/A | no hay ninguna llave comprometida |
| 26 | Revisión a fondo (A) | SÍ | diff contra `main` |
| 27 | Pruebas e informe (A) | SÍ | este archivo |

Conteo: Probado SÍ 10 · NO 2 · NO VERIFICADO 0 · N/A 15 (total 27). Ningún punto crítico o alto pendiente.

## Rediseño en páginas separadas (2026-12-23, rama feat/redesign-pages)

Solo presentación: la lógica sale del mismo `build()` y el script es el mismo, más `report/redesign/shell.js`
(menú, enlaces, asistente; recuerda en `sessionStorage` la empresa elegida y los controles de Monte Carlo).

- CSP más estricta para scripts (`script-src 'self'`, sin en línea); `style-src` conserva `'unsafe-inline'`.
- `site/_headers` añade `frame-ancestors`, `X-Frame-Options`, `nosniff`, `Referrer-Policy` y `Permissions-Policy` en Cloudflare Pages.
- Fuente Nunito (OFL) alojada en el propio sitio. Sin peticiones externas al cargar.
- Comparación función por función contra la hoja original: 33 de 34 iguales. La restante (tocar «Buscar» en móvil con
  las sugerencias abiertas) falla igual en la original; Enter funciona como antes.
- Sin verificar: celular físico, Safari real, lector de pantalla, ZAP sobre las páginas nuevas.
- pytest 320 (1 omitida) y 406; bandit y semgrep sin hallazgos.
- CodeQL en el PR #48: 2 avisos de expresión regular corregidos; 1 en `site/quant.js` (`src.href = c.url`) es código que ya estaba en `main`, ahora analizado por ser archivo aparte. Solo acepta `https://www.sec.gov/` y los datos vienen de la propia página: falso positivo, queda abierto para que la dueña lo descarte.

## Rediseño: Inicio según la maqueta y asistente nuevo (2026-12-23, rama feat/redesign-pages, MODO A)

Solo presentación. Cambios: Inicio como la maqueta (botón «Comenzar» que solo enlaza a Evaluar; las sugerencias,
el aviso y el resultado del buscador aparecen al usarlo), asistente con aro y etiqueta, aviso visual al pulsar, y
cabecera `Strict-Transport-Security` en `site/_headers`.

- pytest 320 (1 omitida) y 406; bandit y semgrep sin hallazgos; gitleaks sobre todo el historial sin hallazgos.
- pip-audit: `requirements.txt`, `requirements-ci.lock` y `backend-python` sin avisos; `requirements-dev.txt` mantiene QL-DEV-1.
- 34 de 34 funciones iguales a la hoja original (sin contar que el botón ahora dice «Analizar»).
- En vivo (`hsoja-quant-lab.pages.dev`): texto HTML en los campos y el asistente, 0 elementos inyectados y 0 peticiones externas; `.env`, `.env.backup`, `db.sql`, `.git/config` dan 404; http redirige a https.
- Diff revisado: sin `innerHTML`, `eval`, `fetch`, direcciones externas ni almacenamiento nuevos.

### Lista de 27 puntos (rama del rediseño)

N/A por no haber servidor o llaves: 01, 03, 05, 08, 09, 10, 12, 13, 15, 16, 17, 18, 19, 20, 25.

| # | Control | Probado | Evidencia |
| --- | --- | --- | --- |
| 02 | Llaves fuera del navegador (C) | SÍ | búsqueda de patrones en `site/`: 0; gitleaks |
| 04 | HTTPS (A) | SÍ | http responde 301 a https |
| 06 | Validación de entradas (A) | SÍ | `tests/test_evaluate.py`, `tests/test_risk_parity.py` |
| 07 | XSS (A) | SÍ | prueba en vivo en WebKit |
| 11 | Variables de entorno (C) | SÍ | la página no usa ninguna |
| 14 | Cabeceras (M) | SÍ | `curl -I` en pages.dev; en github.io sigue QL-HDR-1 |
| 21 | Dependencias (M) | NO | la app sin avisos; desarrollo con QL-DEV-1 |
| 22 | Paquetes sin uso (M) | SÍ | el rediseño no añade paquetes |
| 23 | Archivos expuestos (A) | SÍ | 404 en vivo |
| 24 | Historial de Git (C) | SÍ | `gitleaks git --log-opts=--all` |
| 26 | Revisión a fondo (A) | SÍ | diff contra `main` |
| 27 | Pruebas e informe (A) | SÍ | este archivo |

Conteo: Probado SÍ 11 · NO 1 · NO VERIFICADO 0 · N/A 15 (total 27). Ningún punto crítico o alto pendiente.

**Sin verificar:** OWASP ZAP sobre las páginas nuevas, lector de pantalla y uso de los botones en un celular físico.
**Veredicto: 🟡** aprobado con riesgos (QL-DEV-1 y lo no verificado), a la espera de la aprobación de la dueña.

## ZAP pasivo sobre las páginas publicadas (2026-12-23, noche)

OWASP ZAP 2.17.1 (spider y análisis pasivo, sin ataque activo) sobre `https://hsoja-quant-lab.pages.dev`.

| Alerta | Riesgo | Estado |
| --- | --- | --- |
| 10055 CSP `style-src 'unsafe-inline'` | Medio | Abierto: la página usa estilos en línea; los scripts no admiten en línea |
| 10098 `Access-Control-Allow-Origin: *` (valor por defecto de Cloudflare Pages) | Medio | Corregido: se quita en `site/_headers`; repetido el escaneo, ya no aparece |
| 10096 marcas de tiempo | Bajo | Sin datos sensibles |
| 10027, 10015 comentarios y caché | Informativo | Sin acción |

Altas: 0. Sin verificar: ZAP activo, lector de pantalla y botones en un celular físico. **Veredicto: 🟡** aprobado con riesgos.

## Bloqueadores de anuncios y revisión antes de fusionar (2026-12-23, noche)

**Fallo:** en una computadora con bloqueador ningún botón respondía. La lista EasyPrivacy bloquea `/quant.js` (rastreador de terceros) y nuestro script tenía ese nombre.
**Corrección:** el script ahora es `lab-app.js`; una prueba impide volver al nombre anterior. Comprobado en Chromium y WebKit bloqueando `**/quant.js`.

| Comprobación | Resultado |
| --- | --- |
| `pytest tests` | 321 pasan, 1 omitida |
| CI del PR (pruebas, CodeQL, semgrep, secretos, dependencias, ZAP) | Correcto |
| `gitleaks` historial completo, `bandit`, `semgrep`, `pip-audit` (app y CI) | Sin hallazgos |
| En vivo: cabeceras presentes; `.env`, `.env.backup`, `db.sql`, `.git/config` | 404 |

Siguen abiertos (no los cambia esta corrección): QL-DEV-1 (herramientas de desarrollo), `style-src 'unsafe-inline'`.
Sin verificar: la Mac de la dueña con su bloqueador, lector de pantalla y ZAP activo.
**Veredicto: 🟡** sin hallazgos altos ni críticos; fusión aprobada por la dueña, condicionada a que las revisiones pasaran.
