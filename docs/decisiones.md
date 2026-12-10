# Decisiones

| Fecha | Decisión | Por qué |
| --- | --- | --- |
| 2026-12-09 | MODO A (solo frontend estático) hasta la Fase 3 | Sin servidor: menos superficie de ataque |
| 2026-12-09 | Estructura exacta del Manual (sección 4); .gitkeep solo en frontend/assets | Git no guarda carpetas vacías |
| 2026-12-09 | NumPy antes que scikit-learn | Entender y probar cada modelo a mano primero |
| 2026-12-09 | Commits con correo noreply de GitHub, autor Hsoja | Privacidad |
| 2026-12-09 | Sin .github/ (CI) todavía | Carpeta fuera de la estructura oficial; requiere OK |
| 2026-12-09 | Fase 2: Neural Network con tipo propio ("red neuronal"); 5 tarjetas sin slider son estáticas | El Manual solo lista 4 tipos y no ubica a Neural Network; las tarjetas interactivas son 4 |
| 2026-12-09 | Fase 2: cada ejemplo numérico estático se verifica con un test o script, no solo a mano | Calidad: todo número mostrado debe poder replicarse |
| 2026-12-09 | Fase 2: fórmulas copiadas exactas de la sección 2 del Manual; gráfico de descenso de gradiente en SVG propio y con prefers-reduced-motion | Sin librerías externas; accesibilidad |
| 2026-12-09 | Fase 2: el test recalcula el hash de la CSP cuando cambia formulas.js y falla si no coincide | Evita CSP rota en silencio |
| 2026-12-09 | Fase 2 no se abre hasta "aprobado Fase 1"; luego rama feat/phase-2-formulas desde main actualizado, sin encadenar PRs | Una fase a la vez |
| 2026-12-09 | .gitattributes en la raíz con `* text=auto eol=lf` | Con autocrlf en Windows, neuron.js quedaba en CRLF y el hash SHA-256 de la CSP/SRI (calculado sobre LF, como lo sirve GitHub Pages) no coincidía |
| 2026-12-09 | CSP con `script-src 'self'` sin hash ni SRI; lista fija de scripts en los tests (hoy solo `js/neuron.js`); se añade `connect-src 'none'` | CSP3 exige que el hash y `integrity` vayan juntos para scripts externos, y Chrome bloquea el SRI en `file://` (el script no corría con doble clic). Protección que queda: sin scripts inline, ni manejadores `onclick`/`onload`, ni scripts externos, ni `unsafe-inline`/`unsafe-eval`; `connect-src`, `base-uri` y `form-action` en `'none'`; tests que fallan si se añade un script fuera de la lista. Riesgo residual: `'self'` permitiría otro script del mismo origen (mitigado por la lista fija y por no haber subidas ni innerHTML). Reconsiderar SRI + hash si algún día se agrega un script externo. Firefox, Safari y GitHub Pages: no verificado |
| 2026-12-10 | Fase 3: árbol CART con Gini; entropía solo como comparación. Empates: menor índice de variable y luego menor umbral; hoja empatada = "No" | Resultado único y replicable a mano |
| 2026-12-10 | Bosque con muestras de semilla fija (mulberry32, semilla 42), sin sorteo de variables | Python y JavaScript dan lo mismo; solo hay dos variables |
| 2026-12-10 | El gráfico de MSE usa el ejemplo propio (x 1–4, y 2,4,8,10, tasa 0.5). Las cifras del Manual 0.0102 (m=0) y 0.0007 (m=14) quedan como **no verificado** y no se muestran | El Manual no incluye los datos que las producen |
| 2026-12-10 | La demostración de sobreajuste muestra el resultado real: árbol y bosque aciertan 11 de 12 puntos nuevos | No se ajustan datos inventados para que el bosque parezca mejor |
| 2026-12-10 | Fase 4: ML Lab hace solo el Playground (Módulo 3: K-Means e Isolation Forest con un CSV de ejemplo, MODO A). Difiere del Manual, que pone el Evaluador Financiero en la Fase 4; el Evaluador va en una fase aparte en el núcleo de Quant Lab | El Evaluador usa datos verificados y ya vive en Quant Lab; el Playground trabaja solo con datos de ejemplo, no verificados |
| 2026-12-10 | Playground: solo K-Means (inicio por fila más lejana) e Isolation Forest (100 árboles, semilla 42, c(n) con suma armónica exacta). Umbral de rareza 0.6, ajustable y sin fuente | Resultados repetibles y calculables a mano; no hace falta etiquetar datos |
| 2026-12-10 | El CSV se lee con reglas estrictas y se rechaza entero ante cualquier fallo; ejemplo fijo en el script y selector de archivo local | Sin servidor ni red; no se interpreta un dato dudoso |
| 2026-12-10 | Fase 5: no se añade script anti-iframe; `semgrep` y OWASP ZAP quedan **no verificado**; los guiones de lanzamiento no se guardan en el repo | Páginas sin cuentas ni acciones; las dos herramientas exigen instalar y descargar o levantar un servidor |
