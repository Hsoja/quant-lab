# SPEC — Quant Lab MVP

Monitor de reportes financieros oficiales con citas verificables. Lee un reporte, extrae cifras
estructuradas, las calcula por código y cita cada afirmación contra el documento guardado.
Este documento manda sobre el código: toda decisión de cálculo vive aquí, no en el LLM.

**No es asesoría financiera.** Es una herramienta de investigación: muestra tesis, riesgo y qué la
invalidaría, nunca una señal de compra o venta.

Este proyecto es genérico y reusable: funciona para cualquier empresa no financiera que reporte
ante la SEC. Los ejemplos de este documento usan una **empresa de ejemplo** elegida solo porque
tiene un 10-K simple de leer (márgenes altos, poco CAPEX). El código no asume ninguna empresa fija.

## 1. Alcance del MVP

- Una empresa de ejemplo, un tipo de reporte (10-K anual), citas verificadas.
- Descargar y guardar el documento original con su hash.
- Extraer por código: EBITDA (derivado), impuestos, CAPEX y variación de capital de trabajo — cada
  cifra con su cita.
- Calcular FCF y CAGR de ingresos.
- Resumen de cambios contra el reporte anterior, con citas.
- Verificador automático (construido **antes** del resumen con LLM) y reporte final en Markdown.

Fuera del MVP (fases futuras): SEDAR+, FRED, Banco de Canadá, DCF, backtester, panel macro, diario
de decisiones, interfaz web.

## 2. Reglas no negociables

1. Cada cifra lleva fuente: documento, sección y fecha. Sin fuente → **"no verificado"**.
2. Los números los calcula el código (datos estructurados), nunca el LLM. El LLM solo explica.
3. Cada afirmación del LLM sale con una cita estructurada `{doc_id, sección, frase_exacta, hash}`.
   El verificador busca la frase literal en el documento guardado; si no está, se descarta.
4. Nunca "compra" ni "vende". Se muestra tesis, riesgo y qué la invalidaría.
5. Siempre el argumento en contra y las señales de alerta del método.
6. El riesgo se muestra primero.
7. Sin probabilidades salvo backtesting fuera de muestra validado, y sin fuga de datos.
8. Pie en todo reporte: «Análisis informativo, no asesoría financiera.»
9. El MVP evita bancos: EBITDA y EV/EBITDA no les aplican con sentido.

## 3. Fuente y formato del documento

- **Fuente:** SEC EDGAR, 10-K anual.
- **Formato:** el HTML del 10-K con **iXBRL en línea** (inline XBRL: tags `ix:nonFraction` /
  `ix:nonNumeric` incrustados en el texto real del documento), no el XBRL "puro" separado.
  Así cada cifra apunta a su lugar exacto en el documento y la **frase exacta de la cita sale
  literalmente de ese HTML**, nunca de una API de resumen.
- La API `data.sec.gov/api/xbrl/companyconcept` se usa solo como **ayuda interna** para saber qué
  tag XBRL (`us-gaap:...`) y qué periodo buscar dentro del HTML — nunca como fuente de la cita.
- **SEDAR+:** no verificado hasta probar que existe un acceso programático real. No se promete.

### Acceso a EDGAR (confirmado 2026-11-17)

- Mapeo ticker → CIK: `https://www.sec.gov/files/company_tickers.json`.
- Lista de filings: `https://data.sec.gov/submissions/CIK{cik10}.json` (campo `filings.recent`,
  filtrar `form == "10-K"`).
- Documento: `https://www.sec.gov/Archives/edgar/data/{cik}/{accession_sin_guiones}/{primaryDocument}`.
- **Obligatorio:** header `User-Agent` con un contacto identificable (`EDGAR_CONTACT` en `.env`,
  nunca hardcodeado ni con datos personales de quien lo use). SEC no verifica el correo, pero exige
  el formato.
- **Límite de tasa:** SEC pide no pasar de ~10 solicitudes/segundo. El ingestor usa **1 solicitud
  por segundo** (conservador) y reintenta con backoff si responde 429 o 5xx.
- Probado en vivo el 17 nov 2026 con la empresa de ejemplo: CIK, lista de 10-K y descarga del
  documento HTML con iXBRL funcionaron; hash SHA-256 calculado sobre 4,097,675 bytes.

## 4. Decisiones de cálculo (fijas para el MVP)

### 4.1 EBITDA — derivado, no una etiqueta XBRL

El EBITDA **no existe como tag XBRL estándar**. Se calcula por código:

```
EBITDA (derivado) = Utilidad operativa (us-gaap:OperatingIncomeLoss)
                   + Depreciación y amortización (us-gaap:DepreciationDepletionAndAmortization,
                     o el tag equivalente que la empresa reporte en su estado de flujo de efectivo)
```

- Cada componente se cita por separado (su propia frase exacta en el documento).
- El resultado de la suma se marca explícitamente **"(derivado)"** en el reporte: no es una frase
  del documento, es un cálculo nuestro sobre dos cifras citadas.
- **No se usa** el "EBITDA ajustado" (non-GAAP) que la empresa narra en su discusión y análisis:
  esa cifra excluye partidas a discreción de la empresa y no es comparable ni verificable con la
  misma vara entre reportes.

### 4.2 Impuestos

Se usa el **gasto por impuestos del estado de resultados** (`us-gaap:IncomeTaxExpenseBenefit`),
base devengado (no caja). Es la cifra consistente con un FCF simplificado que parte de EBITDA
(utilidad operativa), que también es base devengado.

- El **impuesto pagado en efectivo** (`us-gaap:IncomeTaxesPaidNet`, revelado en notas de flujo de
  efectivo) se muestra aparte, **solo como referencia**, con su propia cita. No entra en la
  fórmula del FCF del MVP. Se documenta la diferencia en el reporte cuando sea grande.

### 4.3 CAPEX

Se usa **pagos/adiciones por compra de propiedad, planta y equipo**. No todas las empresas etiquetan
este concepto igual, así que se prueban estos tags en orden y se usa el primero que el filing
reporte (confirmado en vivo con la empresa de ejemplo, que no usa el primero):

1. `us-gaap:PaymentsToAcquirePropertyPlantAndEquipment` (estado de flujo de efectivo — forma más común)
2. `us-gaap:PropertyPlantAndEquipmentAdditions` (nota de adiciones a propiedad, planta y equipo — la
   empresa de ejemplo usa esta)

- No incluye intangibles capitalizados (ej. software interno) ni adquisiciones de negocios: quedan
  fuera del alcance del MVP. Esto es una **simplificación documentada**, no un "no verificado" —
  la cifra que se usa sí tiene cita completa, solo que el alcance de "inversión" es más angosto que
  el CAPEX total económico de la empresa.
- Si ningún candidato aparece en el filing, CAPEX sale como "no verificado" (nunca se inventa un
  tercer tag sobre la marcha fuera de esta lista documentada).

### 4.4 Variación de capital de trabajo (ΔWK)

No hay un tag único universal. Regla de decisión, en este orden:

1. Si el estado de flujo de efectivo reporta una **línea agregada** (ej. "cambios netos en activos
   y pasivos operativos"), se usa esa cifra con su cita directa.
2. Si no existe una línea agregada, se **suman** las líneas individuales de capital de trabajo del
   estado de flujo de efectivo (cuentas por cobrar, cuentas por pagar, ingresos diferidos, inventario,
   etc.), cada una citada por separado, y el total se marca **"(derivado)"**.
3. Si ni (1) ni (2) se pueden extraer con una cita completa, la variación de capital de trabajo
   sale como **"no verificado"** — nunca se inventa ni se aproxima con otra cifra.

### 4.5 FCF (Flujo de Caja Libre, versión simplificada del MVP)

```
FCF = EBITDA (derivado) − Impuestos (gasto, devengado) − CAPEX − ΔWK
```

Es la fórmula de las siglas de análisis financiero (FCFF simplificado, sin ajuste de intereses).
No es un FCFF/FCFE completo. Se documenta como aproximación en el reporte final.

### 4.6 CAGR de ingresos

```
CAGR = (Ingreso_final / Ingreso_inicial) ^ (1 / años) − 1
```

Usa `us-gaap:Revenues` o `us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax` (el que la
empresa reporte) del 10-K actual y de uno anterior. El MVP compara **2 reportes**; más años de
historia quedan para una fase posterior.

## 5. Formato de la cita estructurada

```json
{
  "doc_id": "CIK0000064040-ACCESSION",
  "seccion": "Estado consolidado de resultados",
  "frase_exacta": "texto literal copiado del HTML iXBRL",
  "hash": "sha256 del documento HTML guardado"
}
```

- `frase_exacta` se extrae del HTML con iXBRL en línea descargado y guardado localmente — nunca de
  un resumen, nunca de la API de `companyconcept`.
- El verificador (`verify/`) vuelve a abrir el documento guardado por su `hash` y confirma que
  `frase_exacta` existe ahí, literal. Si no existe, la afirmación se descarta y se marca
  **"no verificado"**.

## 6. Orden de fases (MVP)

0. SPEC.md + esqueleto del repo con pruebas (hoy).
1. `ingest/` — descarga y hash del documento.
2. `extract/` — EBITDA, impuestos, CAPEX, ΔWK, cada uno con cita.
3. `calc/` — FCF y CAGR.
4. `verify/` — verificador de citas, **antes** del resumen con LLM (orden invertido a propósito:
   el verificador no depende del LLM y así cualquier cita, venga de donde venga, pasa por el mismo
   filtro).
5. `llm/` — resumen de cambios con citas estructuradas. El texto del documento y del usuario se
   pasan en su propio rol, nunca concatenados al prompt del sistema (riesgo de inyección: el 10-K
   es un documento no confiable).
6. `report/` — Markdown final: riesgo arriba, cifras con fuente, pie de no asesoría.
7. Auditoría de seguridad, skill reusable, publicación del repo.

## 7. Seguridad (resumen; detalle en `docs/SECURITY.md`)

- Llaves y `EDGAR_CONTACT` solo en `.env` (gitignored, permisos 0600); `.env.example` sin valores
  reales.
- Nada personal en el repo: ni portafolios, ni correos, ni montos de nadie. Solo datos públicos de
  la empresa de ejemplo.
- Sin `eval`, `exec` ni `subprocess(shell=True)`.
- Tope de tokens y de salida en cualquier llamada al LLM.

## 9. Pruébalo con una acción (experimental)

Apartado interactivo adicional en la página web, pedido explícitamente como "una prueba, no te
bases en esto". Deja elegir entre unas pocas empresas de ejemplo **ya precalculadas** y muestra,
además de las cifras citadas de siempre, una lectura mecánica de "barata / cara / neutral".

### 9.1 Por qué no es en vivo

Dejar escribir cualquier ticker y calcularlo al momento necesitaría un servidor corriendo en
algún lugar — exactamente la superficie de ataque nueva que este proyecto evita a propósito (ver
`docs/SECURITY.md`). En vez de eso: un script (`scripts/precompute_examples.py`) corre el pipeline
completo para una lista corta de empresas y guarda el resultado en `examples/companies.json`. La
página solo lee ese JSON ya embebido (atributo `data-json`, nunca un `<script>` con el JSON
dentro, para no depender de cómo cada navegador trata la CSP ahí) — cero llamadas de red desde el
navegador, cero cambio a la superficie de seguridad de la página.

### 9.2 Precio de la acción — fuente NO oficial

SEC EDGAR no trae precios de mercado. Se usa el endpoint de gráficas de Yahoo Finance
(`ingest/price.py`): funciona, pero **no es una API pública documentada ni soportada**, puede
cambiar o dejar de funcionar sin aviso. Se probó primero Stooq (gratis, sin llave) pero ahora exige
un reto de JavaScript que un script no puede resolver — descartada. Si la fuente de precio falla,
el precio y todo lo que depende de él (P/E, FCF yield, veredicto) salen **"no verificado"**; nunca
se inventa ni se usa un precio de respaldo.

La cita del precio reutiliza exactamente el mismo formato `{doc_id, sección, frase_exacta, hash}`
que una cita del 10-K, y el mismo verificador (`verify_citation`): `frase_exacta` es la porción
literal de la respuesta cruda de Yahoo (ej. `"regularMarketPrice":452.35`), `hash` es el sha256 de
esa respuesta completa.

### 9.3 EPS y las dos razones calculadas

- **EPS (derivado):** utilidad neta (`us-gaap:NetIncomeLoss`) ÷ acciones diluidas
  (`us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding`, con
  `WeightedAverageNumberOfSharesOutstandingBasic` como candidato de respaldo).
- **P/E** = precio ÷ EPS. Solo se calcula si EPS > 0.
- **FCF yield** = FCF ÷ capitalización de mercado (precio × acciones diluidas). Depende del FCF
  (sección 4.5), que a su vez depende de ΔWK — por eso sale "no verificado" en varias de las
  empresas de ejemplo, honestamente, en vez de aproximarlo.

### 9.4 Veredicto — simplificación documentada, no el manual completo

Dos umbrales fijos, sin comparación sectorial, sin las 7 señales de alerta, sin PEG, sin considerar
el crecimiento:

| Señal | Barata | Cara |
| --- | --- | --- |
| P/E | ≤ 20 | ≥ 30 |
| FCF yield | ≥ 5 % | < 2 % |

Si ambas señales coinciden → ese veredicto. Si no coinciden → "neutral". Si no hay ninguna señal
calculable → "no verificado". El reporte web muestra esta limitación explícitamente junto al
veredicto; nunca se presenta como la metodología completa del manual de inversión, y nunca se
convierte en "compra" o "vende" (regla 4, igual que todo lo demás en este proyecto).

### 9.5 Empresas de ejemplo (probadas en vivo, 2026-11-18)

SPGI, COST, AAPL, UBER. Mezcla a propósito: COST y SPGI salen con todas las cifras citadas; AAPL y
UBER muestran ΔWK (y por lo tanto FCF y FCF yield) como "no verificado" — bueno para demostrar que
el sistema no inventa cuando falta una fuente.

**Pendiente (hallazgo 2026-12-29):** la ventana de contexto de `extract/facts.py` cortaba por
cantidad de caracteres, sin respetar el límite de palabra — algunas `frase_exacta` cacheadas en
`examples/companies.json` y `examples/spgi_report.json` empiezan a mitad de palabra (ej. "ts of
Income", "ral and administrati"). No afecta las cifras ni la verificación (sigue siendo substring
literal del documento), solo la lectura. Ya corregido en `extract/facts.py` (con prueba) para toda
extracción futura, pero los cuatro JSON cacheados necesitan volver a generarse corriendo
`python scripts/precompute_examples.py` (red real a EDGAR + fuente de precio, `.env` con
`EDGAR_CONTACT`) — un intento de volver a bajar el 10-K de SPGI desde este entorno chocó con la
mitigación de bots de sec.gov (devolvió un `<script>` inyectado y un hash distinto al original), así
que no se sobrescribió nada: pendiente de correrlo Katherine en su propio entorno, o reintentarlo
desde uno sin esa interferencia.

### 9.6 Chat de preguntas — nunca en vivo

Pedido explícito: un bot al que preguntarle "qué opina" de una empresa, con tesis y bases. Se
descartó un chat en vivo (necesitaría un servidor con la llave de la API, que cualquier visitante
podría agotar — la misma superficie de ataque que el proyecto evita desde el principio). En su
lugar, `scripts/precompute_examples.py` arma 3 preguntas y respuestas por empresa de ejemplo
(`build_qa`), **generadas por código a partir de las mismas cifras ya verificadas** (nunca una
llamada a un LLM, nunca un número que no esté ya citado arriba en la misma página): crecimiento de
ingresos, lectura simple de valoración, y un riesgo específico (si la utilidad neta supera por
mucho al EBITDA, se señala como posible ganancia no recurrente — la misma "trampa" que el manual de
inversión advierte para un ratio visto de un solo vistazo). La página solo muestra estas respuestas
ya escritas; no hay ningún campo de texto libre ni ninguna llamada de red al hacer una pregunta.
Regla 4 sigue aplicando: ninguna respuesta dice "compra" ni "vende".

### 9.7 Gráfica y noticias en vivo (TradingView, iframe)

Mismo patrón que TradePro: widgets de TradingView como `<iframe>` con `sandbox` (nunca el script
de TradingView, para no tocar `script-src`). La CSP agrega `frame-src https://www.tradingview-widget.com` (host corregido en v1.8: el patrón
anterior, `s.tradingview.com` con `?symbol=`, no cargaba los widgets; ver sección 12)
— el único cambio real a la superficie de seguridad de esta fase. El símbolo (ej. `NYSE:SPGI`) se
valida con una expresión regular antes de armar la URL del iframe, y la bolsa de cada empresa de
ejemplo se documenta a mano en `scripts/precompute_examples.py` (`_EXCHANGE_BY_TICKER`) — no se
autodetecta. El contenido de esos widgets es de TradingView, no de este proyecto: no se verifica
ni se cita, y la página lo dice explícitamente.

### 9.8 Sección de confianza retirada

A pedido explícito, se quitó la sección "Por qué puedes confiar en esta página" y sus 3 tarjetas.
El enlace al código fuente se movió al pie de página, sin la sección alrededor.

### 9.9 P/E trailing vs P/E forward (2026-12-22)

El Evaluador compara, de forma opcional, el P/E trailing con el P/E forward.

- **EPS forward:** lo escribe la persona; se etiqueta **ESTIMACIÓN** y nunca VERIFICADO. **EPS trailing:** lo escribe
  la persona o, si lo deja vacío, se usa el EPS de ejemplo (**EJEMPLO - NO VERIFICADO**).
- **P/E** = precio ÷ EPS. **Crecimiento implícito** = EPS_forward ÷ EPS_trailing − 1.
- **PASA** si EPS forward > EPS trailing (el P/E forward queda por debajo del trailing); **NO PASA** si no.
- Si un EPS falta, no es número válido o es ≤ 0 → **"no verificado"**; no se rellena con 0.
- No cambia ningún filtro, métrica ni fórmula existente (el bloque se añade aparte) y no es una señal de compra o venta.

## 10. Historial

- 2026-11-17 — v1. Creado para el bloque de arranque. Empresa de ejemplo y fuente elegidas,
  acceso a EDGAR probado en vivo, decisiones de cálculo de EBITDA/impuestos/CAPEX/ΔWK fijadas,
  fases 4 y 5 invertidas (verificador antes del resumen LLM).
- 2026-11-17 — v1.1. Fases 2–4 construidas y validadas en vivo contra el 10-K real de la empresa
  de ejemplo: `extract/` (EBITDA derivado, impuestos, CAPEX, ingresos, ΔWK, todos citados contra
  el HTML con iXBRL), `calc/` (FCF, CAGR de ingresos) y `verify/` (verificador, antes del LLM).
  Corrección a la sección 4.3: CAPEX prueba dos tags candidatos en orden porque el tag original
  no estaba etiquetado en el filing real; el segundo sí. Resultado honesto del MVP: todas las
  cifras salen citadas salvo ΔWK, que este filing no reporta como línea agregada — queda
  "no verificado" a propósito, sin sumar líneas sueltas (regla 4.4 paso 3).
- 2026-11-18 — v1.2. Fases 5-6 construidas: `llm/` (resumen de cambios; el modelo nunca recibe el
  documento crudo, solo el JSON de hechos ya verificados) y `report/` (Markdown final). Se agregó
  `cli.py` (pipeline completo de punta a punta) y, fuera del alcance original del MVP, una
  **página web estática** adicional (`report/html_report.py`): blanco y
  azul claro, sin backend ni formularios, con CSP estricta y todo texto escapado. Se corrigió un
  bug real: `CitedValue.no_verificado` marcaba EBITDA como "no verificado" aunque sus dos
  componentes estuvieran citados, porque un valor derivado nunca tiene cita propia a propósito.
- 2026-11-18 — v1.3. Rediseño de la página web (ver README "La página web") y bug real corregido:
  la propia CSP de la página (`script-src 'self'` sin permitir el `<script>` inline) bloqueaba el
  script que revela el contenido — todo se quedaba invisible. Arreglado con un hash SHA-256 del
  script exacto en vez de `'unsafe-inline'`, y además el contenido pasa a ser visible por defecto
  (solo se "pre-esconde" si el script confirma que arrancó), para que un futuro fallo del script,
  por cualquier motivo, nunca vuelva a dejar la página en blanco.
- 2026-11-18 — v1.4. Sección 9: apartado interactivo "Pruébalo con una acción" (experimental),
  con precio de Yahoo Finance (no oficial), EPS/P/E/FCF yield derivados y un veredicto simple
  barata/cara/neutral — todo precalculado (`scripts/precompute_examples.py`), nunca en vivo desde
  el navegador. Repo publicado como público en GitHub (decisión explícita, fuera del alcance
  original "privado por ahora" de la sección 7): `github.com/Hsoja/quant-lab`, página en
  `hsoja.github.io/quant-lab`.
- 2026-11-18 — v1.5. Rediseño estilo tablero (tarjetas grandes, gráfica de ingresos en SVG propio),
  gráfica y noticias en vivo de TradingView por iframe (sección 9.7), chat de preguntas ya
  preparadas con tesis y riesgo por empresa (sección 9.6, nunca en vivo, nunca compra/vende), y se
  retiró la sección "Por qué puedes confiar en esta página" (sección 9.8).
- 2026-11-18 — v1.6. Paleta de colores cambiada de blanco/azul claro a oscura con brillos
  degradados índigo/morado, a pedido explícito (se compartieron imágenes de referencia de
  tableros). Cambio puramente visual (CSS): mismas reglas de seguridad, mismo contenido, mismo
  orden de secciones.
- 2026-11-18 — v1.7. Sección 11: diseño v2 de la página en dos capas separadas. **Capa A**
  (hechos verificados: riesgo primero, cifras con cita, cálculos) y **Capa B** (simulación Monte
  Carlo GBM en el navegador, etiquetada SIMULADO · SIN VALIDAR, sin citas) con una frontera visible
  entre ambas, más un **diario de decisiones** (copiar/descargar Markdown; no guarda nada). μ y σ
  salen de cierres diarios históricos (`calc/montecarlo.py`, `scripts/precompute_examples.py`,
  fuente no oficial); si no hay historial, la página pide supuestos manuales marcados "no
  verificado". Las probabilidades no están validadas con backtest y la página lo dice.
- 2026-11-18 — v1.8. Sección 12: diseño v3 (fondo animado, tipografías propias, widgets de
  TradingView que sí cargan y asistente flotante). Mismo contenido y mismas reglas; ver abajo.
- 2026-11-24 — v1.9. Sección 13: diseño v4 (claro/limpio, a pedido explícito: se abandona el
  tema oscuro con brillos por blanco + azul muy claro, acento único azul, sin degradados ni
  glassmorphism oscuro). Mismo contenido y mismas reglas; ver abajo.

## 12. Diseño v3 (2026-11-18)

Pedido explícito: más dinámica, más diseño de fondo (referencias: tablero oscuro con tarjetas
degradadas), conectada a TradingView, un bot como el de Operativa y tipografías con carácter
(referencias: TradePro y Operativa.ia). Solo cambia la presentación; las reglas 1-5 y la
separación Capa A / Capa B no se tocan.

- **Diseño.** `report/assets/style.css`. Fondo con cuadrícula, tres orbes que derivan, una
  constelación de partículas en `<canvas>` (decorativa, se detiene con la pestaña oculta) y brillo
  que sigue al puntero en las tarjetas. Tarjetas KPI con tinte degradado y franja de estado,
  borde de frontera animado, gráfica de ingresos que se dibuja al entrar, reloj UTC y menú que
  marca la sección activa. Todo respeta `prefers-reduced-motion`.
- **Tipografías.** Manrope (texto), Instrument Serif cursiva (acentos) e IBM Plex Mono (cifras),
  todas OFL, en `report/assets/fonts/` y **embebidas como `data:` URI** al generar la página
  (`font-src data:`): sigue siendo un solo archivo y no se carga nada de un host de fuentes.
- **TradingView.** Los widgets viejos no cargaban: usaban `s.tradingview.com` con `?symbol=`. Ahora
  se usa el mismo patrón verificado de TradePro: iframe con `sandbox` a
  `https://www.tradingview-widget.com/embed-widget/<widget>/?locale=...#<config JSON>`; la
  configuración viaja en el hash, que el navegador no envía al servidor. Cinta de precios global,
  gráfica interactiva y rangos de precio por empresa, y noticias. El feed de noticias solo responde
  con `locale=en`; con `es` TradingView muestra un error. Siguen marcados "externo · no verificado".
- **Asistente "Quant".** Botón flotante y panel lateral (estilo Operativa) con orbe de puntos,
  escritura progresiva y preguntas sugeridas. **No es un chat en vivo**: no hay red, modelo ni
  llave. Empareja la pregunta con respuestas redactadas al generar la página (`_bot_kb` en
  `report/html_report.py`, a partir de las mismas cifras verificadas, más las respuestas por
  empresa de la sección 9.6). Sin respuesta preparada, dice que no la tiene (`no verificado`).
- **Resumen de verificación en el encabezado** (citadas / derivadas / sin verificar): se cuenta
  en código a partir de las cifras reales, nunca un porcentaje inventado.
- **CSP.** Cambios: `frame-src` pasa a `https://www.tradingview-widget.com`, se agrega
  `font-src data:` y se quitó `frame-ancestors`, que los navegadores ignoran dentro de un
  `<meta>` (GitHub Pages no permite cabeceras propias, así que esa protección no es posible aquí).
- **Publicación.** La página en vivo se sirve desde la rama `gh-pages` (`index.html`). Hay que
  copiarle `examples/reporte_ejemplo.html` después de regenerarlo.

## 13. Diseño v4 (2026-11-24)

Pedido explícito: abandonar el tema oscuro (se parecía a otro proyecto de Hsoja) por un
estilo claro, limpio, "mucho aire" (referencia: dashboard de Creator Economy). Solo cambia la
presentación; las reglas 1-5, la separación Capa A / Capa B y el flujo no se tocan.

- **Paleta.** `report/assets/style.css`. Fondo blanco con un tinte azul muy claro (`#EFF6FF`)
  arriba; tarjetas blancas, borde fino `#E2E8F0`, radio 18px, sombra suave difuminada (sin brillo
  ni glassmorphism oscuro). Texto principal azul marino `#0F172A`, secundario gris azulado
  `#64748B`. Acento único azul `#2563EB` para botones, links y cifras importantes; verde `#16A34A`
  / rojo `#DC2626` reservados para estados de "bien"/"riesgo" (p. ej. barras de ganancia/pérdida
  del histograma Monte Carlo). Botones en forma de píldora, sólidos (sin degradado).
- **Fondo decorativo apagado.** Los tres orbes degradados, la cuadrícula de fondo y la
  constelación de partículas en `<canvas>` del diseño v3 se desactivan por CSS (`display:none`):
  seguían el pedido explícito de "nada que parpadee, nada que distraiga". El código del canvas
  queda sin uso visible; se borra en una limpieza posterior si no vuelve a necesitarse.
- **Tipografías.** Inter (variable, texto y títulos) e IBM Plex Mono (cifras), ambas OFL, en
  `report/assets/fonts/` y embebidas como `data:` URI igual que antes — sigue siendo un solo
  archivo. Se quita Instrument Serif: el título del hero ya no usa cursiva decorativa.
- **TradingView.** Los widgets (cinta de precios, gráfica, rangos, noticias) pasan de
  `theme/colorTheme: "dark"` a `"light"` para no desentonar con la página.
- **Movimiento.** Igual que v3 pero sobre fondo claro: ticker lento, contadores que suben al
  cargar, tarjetas que suben 4px al pasar el mouse, gráficas que se dibujan al entrar en pantalla,
  asistente flotante con escritura progresiva. Se quita el brillo/sombra tipo neón de la línea de
  ingresos y del borde "frontera" animado.
- **Refactor pequeño.** `report/page_kit.py` (nuevo): se movieron `_font_css`/`_sha256_b64` desde
  `report/html_report.py` a este módulo compartido, para que los próximos demos autocontenidos
  (Monte Carlo de opciones, optimización de portafolio, red neuronal) no dupliquen esa lógica.
  Sin cambio de comportamiento.

## 14. Fase de APIs en vivo (MODO B) — autorizada 2026-12-28

Pedido explícito de Katherine: la sección 9 ("Pruébalo con una acción") solo deja elegir entre
unas pocas empresas precalculadas, y eso no sirve como herramienta real — quiere que cualquier
persona pueda escribir un activo (acción o ETF) y correr las fórmulas de simulación con su precio
actual. Esto **cambia el modo de seguridad del proyecto de A (estático) a B (con backend)** para
esta función específica — las demás páginas generadas (`report/html_report.py` para un 10-K ya
procesado, y el sitio estático en `site/`) siguen siendo 100% estáticas, sin cambio.

### 14.1 Dos capas, dos reglas (no se mezclan, igual que siempre)

- **Capa A — fundamentales verificados con cita SEC** (EBITDA, FCF, CAGR, P/E con cita exacta):
  sigue limitada a las empresas que ya pasaron por `ingest/` → `extract/` → `verify/` (hoy SPGI y
  AAPL; crece cuando se corra `cli.py TICKER` para más empresas — no depende de ningún backend
  nuevo ni de la fase de APIs, es trabajo offline de siempre).
- **Capa B — simulación (Monte Carlo, VaR, valuación con precio en vivo)**: **se abre a cualquier
  ticker válido** (acciones y ETFs; cripto si la fuente de precio lo soporta), sin necesidad de que
  la empresa esté verificada por SEC EDGAR — el precio y los cierres históricos no dependen de esa
  verificación. La seguridad de abrir esto a cualquier ticker no viene de restringir una lista, sino
  de los controles de la sección 14.3.

### 14.2 Fuente de precio — sigue NO OFICIAL (confirmado: no existe un "Bloomberg gratis")

Investigado antes de decidir: ninguna bolsa ni gobierno regala un feed de precio en vivo de grado
profesional. Bloomberg Terminal cuesta ~24,000 USD/año; IEX Cloud, la única API gratuita respaldada
por una bolsa real, cerró en agosto de 2024. Las opciones gratuitas evaluadas y descartadas:
Alpha Vantage (25 solicitudes/día, insuficiente para una página pública), Finnhub (histórico diario
requiere plan de pago; licencia "Personal Use" ambigua para un sitio público), Finviz (sin API
gratis, términos que desalientan el scraping), Fiscal.ai (prueba gratis muy limitada, 100 empresas /
250 llamadas por día, pensado para ventas empresariales, no sostenible gratis a largo plazo).

- **Fuente principal:** Twelve Data (plan Basic gratis, sin tarjeta: 800 solicitudes/día, 8
  créditos/minuto; precio y cierres históricos diarios en un mismo endpoint).
- **Respaldo:** `ingest/price.py` (Yahoo Finance, no oficial, ya implementado) si Twelve Data falla
  o agota su límite.
- Ambas se documentan como **NO OFICIAL**, exactamente la misma regla que ya aplica la sección 9.2
  a Yahoo: si ambas fallan, el precio y todo lo que dependa de él (P/E, FCF yield, Monte Carlo)
  sale **"no verificado"** — nunca se inventa ni se usa un precio de respaldo inventado.

### 14.3 Backend — un Worker mínimo, nunca calcula

Un Cloudflare Worker (gratis), en `worker/` — implementado 2026-12-28, pendiente de revisión y
despliegue — es el único componente nuevo con red pública:

- Recibe `GET /price?ticker=...`, valida el formato con la misma expresión regular que ya usa
  `ingest/price.py` (`^[A-Z][A-Z0-9.\-]{0,9}$`) antes de llamar a cualquier fuente externa
  (`worker/src/price_source.js`).
- Cada URL externa (inicial y cualquier redirección) se valida contra una lista blanca de hosts
  (`worker/src/safe_url.js`, mismo patrón que `ingest/safe_url.py`): nunca sigue una redirección a
  ciegas.
- La llave de Twelve Data vive como *secret* de Cloudflare (`wrangler secret put
  TWELVE_DATA_API_KEY`) — nunca en el frontend, nunca en un commit, nunca en `wrangler.toml`.
- Límite de tasa de 30 solicitudes/minuto por IP (binding `ratelimits` de Cloudflare, control
  secundario, best-effort), tiempo máximo de respuesta 20 s y tope de 2 MiB por respuesta —mismos
  valores que `ingest/price.py` (`worker/src/http.js`).
- Caché de 5 minutos por ticker si la respuesta trae datos, 1 minuto si salió "no verificado"
  (Cloudflare Cache API): así muchas visitas reales generan pocas llamadas reales a Twelve Data, y
  el límite diario gratis alcanza aunque el sitio tenga tráfico.
- CORS restringido a los orígenes del propio sitio (`hsoja.github.io`,
  `hsoja-quant-lab.pages.dev`) — no para proteger datos sensibles, sino para que otro sitio no
  consuma la cuota gratuita de Twelve Data de este proyecto.
- El Worker **solo entrega datos crudos** (precio, cierres históricos). El cálculo (Monte Carlo,
  VaR, Sharpe, valuación) sigue corriendo en el navegador, igual que hoy — regla de oro #1 sin
  cambios: el código calcula, nunca una API externa ni la IA.
- Pruebas (`worker/test/`, sin dependencias, `node archivo.test.js` igual que `frontend/js/*.test.js`):
  paridad con `tests/test_price.py` en el parseo de Yahoo, validación de lista blanca con los mismos
  casos que `ingest/safe_url.py`, y límites de tamaño/redirección del cliente HTTP con `fetch`
  simulado (nunca red real en las pruebas).

### 14.4 IA (fase posterior a 14.3, opcional)

Si se conecta una IA, sigue el mismo patrón ya aprobado de `llm/summarizer.py`: solo recibe el JSON
de resultados ya calculados por el código, para interpretar o explicar en lenguaje natural — nunca
calcula un número ni decide la probabilidad ella misma.

### 14.5 Base de datos (fase posterior a 14.3, opcional, decide Katherine si hace falta)

Cloudflare D1 (SQLite gratis, serverless) en vez de MySQL — el proyecto no necesita escalar
todavía. Si se usa: una tabla de consultas (ticker, fórmula, parámetros, resultado, fecha), sin
datos personales ni login.

### 14.6 Orden de implementación (una fase a la vez, regla de siempre)

1. Worker mínimo (14.3) en rama `feat/live-price-worker`, sin tocar la página todavía — escrito y
   con pruebas locales en verde el 2026-12-28; falta: revisión de Katherine, auditoría de seguridad
   (skill `backend-seguro`, ahora MODO B), desplegar con una llave real de Twelve Data y confirmar
   contra las dos fuentes reales antes de fusionar.
2. Conectar el selector de `site/monte-carlo.html` (y `site/lab-app.js`) al Worker (sigue habiendo
   Capa A / Capa B separadas, igual etiquetado "no verificado" de siempre) — implementado 2026-12-28
   en `report/html_report.py` (fuente real de ambos archivos, vía `scripts/build_site.py`): el
   selector "Origen de μ y σ" ahora también acepta cualquier ticker en vivo; el Worker solo entrega
   precio y cierres crudos, μ y σ se calculan en el navegador (regla de oro sin cambio). `connect-src`
   al Worker añadido solo a la CSP de `monte-carlo.html` (meta y `_headers`), el resto del sitio
   sigue en `default-src 'none'`. Revisado y publicado 2026-12-29 (PR #57 + rama `cf-pages`); ver
   14.7 para el detalle de la publicación.
3. IA (14.4), si se decide.
4. Base de datos (14.5), si se decide.

Fuera de alcance de esta fase: cripto, divisas, bonos, seguros (siguen como pendientes de Capa 2,
sin cambio).

### 14.7 Publicación — `main` NO despliega solo (aclarado 2026-12-29)

Fusionar a `main` corre la auditoría de siempre, pero **no publica nada**: ni GitHub Pages ni
Cloudflare Pages siguen a `main`. Hay dos sitios separados, cada uno en su propia rama, y publicar
es un paso aparte después de cada merge:

- **`hsoja-quant-lab.pages.dev`** (el sitio completo, multipágina, `site/`): Cloudflare Pages lo
  despliega desde la rama **`cf-pages`**, cuya raíz es una copia plana del contenido de `site/`
  (`build_config.destination_dir` vacío → sirve el repo tal cual, sin build propio). Para publicar
  un cambio: regenerar `site/` (`scripts/build_site.py`), copiar ese contenido a la raíz de
  `cf-pages`, commitear y `git push origin cf-pages` — el webhook de GitHub dispara el deploy solo.
  Un push a `main` sin esto solo genera un *preview* deployment, que queda `skipped`
  (`preview_deployments_disabled`) porque el proyecto tiene `preview_deployment_setting: "none"`.
- **`hsoja.github.io/quant-lab`** (el demo de una sola página, `examples/reporte_ejemplo.html`):
  GitHub Pages lo sirve desde la rama **`gh-pages`** (`index.html` en la raíz). Es un artefacto
  distinto al sitio multipágina — no tiene el selector de Monte Carlo ni el resto de páginas
  separadas. Publicar: regenerar con `scripts/build_page.py` y copiar el resultado a `gh-pages`
  como `index.html` (ver sección "Publishing the page" del README).
- Verificación rápida tras publicar: `curl -I` a la página tocada debe traer el `connect-src`
  esperado, y `curl -I` a `/` (u otra página sin esa excepción) debe seguir en `default-src 'none'`
  sin heredarlo — confirmado así el 2026-12-29 tras publicar 14.6.2.

### 14.8 Evaluador con cualquier ticker — Capa XBRL (en desarrollo, rama `feat/evaluador-cualquier-ticker-xbrl`)

Pedido explícito de Katherine: igual que el Monte Carlo de 14.6.2, el Evaluador (`site/evaluar.html`)
solo funciona hoy con una lista fija de 17 empresas (`examples/evaluator_examples.json`, con datos
de ejemplo inventados a propósito, ver 14.1). Quiere que acepte cualquier ticker, "conectando con
otra API" — se eligió **opción A: ampliar el Worker existente** con la API estructurada XBRL de SEC
EDGAR (gratis, oficial, mismo host que ya usa `ingest/edgar.py`), en vez de contratar una API de
pago de terceros (opción B, descartada).

**Precisión sobre el alcance real (corregido tras revisión externa, 2026-12-30):** "cualquier
ticker" es la forma corta de hablar de esto, pero no es literal. La SEC no tiene datos XBRL de
cualquier activo con símbolo bursátil: solo de empresas que le reportan (10-K anual, EE. UU.,
listadas). Un ETF, una criptomoneda, una acción extranjera sin registro en la SEC o un ticker que
no resuelve a un CIK conocido nunca van a traer datos por esta vía — y la respuesta en ese caso es
siempre "no verificado" explícito (`LIVE_NOT_VERIFIED` en `report/web/logic.js`), nunca un error
que sugiera que el ticker está mal escrito. La promesa real y verificable es: **empresas con
información financiera XBRL disponible en SEC EDGAR.**

**Por qué esto NO es Capa A (nueva, "Capa XBRL" — ni A ni ejemplo):**

Capa A (14.1) exige la frase exacta citada del 10-K, que solo produce el pipeline offline completo
(`ingest/` → `extract/` → `verify/`, con el HTML del filing completo). Un Worker en vivo no puede
descargar y parsear un 10-K completo dentro de su presupuesto de tiempo/CPU. Lo que SÍ puede hacer
es llamar a la API estructurada `data.sec.gov/api/xbrl/companyconcept/...`: cifras numéricas reales
y oficiales, pero sin esa cita textual. Mezclarlo con Capa A sería mentir sobre lo que se verificó;
mezclarlo con "EJEMPLO - NO VERIFICADO" sería ocultar que el dato SÍ es real. Por eso es una
**tercera etiqueta explícita**, nunca combinada con las otras dos: **"DATOS OFICIALES SEC (XBRL) -
sin cita textual"** (`layer: "xbrl"`, color propio #0f766e, distinto del azul sólido de Capa A y
del gris punteado de ejemplo).

**Alcance — solo tickers que NO están en la lista fija:** la ruta en vivo nunca reemplaza ni
compite con los 17 ejemplos existentes; el Evaluador primero intenta `QL.evaluate()` igual que
siempre, y solo si el ticker no está en `examples/evaluator_examples.json` (`QL.NOT_FOUND`) prueba
la ruta en vivo. Las 17 empresas de ejemplo se comportan exactamente igual que antes de este cambio.

**Qué se omite a propósito en la ruta en vivo** (para no inventar nada y no arriesgar código ya
probado):
- **Sin banda de "precio justo":** fabricar un rango de valor razonable para una empresa que nadie
  revisó manualmente sería exactamente el tipo de dato inventado que este proyecto evita.
- **Sin P/E forward:** `forwardPE()` usa un EPS de ejemplo como respaldo y lo etiqueta como
  "EJEMPLO - NO VERIFICADO"; reutilizarlo con EPS real habría mal-etiquetado un dato oficial como
  inventado. Se prefirió omitir ese bloque opcional a modificar una función con pruebas existentes.

**Worker — nuevo endpoint `/fundamentals?ticker=...`** (`worker/src/index.js`,
`worker/src/edgar_source.js`):
- Resuelve el CIK del ticker contra `https://www.sec.gov/files/company_tickers.json` (cacheado 24 h,
  clave fija: mismo archivo de ~1 MB para cualquier búsqueda).
- Para cada cifra (`revenue`, `net_income`, `operating_cash_flow`, `receivables`, `debt`,
  `eps_diluted`) prueba una lista de tags us-gaap candidatos en orden (mismo patrón de
  `extract/facts.py`), hasta encontrar uno con los 2 años fiscales anuales (`form === "10-K"`,
  `fp === "FY"`) más recientes. Nunca distingue "la empresa no reporta este tag" de "la SEC no
  respondió esta vez": cualquiera de los dos pasa al siguiente candidato, y si ninguno funciona esa
  cifra queda `null` — nunca se inventa ni se rellena con 0.
- **Una sola unidad por cifra, nunca mezcladas (QL-9):** la respuesta `companyconcept` de la SEC
  puede traer el mismo concepto en más de una unidad (ej. USD y USD/shares). `parseConceptEntries`
  solo lee la unidad esperada (`FIGURE_UNITS` en `edgar_source.js`: USD para todo salvo
  `eps_diluted`, que es USD/shares) — nunca aplana todas las unidades juntas.
- **"Deuda" solo si es deuda financiera (QL-10):** cuando una empresa no reporta deuda financiera
  por separado, el último recurso es `Liabilities` (pasivos totales, no equivalente a deuda
  financiera — ver comentario en `DEBT_CONCEPTS`). El frontend nunca presenta ese caso como
  "deuda" sin más: el nombre del filtro pasa a "Pasivos totales suben mucho más rápido que
  ingresos (no es deuda financiera)" cuando el concepto real usado es `Liabilities`.
- **Nunca se combinan cifras de periodos fiscales distintos (QL-11):** dos conceptos XBRL
  distintos (ingresos y utilidad neta, por ejemplo) pueden traer su dato más reciente de un
  filing distinto si uno no se reportó en el 10-K más nuevo. `QL.evaluateLive` comprueba que las
  fechas de fin de periodo coincidan (`latestPeriodsAlign`/`growthPeriodsAlign` en
  `report/web/logic.js`) antes de calcular un margen, el flujo de caja frente a utilidad, o una
  diferencia de crecimiento (cuentas por cobrar o deuda vs. ingresos) — si no coinciden, ese
  filtro queda "no verificado" en vez de mezclar dos años distintos como si fueran el mismo.
- **429 de la SEC, nunca tratado como "este tag no existe" (QL-13):** un 429 lanza
  `RateLimitedError` (subclase de `FetchLimitError`, en `worker/src/http.js`), distinta del resto
  de errores. `fetchFigureForConcepts` y `resolveCik` la propagan de inmediato en vez de probar el
  siguiente candidato — seguir probando solo agravaría el límite de tasa que la SEC ya está
  aplicando. `/fundamentals` responde `503 { retryable: true }` sin cachear nada en ese caso, para
  que la siguiente solicitud lo vuelva a intentar en vez de repetir el mismo "no verificado"
  guardado durante un minuto.
- **Riesgo conocido, aceptado a propósito (no corregido, fuera de alcance de esta fase):**
  *Etiquetas XBRL personalizadas de la empresa:* `FIGURE_CONCEPT_CANDIDATES` solo prueba tags
  estándar de la taxonomía `us-gaap`. Una empresa que reporte una cifra solo bajo su propia
  extensión de taxonomía (poco común, pero existe) no aparecerá — la cifra queda `null`, nunca
  un error que sugiera que el ticker está mal. Descubrir taxonomías propias de cada empresa
  dinámicamente queda fuera de alcance de esta fase. (Reintentar un 429 con backoff, en vez de
  responder 503 de inmediato, también queda fuera de alcance — es disponibilidad, no exactitud del
  dato, y alargaría cada consulta.)
- **Evaluado y descartado por ahora: reemplazar las ~12 llamadas a `companyconcept` por una sola a
  `companyfacts`.** Reduciría las llamadas, pero ese endpoint suele pesar varios MB para empresas
  grandes — más que `MAX_RESPONSE_BYTES` (2 MB) del Worker — así que fallaría justo con las
  empresas más consultadas, a menos que se agregue parseo por streaming o un camino híbrido.
- El Worker **nunca calcula nada** (mismo principio que `/price`): solo entrega las cifras crudas
  por año; todo el cálculo (crecimiento, margen, P/E, las 3 señales de alerta) corre en el
  navegador (`report/web/logic.js`, función `QL.evaluateLive`).
- Caché de 6 h por ticker si trae datos, 1 min si salió "no verificado"; límite de tasa propio y más
  conservador que el de `/price` (`FUNDAMENTALS_RATE_LIMITER`, 10/min por IP, porque una sola
  consulta puede disparar hasta ~12 llamadas reales a la SEC).
- **Contacto de la SEC (`User-Agent`) nunca hardcodeado en el código fuente:** la SEC exige un
  User-Agent con contacto identificable, igual que `EDGAR_CONTACT` en `ingest/edgar.py`. Se lee de
  `env.EDGAR_CONTACT`, configurado como secret de Cloudflare (`wrangler secret put EDGAR_CONTACT`,
  nunca en `wrangler.toml` ni en el repo — ver `tests/test_privacy.py`, que bloquea cualquier correo
  no genérico en archivos versionados). Si falta, `/fundamentals` responde "no verificado" sin
  llamar a la SEC, nunca con un contacto inventado.

**Frontend** (`report/web/logic.js`, `report/web/app.js`, `report/web/app.css`): `QL.evaluateLive`
reutiliza las mismas piezas visuales que `QL.evaluate` (tabla de filtros, veredicto, tesis,
argumento en contra) para que la ruta en vivo no se vea "de segunda" — la única diferencia visible
real es la etiqueta de origen y la ausencia del bloque de P/E forward.

**Ya hecho (revisión externa, 2026-12-30):** auditoría de seguridad del nuevo endpoint (mismos
criterios que 14.3: validación de ticker, lista blanca de hosts, límites de tamaño/tiempo, CORS,
rate limiting — ver `docs/auditoria-2026-12-30-xbrl.md`), más tres correcciones encontradas en una
revisión externa posterior a esa auditoría: QL-9 (unidades XBRL mezcladas), QL-10 (pasivos
totales presentados como deuda) y QL-11 (cifras de periodos fiscales distintos combinadas sin
comprobar la fecha), las tres con prueba dedicada. También se amplió la cobertura de pruebas para
10-K/A (se excluyen, nunca se mezclan con el 10-K original) y tickers duplicados en el archivo de
la SEC (siempre gana el primero, nunca una elección al azar). `docs/SECURITY.md` actualizado para
no contradecir este comportamiento.

**Pendiente antes de fusionar a `main`:** configurar `EDGAR_CONTACT` como secret real de
Cloudflare al desplegar, correr una prueba dinámica (OWASP ZAP u equivalente) contra
`/fundamentals` ya desplegado, y aprobación explícita de Katherine.
