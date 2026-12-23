// --- Interfaz de riesgo y cartera. Solo createElement/textContent. Sin red ni almacenamiento.
(function () {
  "use strict";
  if (typeof QR === "undefined") return;
  var run = document.getElementById("risk-run");
  if (!run) return;
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function add(p) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) p.appendChild(arguments[i]); return p; }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function num(v, d) { return v === null || v === undefined || !isFinite(v) ? QR.NV : v.toFixed(d); }
  function pct(v, d) { return v === null || v === undefined || !isFinite(v) ? QR.NV : (v * 100).toFixed(d) + "%"; }
  function tag(kind) { return el("span", "origen " + (kind === "SIMULACIÓN" ? "origen-sim" : "origen-est"), kind); }
  function block(kind, title, simple, misleads) {
    var b = el("div", "bloque risk-block");
    add(b, el("h4", "", title), tag(kind), el("p", "", simple), el("p", "risk-engana", "Cuándo engaña: " + misleads));
    return b;
  }
  function table(headers, rows, open) {
    var t = el("table", open ? "tabla" : "tabla stack"), hr = el("tr");
    headers.forEach(function (h) { hr.appendChild(el("th", "", h)); });
    add(t, add(el("thead"), hr));
    var body = el("tbody");
    rows.forEach(function (r) {
      var tr = el("tr");
      r.forEach(function (c, i) { var td = el("td", "", c); td.setAttribute("data-label", headers[i]); tr.appendChild(td); });
      body.appendChild(tr);
    });
    t.appendChild(body);
    return t;
  }
  function formula(text, example) {
    var d = el("details", "modulo");
    add(d, el("summary", "", "Ver fórmula y ejemplo"), el("p", "", "Fórmula: " + text), el("p", "", "Ejemplo: " + example));
    return d;
  }
  function render(res) {
    var out = $("risk-result");
    clear(out);
    var err = $("risk-error");
    if (!res.ok) { err.textContent = res.error; err.hidden = false; return; }
    err.hidden = true;
    var assets = add(block("ESTIMACIÓN", "Sharpe, Sortino y caída máxima por activo",
      "Sharpe: cuánto rindió por cada unidad de vaivén (más alto = mejor en el pasado). Sortino: igual, pero solo cuenta los vaivenes hacia abajo. Caída máxima: la peor bajada desde un máximo hasta el siguiente mínimo.",
      "con pocos datos o un periodo tranquilo salen cifras bonitas; la caída máxima solo mide lo que pasó en tus datos, el futuro puede ser peor."),
      table(["Activo", "Precios", "Sharpe", "Sortino", "Caída máxima"], res.assets.map(function (a) {
        return [a.name, String(a.points), num(a.sharpe, 2), num(a.sortino, 2), pct(a.max_drawdown, 1)];
      })));
    add(out, assets);
    var pb = block("SIMULACIÓN", "HRP vs Markowitz vs peso igual",
      "Tres formas de repartir el dinero entre tus activos, probadas hacia adelante: cada reparto se calcula solo con datos anteriores y luego se mide en los días siguientes. HRP agrupa activos parecidos; Markowitz busca la menor varianza; peso igual reparte parejo.",
      "depende del periodo elegido, no incluye comisiones, impuestos ni deslizamiento y solo usa posiciones largas. Ganar en el pasado no asegura nada.");
    if (!res.portfolio) add(pb, el("p", "nv", "No verificado: hacen falta 2 o más series del mismo largo (más de 141 retornos) y que ninguna sea constante."));
    else {
      var labels = { hrp: "HRP", markowitz: "Markowitz (mín. varianza)", igual: "Peso igual" };
      add(pb, table(["Método", "Retorno total", "Volatilidad", "Sharpe", "Sortino", "Caída máx.", "Rotación"],
        Object.keys(res.portfolio).map(function (k) {
          var m = res.portfolio[k];
          return [labels[k], pct(m.retorno_total, 1), pct(m.volatilidad, 1), num(m.sharpe, 2), num(m.sortino, 2), pct(m.max_drawdown, 1), pct(m.rotacion, 1)];
        })));
      add(pb, el("small", "", "Pesos finales — " + Object.keys(res.portfolio).map(function (k) {
        var w = res.portfolio[k].pesos_actuales;
        return labels[k] + ": " + Object.keys(w).map(function (n) { return n + " " + pct(w[n], 1); }).join(", ");
      }).join(" · ")));
    }
    add(out, pb);
    var hb = block("ESTIMACIÓN", "HAR y GARCH: pronóstico de volatilidad",
      "Predice cuánto se moverá el precio mañana usando cuánto se movió ayer, esta semana y este mes. Se ajusta con el 70% inicial de los datos y se prueba en el resto, contra GARCH y contra la regla simple «mañana = hoy». Gana el que tiene menor error RMSE.",
      "un periodo de prueba corto o con un solo shock da un resultado que no se repite. GARCH se ajusta aquí con una rejilla aproximada, no con máxima verosimilitud exacta.");
    add(hb, formula("HAR: vol(mañana) = c + b_d·día + b_w·semana + b_m·mes. GARCH: var(mañana) = ω + α·retorno² + β·var(hoy).",
      "con ω = 0.00001, α = 0.10, β = 0.80, un retorno de 2% y var(hoy) = 0.0001: var(mañana) = 0.00001 + 0.00004 + 0.00008 = 0.00013."));
    if (!res.har) add(hb, el("p", "nv", "No verificado: hacen falta al menos 120 días válidos."));
    else {
      var rows = [["HAR", num(res.har.har.rmse, 8), num(res.har.har.mae, 8)]];
      if (res.har.garch) rows.push(["GARCH(1,1)", num(res.har.garch.rmse, 8), num(res.har.garch.mae, 8)]);
      rows.push(["Mañana = hoy", num(res.har.ingenuo.rmse, 8), num(res.har.ingenuo.mae, 8)]);
      var winners = { har: "HAR", garch: "GARCH(1,1)", ingenuo: "«mañana = hoy»" };
      add(hb, el("p", "", "Fuente de la volatilidad: " + res.harSource),
        table(["Modelo", "Error RMSE", "Error MAE"], rows),
        el("p", "", res.har.le_gana_al_ingenuo ? "HAR le ganó a «mañana = hoy» en este periodo de prueba." : "HAR NO le ganó a «mañana = hoy» en este periodo de prueba."),
        el("p", res.har.garch ? "" : "nv", res.har.garch ? "Menor error en este periodo: " + winners[res.har.mejor] + " (α = " + num(res.har.alpha, 2) + ", β = " + num(res.har.beta, 2) + ")."
          : "GARCH no verificado: los máximos y mínimos deben tener el mismo número de días que los precios."));
    }
    add(out, hb);
    var cb = block("ESTIMACIÓN", "Cópula: ¿se estrellan juntos?" + (res.copulaPair ? " (" + res.copulaPair[0] + " y " + res.copulaPair[1] + ")" : ""),
      "Mira si dos activos tienden a caer a la vez en sus peores días. La cópula gaussiana dice que casi nunca; la t-cópula deja que sí pase. «Caen juntos» es la fracción de los peores días del primero en que el segundo también estuvo entre sus peores.",
      "con pocas observaciones hay muy pocos días malos (los de la cola) y la cifra salta; en una crisis real la dependencia puede ser mayor que la estimada.");
    if (!res.copula) add(cb, el("p", "nv", "No verificado: hacen falta 2 series con entre 100 y 1500 retornos y valores distintos entre sí."));
    else {
      var c = res.copula;
      add(cb, table(["Dato", "Valor"], [["Correlación (rho)", num(c.rho, 3)], ["Grados de libertad (nu)", String(c.nu)],
        ["Dependencia de cola, t-cópula", pct(c.lambda_l_t, 1)], ["Dependencia de cola, gaussiana", pct(c.lambda_l_gauss, 1)],
        ["Mejor ajuste", c.mejor === "t" ? "t-cópula" : "gaussiana"], ["Caen juntos (peores días)", pct(c.caen_juntos, 1) + " de " + c.dias_malos + " días"]]));
    }
    add(out, cb);
    var ab = block("ESTIMACIÓN", "Alerta de diversificación falsa",
      "Revisa todos los pares. Si el modelo (λ_L) o lo que pasó en tus datos (caen juntos) llega a " + pct(0.25, 0) + ", tener los dos puede protegerte menos de lo que parece. Trata todas las series que pegaste como posiciones grandes.",
      "el umbral de 25% es una elección de este proyecto, no una norma; con pocos días malos un aviso puede ser casualidad, y que no haya alerta no significa que no puedan caer juntos.");
    add(ab, formula("λ_L = 2 · t_{ν+1}( −√((ν+1)(1−ρ)/(1+ρ)) ), donde ρ es la correlación y ν los grados de libertad.",
      "con ρ = 0.8 y ν = 4, λ_L es cerca de 49%: hay alerta. Con ρ = 0.1 y ν = 30, λ_L es casi 0%, pero si en 5 de los 20 peores días cayeron juntos (25%), también hay alerta."));
    if (!res.alert) add(ab, el("p", "nv", "No verificado: hacen falta 2 o más series del mismo largo, con 100 a 1500 retornos."));
    else {
      add(ab, el("p", res.alert.alerta ? "sin-fuente" : "", res.alert.alerta ? "⚠️ Alerta: hay pares que tienden a caer juntos." : "Ningún par llegó al umbral en estos datos."),
        table(["Par", "λ_L", "Caen juntos", "Resultado"], res.alert.pares.map(function (p) {
          return [p.a + " y " + p.b, pct(p.lambda_l_t, 1), pct(p.caen_juntos, 1) + " de " + p.dias_malos + " días", p.alerta ? "⚠️ Diversificación falsa (" + p.motivo + ")" : "Sin alerta"];
        })));
    }
    add(out, ab, el("p", "disclaimer-mini", "Resultados sobre el pasado y sobre datos que tú pegaste o de ejemplo. No es una señal de compra o venta."));
    out.classList.remove("rise"); void out.offsetWidth; out.classList.add("rise");
  }
  function renderBond(res) {
    var out = $("bond-result"), err = $("bond-error");
    clear(out);
    if (!res.ok) { err.textContent = res.error; err.hidden = false; return; }
    err.hidden = true;
    var b = res.bond;
    add(out, add(block("ESTIMACIÓN", "Rendimiento y duración del bono",
      "Rendimiento al vencimiento: lo que ganarías al año si compras a ese precio y cobras todo hasta el final. Duración: qué tanto se mueve el precio cuando cambian las tasas.",
      "usa datos que tú escribiste (no verificados), supone cupón fijo y que el emisor paga todo; no mide la calidad crediticia."),
      table(["Dato", "Valor"], [["Rendimiento al vencimiento", pct(b.ytm, 2)], ["Duración de Macaulay (años)", num(b.macaulay, 2)],
        ["Duración modificada", num(b.modificada, 2)], ["Cambio de precio si la tasa sube 1 punto", pct(b.cambio_si_tasa_sube_1, 2)]], true)));
  }
  var bondRun = $("bond-run");
  if (bondRun) bondRun.addEventListener("click", function () {
    renderBond(QR.analyzeBond($("bond-price").value, $("bond-face").value, $("bond-coupon").value, $("bond-years").value, $("bond-freq").value));
  });
  function go() { render(QR.analyze($("risk-series").value, $("risk-band").value, $("risk-rate").value)); }
  run.addEventListener("click", go);
  $("risk-example").addEventListener("click", function () {
    var t = QR.exampleText();
    $("risk-series").value = t.series; $("risk-band").value = t.band; $("risk-rate").value = "2";
    go();
  });
})();
