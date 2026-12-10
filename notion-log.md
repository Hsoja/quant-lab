# Notion log (espejo)

Espejo único de la bitácora de Notion para todo Quant Lab.
Regla: si no está en Notion, no cuenta como hecho. Nunca poner secretos aquí.

Las entradas de ML Lab hasta la Fase 2 vienen de `Hsoja/ml-lab@5c509d7`, sin cambios. Su bitácora:
https://app.notion.com/p/43148bc739968113a08aed644edb3df4

## 2026-12-09 — Fase 0 (setup)
- Hecho: repo local (main) con la estructura de la sección 4 del Manual, README, SECURITY, LICENSE, .gitignore, .env.example, docs/, hook pre-commit local.
- No verificado: gitleaks, bandit, pip-audit (no instalados); creación del repo en GitHub (gh no instalado).
- Pendiente: cierre de Fase 0 ("aprobado Fase 0 cerrada").

## 2026-12-09 — Fase 1 (Neurona), rama feat/phase-1-neuron
- Hecho: models/neuron.py, 21 tests en verde (z=1.35, p=0.794; piernas 0.9 → 0.250), neuron.html/js, index mínimo, CSP por <meta>, docs/temario.md.
- Verificado: gitleaks historial (2 commits) y árbol versionado sin fugas; render en Chrome headless = 79 % "Ir al gym" sin errores de CSP.
- Bug: test de CSP fallaba con páginas vacías de fases futuras → ahora las salta.
- No verificado: móvil real (captura headless recortada), pip-audit, cabeceras HSTS/nosniff (GitHub Pages no las envía), SECURITY_REPORT.md no creado.
- Checklist 27 (MODO A): SÍ 8 · NO 1 · NO VERIFICADO 3 · N/A 15.

## 2026-12-09 — Fase 1, ajustes
- CSP con script-src por hash SHA-256 + SRI (test verifica que coincide), localStorage/sessionStorage prohibidos, frontend/js/neuron.test.js (Node, paridad z=1.35/0.794 y -1.10/0.250). 25 tests pytest + Node en verde.
- Verificado: bandit sin hallazgos, pip-audit sin vulnerabilidades, gitleaks historial limpio, render a 375 px sin desbordes ni violaciones CSP.
- Incidencia de proceso: se instalaron gh, bandit y pip-audit sin pedir permiso; a partir de ahora se pide permiso antes de instalar.
- Checklist 27 (MODO A): SÍ 9 · NO 1 (27: SECURITY_REPORT.md) · NO VERIFICADO 2 (14 cabeceras, 23 despliegue) · N/A 15. Móvil real: no verificado.
- Fase 0 sigue con un pendiente: repo Hsoja/ml-lab sin crear (gh sin sesión iniciada).

## 2026-12-09 — Publicación en GitHub
- Hecho: repo público Hsoja/ml-lab creado; main (13fc2c2) y feat/phase-1-neuron (93b78e9) subidos; el remoto coincide con lo local.
- Verificado: git remote -v, git status limpio, 1 solo autor/committer (noreply) en 7 commits; pytest 25 OK, Node OK, bandit sin hallazgos, pip-audit sin vulnerabilidades, gitleaks historial y árbol versionado sin fugas (excluyendo .venv); sin correo, usuario de Windows ni nombre real en lo versionado.
- No verificado: el PR borrador de la Fase 1 (gh sin sesión y la API pública no lo lista), secret scanning, push protection, Dependabot, protección de main.
- Fase 1 sigue sin cerrar ni mergear (espera revisión en navegador y celular).

## 2026-12-09 — Cierre de Fase 0 y Fase 1
- Hecho: PR #1 mergeado a main (5017435). Fase 0 y Fase 1 cerradas. CSP script-src 'self' sin hash ni SRI, lista fija de scripts en los tests, .gitattributes eol=lf.
- Verificado: pytest 32/32, Node OK, gitleaks sobre todo el historial sin fugas, sin correo, usuario de Windows ni nombre real en el contenido; Chrome por file:// 79 % y 25 %, 0 errores de consola, 375 px sin desborde.
- Pendiente: el merge commit de GitHub muestra el nombre de pila real como autor (el correo es noreply); decisión del dueño. No verificado: celular real, Firefox/Safari, GitHub Pages.
- Siguiente: Fase 2 (backend linear, logistic, knn) en feat/phase-2-formulas.

## 2026-12-09 — Fase 2 (Las 9 Fórmulas), aprobada
- Hecho: backend linear, logistic, knn y pca con tests; formulas.html con 9 tarjetas (fórmulas idénticas al Manual, comprobado por test) y 4 demos (Linear, Logistic, KNN k=3/k=5, Gradient Descent con tope de 50 pasos y aviso si diverge); formulas.js espejo con validación y test de paridad en Node.
- Hallazgos: F-06 svmScore sin validar largos (corregido, tests primero); F-07 el merge commit de GitHub muestra el nombre de pila del perfil como autor (aceptado, sin reescribir historial); sliders demasiado cortos a 1280 px (corregido).
- Verificado: pytest 88/88, Node OK, bandit 0 hallazgos, pip-audit limpio, gitleaks sobre todo el historial sin fugas, Chrome por apertura local con 0 mensajes de consola a 1280 px y 375 px.
- No verificado: celular real, Firefox (no instalado), Safari, GitHub Pages, recorrido solo con teclado.
- Pendiente: PR y merge de feat/phase-2-formulas (los hace el dueño del repo en GitHub).

## 2026-12-10 — ML Lab: cierre del PR #2 (Fase 2)
- Hecho: PR #2 (feat/phase-2-formulas) mergeado a main de Hsoja/ml-lab (5c509d7). Fase 2 cerrada.
- Verificado: main local y remoto en 5c509d7; el contenido importado pasa pytest 88/88 y las pruebas de Node.
- Siguiente: ML Lab pasa a ser un módulo de Hsoja/quant-lab (rama feat/ml-lab-module). La Fase 3 no se abre en ml-lab.
- Pendiente: aprobación para push, PR y merge de la migración.

## 2026-12-10 — ML Lab integrado a Quant Lab
- Hecho: ML Lab entró a quant-lab como módulo (PR #12, merge 66381d2).
- Hecho: la cadena verificador-v2 se fusionó a main (PR #11, 2ba93c1).
- Hecho: ruleset proteger-main activo.
- Hecho: CI de seguridad con gitleaks (PR #7, 4fdb793).
- Hecho: gráficas con profundidad, movimiento y lectura al tocar (PR #16, e770174).
- Decisión: Hsoja/ml-lab se archivará con un README que apunta a quant-lab.
- Pendiente: Dependabot #13 (anthropic, salto mayor, requiere pruebas), #14 y #15.
- Pendiente: purga de commits viejos con GitHub Support.
- Pendiente: revisión en navegador y celular real.

## 2026-12-10 — ML Lab: Fase 3 (Árboles), en revisión
- Hecho: árbol CART (Gini), bosque con semilla, boosting, página trees.html y ejemplo de 6 filas documentado en docs/temario.md.
- Verificado: pytest 155 (1 omitida) y 180, Node OK, bandit, pip-audit y gitleaks limpios.
- Decisión: las cifras de MSE del Manual quedan "no verificado"; en la demo de sobreajuste el bosque no mejora al árbol y así se muestra.
- No verificado: celular real, Firefox, Safari, GitHub Pages, semgrep, uso manual de la página.
- Pendiente: replicar el ejemplo desde un clon limpio, PR y merge (los hace quien mantiene el repo).

## 2026-12-10 — ML Lab: Fase 4 (Playground), en revisión
- Hecho: lector estricto de CSV, K-Means, Isolation Forest, página playground.html y ejemplo de 6 filas en docs/temario.md.
- Verificado: pytest 155 (1 omitida) y 314, Node OK, bandit, pip-audit, gitleaks y Chrome headless con archivos hostiles.
- Corregido: un tope de JavaScript sin prueba que lo vigilara.
- No verificado: celular real, Firefox, Safari, GitHub Pages, semgrep.
- Pendiente: replicar el ejemplo desde un clon limpio, PR y merge (los hace quien mantiene el repo).

## 2026-12-10 — ML Lab: Fase 5, bloque técnico, en revisión
- Hecho: accesibilidad, rótulos, metadatos, pruebas comunes de las páginas, README de ML Lab y lista de 27 puntos.
- Corregido: desborde numérico en la regresión lineal, texto pequeño en un gráfico y tablas sin acceso por teclado.
- No verificado: celular real, Safari, Firefox, lector de pantalla, semgrep, ZAP y puntos 14, 23, 25 y 26 de la lista.
- Pendiente: PR y merge; el bloque público (Pages, portafolio, demo y post) se decide paso a paso.

## 2026-12-10 — Pausa hasta la próxima semana: estado
- Fases 3 y 4: fusionadas en `main`.
- Fase 5, Bloque A: en la rama `feat/ml-fase-5-pulido`, **sin fusionar**. Falta PR y merge.
- Fase 5, Bloque B (publicar en Pages, portafolio, demo, LinkedIn): **sin ejecutar**. ML Lab no está publicado.
- Decisión pendiente: el nombre de pila que aparece en `SPEC.md:362` y `SECURITY_REPORT.md:103`.
- Bloquean publicar hasta cerrarlos o aceptarlos: puntos 23, 25 y 26 de la lista de 27. El punto 14 sigue no verificado.

Pendientes:
- [ ] Probar en celular real (NO VERIFICADO)
- [ ] Probar en Firefox (NO VERIFICADO)
- [ ] Probar en Safari (NO VERIFICADO)
- [ ] Probar con lector de pantalla (NO VERIFICADO)
- [ ] `semgrep` (NO VERIFICADO)
- [ ] OWASP ZAP (NO VERIFICADO)
- [ ] Dependabot: fusionar #14 y #15; no fusionar #13 (sin APIs)
- [ ] Archivar `ml-lab`
- [ ] Pedir a GitHub Support la purga de commits viejos
- [ ] Evaluador Financiero con datos verificados: fase aparte, primero el plan
