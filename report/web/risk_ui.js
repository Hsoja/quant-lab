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
  function table(headers, rows) {
    var t = el("table", "tabla stack"), hr = el("tr");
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
    var hb = block("ESTIMACIÓN", "HAR: pronóstico de volatilidad",
      "Predice cuánto se moverá el precio mañana usando cuánto se movió ayer, esta semana y este mes. Se ajusta con el 70% inicial de los datos y se prueba en el resto, contra la regla simple «mañana = hoy». «Le gana» significa que su error fue menor.",
      "un periodo de prueba corto o con un solo shock da un resultado que no se repite. La comparación contra GARCH no está implementada: no verificado.");
    if (!res.har) add(hb, el("p", "nv", "No verificado: hacen falta al menos 120 días válidos."));
    else {
      add(hb, el("p", "", "Fuente de la volatilidad: " + res.harSource),
        table(["Modelo", "Error RMSE", "Error MAE"], [["HAR", num(res.har.har.rmse, 8), num(res.har.har.mae, 8)], ["Mañana = hoy", num(res.har.ingenuo.rmse, 8), num(res.har.ingenuo.mae, 8)]]),
        el("p", "", res.har.le_gana_al_ingenuo ? "HAR le ganó a «mañana = hoy» en este periodo de prueba." : "HAR NO le ganó a «mañana = hoy» en este periodo de prueba."));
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
    add(out, cb, el("p", "disclaimer-mini", "Resultados sobre el pasado y sobre datos que tú pegaste o de ejemplo. No es una señal de compra o venta."));
    out.classList.remove("rise"); void out.offsetWidth; out.classList.add("rise");
  }
  function go() { render(QR.analyze($("risk-series").value, $("risk-band").value, $("risk-rate").value)); }
  run.addEventListener("click", go);
  $("risk-example").addEventListener("click", function () {
    var t = QR.exampleText();
    $("risk-series").value = t.series; $("risk-band").value = t.band; $("risk-rate").value = "2";
    go();
  });
})();
