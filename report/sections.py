"""Presentación (HTML fijo) de las secciones nuevas. Los datos viven en
examples/, la lógica en report/web/logic.js y la interfaz en report/web/app.js."""

from __future__ import annotations

NV_BOX = (
    '<p class="nv-box">Si dice NO VERIFICADO, no lo tomes como dato real. No se rellena con 0.</p>'
)
_CHIPS = ("SPGI", "AAPL", "MSFT", "SPY", "BTC", "NVDA")


def search_section() -> str:
    chips = "".join(f'<button type="button" class="chip" data-ticker="{t}">{t}</button>' for t in _CHIPS)
    return f"""
    <section class="panel" id="buscar" aria-labelledby="search-title">
      {NV_BOX}
      <h2 id="search-title"><label for="search-input">Escribe una empresa: SPGI, AAPL...</label></h2>
      <div class="search-row">
        <div class="combo">
          <input id="search-input" type="text" maxlength="5" autocomplete="off" autocapitalize="characters"
                 role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="search-suggest"
                 placeholder="Escribe una empresa: SPGI, AAPL...">
          <ul id="search-suggest" role="listbox" aria-label="Sugerencias de ejemplo" hidden></ul>
        </div>
        <button type="button" class="btn" id="search-btn">Buscar</button>
      </div>
      <div class="chips-row">{chips}</div>
      <p id="search-error" class="sin-fuente" role="alert" hidden></p>
      <div id="search-result" aria-live="polite"></div>
    </section>"""


def evaluator_section(flow: str) -> str:
    return f"""
    <section class="panel" id="prueba" aria-labelledby="try-it-title">
      {NV_BOX}
      {flow}
      <h2 id="try-it-title">Evaluador: PASA / NO PASA</h2>
      <p class="section-intro">Ticker, tu precio y tu horizonte. Los filtros con datos inventados dicen
      <strong>EJEMPLO - NO VERIFICADO</strong>; solo lo citado de un 10-K se marca Capa A.</p>
      <div id="evaluator-form" class="row">
        <div><label class="try-it-label" for="evaluator-ticker">Ticker</label>
          <input id="evaluator-ticker" type="text" maxlength="5" autocomplete="off" autocapitalize="characters"></div>
        <div><label class="try-it-label" for="evaluator-price">Tu precio (US$)</label>
          <input id="evaluator-price" type="text" inputmode="decimal" maxlength="20" autocomplete="off"></div>
        <div><label class="try-it-label" for="evaluator-horizon">Horizonte</label>
          <select id="evaluator-horizon"><option value="0.25">3 meses</option><option value="0.5">6 meses</option>
            <option value="1" selected>1 año</option><option value="3">3 años</option></select></div>
        <button type="button" class="btn" id="evaluator-form-btn">Evaluar</button>
      </div>
      <details class="modulo" id="forward-pe-inputs">
        <summary>P/E trailing vs P/E forward (opcional)</summary>
        <p class="section-intro">El EPS forward lo escribes tú: se muestra como <strong>ESTIMACIÓN</strong>, nunca como verificado.
        Si dejas vacío el trailing se usa el EPS de ejemplo (<strong>EJEMPLO - NO VERIFICADO</strong>).</p>
        <div class="row">
          <div><label class="try-it-label" for="evaluator-eps-trailing">EPS trailing (US$, opcional)</label>
            <input id="evaluator-eps-trailing" type="text" inputmode="decimal" maxlength="12" autocomplete="off"></div>
          <div><label class="try-it-label" for="evaluator-eps-forward">EPS forward estimado (US$)</label>
            <input id="evaluator-eps-forward" type="text" inputmode="decimal" maxlength="12" autocomplete="off"></div>
        </div>
      </details>
      <p id="evaluator-error" class="sin-fuente" role="alert" hidden></p>
      <div id="evaluator-result" aria-live="polite"></div>
    </section>"""


def modules_section() -> str:
    return f"""
    <section class="panel" id="modulos" aria-labelledby="mod-title">
      {NV_BOX}
      <h2 id="mod-title">Tres herramientas: tú + datos</h2>
      <details class="modulo" id="rebalancer" name="modulos" open>
        <summary>1 · Rebalanceador: tengo esto, quiero esto</summary>
        <div class="row">
          <div><label class="try-it-label" for="reb-have">Lo que tengo hoy</label>
            <input id="reb-have" type="text" maxlength="200" value="60% SPY, 30% AAPL, 10% BTC"></div>
          <div><label class="try-it-label" for="reb-want">Lo que quiero</label>
            <input id="reb-want" type="text" maxlength="200" value="50% SPY, 30% AAPL, 20% BTC"></div>
          <div><label class="try-it-label" for="reb-total">Total de ejemplo (US$)</label>
            <input id="reb-total" type="text" inputmode="decimal" maxlength="12" value="10000"></div>
          <button type="button" class="btn" id="reb-run">Calcular</button>
        </div>
        <div id="reb-result" aria-live="polite"></div>
      </details>
      <details class="modulo" id="fraude" name="modulos">
        <summary>2 · Banderas rojas para revisar</summary>
        <p class="section-intro">Usa el mismo ticker del Evaluador. Esto es una señal para revisar, no una acusación.</p>
        <button type="button" class="btn" id="fraud-btn">Revisar banderas</button>
        <div id="fraud-result" aria-live="polite"></div>
      </details>
      <details class="modulo" id="contexto" name="modulos">
        <summary>3 · Contexto humano: ¿qué viste tú?</summary>
        <label class="try-it-label" for="ctx-text">¿Qué viste tú en la calle que el gráfico no ve?</label>
        <textarea id="ctx-text" maxlength="500" rows="3" placeholder="Ej. La tienda de X siempre llena / La tienda de Y vacía / Mucha gente usando Z"></textarea>
        <p class="section-intro">Se queda en tu navegador, no se envía a ningún servidor. No escribas datos personales.</p>
        <div class="chips-row">
          <button type="button" class="btn" id="ctx-run">Comparar con el gráfico</button>
          <button type="button" class="btn btn-ghost" id="ctx-save">Guardar en mi Diario</button>
          <button type="button" class="btn btn-ghost" id="ctx-clear">Borrar</button>
        </div>
        <p id="ctx-status" role="status"></p>
        <div id="ctx-result" aria-live="polite"></div>
      </details>
    </section>"""


def portfolio_section() -> str:
    return f"""
    <section class="panel" id="cartera" aria-labelledby="cartera-title">
      {NV_BOX}
      <h2 id="cartera-title">Tu cartera de ejemplo - EJEMPLO - NO VERIFICADO</h2>
      <p class="section-intro">Sin cartera real, sin broker, sin banco. Solo se guarda en este navegador si tú lo pides.</p>
      <div class="row">
        <div><label class="try-it-label" for="cartera-ticker">Ticker</label>
          <input id="cartera-ticker" type="text" maxlength="5" autocomplete="off" autocapitalize="characters" placeholder="SPY"></div>
        <div><label class="try-it-label" for="cartera-pct">% que tienes</label>
          <input id="cartera-pct" type="text" inputmode="decimal" maxlength="6" placeholder="50"></div>
        <button type="button" class="btn" id="cartera-add">Añadir</button>
      </div>
      <p id="cartera-status" class="nv" role="status"></p>
      <div id="cartera-list"></div>
      <div id="cartera-result" aria-live="polite"></div>
      <div class="chips-row">
        <button type="button" class="btn" id="cartera-rebalance">¿Qué debería cambiar?</button>
        <button type="button" class="btn btn-ghost" id="cartera-save">Guardar en navegador</button>
        <button type="button" class="btn btn-ghost" id="cartera-clear">Borrar cartera</button>
      </div>
    </section>"""


def risk_section() -> str:
    return f"""
    <section class="panel" id="riesgo" aria-labelledby="riesgo-title">
      {NV_BOX}
      <h2 id="riesgo-title">Riesgo y cartera con tus series</h2>
      <p class="section-intro">Pega precios de cierre (una línea por activo, hasta 5) o usa las series de <strong>EJEMPLO inventadas</strong>.
      Todo se calcula en tu navegador, nada se envía. Cada resultado dice si es <strong>ESTIMACIÓN</strong> o <strong>SIMULACIÓN</strong>.</p>
      <label class="try-it-label" for="risk-series">Precios de cierre (NOMBRE: 100 101.5 ...)</label>
      <textarea id="risk-series" class="corta" maxlength="60000" spellcheck="false" placeholder="ACT1: 100 101.2 99.8 ..."></textarea>
      <details class="modulo"><summary>Opcional: máximos y mínimos diarios (para HAR) y tasa libre de riesgo</summary>
        <label class="try-it-label" for="risk-band">Dos líneas del primer activo: MAX: ... y MIN: ...</label>
        <textarea id="risk-band" class="corta" maxlength="60000" spellcheck="false"></textarea>
        <label class="try-it-label" for="risk-rate">Tasa libre de riesgo anual (%)</label>
        <input id="risk-rate" type="text" inputmode="decimal" maxlength="7" autocomplete="off" placeholder="0">
      </details>
      <div class="chips-row">
        <button type="button" class="btn" id="risk-run">Calcular</button>
        <button type="button" class="btn btn-ghost" id="risk-example">Usar series de ejemplo</button>
      </div>
      <p id="risk-error" class="sin-fuente" role="alert" hidden></p>
      <div id="risk-result" aria-live="polite"></div>
    </section>"""


def bond_section() -> str:
    def field(key: str, label: str, placeholder: str) -> str:
        return (f'<div><label class="try-it-label" for="bond-{key}">{label}</label>'
                f'<input id="bond-{key}" type="text" inputmode="decimal" maxlength="16" autocomplete="off" placeholder="{placeholder}"></div>')

    return f"""
    <section class="panel" id="bonos" aria-labelledby="bonos-title">
      {NV_BOX}
      <h2 id="bonos-title">Bonos: rendimiento y duración</h2>
      <p class="section-intro">Escribe los datos del bono. Se calculan en tu navegador, nada se envía. Resultado: <strong>ESTIMACIÓN</strong>.</p>
      <div class="row">
        {field("price", "Precio (US$)", "950")}
        {field("face", "Valor nominal (US$)", "1000")}
        {field("coupon", "Cupón anual (%)", "5")}
        {field("years", "Años al vencimiento", "10")}
        <div><label class="try-it-label" for="bond-freq">Pagos por año</label>
          <select id="bond-freq"><option value="1">1</option><option value="2" selected>2</option>
            <option value="4">4</option><option value="12">12</option></select></div>
        <button type="button" class="btn" id="bond-run">Calcular bono</button>
      </div>
      <details class="modulo"><summary>Ver fórmula y ejemplo</summary>
        <p>Fórmula: precio = suma de cada pago / (1 + r)^t. El rendimiento es r × pagos por año.
        Duración modificada = duración de Macaulay / (1 + r).</p>
        <p>Ejemplo: un bono de 1000 que se compra a 1000, con cupón de 5% anual, rinde 5%.</p>
        <p>Cuándo engaña: si el emisor no paga o puede recomprar el bono antes, el rendimiento real es otro.</p>
      </details>
      <p id="bond-error" class="sin-fuente" role="alert" hidden></p>
      <div id="bond-result" aria-live="polite"></div>
    </section>"""


def kind_section() -> str:
    kinds = (("accion", "Acción"), ("etf", "ETF"), ("bono", "Bono"), ("cripto", "Cripto"), ("divisa", "Divisa"), ("seguro", "Seguro"))
    options = "".join(f'<option value="{value}">{label}</option>' for value, label in kinds)
    return f"""
    <section class="panel" id="tipos" aria-labelledby="tipos-title">
      {NV_BOX}
      <h2 id="tipos-title">Evaluar por tipo de activo</h2>
      <p class="section-intro">Cada tipo tiene sus propias reglas. Lo que dejes vacío queda <strong>NO VERIFICADO</strong>. Nada se envía.</p>
      <label class="try-it-label" for="kind-select">Tipo de activo</label>
      <select id="kind-select">{options}</select>
      <p id="kind-note" class="section-intro"></p>
      <div id="kind-fields" class="row"></div>
      <label class="try-it-label" for="kind-source">Fuente y fecha de tus datos (no escribas datos personales)</label>
      <input id="kind-source" type="text" maxlength="200" autocomplete="off" placeholder="Ej. reporte anual 2025">
      <div class="chips-row"><button type="button" class="btn" id="kind-run">Evaluar</button></div>
      <p id="kind-error" class="sin-fuente" role="alert" hidden></p>
      <div id="kind-result" aria-live="polite"></div>
    </section>"""


def diary_section() -> str:
    def line(key: str, label: str) -> str:
        return f'<div><label for="diary-{key}">{label}</label><input type="text" id="diary-{key}" maxlength="200"></div>'

    def area(key: str, label: str, placeholder: str = "") -> str:
        return (
            f'<div><label for="diary-{key}">{label}</label>'
            f'<textarea class="corta" id="diary-{key}" maxlength="1500" placeholder="{placeholder}"></textarea></div>'
        )

    return f"""
    <section class="layer" id="diario" aria-labelledby="diary-title">
      <div class="diary">
        {NV_BOX}
        <h2 id="diary-title">Diario de decisiones</h2>
        <p class="section-intro">Se rellena desde el Evaluador. Edítalo y llévatelo con un clic.</p>
        <div class="grid2">{line("empresa", "Empresa")}{line("ticker", "Ticker")}{line("fecha", "Fecha")}{line("precio", "Precio")}</div>
        {area("tesis", "Tesis en 3 frases")}
        {area("contra", "Argumento en contra")}
        {area("caida", "Qué haría si cae 10%", "Escríbelo antes de que pase")}
        <div class="capa capa-a"><span class="capa-tag">CAPA A - VERIFICADO</span>{area("capaA", "Dato citado (o no verificado)")}</div>
        <div class="capa capa-b"><p class="capa-b-tag">SIMULADO - NO ES UN DATO REAL</p>{area("capaB", "Escenario de la simulación")}</div>
        {line("veredicto", "Veredicto")}
        <fieldset><legend>Mi postura</legend>
          <label><input type="radio" name="diary-posture" value="Seguir investigando" checked> Seguir investigando</label>
          <label><input type="radio" name="diary-posture" value="Esperar más información"> Esperar más información</label>
          <label><input type="radio" name="diary-posture" value="Descartar por ahora"> Descartar por ahora</label>
        </fieldset>
        <div class="actions">
          <button type="button" id="diary-download" class="btn">Descargar .md</button>
          <button type="button" id="diary-copy" class="btn btn-ghost">Copiar</button>
        </div>
        <p id="diary-status" class="hint" role="status"></p>
        <details><summary>Ver el texto (Markdown)</summary>
          <label for="diary-preview">Vista previa</label><textarea id="diary-preview" class="preview" readonly></textarea></details>
      </div>
    </section>"""


def fixed_bars() -> str:
    return """
  <nav class="bottom-nav" aria-label="Menú">
    <a href="#prueba"><span aria-hidden="true">🔎</span>Evaluar</a>
    <a href="#aprender"><span aria-hidden="true">🎓</span>Aprender</a>
    <a href="#cartera"><span aria-hidden="true">💼</span>Cartera</a>
    <a href="#diario"><span aria-hidden="true">📓</span>Diario</a>
  </nav>
  <div class="legal-bar" role="note">No es asesoría financiera. Herramienta para investigar y justificar. La decisión es tuya.</div>"""


LEARN = (
    ("Riesgo", (
        ("Sharpe", "Cuánto rindió por cada unidad de vaivén.", "(rendimiento − tasa libre de riesgo) / volatilidad",
         "rinde 10%, la tasa es 4% y la volatilidad 12%: (10 − 4) / 12 = 0.5.", "castiga igual las subidas y las bajadas."),
        ("Sortino", "Como Sharpe, pero solo cuenta los vaivenes hacia abajo.", "(rendimiento − tasa libre de riesgo) / desviación de las bajadas",
         "(10 − 4) / 8 = 0.75.", "con pocos días malos la cifra sale muy alta."),
        ("Caída máxima", "La peor bajada desde un máximo.", "1 − valle / máximo anterior",
         "100 → 120 → 90 → 110: la peor caída es 1 − 90/120 = 25%.", "solo mide lo que ya pasó."),
        ("Volatilidad", "Cuánto se mueve el precio en un año.", "desviación de los retornos diarios × √252",
         "1% diario × √252 ≈ 15.9% al año.", "en periodos tranquilos sale baja y luego sube de golpe."),
        ("VaR y CVaR", "VaR: el borde del 5% de días peores. CVaR: el promedio de esos días.",
         "VaR = pérdida del último día del 5% peor; CVaR = promedio de ese 5%",
         "en 100 días, los 5 peores son −6, −5, −4, −3 y −3%: VaR 3%, CVaR 4.2%.", "una crisis puede ser peor que todo lo visto en la ventana."),
        ("Beta", "Cuánto se mueve el activo cuando se mueve la referencia.", "covarianza(activo, referencia) / varianza(referencia)",
         "0.00012 / 0.0001 = 1.2.", "cambia con la referencia y con la ventana."),
        ("HAR", "El vaivén de mañana se parece al de ayer, la semana y el mes.", "RV(t+1) = c + b_d·día + b_w·semana + b_m·mes",
         "c = 0, b_d = 0.4, b_w = 0.3, b_m = 0.2 con 2, 1.5 y 1%: 0.8 + 0.45 + 0.2 = 1.45%.", "no anticipa noticias ni saltos."),
        ("GARCH(1,1)", "Un día movido sube el vaivén esperado y luego se calma.", "var(mañana) = ω + α·retorno² + β·var(hoy)",
         "ω = 0.00001, α = 0.10, β = 0.80, retorno 2%, var(hoy) 0.0001: 0.00013.", "aquí se ajusta con una rejilla aproximada."),
        ("Cópula y dependencia de cola", "Mira si dos activos caen juntos en los días malos.",
         "λ_L = 2 · t_{ν+1}( −√((ν+1)(1−ρ)/(1+ρ)) )", "ρ = 0.8 y ν = 4 dan λ_L cerca de 49%.", "hay muy pocos días malos para medirlo con precisión."),
    )),
    ("Cartera y simulación", (
        ("Correlación y dendrograma", "Agrupa los activos que se mueven parecido.", "distancia = √((1 − correlación) / 2)",
         "correlación 0.5 da distancia 0.5.", "las correlaciones suben en las crisis."),
        ("HRP", "Reparte entre familias de activos según su riesgo, sin invertir la matriz.",
         "peso de un grupo = 1 − su varianza / (suma de varianzas de los dos grupos)",
         "vaivén 10% y 20% (varianzas 0.01 y 0.04): 80% y 20%.", "depende del periodo usado para medir."),
        ("Markowitz (mínima varianza)", "El reparto que menos se habría movido.", "minimizar wᵀ·Σ·w con pesos ≥ 0 que suman 1",
         "dos activos sin relación con varianzas 0.01 y 0.04: 80% y 20%.", "es muy sensible a errores en las covarianzas."),
        ("Peso igual", "La línea base: repartir parejo.", "peso = 1 / número de activos", "4 activos: 25% cada uno.", "ignora el riesgo de cada uno."),
        ("Monte Carlo", "Miles de caminos posibles: P5, P50 y P95.", "S(t+1) = S(t)·exp((μ − σ²/2)·dt + σ·√dt·Z)",
         "con 1000 caminos, P5 es el resultado que solo 50 no alcanzan.", "son escenarios, no predicción; subestima caídas extremas."),
    )),
    ("Evaluar", (
        ("P/E trailing y forward", "Años de ganancia que pagas: con lo ya ganado o con lo que se espera ganar.", "precio / EPS",
         "precio 100 y EPS 5: 20. Con EPS esperado 6: 16.7.", "el forward depende de una predicción que puede fallar."),
        ("Crecimiento implícito", "Cuánto espera la estimación que crezca la ganancia.", "EPS forward / EPS trailing − 1",
         "6 / 5 − 1 = 20%.", "una ganancia única en el año pasado lo distorsiona."),
        ("Deuda / EBITDA", "Años de ganancia operativa para pagar la deuda.", "deuda total / EBITDA", "600 / 200 = 3.", "EBITDA no es efectivo."),
        ("ROE", "Ganancia sobre el dinero de los dueños.", "utilidad neta / patrimonio", "50 / 400 = 12.5%.", "mucha deuda puede inflarlo."),
        ("Margen neto", "Lo que queda de cada dólar vendido.", "utilidad neta / ingresos", "50 / 500 = 10%.", "cambia mucho entre sectores."),
        ("Flujo de caja libre", "Efectivo que sobra después de invertir.", "flujo operativo − capex", "90 − 30 = 60.",
         "se puede subir un año recortando inversión. Esta es la variante simple con dos datos; "
         "la sección Cálculos usa una más detallada (EBITDA − impuestos − CAPEX − ΔWK), la que "
         "corre el pipeline cuando ya hay cifras verificadas del 10-K."),
        ("Crecimiento de ingresos", "Si vende más que antes.", "ingresos / ingresos anteriores − 1", "550 / 500 − 1 = 10%.", "puede venir de compras de otras empresas."),
        ("Bonos: rendimiento y duración", "Lo que rinde y cuánto se mueve si cambian las tasas.",
         "precio = suma de pagos / (1 + r)^t; duración modificada = Macaulay / (1 + r)",
         "comprado a su valor nominal con cupón 5%, rinde 5%.", "si el emisor no paga, el rendimiento real es otro."),
        ("Calidad crediticia", "La nota que una agencia da a quien debe el dinero.", "BBB- o mejor se llama grado de inversión",
         "A pasa; BB no pasa.", "las agencias pueden llegar tarde."),
        ("Cripto: liquidez", "Si podrías salir sin mover el precio.", "tu monto / volumen diario",
         "1 000 sobre 500 000 al día = 0.2%.", "el volumen puede estar inflado o desaparecer."),
        ("Divisas: diferencial", "La diferencia de interés entre las dos monedas.", "tasa que compras − tasa que vendes",
         "5% − 3% = 2 puntos.", "un movimiento del tipo de cambio puede borrar ese interés."),
        ("Seguros: costo frente a cobertura", "Cuánto pagas por la protección.", "prima anual / cobertura",
         "600 / 100 000 = 0.6%.", "no dice nada de las exclusiones; hay que leerlas."),
    )),
)


def learn_section() -> str:
    groups = []
    for title, items in LEARN:
        cards = "".join(
            f'<details class="modulo"><summary>{name}</summary><p>{simple}</p><p><strong>Fórmula:</strong> {formula}</p>'
            f'<p><strong>Ejemplo:</strong> {example}</p><p class="risk-engana">Cuándo engaña: {misleads}</p></details>'
            for name, simple, formula, example, misleads in items
        )
        groups.append(f"<h3>{title}</h3>{cards}")
    return f"""
    <section class="panel" id="aprender" aria-labelledby="aprender-title">
      <h2 id="aprender-title">Aprender: cada fórmula en simple</h2>
      <p class="section-intro">Los números de los ejemplos son inventados para explicar.</p>
      {"".join(groups)}
    </section>"""
