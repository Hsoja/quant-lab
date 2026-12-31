// --- Interfaz: buscador, evaluador, monitor, módulos, cartera y diario.
// Solo createElement/textContent. Sin red. Guardado solo en este navegador.
(function () {
  "use strict";
  var dataEl = document.getElementById("evaluator-data");
  if (!dataEl) return;
  function readJson(el) { try { return JSON.parse((el && el.getAttribute("data-json")) || "{}"); } catch (e) { return {}; } }
  var examples = readJson(dataEl);
  var cited = readJson(document.getElementById("cited-data"));
  var companies = readJson(document.getElementById("companies-data"));
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var NS = "http://www.w3.org/2000/svg";
  var TOTAL = 10000;
  var KEY_PORTFOLIO = "quantlab.cartera.v1", KEY_NOTES = "quantlab.contexto.v1";
  var current = "SPGI", lastEval = null, lastContext = "";

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function add(parent) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]); return parent; }
  function animate(n) { n.classList.remove("rise"); void n.offsetWidth; n.classList.add("rise"); }
  function store(key, value) {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) { return false; }
  }
  function load(key) { try { return JSON.parse(window.localStorage.getItem(key)); } catch (e) { return null; } }

  function capaA(title, children) {
    var box = el("div", "capa capa-a");
    add(box, el("span", "capa-tag", "CAPA A - VERIFICADO"), el("h4", "", title));
    children.forEach(function (c) { box.appendChild(c); });
    return box;
  }
  function capaB(title, children) {
    var box = el("div", "capa capa-b");
    add(box, el("p", "capa-b-tag", "SIMULADO - NO ES UN DATO REAL"), el("h4", "", title));
    children.forEach(function (c) { box.appendChild(c); });
    return box;
  }
  function noSource(text) { return el("p", "sin-fuente", text || "no verificado. No hay fuente: no se rellena con 0."); }

  function citedList(ticker) {
    var c = QL.own(cited, ticker) ? cited[ticker] : null;
    var out = [];
    [["revenue", "Ingresos"], ["net_income", "Utilidad neta"], ["operating_income", "Utilidad operativa"], ["capex", "CAPEX"]].forEach(function (pair) {
      var f = QL.figure(c, pair[0]);
      var item = el("div", "cifra");
      if (!f) {
        add(item, el("b", "", pair[1] + ": "), el("span", "nv", "NO VERIFICADO"));
      } else {
        var box = el("div", "sello sello-si"), src = el("a", "", c.fuente + " " + c.doc_id);
        if (String(c.url || "").indexOf("https://www.sec.gov/") === 0) { src.href = c.url; src.target = "_blank"; src.rel = "noopener noreferrer"; }
        add(box, el("b", "", "VERIFICADO"), el("span", "", " ["), src,
          el("span", "", " | " + f.citation.seccion + " | "), el("q", "", f.citation.frase_exacta.replace(/\s+/g, " ")),
          el("span", "", "] · Fecha del reporte: " + c.fecha));
        add(item, el("b", "", pair[1] + ": " + QL.money(f.value)), box);
      }
      out.push(item);
    });
    return out;
  }
  function capaAFor(ticker) {
    return QL.own(cited, ticker) ? capaA(ticker + " · cifras del reporte oficial", citedList(ticker))
      : capaA(ticker + " · sin reporte citado", [noSource()]);
  }

  // ---------- buscador ----------
  function select(ticker, scroll) {
    current = ticker;
    var box = $("search-result");
    clear(box);
    var c = examples[ticker];
    var head = el("div", "ficha-card");
    [["Empresa", c.nombre], ["Tipo", c.tipo_activo + " · " + c.sector], ["Precio de ejemplo", QL.money(c.precio_ejemplo)], ["Estado del ejemplo", QL.EJ]].forEach(function (p) {
      add(head, add(el("div"), el("span", "ficha-item-label", p[0]), el("span", "ficha-item-value", p[1])));
    });
    add(box, el("p", "ej-tag", ticker + " · " + QL.EJ), head, capaAFor(ticker));
    animate(box);
    $("evaluator-ticker").value = ticker;
    $("evaluator-price").value = String(c.precio_ejemplo);
    $("evaluator-error").hidden = true;
    runEvaluator();
    renderMonitor(ticker);
    renderFlags(ticker);
    $("mc-source").value = ticker;
    $("mc-source").dispatchEvent(new Event("change"));
    document.dispatchEvent(new CustomEvent("company-chosen", { detail: { ticker: ticker, qa: (companies[ticker] && companies[ticker].qa) || [] } }));
    if (scroll) box.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "nearest" });
  }
  function search(raw) {
    var t = QL.parseTicker(raw), err = $("search-error");
    if (!t || !QL.own(examples, t)) {
      err.textContent = t || !String(raw).trim() ? QL.NOT_FOUND : "Revisa el ticker: solo letras, de 1 a 5.";
      err.hidden = false;
      return;
    }
    err.hidden = true;
    $("search-input").value = t;
    closeSuggest();
    select(t, true);
    document.title = t + " (ejemplo) — Quant Lab";
    animate(document.querySelector("#simulacion .mc-controls"));
    animate($("modulos"));
  }
  var options = [], active = 0;
  function closeSuggest() {
    options = [];
    $("search-suggest").hidden = true;
    $("search-input").setAttribute("aria-expanded", "false");
    $("search-input").removeAttribute("aria-activedescendant");
  }
  function highlight(i) {
    active = (i + options.length) % options.length;
    Array.prototype.forEach.call($("search-suggest").children, function (li, n) { li.setAttribute("aria-selected", n === active ? "true" : "false"); });
    $("search-input").setAttribute("aria-activedescendant", "suggest-" + options[active]);
  }
  function showSuggest() {
    var list = $("search-suggest"), raw = $("search-input").value.trim(), err = $("search-error");
    clear(list);
    var found = QL.suggest(raw, examples);
    // Con una sola letra todavía no se puede decir que "no está".
    err.hidden = !(raw.length >= 2 && !found.length);
    if (!err.hidden) err.textContent = QL.NOT_FOUND;
    if (!found.length) { closeSuggest(); return; }
    options = found;
    found.forEach(function (t, i) {
      var li = add(el("li"), el("strong", "", t), el("span", "", examples[t].nombre), el("small", "", "EJEMPLO"));
      li.id = "suggest-" + t;
      li.setAttribute("role", "option");
      // pointerdown + preventDefault: si no, el blur cierra la lista antes del clic.
      li.addEventListener("pointerdown", function (e) { e.preventDefault(); });
      li.addEventListener("click", function () { search(t); });
      li.addEventListener("pointermove", function () { highlight(i); });
      list.appendChild(li);
    });
    list.hidden = false;
    $("search-input").setAttribute("aria-expanded", "true");
    highlight(0);
  }
  $("search-btn").addEventListener("click", function () { search($("search-input").value); });
  $("search-input").addEventListener("input", showSuggest);
  $("search-input").addEventListener("blur", closeSuggest);
  $("search-input").addEventListener("keydown", function (e) {
    if (e.key === "Enter") { e.preventDefault(); search(options.length ? options[active] : e.target.value); }
    else if (e.key === "Escape") closeSuggest();
    else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && options.length) { e.preventDefault(); highlight(active + (e.key === "ArrowDown" ? 1 : -1)); }
  });
  document.querySelectorAll("[data-ticker]").forEach(function (b) { b.addEventListener("click", function () { search(b.getAttribute("data-ticker")); }); });

  // ---------- evaluador ----------
  // Worker de fundamentales en vivo (SPEC.md 14.8): mismo origen que el
  // Worker de precio de Monte Carlo, ruta distinta. Solo se llama cuando el
  // ticker escrito NO está en la lista fija de ejemplos — nunca reemplaza
  // esa ruta, que sigue funcionando exactamente igual que antes.
  var FUNDAMENTALS_WORKER_URL = "https://quant-lab-price-worker.katherinemauricio7.workers.dev";
  function fetchLiveEvaluation(ticker, price) {
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timeoutId = controller ? setTimeout(function () { controller.abort(); }, 25000) : null;
    return fetch(
      FUNDAMENTALS_WORKER_URL + "/fundamentals?ticker=" + encodeURIComponent(ticker),
      controller ? { signal: controller.signal } : undefined,
    )
      .then(function (res) {
        if (timeoutId) clearTimeout(timeoutId);
        return res.json().catch(function () { return null; });
      })
      .then(function (data) {
        if (!data || typeof data.no_verificado !== "boolean") return { ok: false, error: QL.LIVE_NOT_VERIFIED };
        return QL.evaluateLive({ ticker: ticker, price: String(price) }, data);
      })
      .catch(function () {
        if (timeoutId) clearTimeout(timeoutId);
        return { ok: false, error: QL.LIVE_NOT_VERIFIED };
      });
  }
  var countWatcher = null;
  function formatMetric(m, v) { return (m.signed && v > 0 ? "+" : "") + v.toFixed(1) + m.suffix; }
  function countUp(node, m) {
    var start = null;
    function step(ts) {
      if (start === null) start = ts;
      var k = Math.min((ts - start) / 1100, 1);
      node.textContent = formatMetric(m, m.value * (1 - Math.pow(1 - k, 3)));
      if (k < 1) window.requestAnimationFrame(step);
    }
    window.requestAnimationFrame(step);
  }
  function scoreboard(res) {
    var wrap = el("div", "marcadores"), grid = el("div", "marcador-grid"), counters = [];
    res.metrics.forEach(function (m) {
      var card = el("div", "marcador marcador-" + m.layer);
      add(card, el("span", "marcador-label", m.label));
      if (m.value === null) {
        add(card, el("strong", "marcador-nv", "NO VERIFICADO"), el("small", "", "Sin fuente: no se rellena con 0."));
      } else {
        var num = el("strong", "marcador-num", formatMetric(m, m.value));
        num.setAttribute("aria-hidden", "true");
        counters.push([num, m]);
        add(card, num, el("span", "sr-only", formatMetric(m, m.value)),
          el("span", "origen origen-" + m.layer, m.layer === "A" ? "CAPA A" : m.layer === "xbrl" ? "SEC XBRL" : QL.EJ), el("small", "", m.note));
      }
      grid.appendChild(card);
    });
    var total = res.filters.length;
    var bar = el("div", "ql-progress");
    add(bar, el("strong", "", res.passed + " de " + total + " pasaron"),
      res.missing ? el("span", "nv", " · " + res.missing + " sin verificar") : null);
    var track = el("div", "ql-track"), fill = el("i");
    track.setAttribute("role", "progressbar");
    track.setAttribute("aria-label", "Filtros que pasaron");
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", String(total));
    track.setAttribute("aria-valuenow", String(res.passed));
    fill.style.width = (res.passed / total * 100) + "%";
    add(bar, add(track, fill), el("small", "", "Incluye filtros con datos de ejemplo: no es una calificación de la empresa."));
    add(wrap, grid, bar);

    if (countWatcher) countWatcher.disconnect();
    if (!reduced && "IntersectionObserver" in window) {
      // Se cuenta al verse en pantalla; si no, la animación corre donde nadie la mira.
      countWatcher = new IntersectionObserver(function (entries) {
        if (!entries[0].isIntersecting) return;
        countWatcher.disconnect();
        wrap.classList.add("contando");
        counters.forEach(function (c) { countUp(c[0], c[1]); });
      }, { threshold: 0.4 });
      countWatcher.observe(wrap);
    }
    return wrap;
  }
  function forwardBlock(fw) {
    var box = el("div", "bloque forward-pe");
    add(box, el("h4", "", "P/E trailing vs P/E forward"), el("span", "origen origen-ejemplo", fw.tag));
    function line(label, value) { return el("p", "", label + ": " + value); }
    function n(v, d) { return v === null ? QL.NV : v.toFixed(d); }
    add(box, line("EPS trailing", fw.trailingEps === null ? QL.NV : "US$ " + n(fw.trailingEps, 2) + " · " + fw.trailingSource),
      line("EPS forward", fw.forwardEps === null ? QL.NV : "US$ " + n(fw.forwardEps, 2) + " · " + fw.forwardSource),
      line("P/E trailing", n(fw.trailingPE, 1)), line("P/E forward", n(fw.forwardPE, 1)),
      line("Crecimiento implícito (EPS forward ÷ EPS trailing − 1)", fw.growth === null ? QL.NV : (fw.growth > 0 ? "+" : "") + n(fw.growth, 1) + "%"));
    add(box, el("span", "estado estado-" + (fw.state === "PASA" ? "si" : fw.state === "NO PASA" ? "no" : "nv"), fw.state));
    fw.reasons.concat(fw.explain, fw.warnings).forEach(function (t) { box.appendChild(el("p", "", t)); });
    box.appendChild(el("small", "", "Es una comparación para entender, no una señal de compra o venta."));
    return box;
  }
  // Construye el resultado (tabla, veredicto, tesis...) para cualquier
  // resultado "ok" de QL.evaluate o QL.evaluateLive — mismas piezas visuales
  // para las dos rutas, para que una no se vea como "de segunda". La única
  // diferencia real es que res.forward solo existe en la ruta de ejemplos
  // (el P/E forward necesita un EPS de ejemplo que la ruta en vivo no usa).
  function renderEvaluatorResult(res) {
    var out = $("evaluator-result");
    clear(out);
    var table = el("table", "tabla stack");
    var hr = el("tr");
    ["Filtro", "Fórmula", "Valor", "Regla", "Fuente + Fecha", "Estado"].forEach(function (h) { hr.appendChild(el("th", "", h)); });
    add(table, add(el("thead"), hr));
    var body = el("tbody");
    res.filters.forEach(function (f) {
      var tr = el("tr", "layer-row-" + f.layer);
      function td(label, node) { var c = el("td"); c.setAttribute("data-label", label); c.appendChild(node); tr.appendChild(c); return c; }
      td("Filtro", el("strong", "", f.name));
      td("Fórmula", el("code", "", f.formula));
      td("Valor", el("span", f.value === QL.NV ? "nv" : "", f.value));
      td("Regla", el("span", "", f.rule));
      var origenLabel = f.layer === "A" ? "CAPA A - CALCULADO" : f.layer === "xbrl" ? "SEC XBRL - CALCULADO" : f.layer === "ejemplo" ? QL.EJ : "NO VERIFICADO";
      var src = td("Fuente + Fecha", el("span", "origen origen-" + f.layer, origenLabel));
      src.appendChild(el("small", "", "Fuente: " + f.source + " · Fecha del reporte: " + f.date));
      if (f.quote) add(src, el("blockquote", "", f.quote));
      td("Estado", el("span", "estado estado-" + (f.state === "PASA" ? "si" : f.state === "NO PASA" ? "no" : "nv"), f.state));
      body.appendChild(tr);
    });
    table.appendChild(body);
    var verdict = el("div", "veredicto " + (res.verdict === "PASA" ? "si" : res.verdict === "NO PASA" ? "no" : "nv"));
    add(verdict, el("strong", "", res.ticker + ": " + res.verdict), el("span", "", res.detail + " · no es una señal de compra o venta"));
    var fix = el("div", "bloque");
    add(fix, el("h4", "", "Qué arreglar primero"));
    if (res.fixes.length) { var ul = el("ul"); res.fixes.forEach(function (t) { ul.appendChild(el("li", "", t)); }); fix.appendChild(ul); }
    else fix.appendChild(el("p", "", "Ningún filtro evaluado falló."));
    var thesis = el("div", "bloque");
    add(thesis, el("h4", "", "Tesis en 3 frases"));
    res.thesis.forEach(function (t) { thesis.appendChild(el("p", "", t)); });
    var against = add(el("div", "bloque"), el("h4", "", "Argumento en contra"), el("p", "", res.against));
    var you = el("p", "tu-decides", "Tú decides.");
    var toDiary = el("a", "btn btn-ghost", "Llevar al Diario ↓");
    toDiary.href = "#diario";
    add(out, verdict, scoreboard(res));
    if (res.forward) out.appendChild(forwardBlock(res.forward));
    add(out, table, fix, thesis, against, you, toDiary);
    animate(out);
  }
  function runEvaluator() {
    var inputTicker = $("evaluator-ticker").value, inputPrice = $("evaluator-price").value;
    var res = QL.evaluate({ ticker: inputTicker, price: inputPrice, horizon: $("evaluator-horizon").value,
      epsTrailing: $("evaluator-eps-trailing").value, epsForward: $("evaluator-eps-forward").value }, examples, cited);
    var out = $("evaluator-result"), err = $("evaluator-error");
    if (res.ok) {
      err.hidden = true;
      lastEval = res;
      renderEvaluatorResult(res);
      syncDiary();
      return;
    }
    var t = QL.parseTicker(inputTicker), p = QL.parseNumber(inputPrice);
    if (res.error !== QL.NOT_FOUND || !t || p === null) {
      lastEval = null;
      clear(out);
      err.textContent = res.error;
      err.hidden = false;
      syncDiary();
      return;
    }
    // No está en la lista fija de ejemplos: antes de rendirse, se intenta
    // con datos oficiales en vivo de la SEC (SPEC.md 14.8, Worker
    // /fundamentals) — nunca al revés, y nunca se mezclan las dos fuentes en
    // un mismo resultado.
    lastEval = null;
    err.hidden = true;
    clear(out);
    out.appendChild(el("p", "ql-live-status", "Buscando " + t + " con datos oficiales de la SEC (sin cita textual)..."));
    var requestTicker = t;
    fetchLiveEvaluation(t, p).then(function (liveRes) {
      // El usuario pudo cambiar de ticker mientras se esperaba la respuesta.
      if (QL.parseTicker($("evaluator-ticker").value) !== requestTicker) return;
      if (!liveRes.ok) {
        clear(out);
        lastEval = null;
        err.textContent = liveRes.error;
        err.hidden = false;
        syncDiary();
        return;
      }
      lastEval = liveRes;
      renderEvaluatorResult(liveRes);
      syncDiary();
    });
  }
  $("evaluator-form-btn").addEventListener("click", runEvaluator);
  ["evaluator-ticker", "evaluator-price"].forEach(function (id) {
    $(id).addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); runEvaluator(); } });
  });

  // ---------- monitor ----------
  function renderMonitor(ticker) {
    var stat = $("monitor-static"), dyn = $("monitor-dyn");
    var isStatic = stat.getAttribute("data-company") === ticker;
    stat.hidden = !isStatic;
    clear(dyn);
    if (!isStatic) dyn.appendChild(capaAFor(ticker));
    animate(isStatic ? stat : dyn);
  }

  // ---------- banderas rojas ----------
  function renderFlags(ticker) {
    var out = $("fraud-result");
    clear(out);
    var r = QL.redFlags(ticker, examples);
    if (!r) { out.appendChild(el("p", "sin-fuente", QL.NOT_FOUND)); return; }
    var cards = el("div", "acordeon");
    r.items.forEach(function (i) {
      var d = el("details", "tarjeta nivel-" + (i.level === QL.NV ? "nv" : i.level.toLowerCase()));
      d.setAttribute("name", "banderas");
      add(d, add(el("summary"), el("span", "nivel", i.level), el("span", "", i.name)),
        el("p", "", "Fórmula: " + i.formula), el("p", "", "Valor de ejemplo: " + i.value), el("p", "", "Niveles: " + i.rule),
        el("p", "", "Fuente: " + i.source + " · Fecha del reporte: " + i.date));
      cards.appendChild(d);
    });
    add(out, capaB(r.title, [cards, el("p", "disclaimer-mini", "Esto es una señal para revisar, no una acusación.")]));
    animate(out);
  }
  $("fraud-btn").addEventListener("click", function () {
    var t = QL.parseTicker($("evaluator-ticker").value);
    if (t) renderFlags(t); else { clear($("fraud-result")); $("fraud-result").appendChild(el("p", "sin-fuente", "Revisa el ticker del Evaluador.")); }
  });

  // ---------- tabla genérica ----------
  function table(headers, rows) {
    var t = el("table", "tabla stack"), hr = el("tr");
    headers.forEach(function (h) { hr.appendChild(el("th", "", h)); });
    add(t, add(el("thead"), hr));
    var body = el("tbody");
    rows.forEach(function (r) {
      var tr = el("tr");
      r.forEach(function (v, i) { var td = el("td", "", v); td.setAttribute("data-label", headers[i]); tr.appendChild(td); });
      body.appendChild(tr);
    });
    t.appendChild(body);
    return t;
  }

  // ---------- rebalanceo ----------
  function runRebalance() {
    var out = $("reb-result");
    clear(out);
    var have = QL.parseAllocation($("reb-have").value, examples), want = QL.parseAllocation($("reb-want").value, examples);
    var total = QL.parseNumber($("reb-total").value);
    var bad = !have.ok ? "Lo que tengo: " + have.error : !want.ok ? "Lo que quiero: " + want.error : total === null ? "Revisa el monto total de ejemplo." : "";
    if (bad) { out.appendChild(el("p", "sin-fuente", bad)); return; }
    var rows = QL.rebalance(have.rows, want.rows, total).map(function (r) {
      return [r.asset, QL.pct(r.have), QL.pct(r.want), (r.diff > 0 ? "+" : "") + r.diff.toFixed(1) + " pts", r.action, QL.money(Math.round(r.amount * 100) / 100)];
    });
    add(out, capaB("Rebalanceo de ejemplo sobre " + QL.money(total), [
      table(["Activo", "Tengo hoy", "Quiero", "Diferencia", "Acción", "Monto de ejemplo"], rows),
      el("p", "formula", "Fórmula: monto = |% que quiero − % que tengo| ÷ 100 × total. Menos de 0.5 puntos de diferencia = Mantener."),
      el("p", "disclaimer-mini", "Es aritmética hacia el objetivo que tú escribiste, no una recomendación.")
    ]));
    animate(out);
  }
  $("reb-run").addEventListener("click", runRebalance);

  // ---------- cartera ----------
  var rows = [];
  var saved = load(KEY_PORTFOLIO);
  if (Array.isArray(saved) && saved.length <= 20) {
    var chk = QL.checkRows(saved.filter(function (r) { return r && typeof r === "object"; }), examples);
    if (chk.ok) rows = chk.rows;
  }
  if (!rows.length) rows = [{ ticker: "SPY", pct: 50 }, { ticker: "AAPL", pct: 30 }, { ticker: "BTC", pct: 20 }];

  function pie(items) {
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 42 42"); svg.setAttribute("class", "pie"); svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Gráfica de pastel: " + items.map(function (i) { return i.name + " " + i.pct + "%"; }).join(", "));
    var offset = 25, legend = el("ul", "pie-legend");
    items.forEach(function (it, i) {
      var c = document.createElementNS(NS, "circle");
      c.setAttribute("cx", "21"); c.setAttribute("cy", "21"); c.setAttribute("r", "15.9155");
      c.setAttribute("fill", "none"); c.setAttribute("stroke-width", "10");
      c.setAttribute("stroke-dasharray", it.pct + " " + (100 - it.pct));
      c.setAttribute("stroke-dashoffset", String(offset));
      c.setAttribute("class", "slice s" + (it.name === "Sin asignar" ? "x" : i % 6));
      offset -= it.pct;
      svg.appendChild(c);
      add(legend, add(el("li"), el("i", "s" + (it.name === "Sin asignar" ? "x" : i % 6)), el("span", "", it.name + " " + QL.pct(it.pct))));
    });
    return add(el("div", "pie-wrap"), svg, legend);
  }
  function renderPortfolio() {
    var list = $("cartera-list"), out = $("cartera-result");
    clear(list); clear(out);
    rows.forEach(function (r, i) {
      var c = examples[r.ticker];
      var d = el("details", "tarjeta");
      d.setAttribute("name", "cartera");
      var rm = el("button", "btn btn-ghost", "Quitar");
      rm.type = "button";
      rm.setAttribute("aria-label", "Quitar " + r.ticker);
      rm.addEventListener("click", function () { rows.splice(i, 1); renderPortfolio(); });
      add(d, add(el("summary"), el("strong", "", r.ticker), el("span", "", QL.pct(r.pct))),
        el("p", "", c.nombre + " · Precio de ejemplo: " + QL.money(c.precio_ejemplo)),
        el("p", "", "Valor de ejemplo: " + QL.money(r.pct / 100 * TOTAL) + " · Fuente: " + QL.EJ + " · Fecha del reporte: " + QL.NV), rm);
      list.appendChild(d);
    });
    if (!rows.length) { out.appendChild(el("p", "sin-fuente", "Tu cartera de ejemplo está vacía.")); return; }
    var p = QL.portfolio(rows, examples, TOTAL);
    var slices = p.rows.map(function (r) { return { name: r.ticker, pct: r.pct }; });
    if (p.invested < 100) slices.push({ name: "Sin asignar", pct: Math.round((100 - p.invested) * 100) / 100 });
    var stats = el("div", "mc-stats mc-stats-3");
    [["Retorno esperado de ejemplo", QL.pct(p.ret * 100)], ["Volatilidad de ejemplo", QL.pct(p.vol * 100)], ["Sharpe de ejemplo", p.sharpe === null ? QL.NV : p.sharpe.toFixed(2)]].forEach(function (s) {
      add(stats, add(el("div", "mc-stat"), el("p", "mc-stat-label", s[0] + " · SIMULADO"), el("p", "mc-stat-value", s[1])));
    });
    add(out,
      el("p", "ej-tag", "Tabla de mi cartera · " + QL.EJ + " · total inventado " + QL.money(TOTAL)),
      table(["Activo", "%", "Precio de ejemplo", "Valor de ejemplo"], p.rows.map(function (r) { return [r.ticker, QL.pct(r.pct), QL.money(r.price), QL.money(r.value)]; })),
      pie(slices),
      capaB("Resumen de la cartera", [stats, el("p", "formula", "Retorno = Σ peso×μ (lo no asignado rinde " + QL.pct(p.rf * 100) + "). Volatilidad = √ΣΣ wᵢwⱼσᵢσⱼρ, con ρ = " + p.rho + " entre activos distintos. Sharpe = (retorno − " + QL.pct(p.rf * 100) + ") ÷ volatilidad. μ y σ son inventados.")]));
    animate(out);
  }
  function say(id, msg) { $(id).textContent = msg; }
  $("cartera-add").addEventListener("click", function () {
    var next = rows.concat([{ ticker: $("cartera-ticker").value, pct: $("cartera-pct").value }]);
    var chk = QL.checkRows(next, examples);
    if (!chk.ok) { say("cartera-status", chk.error); return; }
    rows = chk.rows;
    $("cartera-ticker").value = ""; $("cartera-pct").value = "";
    say("cartera-status", "");
    renderPortfolio();
  });
  $("cartera-save").addEventListener("click", function () {
    say("cartera-status", store(KEY_PORTFOLIO, rows) ? "Guardado solo en este navegador. Nada se envió a ningún servidor." : "Este navegador no permite guardar.");
  });
  $("cartera-clear").addEventListener("click", function () {
    rows = []; store(KEY_PORTFOLIO, null); renderPortfolio(); say("cartera-status", "Cartera borrada de este navegador.");
  });
  $("cartera-rebalance").addEventListener("click", function () {
    if (!rows.length) { say("cartera-status", "Añade al menos un activo."); return; }
    $("reb-have").value = rows.map(function (r) { return r.pct + "% " + r.ticker; }).join(", ");
    runRebalance();
    $("rebalancer").open = true;
    $("rebalancer").scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
  });

  // ---------- contexto humano ----------
  function chartSays() {
    var sim = window.__qlLastSim && window.__qlLastSim();
    var a = capaAFor(current);
    var b = capaB("Última simulación Monte Carlo", [sim
      ? el("p", "", "Precio mediano simulado: " + QL.money(Math.round(sim.s.priceP50)) + " (de " + QL.money(sim.s.s0) + ") en " + sim.p.days + " días.")
      : el("p", "", "Todavía no corriste una simulación.")]);
    return [a, b];
  }
  $("ctx-run").addEventListener("click", function () {
    var text = QL.cleanText($("ctx-text").value, 500), out = $("ctx-result");
    clear(out);
    if (!text) { out.appendChild(el("p", "sin-fuente", "Escribe primero qué viste tú.")); return; }
    lastContext = current + ": " + text;
    var card = el("div", "bloque");
    add(card, el("h4", "", "Lo que dice el gráfico · " + current));
    chartSays().forEach(function (n) { card.appendChild(n); });
    add(card, el("h4", "", "Lo que viste tú (tu contexto, no verificado)"), el("p", "ctx-quote", text),
      el("p", "tu-decides", "¿Tu observación confirma o contradice el gráfico? ¿Por qué?"));
    out.appendChild(card);
    animate(out);
  });
  $("ctx-save").addEventListener("click", function () {
    var text = QL.cleanText($("ctx-text").value, 500);
    if (!text) { say("ctx-status", "Escribe primero qué viste tú."); return; }
    lastContext = current + ": " + text;
    var ok = store(KEY_NOTES, lastContext);
    syncDiary();
    say("ctx-status", ok ? "Añadido a tu Diario y guardado solo en este navegador." : "Añadido a tu Diario (este navegador no permite guardar).");
  });
  $("ctx-clear").addEventListener("click", function () {
    lastContext = ""; $("ctx-text").value = ""; clear($("ctx-result")); store(KEY_NOTES, null); syncDiary(); say("ctx-status", "Borrado.");
  });
  var note = load(KEY_NOTES);
  if (typeof note === "string") lastContext = QL.cleanText(note, 520);

  // ---------- diario ----------
  var FIELDS = ["empresa", "ticker", "fecha", "precio", "tesis", "contra", "caida", "capaA", "capaB", "veredicto"];
  function field(name) { return $("diary-" + name); }
  function capaAText(ticker) {
    var c = QL.own(cited, ticker) ? cited[ticker] : null, f = QL.figure(c, "revenue");
    return f ? "Ingresos: " + QL.money(f.value) + " - Fuente: " + c.fuente + " - Fecha del reporte: " + c.fecha + " - Frase exacta: " + f.citation.frase_exacta.replace(/\s+/g, " ") : "no verificado (no se rellena con 0)";
  }
  function capaBText() {
    var s = window.__qlLastSim && window.__qlLastSim();
    return s ? "Precio P5 / P50 / P95: " + [s.s.priceP5, s.s.priceP50, s.s.priceP95].map(function (v) { return QL.money(Math.round(v)); }).join(" / ") + " en " + s.p.days + " días. μ " + (s.p.mu * 100).toFixed(1) + "%, σ " + (s.p.sigma * 100).toFixed(1) + "% (de ejemplo o manuales)." : "(sin simulación)";
  }
  function posture() { var r = document.querySelector('input[name="diary-posture"]:checked'); return r ? r.value : ""; }
  function buildDiary() {
    var d = { contexto: lastContext, postura: posture() };
    FIELDS.forEach(function (n) { d[n] = QL.cleanText(field(n).value, 1500); });
    $("diary-preview").value = QL.diaryMarkdown(d);
  }
  // Rellena desde el Evaluador; lo que tú escribiste en "Qué haría si cae 10%" no se toca.
  function syncDiary() {
    if (!field("ticker")) return;
    var r = lastEval;
    field("empresa").value = r ? r.name : "";
    field("ticker").value = r ? r.ticker : "";
    field("fecha").value = new Date().toLocaleDateString("en-CA");
    field("precio").value = r ? QL.money(r.price) + " (el que escribiste)" : "";
    field("tesis").value = r ? r.thesis.join(" ") : "";
    field("contra").value = r ? r.against : "";
    field("capaA").value = r ? capaAText(r.ticker) : "";
    field("capaB").value = capaBText();
    field("veredicto").value = r ? r.verdict + " (" + r.detail + ")" : "";
    buildDiary();
  }
  FIELDS.forEach(function (n) { field(n).addEventListener("input", buildDiary); });
  document.querySelectorAll('input[name="diary-posture"]').forEach(function (r) { r.addEventListener("change", buildDiary); });
  document.addEventListener("mc-updated", function () { field("capaB").value = capaBText(); buildDiary(); });
  $("diary-copy").addEventListener("click", function () {
    buildDiary();
    var pre = $("diary-preview");
    function fallback() { pre.closest("details").open = true; pre.select(); say("diary-status", "No se pudo copiar solo: el texto quedó seleccionado, usa Ctrl/Cmd+C."); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(pre.value).then(function () { say("diary-status", "¡Copiado!"); }, fallback);
    else fallback();
  });
  $("diary-download").addEventListener("click", function () {
    buildDiary();
    var url = URL.createObjectURL(new Blob([$("diary-preview").value], { type: "text/markdown;charset=utf-8" }));
    var a = el("a");
    a.href = url;
    a.download = "diario-" + (QL.parseTicker(field("ticker").value) || "quantlab") + "-" + new Date().toLocaleDateString("en-CA") + ".md";
    add(document.body, a); a.click(); document.body.removeChild(a);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    say("diary-status", "Descargado.");
  });

  // ---------- acordeón: al abrir una tarjeta se cierra la anterior ----------
  document.addEventListener("toggle", function (e) {
    var d = e.target;
    if (!d.open || !d.getAttribute || !d.getAttribute("name")) return;
    document.querySelectorAll('details[name="' + d.getAttribute("name") + '"]').forEach(function (o) { if (o !== d) o.open = false; });
  }, true);
  document.querySelectorAll('a[href="#rebalancer"], a[href="#contexto"], a[href="#fraude"]').forEach(function (a) {
    a.addEventListener("click", function () { var t = $(a.getAttribute("href").slice(1)); if (t) t.open = true; });
  });

  // En móvil cada fila de tabla es una tarjeta: se toca para ver el detalle.
  var narrow = window.matchMedia("(max-width: 720px)");
  function collapse(tr, open) {
    for (var i = 1; i < tr.children.length; i++) {
      var td = tr.children[i];
      if (td.getAttribute("data-label") !== "Estado" && td.getAttribute("data-label") !== "Acción") td.classList.toggle("cerrada", !open);
    }
    tr.setAttribute("data-open", open ? "1" : "0");
    tr.children[0].setAttribute("tabindex", "0");
  }
  function collapseAll(root) { if (narrow.matches) root.querySelectorAll(".stack tbody tr:not([data-open])").forEach(function (tr) { collapse(tr, false); }); }
  new MutationObserver(function () { collapseAll(document); }).observe(document.querySelector("main"), { childList: true, subtree: true });
  document.addEventListener("click", function (e) {
    var cell = e.target.closest && e.target.closest(".stack tbody td:first-child");
    if (!cell || !narrow.matches) return;
    var tr = cell.parentNode, open = tr.getAttribute("data-open") !== "1";
    tr.parentNode.querySelectorAll("tr").forEach(function (o) { collapse(o, false); });
    collapse(tr, open);
  });

  document.querySelectorAll("#monitor-static .grid .card > header").forEach(function (head) {
    var card = head.parentNode;
    head.setAttribute("tabindex", "0");
    function toggle() {
      if (!narrow.matches) return;
      var open = !card.classList.contains("abierta");
      card.parentNode.querySelectorAll(".card").forEach(function (o) { o.classList.remove("abierta"); });
      card.classList.toggle("abierta", open);
    }
    head.addEventListener("click", toggle);
    head.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
  });
  // El detalle de cada fila también se abre con el teclado.
  document.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && e.target.matches && e.target.matches(".stack tbody td:first-child")) e.target.click();
  });

  renderPortfolio();
  select("SPGI", false);
  collapseAll(document);
})();
