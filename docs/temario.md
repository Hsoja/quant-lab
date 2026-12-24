# ML LAB — MANUAL MAESTRO

> Nota: la bitácora ya no se copia al repo. Donde este manual menciona `notion-log.md`, se anota solo en Notion (privado).
## Proyecto de Ingeniería en Software | Machine Learning que se entiende y se verifica

**Versión:** V1.0 — Manual Maestro
**Objetivo:** Construir un laboratorio interactivo de ML donde cada modelo se explica, se visualiza y se aplica a un activo real con datos verificados.
**Regla de oro:** Separar SIEMPRE dato verificado con cita de predicción simulada. Si no hay fuente, escribir `no verificado`. Nunca inventar datos.

---

## 1. VISIÓN DEL PROYECTO

ML Lab no es un tutorial copiado. Es una plataforma con 3 capas:

1. **Aprender:** El usuario entiende 1 modelo moviendo sliders y viendo fórmulas.
2. **Comparar:** El usuario compara modelos con los mismos datos.
3. **Decidir:** El usuario evalúa un activo real con tabla pasa / no pasa + probabilidad + cita exacta.

**Ejemplo ancla que debe funcionar desde el día 1:**
Neurona del gym: inputs [0.9, 0.7, 0.2], pesos [2.5, 2.0, -3.5], bias -1.6, z = 1.35, sigmoide = 79% "ir al gym". Si piernas sube a 0.9, resultado cae a 25% "rest day".

**Stack oficial:**
- Frontend: HTML / CSS / JS puro, GitHub Pages, mobile-first, fondo blanco, azul claro, letras negras, estilo limpio tipo Apple Mexico.
- Backend / Lógica: Python 3.11+, NumPy primero, scikit-learn después solo cuando el modelo base ya funcione en NumPy.
- Datos: FRED, Bank of Canada, EDGAR. Nada más sin aprobación.
- Documentación: Notion (bitácora) + `docs/` en repo + README.md.
- Control: GitHub, commits pequeños, un módulo a la vez.

---

## 2. BANCO DE CONOCIMIENTO YA GUARDADO (NO VOLVER A INVESTIGAR)

### Video 1 y 2 — Las 9 fórmulas de ML
Naive Bayes, Perceptron, Linear Regression, KNN, Neural Network, PCA, SVM, Gradient Descent, Logistic Regression.
Fórmulas exactas:
- Naive Bayes: P(C|x) ∝ P(C) ∏ P(xi|C)
- Perceptron: f(x) = sign(sum wi xi + w0)
- Linear Regression: f(x) = sum wi xi + b
- KNN: D = sqrt(sum (xik - xjk)^2), probar k=3 y k=5
- Neural Network: f(x) = sigma(sum wi xi + b) por capa
- PCA: Av = λv, f(x) = v^T (x - x̄)
- SVM: f(x) = sign(sum αi yi K(xi,x) + b), Kernel RBF K = exp(-||xi-xj||^2 / 2σ^2)
- Gradient Descent: θt+1 = θt - η ∇L(θt)
- Logistic Regression: P(y=1|x) = 1 / (1 + e^-z)

### Video 3 — 1 Neurona (Bloque Base)
z = sum(w*x) + b, sigmoide = 1/(1+e^-z). Aprender = encontrar 4 números (3 pesos + 1 bias). GPT-3 = 175 mil millones de esos números. Código de referencia en NumPy de 10 líneas.

### Video 4 — 9 Tipos de Árboles
ID3 (Information Gain, Entropía H = -sum p log2 p), C4.5 (Gain Ratio), CART (Gini = 1 - sum pk^2, splits binarios), CHAID (Chi-Square χ² = sum (O-E)^2/E), Regression Tree (minimizar MSE), Random Forest (Bagging + voto mayoritario), Gradient Boosting (corregir residuales r = y - Fm-1), XGBoost (Gain 2nd-order + regularización λ, γ), Isolation Forest (score s = 2^(-E[h(x)]/c(n)), detectar outliers).

### Video 5 — 8 Esenciales + Cheat Sheet para elegir
- Regresión (número): Linear Regression, Logistic Regression
- Clasificación (sí/no): KNN, SVM, Decision Tree, Random Forest, Gradient Boosting
- Clustering (sin etiquetas): K-Means (K=3, asignar al centroide más cercano, mover centroides)
- Warnings: escalar inputs para KNN/SVM, árboles profundos sobre-ajustan, K-Means requiere elegir K antes.

---

## 3. PRINCIPIOS NO NEGOCIABLES (CALIDAD, SEGURIDAD, CONFIANZA, UTILIDAD)

### Calidad
1. Un módulo a la vez. No avanzar al siguiente hasta que el anterior pase tests.
2. Primero prototipo pequeño en NumPy puro, luego sklearn. Nunca al revés.
3. Cada modelo debe tener: fórmula visible, ejemplo numérico que se puede replicar a mano, visual interactivo, test con número esperado.
4. Código limpio: funciones cortas, nombres claros en inglés, comentarios en español sencillo.
5. Mobile-first. Si no se ve bien en celular, no está terminado.

### Seguridad
1. TODO local primero. Sin backend en servidor, sin llaves expuestas, sin datos personales.
2. Nunca pedir ni guardar: contraseñas, tokens, llaves de API en el repo, datos bancarios, información del usuario.
3. Si una API requiere llave, usar variable de entorno `.env` y `.gitignore`. Nunca subir `.env` a GitHub.
4. Validar TODOS los inputs del usuario: rango 0-1 para sliders, K > 0, datos no vacíos, sin NaN. Si el input es inválido, mostrar mensaje claro, no romper la app.
5. Sin `eval()`, sin `innerHTML` con input del usuario, sin cargar scripts externos no verificados.
6. Dependencias mínimas. Revisar cada librería antes de agregarla.
7. Antes de cada commit: revisar que no haya secretos, ni datos inventados, ni links rotos.

### Confianza / Verificación
1. Todo dato financiero debe tener: fuente (FRED / BoC / EDGAR), fecha, sección / tabla, frase o valor exacto citado.
2. Si no hay fuente, mostrar `no verificado` en rojo / ámbar. Nunca inventar un número para que se vea bonito.
3. Separar visualmente en la UI: [DATO VERIFICADO ✅ con cita] vs [PREDICCIÓN SIMULADA 🧪 con modelo + parámetros].
4. Cada predicción debe mostrar: modelo usado, parámetros (ej: K=3, η=0.1, profundidad=3), y métrica (MSE, Accuracy, etc.).
5. Nunca decir "compra" / "vende". Decir "probabilidad / riesgo / grupo / anomalía según modelo X". El usuario decide con su asesor.

### Utilidad
1. Cada pantalla debe responder 1 pregunta en 10 segundos.
2. Explicación en español sencillo, como para alguien que no sabe nada, con analogía + fórmula + ejemplo.
3. Cada módulo termina con "¿Qué aprendiste?" en 2 líneas + "¿Cuándo usarlo?" en 1 línea.
4. Todo debe funcionar sin internet para los módulos educativos (datos de ejemplo locales). Solo el Evaluador Financiero necesita internet para datos verificados.

---

## 4. ESTRUCTURA OFICIAL DEL REPO (NO CAMBIAR SIN APROBACIÓN)

```
ml-lab/
├── README.md
├── .gitignore
├── frontend/
│   ├── index.html              # Home + mapa de módulos
│   ├── css/style.css
│   ├── js/
│   │   ├── neuron.js
│   │   ├── formulas.js
│   │   ├── trees.js
│   │   └── evaluator.js
│   ├── neuron.html             # Módulo 0
│   ├── formulas.html           # Módulo 1
│   ├── trees.html              # Módulo 2
│   ├── evaluator.html          # Módulo 3
│   └── assets/
├── backend-python/
│   ├── requirements.txt
│   ├── models/
│   │   ├── neuron.py
│   │   ├── logistic.py
│   │   ├── linear.py
│   │   ├── knn.py
│   │   ├── tree.py
│   │   ├── forest.py
│   │   ├── boosting.py
│   │   ├── kmeans.py
│   │   └── pca.py
│   ├── data/
│   │   ├── fetch_verified.py
│   │   └── sample_data.csv
│   ├── evaluator.py
│   └── tests/
│       ├── test_neuron.py
│       ├── test_logistic.py
│       ├── test_trees.py
│       └── test_evaluator.py
├── notebooks/
│   ├── 01-neuron.ipynb
│   ├── 02-logistic.ipynb
│   └── 03-trees.ipynb
├── docs/
│   ├── temario.md
│   ├── decisiones.md
│   └── verificacion.md
└── notion-log.md               # Espejo de la bitácora de Notion
```

---

## 5. ROADMAP POR FASES (EJECUTAR EN ORDEN, UNO A UNO)

### FASE 0 — Setup y Notion (Día 1)
**Objetivo:** Repo limpio + bitácora lista.
Pasos:
1. Crear repo `ml-lab` en GitHub, público, con README vacío + .gitignore (Python, .env, __pycache__).
2. Crear estructura de carpetas vacía exactamente como en Sección 4.
3. Crear en Notion página `ML Lab — Bitácora` con tablas: Fases, Decisiones, Fuentes Verificadas, Bugs, Pendientes.
4. Escribir README con: qué es, para quién, cómo correrlo, regla de verificación, link a demo.
5. Criterio de salida: `python --version` funciona, `git status` limpio, Notion creada.
**No avanzar hasta que el usuario diga "aprobado Fase 0".**

### FASE 1 — Módulo 0: La Neurona (Semana 1)
**Objetivo:** Demo de 30 segundos que impresiona.
Pasos:
1. Backend: `models/neuron.py` con función `neuron(x, w, b)` + sigmoide. Test: inputs [0.9,0.7,0.2] debe dar 0.794. Test 2: piernas 0.9 debe dar ~0.25.
2. Frontend: `neuron.html` con 3 sliders (0-1), pesos visibles, cálculo de z en vivo, curva sigmoide con punto que se mueve, resultado en % + etiqueta "ir al gym / rest day".
3. Validación: sliders fuera de rango no rompen, valores NaN muestran error amigable.
4. Documentar en `docs/temario.md` la neurona con fórmula + ejemplo + código.
5. Criterio de salida: Usuario mueve slider y ve cambio instantáneo, test pasa, demo grabable en 40 seg.
**Mostrar borrador antes de ejecutar código final. Esperar aprobación.**

### FASE 2 — Módulo 1: Las 9 Fórmulas (Semana 1-2)
Pasos:
1. Crear 9 tarjetas, una por fórmula, con: nombre, tipo (regresión/clasificación/reducción/optimización), fórmula, analogía en 1 línea, "cuándo usarlo" en 1 línea.
2. Interactividad mínima por tarjeta: Linear Regression (mover puntos, ver línea), Logistic (mover z, ver sigmoide), KNN (mover punto, ver vecinos), Gradient Descent (ver cómo baja el error paso a paso).
3. Backend: `linear.py`, `logistic.py`, `knn.py` en NumPy puro + tests con números esperados.
4. Criterio de salida: Las 9 tarjetas se entienden sin leer documentación extra.

### FASE 3 — Módulo 2: Árboles (Semana 2)
Pasos:
1. Backend: `tree.py` (CART con Gini), `forest.py` (Random Forest con voto), `boosting.py` (Gradient Boosting con residuales).
2. Frontend: Visualizar árbol como "si... entonces..." + gráfico de MSE bajando: m=0 MSE 0.0102 → m=14 MSE 0.0007.
3. Mostrar sobre-ajuste: árbol profundo memoriza, bosque generaliza. Explicarlo con ejemplo.
4. Tests: Gini de ejemplo debe dar valor esperado, voto de bosque debe ser mayoritario.
5. Criterio de salida: Usuario puede explicar diferencia entre 1 árbol y bosque sin leer código.

### FASE 4 — Módulo 3: Evaluador Financiero + K-Means + Isolation Forest (Semana 3)
Pasos:
1. Backend: `kmeans.py` (K=3), `evaluator.py` que corre 4 modelos sobre el mismo dataset.
2. Data: `fetch_verified.py` con 1 fuente real (FRED o Bank of Canada) + fallback a `sample_data.csv` con etiqueta `datos de ejemplo, no verificados`.
3. Frontend: `evaluator.html` con selector de activo, tabla pasa / no pasa, probabilidad, grupo K-Means, anomalía, y cita exacta debajo de cada dato verificado.
4. Seguridad: Validar activo, no permitir inyección, no guardar datos del usuario.
5. Criterio de salida: Evaluar 1 activo real y mostrar cita + predicción separadas, sin decir "compra/vende".

### FASE 5 — Pulido, Portafolio y Lanzamiento (Semana 3-4)
Pasos:
1. Revisión de seguridad completa: buscar secretos, .env, inputs sin validar, links rotos.
2. Revisión de accesibilidad: contraste, tamaño de texto, funciona en móvil.
3. Publicar en GitHub Pages, probar en celular real.
4. Agregar tarjeta a Portfolio (ciudad) con link a demo + repo.
5. Grabar demo 40 seg + post LinkedIn: qué aprendiste, qué modelo usaste, link.
6. Actualizar Notion: lecciones aprendidas, qué escalar en V2.

### ESCALABILIDAD FUTURA (NO HACER AHORA, SOLO DEJAR PREPARADO)
- V2: Comparador de 2 activos.
- V3: Portafolio con distribución por perfil.
- V4: PCA para reducir indicadores + XGBoost en producción.
- V5: API / endpoint local para que otros usen el evaluador.
Cada V es una nueva fase, no reescribir V1.

---

## 6. CÓMO TRABAJAR CON NOTION (BITÁCORA OBLIGATORIA)

Después de CADA fase, Claude Code debe actualizar:
1. **Notion → ML Lab — Bitácora → Tabla Fases:** Fase, fecha, qué se hizo, qué se aprobó, qué quedó pendiente.
2. **Tabla Decisiones:** Qué se decidió y por qué (ej: "Usamos NumPy antes que sklearn porque...").
3. **Tabla Fuentes Verificadas:** Fuente, fecha, tabla/sección, valor citado, link.
4. **Tabla Bugs:** Bug, cómo se reprodujo, cómo se arregló.
5. **Archivo `notion-log.md` en repo:** Espejo resumido de lo anterior, para que GitHub también tenga historia.

Regla: Si no está en Notion, no cuenta como hecho.

---

## 7. PROMPT MAESTRO PARA CLAUDE CODE (BACKEND + ESTRUCTURA)

> Copia este prompt completo y pégalo en Claude Code. No lo resumas.

```
Eres mi ingeniero senior de software para el proyecto ML Lab. Trabajamos con el Manual Maestro que está en docs/temario.md y en este prompt.

CONTEXTO:
Estamos construyendo ML Lab: laboratorio interactivo de ML con 4 módulos (0 Neurona, 1 Las 9 Fórmulas, 2 Árboles, 3 Evaluador Financiero). Stack: Frontend HTML/CSS/JS puro en GitHub Pages, Backend Python 3.11+ con NumPy primero y sklearn después. Datos verificados solo de FRED, Bank of Canada, EDGAR. Si no hay fuente, muestra "no verificado". Nunca inventes datos.

REGLAS NO NEGOCIABLES:
1. Trabaja UNA fase a la vez, en orden: Fase 0 → Fase 1 → Fase 2 → Fase 3 → Fase 4 → Fase 5. Nunca saltes fases.
2. Antes de escribir código, muéstrame el borrador / plan de esa fase y espera mi aprobación con "aprobado". Solo después ejecuta.
3. Código limpio, funciones cortas, nombres en inglés, comentarios en español sencillo.
4. Primero prototipo pequeño en NumPy puro, luego sklearn. Para la neurona, el test debe dar: inputs [0.9,0.7,0.2], pesos [2.5,2.0,-3.5], bias -1.6 → z=1.35 → sigmoide 0.794. Si piernas sube a 0.9, debe dar ~0.25.
5. SEGURIDAD: Todo local. Sin secretos en repo. Usa .env + .gitignore para llaves. Valida TODOS los inputs (rango, NaN, vacíos). Sin eval(), sin innerHTML con input del usuario, sin scripts externos no verificados. Revisa secretos antes de cada commit.
6. CONFIANZA: Cada dato financiero debe tener fuente, fecha, tabla/sección y cita exacta. Separa visualmente DATO VERIFICADO ✅ de PREDICCIÓN SIMULADA 🧪. Nunca digas "compra/vende", di probabilidad / riesgo / grupo / anomalía según modelo X + parámetros.
7. CALIDAD: Cada modelo debe tener test con número esperado. Cada fase debe tener criterio de salida cumplido antes de pasar a la siguiente.
8. NOTION: Después de cada fase, actualiza la bitácora en Notion (Fases, Decisiones, Fuentes Verificadas, Bugs, Pendientes) y actualiza el archivo notion-log.md en el repo como espejo.
9. EFICIENCIA: Commits pequeños, mensajes claros, no reescribas todo el proyecto. Prototipo pequeño antes de código real.
10. ESTRUCTURA: Respeta exactamente la estructura de carpetas del Manual Maestro. No crees carpetas nuevas sin avisar.

EMPEZAMOS AHORA:
Empieza con FASE 0 — Setup y Notion. Muéstrame el plan de Fase 0, la estructura de carpetas que vas a crear, el contenido del README y el .gitignore. No escribas código todavía. Espero mi aprobación.
```

---

## 8. PROMPT MAESTRO PARA CLAUDE EN LA APP (DISEÑO)

> Copia este prompt completo y pégalo en Claude App (la app, no Code). Este Claude solo hace diseño, no backend.

```
Eres mi diseñador UI/UX senior para el proyecto ML Lab. Solo haces diseño, no backend, no Python.

ESTILO OFICIAL (NO CAMBIAR):
- Fondo blanco puro, acentos azul claro (#E6F0FF, #3B82F6), letras negras, tipografía limpia y legible.
- Estilo limpio tipo Apple Mexico: mucho aire, tarjetas con bordes suaves, ordenado, mobile-first.
- Nada de fondo oscuro, nada de neón, nada de clutter. Cada pantalla responde 1 pregunta en 10 segundos.
- Animaciones suaves y con propósito: sliders que mueven la curva, puntos que se mueven, error que baja. Nada que distraiga del contenido.
- En móvil debe verse perfecto. En desktop, centrado, máximo 1100px de ancho.

PÁGINAS QUE DEBES DISEÑAR, EN ORDEN:
1. index.html — Home: título "ML Lab", subtítulo "Machine Learning que se entiende", mapa visual de 4 módulos con tarjetas clicables (0 Neurona, 1 Las 9 Fórmulas, 2 Árboles, 3 Evaluador).
2. neuron.html — Módulo 0: 3 sliders (Dormí, Motivación, Piernas), visual de neurona con pesos, cálculo de z en vivo, curva sigmoide con punto que se mueve, resultado grande en % + etiqueta "ir al gym / rest day".
3. formulas.html — Módulo 1: Grid de 9 tarjetas, cada una con nombre, tipo, fórmula, analogía en 1 línea, botón "Probar".
4. trees.html — Módulo 2: Visual de árbol "si... entonces...", gráfico de MSE bajando, comparador 1 árbol vs Bosque.
5. evaluator.html — Módulo 3: Selector de activo, tabla pasa / no pasa, probabilidad, grupo K-Means, anomalía, y debajo de cada dato verificado su cita exacta. Separación visual clara: DATO VERIFICADO ✅ (fondo verde muy claro) vs PREDICCIÓN SIMULADA 🧪 (fondo azul muy claro).

REGLAS DE DISEÑO:
- Muéstrame primero el boceto / mockup en texto + estructura HTML propuesta. Espera mi aprobación antes de dar código final.
- Cada pantalla debe tener: título claro, explicación en español sencillo como para un niño de 12 años, fórmula visible, visual interactivo, y pie con "Qué aprendiste" en 2 líneas.
- Accesibilidad: contraste alto, botones grandes, texto mínimo 16px.
- No inventes datos financieros. Usa datos de ejemplo con etiqueta "ejemplo".
- Dame el código HTML/CSS/JS listo para pegar en frontend/, con archivos separados: css/style.css y js/[nombre].js, sin mezclar todo en un solo archivo gigante.

EMPEZAMOS AHORA:
Diseña solo la página index.html + neuron.html. Muéstrame el boceto y la estructura. No diseñes las otras 3 todavía. Espero mi aprobación.
```

---

## 9. CHECKLIST FINAL ANTES DE PUBLICAR (CLAUDE CODE DEBE VERIFICAR)

- [ ] Todos los tests pasan
- [ ] La neurona da 79% con los números del video
- [ ] Ningún secreto en repo (revisar .env, git history)
- [ ] Todos los inputs validados
- [ ] Todos los datos financieros tienen cita o dicen "no verificado"
- [ ] Separación visual verificado vs simulado
- [ ] Funciona en móvil real, no solo en simulador
- [ ] README completo + demo link funciona
- [ ] Notion actualizada + notion-log.md actualizado
- [ ] Portfolio actualizado con link

---

## 10. QUÉ HACER SI CLAUDE SE ATORA

1. Volver al Manual Maestro, no inventar una nueva arquitectura.
2. Reducir alcance: si un módulo es muy grande, dividirlo en 2 mini-fases.
3. Pedir borrador antes de código. Si el borrador no se entiende, no ejecutar.
4. Si un dato no se puede verificar, marcarlo como "no verificado" y seguir, no bloquear el proyecto.
5. Guardar todo en Notion aunque sea parcial. Mejor avance documentado que avance perfecto sin documentar.

---

**Fin del Manual Maestro — ML Lab V1.0**

---

## NOTA DE SEGURIDAD DEL PROYECTO (agregada en Fase 0)

MODO A hasta la Fase 3; no apliques MODO B sin aprobación; usa ml-seguro y backend-seguro-checklist.

---

## MÓDULO 0 — LA NEURONA (documentado en Fase 1)

**Analogía:** ¿voy al gym? Cada señal (dormí, motivación, piernas cansadas) tiene un peso; la neurona suma y decide.

**Fórmula:** `z = Σ (w·x) + b` y `sigmoide(z) = 1 / (1 + e^-z)`.

**Ejemplo a mano:** x = [0.9, 0.7, 0.2], w = [2.5, 2.0, -3.5], b = -1.6
→ z = 2.25 + 1.40 - 0.70 - 1.60 = **1.35** → sigmoide = **0.794** (79 % "ir al gym").
Con piernas = 0.9: z = -1.10 → sigmoide = **0.250** (25 % "rest day").

**Código (NumPy, `backend-python/models/neuron.py`):**
```python
z = float(np.dot(w, x) + b)
p = 1.0 / (1.0 + np.exp(-z))
```

**Validación:** señales entre 0 y 1, sin NaN/inf, sin vacíos, misma longitud que los pesos.
**Tests:** `backend-python/tests/test_neuron.py` (números esperados + pruebas estáticas del frontend).

---

## MÓDULO 2 — ÁRBOLES (documentado en Fase 3)

> 🧪 **Ejemplo, no verificado.** Todos los datos de este módulo son inventados para aprender.
> La prueba `test_document_matches_the_code` falla si las tablas de aquí dejan de coincidir con el código.

### Conjunto fijo de 6 filas

| Fila | Sueño (h) | Cansancio | ¿Va al gym? |
|---|---|---|---|
| 1 | 8 | 2 | Sí |
| 2 | 7 | 3 | Sí |
| 3 | 8 | 8 | No |
| 4 | 4 | 2 | No |
| 5 | 6 | 4 | Sí |
| 6 | 7 | 9 | No |

### Reglas del cálculo

- p = fracción de "Sí" en un grupo. **Gini** = 1 − (p² + (1 − p)²).
- **Entropía** H = −(p·log₂p + (1 − p)·log₂(1 − p)). Un término con probabilidad 0 vale 0.
- Los umbrales son puntos medios entre valores distintos consecutivos. Izquierda: `≤`; derecha: `>`.
- Impureza de un corte = (nᵢ·Iᵢ + n𝒹·I𝒹) / (nᵢ + n𝒹).
- Empate: gana la variable de menor índice (sueño antes que cansancio) y luego el umbral menor.
- Hoja con las clases empatadas: predice "No".

### Valores de grupo que se repiten (Sí/No)

| Grupo | Gini | Entropía |
|---|---|---|
| 0/1, 0/2, 3/0, 2/0 o 1/0 (puro) | 0 | 0 |
| 1/1 o 2/2 | 1 − (0.25 + 0.25) = 0.5 | 1 |
| 2/1 o 1/2 | 1 − (4/9 + 1/9) = 0.4444 | (2/3)(0.584963) + (1/3)(1.584963) = 0.9183 |
| 3/1 | 1 − (0.5625 + 0.0625) = 0.375 | (0.75)(0.415037) + (0.25)(2) = 0.8113 |
| 3/2 | 1 − (0.36 + 0.16) = 0.48 | (0.6)(0.736966) + (0.4)(1.321928) = 0.9710 |

### Paso 1: la raíz (3 Sí, 3 No)

Gini = 1 − (0.5² + 0.5²) = **0.5**. Entropía = **1**.

Valores de sueño: 4, 6, 7, 8 → umbrales 5, 6.5, 7.5. Valores de cansancio: 2, 3, 4, 8, 9 → umbrales 2.5, 3.5, 6, 8.5.

| Corte (raíz) | Filas izquierda | Filas derecha | Cuenta del Gini | Cuenta de la entropía |
|---|---|---|---|---|
| sueño ≤ 5 | 4 | 1,2,3,5,6 | (1·0 + 5·0.48)/6 | (1·0 + 5·0.9710)/6 |
| sueño ≤ 6.5 | 4,5 | 1,2,3,6 | (2·0.5 + 4·0.5)/6 | (2·1 + 4·1)/6 |
| sueño ≤ 7.5 | 2,4,5,6 | 1,3 | (4·0.5 + 2·0.5)/6 | (4·1 + 2·1)/6 |
| cansancio ≤ 2.5 | 1,4 | 2,3,5,6 | (2·0.5 + 4·0.5)/6 | (2·1 + 4·1)/6 |
| cansancio ≤ 3.5 | 1,2,4 | 3,5,6 | (3·0.4444 + 3·0.4444)/6 | (3·0.9183 + 3·0.9183)/6 |
| cansancio ≤ 6 | 1,2,4,5 | 3,6 | (4·0.375 + 2·0)/6 | (4·0.8113 + 2·0)/6 |
| cansancio ≤ 8.5 | 1,2,3,4,5 | 6 | (5·0.48 + 1·0)/6 | (5·0.9710 + 1·0)/6 |

| Corte (raíz) | Izq. Sí/No | Der. Sí/No | Gini | Entropía |
|---|---|---|---|---|
| sueño ≤ 5 | 0/1 | 3/2 | 0.4000 | 0.8091 |
| sueño ≤ 6.5 | 1/1 | 2/2 | 0.5000 | 1.0000 |
| sueño ≤ 7.5 | 2/2 | 1/1 | 0.5000 | 1.0000 |
| cansancio ≤ 2.5 | 1/1 | 2/2 | 0.5000 | 1.0000 |
| cansancio ≤ 3.5 | 2/1 | 1/2 | 0.4444 | 0.9183 |
| cansancio ≤ 6 | 3/1 | 0/2 | 0.2500 | 0.5409 |
| cansancio ≤ 8.5 | 3/2 | 0/1 | 0.4000 | 0.8091 |

Gana **cansancio ≤ 6** (menor Gini). Ganancia de información = 1 − 0.5409 = **0.4591**.

### Paso 2: rama izquierda (filas 1, 2, 4, 5: 3 Sí, 1 No; Gini 0.375, entropía 0.8113)

| Corte (rama) | Filas izquierda | Filas derecha | Cuenta del Gini | Cuenta de la entropía |
|---|---|---|---|---|
| sueño ≤ 5 | 4 | 1,2,5 | (1·0 + 3·0)/4 | (1·0 + 3·0)/4 |
| sueño ≤ 6.5 | 4,5 | 1,2 | (2·0.5 + 2·0)/4 | (2·1 + 2·0)/4 |
| sueño ≤ 7.5 | 2,4,5 | 1 | (3·0.4444 + 1·0)/4 | (3·0.9183 + 1·0)/4 |
| cansancio ≤ 2.5 | 1,4 | 2,5 | (2·0.5 + 2·0)/4 | (2·1 + 2·0)/4 |
| cansancio ≤ 3.5 | 1,2,4 | 5 | (3·0.4444 + 1·0)/4 | (3·0.9183 + 1·0)/4 |

| Corte (rama) | Izq. Sí/No | Der. Sí/No | Gini | Entropía |
|---|---|---|---|---|
| sueño ≤ 5 | 0/1 | 3/0 | 0.0000 | 0.0000 |
| sueño ≤ 6.5 | 1/1 | 2/0 | 0.2500 | 0.5000 |
| sueño ≤ 7.5 | 2/1 | 1/0 | 0.3333 | 0.6887 |
| cansancio ≤ 2.5 | 1/1 | 2/0 | 0.2500 | 0.5000 |
| cansancio ≤ 3.5 | 2/1 | 1/0 | 0.3333 | 0.6887 |

Gana **sueño ≤ 5** (Gini 0). La rama derecha de la raíz (filas 3 y 6) ya es pura: "No".

### Árbol y predicciones

- Si cansancio > 6 → No.
- Si cansancio ≤ 6 y sueño ≤ 5 → No.
- Si cansancio ≤ 6 y sueño > 5 → Sí.

| Sueño | Cansancio | Árbol | Bosque (votos árbol 1, 2, 3) |
|---|---|---|---|
| 8 | 2 | Sí | Sí (Sí, Sí, Sí) |
| 4 | 3 | No | No (No, No, No) |
| 6 | 7 | No | No (No, No, Sí) |

### Bosque: semilla 42, 3 árboles, profundidad 2

Generador `mulberry32`; cada fila sorteada es `floor(u × 6) + 1` y un solo flujo alimenta los árboles en orden.

| Árbol | Valores u | Filas sorteadas | Primera pregunta |
|---|---|---|---|
| 1 | 0.601104 0.448291 0.852466 0.669734 0.174814 0.526593 | 4,3,6,5,2,4 | sueño ≤ 5 |
| 2 | 0.273228 0.624745 0.865475 0.472317 0.249924 0.882059 | 2,4,6,3,2,6 | cansancio ≤ 5.5 |
| 3 | 0.745738 0.307002 0.197254 0.500729 0.686612 0.610621 | 5,2,2,4,5,4 | sueño ≤ 5 |

Es un bosque simplificado (bagging): sortea filas, no variables.

### Boosting: x = 1, 2, 3, 4; y = 2, 4, 8, 10; tasa 0.5

F₀ = media de y = 6. MSE = suma de (y − F)² / 4. Cada paso usa el corte con menor suma de errores al cuadrado de los residuos.

| m | Predicciones | Residuos | MSE |
|---|---|---|---|
| 0 | 6, 6, 6, 6 | −4, −2, 2, 4 | 10 |
| 1 | 4.5, 4.5, 7.5, 7.5 | −2.5, −0.5, 0.5, 2.5 | 3.25 |
| 2 | 3.75, 3.75, 8.25, 8.25 | −1.75, 0.25, −0.25, 1.75 | 1.5625 |

En los dos pasos el corte es x ≤ 2.5; las medias de los lados son ∓3 (paso 1) y ∓1.5 (paso 2).

### Memorizar o generalizar

Regla: "va si cansancio ≤ 5". 12 filas de entrenamiento con una mal etiquetada (sueño 7, cansancio 3 → "No") y 12 puntos nuevos en cuadrícula, definidos antes de correr los modelos (están en `frontend/js/trees.js`).

| Modelo | Entrenamiento | Puntos nuevos |
|---|---|---|
| Árbol de profundidad 4 | 12 de 12 | 11 de 12 |
| Bosque de 15 árboles | 12 de 12 | 11 de 12 |

En este ejemplo el bosque **no** generaliza mejor que el árbol. No se cambiaron los datos para forzarlo.

### Replicar desde un clon limpio

```bash
git clone https://github.com/Hsoja/quant-lab && cd quant-lab
git switch feat/ml-fase-3-arboles   # mientras el PR no esté fusionado
python -m venv .venv && . .venv/bin/activate   # en Windows: .venv\Scripts\activate
pip install -r requirements.txt -r backend-python/requirements.txt
pytest tests
pytest backend-python/tests
node frontend/js/trees.test.js
```

---

## MÓDULO 3 — PLAYGROUND (documentado en Fase 4)

> 🧪 **Ejemplo, no verificado.** Los datos son inventados. Los grupos y las puntuaciones son resultados de un modelo.
> `test_playground.py` falla si las tablas de aquí dejan de coincidir con el código.
> A diferencia del Manual (apartado 5), el Evaluador Financiero no está en esta fase.

### Las 6 filas del ejemplo

| Fila | x | y |
|---|---|---|
| 1 | 1 | 2 |
| 2 | 2 | 1 |
| 3 | 8 | 8 |
| 4 | 9 | 9 |
| 5 | 10 | 10 |
| 6 | 16 | 15 |

Son las de `backend-python/data/sample_data.csv`.

### K-Means a mano (K = 2, sin escalar)

Centro 1 = fila 1. Centro 2 = la fila más lejana de la 1: la fila 6 (distancia² = 15² + 13² = 394).
distancia² = (x − cx)² + (y − cy)². Cada fila va al centro más cercano (empate: el primero) y cada centro pasa a ser el promedio de sus filas.

| Vuelta | Centro 1 | Centro 2 | Grupos de las filas 1–6 |
|---|---|---|---|
| 1 | 1; 2 | 16; 15 | 111222 |
| 2 | 3.6667; 3.6667 | 11.6667; 11.3333 | 112222 |
| 3 | 1.5; 1.5 | 10.75; 10.5 | 112222 |

Distancia² al centro 1 / al centro 2:

| Fila | Vuelta 1 | Vuelta 2 | Vuelta 3 |
|---|---|---|---|
| 1 | 0 / 394 | 9.89 / 200.89 | 0.50 / 167.31 |
| 2 | 2 / 392 | 9.89 / 200.22 | 0.50 / 166.81 |
| 3 | 85 / 113 | 37.56 / 24.56 | 84.50 / 13.81 |
| 4 | 113 / 85 | 56.89 / 12.56 | 112.50 / 5.31 |
| 5 | 145 / 61 | 80.22 / 4.56 | 144.50 / 0.81 |
| 6 | 394 / 0 | 280.56 / 32.22 | 392.50 / 47.81 |

En la vuelta 3 no cambia ningún grupo y termina. Suma final de distancias² = **68.75**.

Otras reglas: un grupo vacío conserva su centro; tope de 100 vueltas; con K = 3 el tercer centro es la fila 3, porque las filas 3 y 4 empatan a distancia² 85.

### Escalado z

z = (valor − media) / desviación poblacional. Si una columna es constante, su z es 0.
Columna x: media 7.6667, desviación 5.0553, z = −1.3188, −1.1209, 0.0659, 0.2638, 0.4616, 1.6485.

### Isolation Forest a mano (3 árboles, semilla 42)

Muestra = 6 filas, altura máxima = 3. En cada nodo `mulberry32` da dos números: con u columna < 0.5 se usa x (si no, y) y el corte es `mín + u corte × (máx − mín)`. Izquierda: `<` corte; derecha: `≥`. Si solo varía una columna, se usa esa. Orden: raíz, rama izquierda, rama derecha.

| Árbol | Filas del nodo | u columna | u corte | mín–máx | Corte | Izquierda | Derecha |
|---|---|---|---|---|---|---|---|
| 1 | 1,2,3,4,5,6 | 0.601104 | 0.448291 | 1–15 | y < 7.2761 | 1,2 | 3,4,5,6 |
| 1 | 1,2 | 0.852466 | 0.669734 | 1–2 | y < 1.6697 | 2 | 1 |
| 1 | 3,4,5,6 | 0.174814 | 0.526593 | 8–16 | x < 12.2127 | 3,4,5 | 6 |
| 1 | 3,4,5 | 0.273228 | 0.624745 | 8–10 | x < 9.2495 | 3,4 | 5 |
| 2 | 1,2,3,4,5,6 | 0.865475 | 0.472317 | 1–15 | y < 7.6124 | 1,2 | 3,4,5,6 |
| 2 | 1,2 | 0.249924 | 0.882059 | 1–2 | x < 1.8821 | 1 | 2 |
| 2 | 3,4,5,6 | 0.745738 | 0.307002 | 8–15 | y < 10.1490 | 3,4,5 | 6 |
| 2 | 3,4,5 | 0.197254 | 0.500729 | 8–10 | x < 9.0015 | 3,4 | 5 |
| 3 | 1,2,3,4,5,6 | 0.686612 | 0.610621 | 1–15 | y < 9.5487 | 1,2,3,4 | 5,6 |
| 3 | 1,2,3,4 | 0.003843 | 0.470782 | 1–9 | x < 4.7663 | 1,2 | 3,4 |
| 3 | 1,2 | 0.837337 | 0.051209 | 1–2 | y < 1.0512 | 2 | 1 |
| 3 | 3,4 | 0.592324 | 0.031538 | 8–9 | y < 8.0315 | 3 | 4 |
| 3 | 5,6 | 0.266956 | 0.061781 | 10–16 | x < 10.3707 | 5 | 6 |

Longitud de camino h = cortes hasta la hoja + c(filas en la hoja).
c(n) = 2·H(n−1) − 2(n−1)/n, con H(m) = 1 + 1/2 + … + 1/m. c(1) = 0, c(2) = 1, c(6) = 2.9.
(El artículo original aproxima H con un logaritmo; aquí se suma exacta.)
Puntuación s = 2^(−E[h] / c(6)), con E[h] el promedio de los 3 árboles.

| Fila | h árbol 1 | h árbol 2 | h árbol 3 | E[h] | s |
|---|---|---|---|---|---|
| 1 | 2 | 2 | 3 | 2.3333 | 0.5725 |
| 2 | 2 | 2 | 3 | 2.3333 | 0.5725 |
| 3 | 4 | 4 | 3 | 3.6667 | 0.4163 |
| 4 | 4 | 4 | 3 | 3.6667 | 0.4163 |
| 5 | 3 | 3 | 2 | 2.6667 | 0.5287 |
| 6 | 2 | 2 | 2 | 2.0000 | 0.6200 |

La fila 6 es la más fácil de aislar.

### Lo que muestra la página

La página usa 100 árboles (no 3) y empieza con K = 2 y escalado, así que sus cifras difieren de las de arriba. Con 100 árboles la fila 6 puntúa 0.6582. Para ver el K-Means a mano, quita la casilla de escala: la suma es 68.75.

### Reglas del CSV

Encabezado obligatorio (cada nombre con una letra, sin repetir), separador coma, punto decimal, sin comillas. Número: `-?(0|[1-9][0-9]*)(\.[0-9]+)?`, entre −1e9 y 1e9. Se acepta un BOM inicial y finales LF o CRLF. Topes: 102 400 bytes, 3 a 500 filas, 2 a 8 columnas, nombres de 30 caracteres, celdas de 20. En un archivo de 2 columnas, la fila `1,5` se lee como 1 y 5: revisa la tabla.

### Replicar desde un clon limpio

```bash
git clone https://github.com/Hsoja/quant-lab && cd quant-lab
git switch feat/ml-fase-4-playground   # mientras el PR no esté fusionado
python -m venv .venv && . .venv/bin/activate   # en Windows: .venv\Scripts\activate
pip install -r requirements.txt -r backend-python/requirements.txt
pytest tests
pytest backend-python/tests
node frontend/js/playground.test.js
```
