if (window.top !== window.self) {
  document.documentElement.textContent = "Por seguridad, abre Quant Lab directamente, no dentro de otra página.";
  throw new Error("framed");
}
(function () {
  "use strict";
  // Primera línea a propósito: recién ahora es seguro "pre-esconder" el
  // contenido para animarlo. Si el script nunca llega a correr (CSP, un
  // error, lo que sea), esta clase nunca se agrega y todo se queda visible
  // por el valor por defecto del CSS.
  document.documentElement.classList.add("js-ready");
  var prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // --- TradingView: iframes aislados con sandbox. La configuración viaja en
  // el hash (#...), que el navegador NUNCA envía al servidor; el patrón es el
  // mismo que usa TradePro. Nunca se carga un <script> de TradingView.
  var TV_BASE = "https://www.tradingview-widget.com/embed-widget/";
  function tvFrame(widget, config, title, extraClass, locale) {
    var frame = document.createElement("iframe");
    frame.className = "live-frame" + (extraClass ? " " + extraClass : "");
    frame.src = TV_BASE + widget + "/?locale=" + (locale || "es") + "#" + encodeURIComponent(JSON.stringify(config));
    frame.loading = "lazy";
    frame.title = title;
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox");
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    return frame;
  }


  var progress = document.getElementById("scroll-progress");
  function updateProgress() {
    var doc = document.documentElement;
    var max = doc.scrollHeight - doc.clientHeight;
    var pct = max > 0 ? (doc.scrollTop / max) * 100 : 0;
    progress.style.width = pct + "%";
  }
  window.addEventListener("scroll", updateProgress, { passive: true });
  updateProgress();

  function animateCount(el) {
    var raw = el.getAttribute("data-count");
    if (raw === null) return;
    var target = parseFloat(raw);
    if (isNaN(target)) return;
    var suffix = el.getAttribute("data-suffix") || "";
    var isMoney = suffix === "";
    if (prefersReduced) return; // el texto final ya está en el DOM, no hace falta animar
    var start = null;
    var duration = 900;
    function step(ts) {
      if (start === null) start = ts;
      var progressRatio = Math.min((ts - start) / duration, 1);
      var current = target * progressRatio;
      if (isMoney) {
        el.textContent = "US$ " + Math.round(current).toLocaleString("en-US");
      } else {
        el.textContent = (current >= 0 ? "+" : "") + current.toFixed(2) + suffix;
      }
      if (progressRatio < 1) {
        window.requestAnimationFrame(step);
      } else if (isMoney) {
        el.textContent = "US$ " + Math.round(target).toLocaleString("en-US");
      }
    }
    window.requestAnimationFrame(step);
  }

  // --- Motor Monte Carlo (GBM) — Capa B, SIMULADO -------------------------
  // S[t+1] = S[t] * exp((mu - sigma^2/2) dt + sigma sqrt(dt) Z), dt = 1/252.
  // Misma fórmula que calc/montecarlo.py. PRNG con semilla (mulberry32): el
  // mismo conjunto de supuestos y semilla da siempre el mismo resultado.
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gaussian(rng) {
    var u = 0;
    while (u === 0) u = rng();
    var v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  function percentile(sorted, p) {
    var idx = (sorted.length - 1) * p;
    var lo = Math.floor(idx);
    var hi = Math.ceil(idx);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  }
  function simulateGBM(p) {
    var dt = 1 / 252;
    var drift = (p.mu - (p.sigma * p.sigma) / 2) * dt;
    var vol = p.sigma * Math.sqrt(dt);
    var rng = mulberry32(p.seed);
    var nPoints = Math.min(p.days, 60);
    var stepIdx = [];
    for (var i = 0; i <= nPoints; i++) stepIdx.push(Math.round((i * p.days) / nPoints));
    var series = stepIdx.map(function () { return new Float64Array(p.paths); });
    var finals = new Float64Array(p.paths);
    // Aportación cada 21 días de mercado (~1 mes): compra al precio simulado de ese día.
    var contrib = p.contrib > 0 ? p.contrib : 0;
    var values = contrib ? stepIdx.map(function () { return new Float64Array(p.paths); }) : null;
    var finalValues = contrib ? new Float64Array(p.paths) : null;
    for (var path = 0; path < p.paths; path++) {
      var logS = Math.log(p.s0);
      series[0][path] = p.s0;
      var units = contrib ? p.capital / p.s0 : 0;
      if (contrib) values[0][path] = p.capital;
      var k = 1;
      for (var d = 1; d <= p.days; d++) {
        logS += drift + vol * gaussian(rng);
        if (contrib && d % 21 === 0) units += contrib / Math.exp(logS);
        if (d === stepIdx[k]) {
          series[k][path] = Math.exp(logS);
          if (contrib) values[k][path] = units * Math.exp(logS);
          k++;
        }
      }
      finals[path] = Math.exp(logS);
      if (contrib) finalValues[path] = units * finals[path];
    }
    return { params: p, stepIdx: stepIdx, series: series, finals: finals, values: values, finalValues: finalValues };
  }
  function summarize(sim) {
    var p = sim.params;
    var scale = p.capital / p.s0;
    // Con aportaciones, ganar o perder se mide contra TODO lo puesto (inicial + aportaciones).
    var contribs = sim.finalValues ? Math.floor(p.days / 21) : 0;
    var invested = p.capital + (contribs ? contribs * p.contrib : 0);
    var values = sim.finalValues ? Array.prototype.slice.call(sim.finalValues)
      : Array.prototype.slice.call(sim.finals).map(function (x) { return x * scale; });
    values.sort(function (a, b) { return a - b; });
    var n = values.length;
    function share(pred) {
      var c = 0;
      for (var i = 0; i < n; i++) if (pred(values[i])) c++;
      return c / n;
    }
    var p5 = percentile(values, 0.05);
    var priceValues = Array.prototype.slice.call(sim.finals).sort(function (a, b) { return a - b; });
    var cols = sim.values || sim.series.map(function (col) { return Array.prototype.slice.call(col).map(function (x) { return x * scale; }); });
    var bands = cols.map(function (col) {
      var s = Array.prototype.slice.call(col);
      s.sort(function (a, b) { return a - b; });
      return [0.05, 0.25, 0.5, 0.75, 0.95].map(function (q) { return percentile(s, q); });
    });
    var lo = percentile(values, 0.01);
    var hi = percentile(values, 0.99);
    var nBins = 30;
    var width = (hi - lo) / nBins || 1;
    var bins = [];
    for (var b = 0; b < nBins; b++) bins.push(0);
    values.forEach(function (v) {
      var idx = Math.floor((v - lo) / width);
      if (idx < 0) idx = 0;
      if (idx >= nBins) idx = nBins - 1;
      bins[idx]++;
    });
    var samplePaths = [];
    for (var s = 0; s < Math.min(25, p.paths); s++) {
      samplePaths.push(cols.map(function (col) { return col[s]; }));
    }
    return {
      capital: invested,
      contribs: contribs,
      s0: p.s0,
      pUp: share(function (v) { return v > invested; }),
      pLoss10: share(function (v) { return v < invested * 0.9; }),
      pGain20: share(function (v) { return v > invested * 1.2; }),
      p5: p5,
      p50: percentile(values, 0.5),
      p95: percentile(values, 0.95),
      priceP5: percentile(priceValues, 0.05),
      priceP50: percentile(priceValues, 0.5),
      priceP95: percentile(priceValues, 0.95),
      var95: Math.max(0, invested - p5),
      bands: bands,
      stepIdx: sim.stepIdx,
      samplePaths: samplePaths,
      hist: { lo: lo, width: width, bins: bins }
    };
  }

  // --- Panel de simulación (Capa B) y diario de decisiones ----------------
  // Todo con createElement/createElementNS y textContent; los supuestos se
  // validan y acotan antes de simular. Nada sale del navegador.
  (function () {
    var runBtn = document.getElementById("mc-run");
    if (!runBtn) return;
    var NS = "http://www.w3.org/2000/svg";
    var sourceSel = document.getElementById("mc-source");
    var fields = {
      s0: document.getElementById("mc-s0"),
      mu: document.getElementById("mc-mu"),
      sigma: document.getElementById("mc-sigma"),
      days: document.getElementById("mc-days"),
      paths: document.getElementById("mc-paths"),
      capital: document.getElementById("mc-capital"),
      contrib: document.getElementById("mc-contrib"),
      seed: document.getElementById("mc-seed")
    };
    var errorEl = document.getElementById("mc-error");
    var metaEl = document.getElementById("mc-meta");
    var resultsEl = document.getElementById("mc-results");
    var lastSummary = null;

    // --- Ticker en vivo (Worker de precio, SPEC.md 14.3/14.6) ---------------
    // El Worker SOLO entrega precio y cierres crudos; μ y σ se calculan aquí,
    // en el navegador (regla de oro: el cálculo nunca sale de este archivo).
    // Las dos fuentes del Worker son NO OFICIALES (SPEC.md 14.2): esto nunca
    // se etiqueta como verificado, pase lo que pase.
    var WORKER_BASE_URL = "https://quant-lab-price-worker.katherinemauricio7.workers.dev";
    var LIVE_TICKER_PATTERN = /^[A-Z][A-Z0-9.\-]{0,9}$/;
    var liveInput = document.getElementById("mc-live-ticker");
    var liveBtn = document.getElementById("mc-live-btn");
    var liveStatusEl = document.getElementById("mc-live-status");
    var liveErrorEl = document.getElementById("mc-live-error");
    var liveCache = {};

    function computeMuSigmaFromCloses(closes) {
      if (!Array.isArray(closes) || closes.length < 2) return null;
      var logReturns = [];
      var i;
      for (i = 1; i < closes.length; i += 1) {
        if (Number.isFinite(closes[i]) && Number.isFinite(closes[i - 1]) && closes[i] > 0 && closes[i - 1] > 0) {
          logReturns.push(Math.log(closes[i] / closes[i - 1]));
        }
      }
      if (logReturns.length < 2) return null;
      var n = logReturns.length;
      var sum = 0;
      for (i = 0; i < n; i += 1) sum += logReturns[i];
      var mean = sum / n;
      var sqDiff = 0;
      for (i = 0; i < n; i += 1) sqDiff += Math.pow(logReturns[i] - mean, 2);
      var std = Math.sqrt(sqDiff / (n - 1));
      if (!Number.isFinite(mean) || !Number.isFinite(std)) return null;
      return { mu: mean * 252, sigma: std * Math.sqrt(252), n: n };
    }

    function runLiveFetch() {
      if (!liveInput || !liveBtn) return;
      var ticker = String(liveInput.value || "").trim().toUpperCase().replace(/\s+/g, "");
      liveErrorEl.textContent = "";
      liveStatusEl.textContent = "";
      if (!LIVE_TICKER_PATTERN.test(ticker)) {
        liveErrorEl.textContent = "Ticker inválido: solo letras/números, 1 a 10 caracteres, debe empezar con una letra.";
        return;
      }
      liveStatusEl.textContent = "Buscando " + ticker + " en el Worker de precio...";
      liveBtn.disabled = true;
      // Tope de 25 s del lado del navegador (el Worker ya tiene 20 s internos,
      // SPEC.md 14.3): sin esto, una petición colgada deja el botón deshabilitado
      // sin aviso indefinidamente.
      var controller = (typeof AbortController !== "undefined") ? new AbortController() : null;
      var timedOut = false;
      var timeoutId = controller ? setTimeout(function () { timedOut = true; controller.abort(); }, 25000) : null;
      fetch(WORKER_BASE_URL + "/price?ticker=" + encodeURIComponent(ticker), controller ? { signal: controller.signal } : undefined)
        .then(function (res) {
          if (timeoutId) clearTimeout(timeoutId);
          return res.json()
            .catch(function () { return null; })
            .then(function (data) { return { ok: res.ok, status: res.status, data: data }; });
        })
        .then(function (result) {
          liveBtn.disabled = false;
          if (!result.data) {
            liveErrorEl.textContent = "El Worker respondió sin datos entendibles (estado " + result.status + "). Intenta de nuevo.";
            return;
          }
          if (!result.ok) {
            liveErrorEl.textContent = result.data.error || ("El Worker respondió con error " + result.status + ".");
            return;
          }
          if (result.data.no_verificado || !result.data.precio || !result.data.cierres_diarios) {
            liveErrorEl.textContent = "NO VERIFICADO: ambas fuentes fallaron para " + ticker + ". No se agregó ningún dato inventado.";
            return;
          }
          var precioVal = result.data.precio.valor;
          if (!Number.isFinite(precioVal) || precioVal <= 0) {
            liveErrorEl.textContent = "NO VERIFICADO: el precio recibido de " + ticker + " no es un número válido.";
            return;
          }
          var stats = computeMuSigmaFromCloses(result.data.cierres_diarios.valores);
          if (!stats) {
            liveErrorEl.textContent = "NO VERIFICADO: no hay suficiente historial de " + ticker + " para calcular μ y σ.";
            return;
          }
          var key = "live:" + ticker;
          liveCache[ticker] = {
            precio: precioVal,
            mu: stats.mu,
            sigma: stats.sigma,
            n: stats.n,
            fuente: result.data.precio.fuente || result.data.fuentes_intentadas.join("/"),
            generado: result.data.generado
          };
          var opt = sourceSel.querySelector('option[value="' + key + '"]');
          if (!opt) {
            opt = document.createElement("option");
            opt.value = key;
            sourceSel.appendChild(opt);
          }
          opt.textContent = ticker + " — EN VIVO, NO VERIFICADO";
          sourceSel.value = key;
          applySource();
          liveStatusEl.textContent = "Listo: " + ticker + " agregado como EN VIVO - NO VERIFICADO.";
        })
        .catch(function (err) {
          if (timeoutId) clearTimeout(timeoutId);
          liveBtn.disabled = false;
          liveErrorEl.textContent = timedOut
            ? "El Worker tardó demasiado en responder (más de 25 s). Intenta de nuevo."
            : "No se pudo conectar con el Worker de precios (" + (err && err.message ? err.message : "error de red") + "). Intenta de nuevo.";
        });
    }
    if (liveBtn) {
      liveBtn.addEventListener("click", runLiveFetch);
      liveInput.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); runLiveFetch(); }
      });
    }

    var dataEl = document.getElementById("evaluator-data");
    var examples = {};
    try { examples = JSON.parse((dataEl && dataEl.getAttribute("data-json")) || "{}"); } catch (e) { examples = {}; }
    Object.keys(examples).sort().forEach(function (ticker) {
      var opt = document.createElement("option");
      opt.value = ticker;
      opt.textContent = ticker + " — μ y σ de EJEMPLO";
      sourceSel.appendChild(opt);
    });
    var horizonSel = document.getElementById("mc-horizon");
    var advBtn = document.getElementById("mc-advanced-btn");
    var advanced = document.getElementById("mc-advanced");
    horizonSel.addEventListener("change", function () { fields.days.value = horizonSel.value; });
    advBtn.addEventListener("click", function () {
      advanced.hidden = !advanced.hidden;
      advBtn.setAttribute("aria-expanded", advanced.hidden ? "false" : "true");
      advBtn.textContent = advanced.hidden ? "Ver avanzado" : "Ocultar avanzado";
    });
    function showAssumptions() {
      metaEl.textContent = "Usando μ de ejemplo: " + fields.mu.value + "%, σ de ejemplo: " + fields.sigma.value + "% - EJEMPLO - NO VERIFICADO";
    }
    fields.mu.addEventListener("input", showAssumptions);
    fields.sigma.addEventListener("input", showAssumptions);

    function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
    function el(tag, cls, text) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text !== undefined) n.textContent = text;
      return n;
    }
    function svgEl(tag, attrs, cls) {
      var n = document.createElementNS(NS, tag);
      Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, String(attrs[k])); });
      if (cls) n.setAttribute("class", cls);
      return n;
    }
    function usd(v) { return "US$ " + Math.round(v).toLocaleString("en-US"); }
    function pctText(v) { return (v * 100).toFixed(0) + "%"; }

    function applySource() {
      var val = sourceSel.value;
      if (val.indexOf("live:") === 0) {
        var live = liveCache[val.slice(5)];
        if (live) {
          fields.s0.value = String(live.precio);
          fields.mu.value = (live.mu * 100).toFixed(1);
          fields.sigma.value = (live.sigma * 100).toFixed(1);
          metaEl.textContent = "EN VIVO - NO VERIFICADO · fuente: " + live.fuente + " · generado " + live.generado +
            " · μ y σ calculados en este navegador a partir de " + live.n + " cierres diarios (fuente no oficial, SPEC.md 14.2)";
          clear(resultsEl);
          lastSummary = null;
          document.dispatchEvent(new CustomEvent("mc-updated"));
          return;
        }
      }
      var ex = examples[val];
      fields.s0.value = ex ? String(ex.precio_ejemplo) : "100";
      fields.mu.value = ex ? (ex.mu_ejemplo * 100).toFixed(1) : "8";
      fields.sigma.value = ex ? (ex.sigma_ejemplo * 100).toFixed(1) : "25";
      showAssumptions();
      // resultados de otra empresa no deben quedar en pantalla
      clear(resultsEl);
      lastSummary = null;
      document.dispatchEvent(new CustomEvent("mc-updated"));
    }
    sourceSel.addEventListener("change", applySource);
    applySource();

    function readParams() {
      function num(name) { return Number(fields[name].value); }
      var p = {
        s0: num("s0"), mu: num("mu") / 100, sigma: num("sigma") / 100,
        days: Math.round(num("days")), paths: Math.round(num("paths")),
        capital: num("capital"), contrib: num("contrib"), seed: Math.round(num("seed"))
      };
      var problems = [];
      if (!(p.s0 > 0 && p.s0 <= 1e7)) problems.push("Precio inicial: entre 0 y 10,000,000.");
      if (!(p.mu >= -1 && p.mu <= 2)) problems.push("μ: entre -100% y 200%.");
      if (!(p.sigma > 0 && p.sigma <= 3)) problems.push("σ: mayor que 0 y hasta 300%.");
      if (!(p.days >= 1 && p.days <= 756)) problems.push("Días: entre 1 y 756.");
      if (!(p.paths >= 100 && p.paths <= 5000)) problems.push("Simulaciones: entre 100 y 5,000.");
      if (!(p.capital > 0 && p.capital <= 1e9)) problems.push("Capital: entre 0 y 1,000,000,000.");
      if (!(p.contrib >= 0 && p.contrib <= 1e8)) problems.push("Aportación: entre 0 y 100,000,000.");
      if (!isFinite(p.seed)) problems.push("Semilla: un número entero.");
      return { p: p, problems: problems };
    }

    function statCard(label, value, note, cls) {
      var c = el("div", "mc-stat " + (cls || ""));
      c.appendChild(el("p", "mc-stat-label", label));
      c.appendChild(el("p", "mc-stat-value", value));
      if (note) c.appendChild(el("p", "mc-stat-note", note));
      return c;
    }

    function fanChart(s, days) {
      var W = 640, H = 280, L = 56, R = 12, T = 12, B = 28;
      var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, role: "img" }, "mc-chart");
      svg.setAttribute("aria-label", "Trayectorias simuladas del capital con bandas P5-P95");
      var all = [];
      s.bands.forEach(function (b) { all.push(b[0], b[4]); });
      s.samplePaths.forEach(function (sp) { sp.forEach(function (v) { all.push(v); }); });
      var yMin = Math.min.apply(null, all.concat([s.capital]));
      var yMax = Math.max.apply(null, all.concat([s.capital]));
      var span = yMax - yMin || 1;
      function X(d) { return L + ((W - L - R) * d) / days; }
      function Y(v) { return T + (H - T - B) * (1 - (v - yMin) / span); }
      function path(vals) {
        return vals.map(function (v, i) { return (i ? "L" : "M") + X(s.stepIdx[i]).toFixed(1) + "," + Y(v).toFixed(1); }).join(" ");
      }
      var upper = s.bands.map(function (b) { return b[4]; });
      var lower = s.bands.map(function (b) { return b[0]; });
      var upper2 = s.bands.map(function (b) { return b[3]; });
      var lower2 = s.bands.map(function (b) { return b[1]; });
      function area(top, bottom) {
        var fwd = top.map(function (v, i) { return (i ? "L" : "M") + X(s.stepIdx[i]).toFixed(1) + "," + Y(v).toFixed(1); }).join(" ");
        var back = bottom.map(function (v, i) { return "L" + X(s.stepIdx[bottom.length - 1 - i]).toFixed(1) + "," + Y(bottom[bottom.length - 1 - i]).toFixed(1); }).join(" ");
        return fwd + " " + back + " Z";
      }
      svg.appendChild(svgEl("path", { d: area(upper, lower) }, "mc-band-outer"));
      svg.appendChild(svgEl("path", { d: area(upper2, lower2) }, "mc-band-inner"));
      s.samplePaths.forEach(function (sp) { svg.appendChild(svgEl("path", { d: path(sp) }, "mc-path")); });
      svg.appendChild(svgEl("path", { d: path(s.bands.map(function (b) { return b[2]; })) }, "mc-median"));
      svg.appendChild(svgEl("line", { x1: L, x2: W - R, y1: Y(s.capital), y2: Y(s.capital) }, "mc-capital-line"));
      [[yMax, T + 4], [s.capital, Y(s.capital) - 4], [yMin, H - B - 2]].forEach(function (pair) {
        var t = svgEl("text", { x: L - 6, y: pair[1], "text-anchor": "end" }, "mc-axis");
        t.textContent = usd(pair[0]);
        svg.appendChild(t);
      });
      [[0, "start", "día 0"], [days, "end", "día " + days]].forEach(function (a) {
        var t = svgEl("text", { x: a[0] === 0 ? L : W - R, y: H - 8, "text-anchor": a[1] }, "mc-axis");
        t.textContent = a[2];
        svg.appendChild(t);
      });
      return svg;
    }

    function histChart(s) {
      var W = 640, H = 200, L = 12, R = 12, T = 10, B = 28;
      var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, role: "img" }, "mc-chart");
      svg.setAttribute("aria-label", "Distribución simulada del valor final");
      var bins = s.hist.bins;
      var max = Math.max.apply(null, bins) || 1;
      var bw = (W - L - R) / bins.length;
      bins.forEach(function (count, i) {
        var h = ((H - T - B) * count) / max;
        var mid = s.hist.lo + s.hist.width * (i + 0.5);
        svg.appendChild(svgEl("rect", {
          x: (L + i * bw + 1).toFixed(1), y: (H - B - h).toFixed(1),
          width: Math.max(bw - 2, 1).toFixed(1), height: h.toFixed(1)
        }, mid < s.capital ? "mc-bar-loss" : "mc-bar-gain"));
      });
      var cx = L + ((s.capital - s.hist.lo) / (s.hist.width * bins.length)) * (W - L - R);
      if (cx >= L && cx <= W - R) svg.appendChild(svgEl("line", { x1: cx, x2: cx, y1: T, y2: H - B }, "mc-capital-line"));
      [[L, "start", usd(s.hist.lo)], [W - R, "end", usd(s.hist.lo + s.hist.width * bins.length)]].forEach(function (a) {
        var t = svgEl("text", { x: a[0], y: H - 8, "text-anchor": a[1] }, "mc-axis");
        t.textContent = a[2];
        svg.appendChild(t);
      });
      return svg;
    }

    function render(s, p) {
      clear(resultsEl);
      lastSummary = { s: s, p: p };
      var riskRow = el("div", "mc-stats");
      riskRow.appendChild(statCard("Prob. de perder más de 10%", pctText(s.pLoss10), "Riesgo primero", "mc-risk"));
      riskRow.appendChild(statCard("Pérdida en el peor 5% (VaR 95%)", usd(s.var95), "Simulada, no garantizada", "mc-risk"));
      riskRow.appendChild(statCard("Prob. de terminar arriba", pctText(s.pUp), "Valor final > todo lo que pusiste"));
      riskRow.appendChild(statCard("Prob. de ganar más de 20%", pctText(s.pGain20), "Escenario optimista"));
      resultsEl.appendChild(riskRow);
      resultsEl.appendChild(el("p", "section-intro", "Tu capital simulado (partiendo de " + usd(s.capital) + (s.contribs ? " en total, con " + s.contribs + " aportaciones de " + usd(p.contrib) : "") + "):"));
      var pr = el("div", "mc-stats mc-stats-3");
      pr.appendChild(statCard("P5 (escenario malo)", usd(s.p5), "5% termina por debajo"));
      pr.appendChild(statCard("P50 (mediana)", usd(s.p50), "La mitad termina por debajo"));
      pr.appendChild(statCard("P95 (escenario bueno)", usd(s.p95), "5% termina por encima"));
      resultsEl.appendChild(pr);
      resultsEl.appendChild(el("p", "section-intro", "Precio por acción simulado (partiendo de " + usd(s.s0) + "): cambia si cambias el precio inicial, aunque tu capital sea el mismo."));
      var pricePr = el("div", "mc-stats mc-stats-3");
      pricePr.appendChild(statCard("P5 (precio, malo)", usd(s.priceP5), "5% termina por debajo"));
      pricePr.appendChild(statCard("P50 (precio, mediana)", usd(s.priceP50), "La mitad termina por debajo"));
      pricePr.appendChild(statCard("P95 (precio, bueno)", usd(s.priceP95), "5% termina por encima"));
      resultsEl.appendChild(pricePr);
      var f1 = el("figure", "mc-figure");
      f1.appendChild(el("figcaption", "", "Trayectorias simuladas (" + p.paths + " en total; se dibujan 25) y bandas P5–P95 / P25–P75"));
      f1.appendChild(fanChart(s, p.days));
      resultsEl.appendChild(f1);
      var f2 = el("figure", "mc-figure");
      f2.appendChild(el("figcaption", "", "Distribución del valor final (rojo: por debajo de lo que pusiste)"));
      f2.appendChild(histChart(s));
      resultsEl.appendChild(f2);
      document.dispatchEvent(new CustomEvent("mc-updated"));
    }

    runBtn.addEventListener("click", function () {
      var r = readParams();
      if (r.problems.length) {
        errorEl.textContent = r.problems.join(" ");
        clear(resultsEl); // nada de resultados viejos en pantalla: si no corrió, no debe parecer que sí
        lastSummary = null;
        document.dispatchEvent(new CustomEvent("mc-updated"));
        return;
      }
      errorEl.textContent = "";
      runBtn.disabled = true;
      window.setTimeout(function () {
        render(summarize(simulateGBM(r.p)), r.p);
        runBtn.disabled = false;
      }, 0);
    });

    window.__qlLastSim = function () { return lastSummary; };
  })();

  // --- Solo presentación: profundidad, animación y lectura al tocar en las
  // gráficas. Lee lo ya dibujado o ya calculado; no cambia ningún resultado.
  (function () {
    var NS = "http://www.w3.org/2000/svg";
    var calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var finePointer = window.matchMedia("(pointer: fine)").matches;
    var uid = 0;
    function make(tag, attrs, cls) {
      var n = document.createElementNS(NS, tag);
      Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, String(attrs[k])); });
      if (cls) n.setAttribute("class", cls);
      return n;
    }
    function gradient(svg, top, bottom) {
      var id = "qlg" + (++uid);
      var defs = make("defs");
      var g = make("linearGradient", { id: id, x1: 0, y1: 0, x2: 0, y2: 1 });
      g.appendChild(make("stop", { offset: "0%", "stop-color": "#1f6feb", "stop-opacity": top }));
      g.appendChild(make("stop", { offset: "100%", "stop-color": "#1f6feb", "stop-opacity": bottom }));
      defs.appendChild(g);
      svg.insertBefore(defs, svg.firstChild);
      return "url(#" + id + ")";
    }
    function points(path) {
      return path.getAttribute("d").split(" ").map(function (c) {
        var xy = c.slice(1).split(",");
        return { x: Number(xy[0]), y: Number(xy[1]) };
      });
    }
    function line(pts) {
      return pts.map(function (p, i) { return (i ? "L" : "M") + p.x + "," + p.y; }).join(" ");
    }
    // Cursor vertical + punto + globo de texto que siguen al dedo o al mouse.
    function scrub(svg, host, pts, textFor) {
      var box = svg.viewBox.baseVal;
      var rule = make("line", { y1: 0, y2: box.height }, "ql-rule");
      var dot = make("circle", { r: 6 }, "ql-dot");
      var tip = document.createElement("div");
      tip.className = "ql-tip";
      tip.setAttribute("aria-live", "polite");
      svg.appendChild(rule);
      svg.appendChild(dot);
      host.appendChild(tip);
      var current = pts.length - 1;
      function show(i) {
        current = Math.max(0, Math.min(pts.length - 1, i));
        var p = pts[current];
        rule.setAttribute("x1", p.x);
        rule.setAttribute("x2", p.x);
        dot.setAttribute("cx", p.x);
        dot.setAttribute("cy", p.y);
        tip.textContent = textFor(current);
        host.classList.add("ql-active");
      }
      function move(ev) {
        var r = svg.getBoundingClientRect();
        var x = ((ev.clientX - r.left) / r.width) * box.width;
        var best = 0;
        pts.forEach(function (p, i) { if (Math.abs(p.x - x) < Math.abs(pts[best].x - x)) best = i; });
        show(best);
      }
      svg.addEventListener("pointermove", move);
      svg.addEventListener("pointerdown", move);
      svg.setAttribute("tabindex", "0");
      svg.addEventListener("keydown", function (ev) {
        if (ev.key === "ArrowLeft") { ev.preventDefault(); show(current - 1); }
        if (ev.key === "ArrowRight") { ev.preventDefault(); show(current + 1); }
      });
      show(current);
    }
    function tilt(node, degrees) {
      if (calm || !finePointer) return;
      node.addEventListener("pointermove", function (ev) {
        var r = node.getBoundingClientRect();
        var dx = (ev.clientX - r.left) / r.width - 0.5;
        var dy = (ev.clientY - r.top) / r.height - 0.5;
        node.style.transform = "perspective(1000px) rotateX(" + (-dy * degrees).toFixed(2) +
          "deg) rotateY(" + (dx * degrees).toFixed(2) + "deg) translateY(-4px)";
      });
      node.addEventListener("pointerleave", function () { node.style.transform = ""; });
    }

    // Portada: zona sombreada, línea que se redibuja y lectura por paso.
    var hero = document.querySelector(".hero-card");
    var chart = hero && hero.querySelector(".hero-chart");
    if (chart) {
      var all = Array.prototype.map.call(chart.querySelectorAll(".hc-path"), points);
      var mean = chart.querySelector(".hc-mean");
      var meanPts = points(mean);
      var high = meanPts.map(function (p, i) {
        return { x: p.x, y: Math.min.apply(null, all.map(function (a) { return a[i].y; })) };
      });
      var low = meanPts.map(function (p, i) {
        return { x: p.x, y: Math.max.apply(null, all.map(function (a) { return a[i].y; })) };
      });
      var band = make("path", { d: line(high) + " L" + line(low.slice().reverse()).slice(1) + " Z" }, "ql-band");
      band.setAttribute("fill", gradient(chart, 0.28, 0.03));
      chart.insertBefore(band, chart.querySelector(".hc-path"));
      [30, 75, 120, 165].forEach(function (y) {
        chart.insertBefore(make("line", { x1: 0, x2: 330, y1: y, y2: y }, "ql-grid"), band);
      });
      scrub(chart, hero, meanPts, function (i) {
        return "Paso " + i + " · promedio " + (100 + (110 - meanPts[i].y) / 1.6).toFixed(1) + " (base 100, ilustración)";
      });
      var again = document.createElement("button");
      again.type = "button";
      again.className = "ql-replay";
      again.textContent = "↻ Ver otra vez";
      again.addEventListener("click", function () {
        chart.querySelectorAll(".hc-path, .hc-mean, .ql-band").forEach(function (n) {
          n.style.animation = "none";
          n.getBoundingClientRect();
          n.style.animation = "";
        });
      });
      hero.appendChild(again);
      tilt(hero, 10);
    }

    // Ingresos por año: barrido por los puntos ya citados.
    document.querySelectorAll(".chart-card").forEach(function (card) {
      var svg = card.querySelector(".line-chart");
      if (!svg) return;
      var dots = svg.querySelectorAll(".chart-dot");
      var values = svg.querySelectorAll(".chart-value-label");
      var years = svg.querySelectorAll(".chart-year-label");
      var pts = Array.prototype.map.call(dots, function (d) {
        return { x: Number(d.getAttribute("cx")), y: Number(d.getAttribute("cy")) };
      });
      scrub(svg, card, pts, function (i) { return years[i].textContent + " · ingresos " + values[i].textContent; });
      tilt(card, 4);
    });

    // Monte Carlo: se vuelve a decorar cada vez que la simulación se redibuja.
    function money(v) { return "US$ " + Math.round(v).toLocaleString("en-US"); }
    document.addEventListener("mc-updated", function () {
      var last = window.__qlLastSim && window.__qlLastSim();
      var figures = document.querySelectorAll("#mc-results .mc-figure");
      if (!last || figures.length < 2) return;
      var s = last.s;
      var fan = figures[0].querySelector("svg");
      var median = fan.querySelector(".mc-median");
      var medianPts = points(median);
      fan.querySelector(".mc-band-outer").setAttribute("fill", gradient(fan, 0.22, 0.04));
      fan.querySelectorAll(".mc-path, .mc-median").forEach(function (path, i) {
        path.setAttribute("pathLength", "1");
        path.style.animationDelay = (i * 35) + "ms";
      });
      scrub(fan, figures[0], medianPts, function (i) {
        return "Día " + s.stepIdx[i] + " · malo " + money(s.bands[i][0]) + " · medio " +
          money(s.bands[i][2]) + " · bueno " + money(s.bands[i][4]);
      });
      var hist = figures[1].querySelector("svg");
      var tip = document.createElement("div");
      tip.className = "ql-tip";
      figures[1].appendChild(tip);
      hist.querySelectorAll("rect").forEach(function (bar, i) {
        bar.style.animationDelay = (i * 25) + "ms";
        function show() {
          var from = s.hist.lo + s.hist.width * i;
          tip.textContent = money(from) + " a " + money(from + s.hist.width) + " · " + s.hist.bins[i] + " simulaciones";
          figures[1].classList.add("ql-active");
        }
        bar.addEventListener("pointerenter", show);
        bar.addEventListener("pointerdown", show);
      });
      tip.textContent = "Toca una barra para ver su rango.";
      figures[1].classList.add("ql-active");
      figures.forEach(function (f) { tilt(f, 3); });
    });
  })();


  // --- Reloj UTC, spotlight, navegación activa y cinta de TradingView --------
  (function () {
    var clockEl = document.getElementById("clock");
    if (clockEl) {
      var tick = function () { clockEl.textContent = new Date().toISOString().slice(11, 19) + " UTC"; };
      tick();
      window.setInterval(tick, 1000);
    }
    document.querySelectorAll(".spot").forEach(function (node) {
      node.addEventListener("pointermove", function (ev) {
        var r = node.getBoundingClientRect();
        node.style.setProperty("--mx", (ev.clientX - r.left) + "px");
        node.style.setProperty("--my", (ev.clientY - r.top) + "px");
      });
    });
    var links = document.querySelectorAll('.nav a[href^="#"], .flow-stepper a[href^="#"]');
    if ("IntersectionObserver" in window && links.length) {
      var byId = {};
      links.forEach(function (a) {
        var id = a.getAttribute("href").slice(1);
        (byId[id] = byId[id] || []).push(a);
      });
      var spy = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting && byId[en.target.id]) {
            links.forEach(function (a) { a.classList.remove("is-active"); });
            byId[en.target.id].forEach(function (a) { a.classList.add("is-active"); });
          }
        });
      }, { rootMargin: "-35% 0px -55% 0px" });
      Object.keys(byId).forEach(function (id) {
        var s = document.getElementById(id);
        if (s) spy.observe(s);
      });
    }
    var tape = document.getElementById("ticker");
    if (tape) {
      var symbols = [
        ["FOREXCOM:SPXUSD", "S&P 500"], ["FOREXCOM:NSXUSD", "Nasdaq 100"], ["FOREXCOM:DJI", "Dow"],
        ["NYSE:SPGI", "SPGI"], ["NASDAQ:COST", "COST"], ["NASDAQ:AAPL", "AAPL"], ["NYSE:UBER", "UBER"],
        ["NASDAQ:MSFT", "MSFT"], ["NASDAQ:NVDA", "NVDA"], ["AMEX:SPY", "SPY"],
        ["BITSTAMP:BTCUSD", "Bitcoin"], ["OANDA:XAUUSD", "Oro"], ["FX:USDCAD", "USD/CAD"]
      ].map(function (p) { return { proName: p[0], title: p[1] }; });
      // Solo con un clic: al cargar el marco, TradingView ya ve la visita (IP y navegador).
      var load = document.getElementById("ticker-load");
      load.addEventListener("click", function () {
        tape.removeChild(load);
        tape.appendChild(tvFrame("ticker-tape", {
          width: "100%", height: "100%", colorTheme: "light", isTransparent: true,
          symbols: symbols, showSymbolLogo: true, displayMode: "adaptive"
        }, "Cinta de precios de TradingView", ""));
      });
    }
  })();

  // Constelación de fondo (solo decorativa): partículas lentas unidas por
  // líneas finas. Se detiene con la pestaña oculta y no corre con
  // prefers-reduced-motion.
  (function () {
    var cv = document.getElementById("bg-canvas");
    if (!cv || prefersReduced || !cv.getContext) return;
    var ctx = cv.getContext("2d");
    var W = 0, H = 0, dots = [];
    function resize() {
      W = cv.width = window.innerWidth;
      H = cv.height = window.innerHeight;
    }
    resize();
    window.addEventListener("resize", resize);
    for (var i = 0; i < 46; i++) {
      dots.push({ x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - 0.5) * 0.28, vy: (Math.random() - 0.5) * 0.28 });
    }
    function frame() {
      if (!document.hidden) {
        ctx.clearRect(0, 0, W, H);
        for (var a = 0; a < dots.length; a++) {
          var p = dots[a];
          p.x += p.vx; p.y += p.vy;
          if (p.x < 0 || p.x > W) p.vx *= -1;
          if (p.y < 0 || p.y > H) p.vy *= -1;
          ctx.fillStyle = "rgba(37, 99, 235, 0.35)";
          ctx.beginPath(); ctx.arc(p.x, p.y, 1.6, 0, 6.2832); ctx.fill();
          for (var b = a + 1; b < dots.length; b++) {
            var q = dots[b];
            var dx = p.x - q.x, dy = p.y - q.y, d2 = dx * dx + dy * dy;
            if (d2 < 19600) {
              ctx.strokeStyle = "rgba(37, 99, 235, " + (0.10 * (1 - d2 / 19600)).toFixed(3) + ")";
              ctx.lineWidth = 1;
              ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
            }
          }
        }
      }
      window.requestAnimationFrame(frame);
    }
    window.requestAnimationFrame(frame);
  })();

  // --- Asistente flotante "Quant" (estilo Operativa) ------------------------
  // NO es un chat en vivo: no hay red, ni modelo, ni llave. Empareja tu
  // pregunta con respuestas redactadas al generar la página, a partir de las
  // mismas cifras verificadas. Si no hay respuesta preparada, dice que no la
  // tiene — nunca inventa. Todo con createElement/textContent.
  (function () {
    var fab = document.getElementById("bot-open");
    var drawer = document.getElementById("bot-drawer");
    var scrim = document.getElementById("bot-scrim");
    var closeBtn = document.getElementById("bot-close");
    var resetBtn = document.getElementById("bot-reset");
    var log = document.getElementById("bot-log");
    var chipsEl = document.getElementById("bot-chips");
    var input = document.getElementById("bot-input");
    var sendBtn = document.getElementById("bot-send");
    var dataEl = document.getElementById("bot-data");
    var orb = document.getElementById("bot-orb");
    var scroller = document.getElementById("bot-scroll");
    if (!fab || !drawer || !log || !input || !dataEl || !chipsEl) return;

    var kb = [];
    try { kb = JSON.parse(dataEl.getAttribute("data-kb") || "[]"); } catch (e) { kb = []; }
    var companyQa = [];
    var companyTicker = "";

    function norm(s) {
      return String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ");
    }
    var STOP = " que una uno unos unas los las con por para del tan como cual cuales esta este esto estos son fue fueron hay ese esa mas muy pero les sus mis tus nos ser sobre donde cuando quien ";
    function tokens(s) {
      return norm(s).split(" ").filter(function (w) { return w.length > 2 && STOP.indexOf(" " + w + " ") === -1; });
    }

    var COMPANY_EXTRA = [
      ["ingresos", "crecimiento", "cagr", "ventas"],
      ["cara", "barata", "caro", "barato", "valoracion", "precio", "fcf", "yield", "multiplo"],
      ["riesgo", "riesgos", "invalidaria", "invalidar"]
    ];

    function best(question) {
      var q = tokens(question);
      var pool = [];
      companyQa.forEach(function (it) { pool.push({ item: it, bonus: 1 }); });
      kb.forEach(function (it) { pool.push({ item: it, bonus: 0 }); });
      var top = null, topScore = 0;
      pool.forEach(function (entry) {
        var kw = (entry.item.keywords || []).map(norm);
        var score = 0;
        q.forEach(function (w) {
          if (kw.indexOf(w) !== -1) { score += 2; return; }
          if (w.length > 4) {
            for (var i = 0; i < kw.length; i++) {
              if (kw[i].length > 4 && (kw[i].indexOf(w.slice(0, 5)) === 0)) { score += 1; break; }
            }
          }
        });
        if (score > 0) score += entry.bonus;
        if (score > topScore) { topScore = score; top = entry.item; }
      });
      return topScore >= 2 ? top : null;
    }

    function bubble(text, who) {
      var b = document.createElement("div");
      b.className = "chat-bubble chat-bubble-" + who;
      b.textContent = text;
      log.appendChild(b);
      toBottom();
      return b;
    }
    function toBottom() {
      if (scroller) scroller.scrollTop = scroller.scrollHeight;
    }
    function typing() {
      var b = document.createElement("div");
      b.className = "chat-bubble chat-bubble-bot";
      var d = document.createElement("span");
      d.className = "dots";
      for (var i = 0; i < 3; i++) d.appendChild(document.createElement("span"));
      b.appendChild(d);
      log.appendChild(b);
      toBottom();
      return b;
    }
    function typeInto(el, text) {
      if (prefersReduced) { el.textContent = text; toBottom(); return; }
      var i = 0;
      el.textContent = "";
      var iv = window.setInterval(function () {
        i += 3;
        el.textContent = text.slice(0, i);
        toBottom();
        if (i >= text.length) window.clearInterval(iv);
      }, 16);
    }

    function renderChips() {
      while (chipsEl.firstChild) chipsEl.removeChild(chipsEl.firstChild);
      var list = [];
      companyQa.forEach(function (it) { list.push(it); });
      kb.forEach(function (it) { if (list.length < 7) list.push(it); });
      list.slice(0, 7).forEach(function (it) {
        var c = document.createElement("button");
        c.type = "button";
        c.className = "chip";
        c.textContent = it.pregunta;
        c.addEventListener("click", function () { ask(it.pregunta, it); });
        chipsEl.appendChild(c);
      });
    }

    var FALLBACK = "No tengo una respuesta preparada para eso, y prefiero decir \"no verificado\" antes que inventar. Prueba con una de las preguntas de abajo.";

    function ask(text, direct) {
      var q = String(text).trim().slice(0, 200);
      if (!q) return;
      bubble(q, "user");
      var wait = typing();
      var item = direct || best(q);
      var answer = item ? item.respuesta : FALLBACK;
      window.setTimeout(function () {
        wait.textContent = "";
        typeInto(wait, answer);
      }, prefersReduced ? 0 : 700);
    }

    function greet() {
      while (log.firstChild) log.removeChild(log.firstChild);
      bubble("Hola, soy Quant. Respondo con textos ya preparados a partir de las cifras verificadas de esta página: no es un chat en vivo, no inventa números y nunca dice \"compra\" ni \"vende\".", "bot");
      renderChips();
    }
    greet();

    document.addEventListener("company-chosen", function (ev) {
      var d = ev.detail || {};
      companyTicker = String(d.ticker || "");
      companyQa = (d.qa || []).map(function (qa, i) {
        return {
          pregunta: qa.pregunta + " (" + companyTicker + ")",
          respuesta: qa.respuesta,
          keywords: tokens(qa.pregunta).concat(COMPANY_EXTRA[i] || [], [companyTicker.toLowerCase()])
        };
      });
      renderChips();
    });

    // Orbe de puntos (decorativo)
    var ctx = orb && orb.getContext ? orb.getContext("2d") : null;
    var pts = [];
    for (var i = 0; i < 380; i++) {
      var y = 1 - (i / 379) * 2;
      var r = Math.sqrt(1 - y * y);
      var th = Math.PI * (3 - Math.sqrt(5)) * i;
      pts.push([Math.cos(th) * r, y, Math.sin(th) * r]);
    }
    var angle = 0, raf = 0, open = false;
    function drawOrb() {
      if (!ctx) return;
      var w = orb.width, h = orb.height;
      ctx.clearRect(0, 0, w, h);
      var ca = Math.cos(angle), sa = Math.sin(angle);
      var R = w * 0.34;
      pts.forEach(function (p) {
        var x = p[0] * ca - p[2] * sa;
        var z = p[0] * sa + p[2] * ca;
        var f = 1.7 / (2.3 - z);
        var depth = (z + 1) / 2;
        ctx.fillStyle = "hsla(" + Math.round(255 - (p[1] + 1) * 52) + ", 90%, 72%, " + (0.2 + 0.8 * depth).toFixed(2) + ")";
        ctx.beginPath();
        ctx.arc(w / 2 + x * R * f, h / 2 + p[1] * R * f, 1 + 1.9 * depth, 0, 6.2832);
        ctx.fill();
      });
      angle += 0.007;
      if (open && !prefersReduced) raf = window.requestAnimationFrame(drawOrb);
    }

    function setOpen(state) {
      open = state;
      drawer.classList.toggle("is-open", state);
      scrim.classList.toggle("is-open", state);
      drawer.setAttribute("aria-hidden", state ? "false" : "true");
      fab.setAttribute("aria-expanded", state ? "true" : "false");
      if (state) {
        drawOrb();
        window.setTimeout(function () { input.focus(); }, 300);
      } else {
        window.cancelAnimationFrame(raf);
        fab.focus();
      }
    }
    fab.addEventListener("click", function () { setOpen(!open); });
    closeBtn.addEventListener("click", function () { setOpen(false); });
    scrim.addEventListener("click", function () { setOpen(false); });
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && open) setOpen(false); });
    resetBtn.addEventListener("click", greet);
    function submit() {
      var v = input.value;
      input.value = "";
      ask(v, null);
    }
    sendBtn.addEventListener("click", submit);
    input.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); submit(); } });
    document.querySelectorAll("[data-open-bot]").forEach(function (b) {
      b.addEventListener("click", function () { setOpen(true); });
    });
  })();

  var items = document.querySelectorAll(".reveal");
  if (prefersReduced || !("IntersectionObserver" in window)) {
    items.forEach(function (el) { el.classList.add("is-visible"); });
    return;
  }
  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        var counter = entry.target.querySelector("[data-count]");
        if (counter) animateCount(counter);
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.15 });
  items.forEach(function (el) { observer.observe(el); });
})();
// --- Lógica pura (QL): sin DOM, sin red, sin almacenamiento. Se prueba con Node.
var QL = (function () {
  "use strict";
  var NV = "no verificado";
  var EJ = "EJEMPLO - NO VERIFICADO";
  var CHIPS = ["SPGI", "AAPL", "MSFT", "SPY", "BTC", "NVDA"];
  var NOT_FOUND = "Empresa de ejemplo no encontrada. Prueba con SPGI, AAPL, MSFT, SPY, BTC, NVDA. Cuando conectemos APIs, podrás buscar cualquier empresa.";
  var HORIZONS = { "0.25": "3 meses", "0.5": "6 meses", "1": "1 año", "3": "3 años" };

  function parseTicker(raw) {
    var t = String(raw === undefined || raw === null ? "" : raw).trim().toUpperCase();
    return /^[A-Z]{1,5}$/.test(t) ? t : null;
  }
  function parseNumber(raw, max) {
    var s = String(raw === undefined || raw === null ? "" : raw).trim();
    if (!/^\d{1,12}(\.\d{1,8})?$/.test(s)) return null;
    var n = Number(s);
    return n > 0 && n <= (max || 1e9) ? n : null;
  }
  function cleanText(raw, max) {
    return String(raw || "").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim().slice(0, max || 500);
  }
  function own(obj, key) { return !!obj && Object.prototype.hasOwnProperty.call(obj, key); }
  function money(v) { return v === null || v === undefined ? NV : "US$ " + v.toLocaleString("en-US", { maximumFractionDigits: 2 }); }
  function pct(v, d) { return v === null || v === undefined ? NV : v.toFixed(d === undefined ? 1 : d) + "%"; }

  function figure(cited, key) {
    var f = cited && cited.figures && cited.figures[key];
    return f && typeof f.value === "number" && f.citation ? f : null;
  }

  function suggest(raw, examples) {
    var typed = parseTicker(raw);
    if (!typed) return [];
    var rest = Object.keys(examples || {}).filter(function (t) { return CHIPS.indexOf(t) === -1; });
    return CHIPS.concat(rest).filter(function (t) { return own(examples, t) && t.indexOf(typed) === 0; });
  }

  // EPS escrito por la persona: vacío = falta; texto raro o fuera de rango = inválido; <= 0 = no usable.
  function parseEps(raw) {
    var s = String(raw === undefined || raw === null ? "" : raw).trim();
    if (s === "") return { status: "vacio", value: null };
    if (!/^-?\d{1,6}(\.\d{1,4})?$/.test(s)) return { status: "invalido", value: null };
    var n = Number(s);
    if (!isFinite(n)) return { status: "invalido", value: null };
    return n > 0 ? { status: "ok", value: n } : { status: "no-positivo", value: n };
  }

  // P/E trailing frente a P/E forward. El EPS forward lo escribe la persona: es ESTIMACIÓN, nunca VERIFICADO.
  // exampleEps = EPS inventado del ejemplo (se usa solo si la persona no escribe el trailing).
  function forwardPE(price, trailingRaw, exampleEps, forwardRaw) {
    var tag = "ESTIMACIÓN";
    var out = { tag: tag, state: "NO VERIFICADO", reasons: [], trailingEps: null, forwardEps: null, trailingPE: null, forwardPE: null,
      growth: null, trailingSource: NV, forwardSource: "ESTIMACIÓN escrita por ti (no verificada)", explain: [], warnings: [] };
    var t = parseEps(trailingRaw), f = parseEps(forwardRaw);
    if (t.status === "vacio") {
      if (typeof exampleEps === "number" && isFinite(exampleEps) && exampleEps > 0) { t = { status: "ok", value: exampleEps }; out.trailingSource = EJ; }
      else t = { status: "vacio", value: null };
    } else out.trailingSource = "Escrito por ti (no verificado)";
    function why(name, p) {
      if (p.status === "vacio") return name + ": falta el dato.";
      if (p.status === "invalido") return name + ": valor no válido (usa solo números, hasta 6 enteros y 4 decimales).";
      if (p.status === "no-positivo") return name + ": es 0 o negativo, el P/E no tiene sentido.";
      return null;
    }
    var rt = why("EPS trailing", t), rf = why("EPS forward", f);
    if (rt) out.reasons.push(rt);
    if (rf) out.reasons.push(rf);
    if (rt) out.trailingSource = NV;
    if (rt || rf) {
      out.explain.push("No verificado: falta un EPS positivo, así que no se calcula nada ni se rellena con 0.");
      return out;
    }
    out.trailingEps = t.value; out.forwardEps = f.value;
    out.trailingPE = price / t.value; out.forwardPE = price / f.value;
    out.growth = (f.value / t.value - 1) * 100;
    var pass = f.value > t.value;
    out.state = pass ? "PASA" : "NO PASA";
    out.explain.push(pass
      ? "PASA = con tu estimación, la ganancia por acción sube: el P/E forward (" + out.forwardPE.toFixed(1) + ") es menor que el trailing (" + out.trailingPE.toFixed(1) + ")."
      : "NO PASA = con tu estimación, la ganancia por acción no sube: el P/E forward (" + out.forwardPE.toFixed(1) + ") no es menor que el trailing (" + out.trailingPE.toFixed(1) + ").");
    out.explain.push("Crecimiento implícito = EPS forward ÷ EPS trailing − 1 = " + out.growth.toFixed(1) + "%.");
    out.warnings.push("Cuándo engaña: si tu EPS forward es optimista, el P/E forward se ve bajo sin que la empresa haya mejorado. Nadie verificó esa cifra.");
    out.warnings.push("También engaña si el EPS trailing tuvo una ganancia o pérdida única: el crecimiento sale inflado o hundido.");
    if (out.growth > 100) out.warnings.push("Un salto de más de 100% es poco común: revisa que no hayas escrito mal el EPS.");
    if (out.trailingSource === EJ) out.warnings.push("El EPS trailing es un dato de EJEMPLO inventado; escribe el tuyo para una comparación propia.");
    return out;
  }

  function evaluate(input, examples, citedAll) {
    var ticker = parseTicker(input.ticker);
    var price = parseNumber(input.price);
    var horizon = String(input.horizon);
    if (!ticker || price === null || !own(HORIZONS, horizon)) return { ok: false, error: "Revisa el ticker / precio." };
    if (!own(examples, ticker)) return { ok: false, error: NOT_FOUND };
    var c = examples[ticker];
    var cited = own(citedAll, ticker) ? citedAll[ticker] : null;
    var years = Number(horizon);
    var filters = [];
    function demo(name, formula, value, rule, pass, fix) {
      filters.push({ name: name, formula: formula, value: value, rule: rule, source: EJ, date: NV, state: pass ? "PASA" : "NO PASA", layer: "ejemplo", fix: fix });
    }
    function fact(name, formula, value, rule, pass, quote, fix) {
      filters.push({
        name: name, formula: formula, value: value, rule: rule,
        source: pass === null ? NV : cited.fuente, date: pass === null ? NV : cited.fecha,
        quote: pass === null ? null : quote,
        state: pass === null ? "NO VERIFICADO" : pass ? "PASA" : "NO PASA",
        layer: pass === null ? "sin-fuente" : "A", fix: fix
      });
    }
    var lo = c.banda_valor_justo_baja, hi = c.banda_valor_justo_alta;
    demo("Precio frente a la banda de ejemplo", "banda baja ≤ tu precio ≤ banda alta", money(price),
      "PASA si está entre " + money(lo) + " y " + money(hi), price >= lo && price <= hi,
      "Revisa tu precio: la banda de ejemplo es " + money(lo) + " a " + money(hi) + ".");
    demo("Horizonte", "tu horizonte ≥ horizonte mínimo", HORIZONS[horizon],
      "PASA si es de al menos " + c.horizonte_minimo_anios + " año(s)", years >= c.horizonte_minimo_anios,
      "Amplía el horizonte a " + c.horizonte_minimo_anios + " año(s) o más.");
    var swing = c.sigma_ejemplo * Math.sqrt(years) * 100;
    demo("Vaivén esperado en tu horizonte", "σ anual × √años", pct(swing), "PASA si es ≤ 50%", swing <= 50,
      "El vaivén es alto: acorta el horizonte o acepta un tamaño menor.");
    var cagr = cited && cited.cagr && typeof cited.cagr.value === "number" && figure(cited, "revenue") ? cited.cagr.value : null;
    fact("Crecimiento de ingresos (CAGR)", "(ingreso final / ingreso inicial)^(1/años) − 1",
      cagr === null ? NV : pct(cagr * 100, 2), "PASA si es > 0%", cagr === null ? null : cagr > 0,
      cagr === null ? null : (cited.cagr.quotes || [figure(cited, "revenue").citation]).map(cite).join(" "), "Los ingresos no crecen: busca la causa en el reporte.");
    function cite(q) { return "[10-K SEC EDGAR | " + (q.seccion || "") + " | «" + q.frase_exacta.replace(/\s+/g, " ") + "»]"; }
    var rev = figure(cited, "revenue"), ni = figure(cited, "net_income");
    var margin = rev && ni && rev.value > 0 ? (ni.value / rev.value) * 100 : null;
    fact("Margen neto", "utilidad neta / ingresos", margin === null ? NV : pct(margin), "PASA si es ≥ 10%",
      margin === null ? null : margin >= 10, margin === null ? null : cite(ni.citation) + " " + cite(rev.citation),
      "Margen bajo: revisa los costos en el estado de resultados.");

    var failed = filters.filter(function (f) { return f.state === "NO PASA"; });
    var passed = filters.filter(function (f) { return f.state === "PASA"; }).length;
    var missing = filters.filter(function (f) { return f.state === "NO VERIFICADO"; }).length;
    // Sin fuente en todos los filtros no hay PASA: los datos de ejemplo tampoco cuentan.
    var invented = filters.filter(function (f) { return f.layer === "ejemplo"; }).length;
    var verdict = failed.length ? "NO PASA" : missing || invented ? "INCOMPLETO" : "PASA";
    var detail = passed + " pasan, " + failed.length + " no pasan, " + missing + " sin verificar, " + invented + " con datos de ejemplo";
    var thesis = [
      c.nombre + " cumple " + passed + " de " + (filters.length - missing) + " filtros que se pudieron evaluar a " + HORIZONS[horizon] + ".",
      cagr === null ? "No hay fuente citada de sus ingresos, así que el crecimiento queda sin verificar." : "Sus ingresos citados crecieron " + pct(cagr * 100, 2) + " anual (10-K, " + cited.fecha + ").",
      "El precio que escribiste (" + money(price) + ") " + (price >= lo && price <= hi ? "está dentro" : "está fuera") + " de una banda de EJEMPLO no verificada."
    ];
    var against = (missing ? "Faltan " + missing + " dato(s) con fuente: el resultado puede cambiar al conseguirlos. " : "Un buen pasado no garantiza el futuro. ") +
      "La banda de precio y la volatilidad son inventadas para probar el flujo.";
    var pe = c.eps_ejemplo > 0 ? price / c.eps_ejemplo : null;
    function metric(label, value, signed, suffix, layer, note) {
      return { label: label, value: value, signed: signed, suffix: suffix, layer: value === null ? "sin-fuente" : layer, note: value === null ? NV : note };
    }
    var metrics = [
      metric("P/E", pe, false, "", "ejemplo", "tu precio ÷ ganancia por acción inventada"),
      metric("Crecimiento", cagr === null ? null : cagr * 100, true, "%", "A",
        cagr === null ? NV : "Calculado: " + (cited.cagr.quotes || [rev.citation]).map(cite).join(" ")),
      metric("Margen neto", margin, false, "%", "A", margin === null ? NV : "Calculado: " + cite(ni.citation) + " ÷ " + cite(rev.citation))
    ];

    return { ok: true, metrics: metrics, passed: passed, missing: missing, ticker: ticker, name: c.nombre, price: price, horizon: horizon, horizonLabel: HORIZONS[horizon],
      forward: forwardPE(price, input.epsTrailing, c.eps_ejemplo, input.epsForward),
      filters: filters, verdict: verdict, detail: detail, fixes: failed.map(function (f) { return f.fix; }), thesis: thesis, against: against };
  }

  // --- Evaluación en vivo con datos oficiales de SEC EDGAR (SPEC.md 14.8) ---
  // A diferencia de evaluate(): no hay lista fija de empresas (cualquier
  // ticker válido), no hay banda de "precio justo" (inventarla para una
  // empresa que nadie revisó sería justo el tipo de dato fabricado que este
  // proyecto evita) y las cifras vienen del Worker de fundamentales (XBRL
  // de la SEC, SIN la frase exacta citada del 10-K — por eso su capa es
  // "xbrl", nunca "A"). Función pura: recibe `fundamentals` ya descargado
  // por app.js, nunca llama a `fetch` ella misma.
  var XBRL_LABEL = "DATOS OFICIALES SEC (XBRL) - sin cita textual";
  var LIVE_NOT_VERIFIED = "No se pudo verificar con datos oficiales de la SEC en este momento (puede que la empresa no exista, no cotice en EE. UU. o no reporte a la SEC).";
  // Nombre legible del concepto XBRL real usado, para no dejar que una
  // etiqueta técnica (el tag de la SEC) oculte una diferencia financiera
  // importante — en particular "Liabilities" (pasivos totales: incluye
  // cuentas por pagar, ingresos diferidos, pensiones...) NO es lo mismo que
  // deuda financiera, aunque sea el único dato disponible (QL-10, auditoría
  // 2026-12-30). Si el concepto no está en este mapa, se muestra el tag tal
  // cual entre paréntesis (nunca se oculta cuál se usó).
  var CONCEPT_LABELS = {
    Liabilities: "pasivos totales, no deuda financiera",
    DebtLongtermAndShorttermCombinedAmount: "deuda financiera (corto + largo plazo)",
    LongTermDebtNoncurrent: "deuda financiera de largo plazo",
  };
  function conceptLabel(concepto) {
    return concepto ? CONCEPT_LABELS[concepto] || concepto : null;
  }

  function liveGrowthPct(fig) {
    if (!fig || !Array.isArray(fig.valores) || fig.valores.length < 2) return null;
    var prev = fig.valores[1].value, cur = fig.valores[0].value;
    if (!(prev > 0)) return null;
    return (cur / prev - 1) * 100;
  }
  function liveLatestValue(fig) {
    return fig && Array.isArray(fig.valores) && fig.valores.length >= 1 ? fig.valores[0].value : null;
  }
  // Dos cifras XBRL distintas (ej. ingresos y utilidad neta) solo se combinan
  // en un margen o una diferencia de crecimiento si su periodo fiscal más
  // reciente es el mismo. Dos conceptos pueden traer su último dato de un
  // filing distinto (uno se reporta en el 10-K más nuevo, el otro no) — sin
  // esta comprobación se mezclarían cifras de años distintos como si fueran
  // del mismo año (QL-11, revisión externa 2026-12-30). `growthPeriodsAlign`
  // es más estricta: además del año más reciente, exige que el año anterior
  // también coincida, porque una resta de dos crecimientos usa ambos.
  function latestPeriodsAlign(a, b) {
    if (!a || !b || !Array.isArray(a.valores) || !Array.isArray(b.valores)) return false;
    if (a.valores.length < 1 || b.valores.length < 1) return false;
    return a.valores[0].end === b.valores[0].end;
  }
  function growthPeriodsAlign(a, b) {
    if (!a || !b || !Array.isArray(a.valores) || !Array.isArray(b.valores)) return false;
    if (a.valores.length < 2 || b.valores.length < 2) return false;
    return a.valores[0].end === b.valores[0].end && a.valores[1].end === b.valores[1].end;
  }
  function evaluateLive(input, fundamentals) {
    var ticker = parseTicker(input.ticker);
    var price = parseNumber(input.price);
    if (!ticker || price === null) return { ok: false, error: "Revisa el ticker / precio." };
    if (!fundamentals || fundamentals.no_verificado) return { ok: false, error: LIVE_NOT_VERIFIED };

    var f = fundamentals.figuras || {};
    var revenue = f.revenue, netIncome = f.net_income, ocf = f.operating_cash_flow,
      receivables = f.receivables, debt = f.debt, eps = f.eps_diluted;
    var revGrowth = liveGrowthPct(revenue);
    var revVal = liveLatestValue(revenue), niVal = liveLatestValue(netIncome), ocfVal = liveLatestValue(ocf);
    var margin = revVal !== null && niVal !== null && revVal > 0 && latestPeriodsAlign(revenue, netIncome)
      ? (niVal / revVal) * 100 : null;
    var epsVal = liveLatestValue(eps);
    var pe = epsVal !== null && epsVal > 0 ? price / epsVal : null;
    var cxcGrowth = liveGrowthPct(receivables);
    var deudaGrowth = liveGrowthPct(debt);
    var flujoRatio = ocfVal !== null && niVal !== null && niVal !== 0 && latestPeriodsAlign(netIncome, ocf)
      ? ocfVal / niVal : null;
    var cxcDiff = cxcGrowth !== null && revGrowth !== null && growthPeriodsAlign(revenue, receivables)
      ? cxcGrowth - revGrowth : null;
    var deudaDiff = deudaGrowth !== null && revGrowth !== null && growthPeriodsAlign(revenue, debt)
      ? deudaGrowth - revGrowth : null;

    var filters = [];
    function xbrl(name, formula, rawValue, fmt, rule, pass, concepto, fix) {
      var has = rawValue !== null;
      var etiqueta = conceptLabel(concepto);
      filters.push({
        name: name, formula: formula, value: has ? fmt(rawValue) : NV, rule: rule,
        source: has ? XBRL_LABEL + (etiqueta ? " (" + etiqueta + ")" : "") : NV, date: NV,
        state: !has ? "NO VERIFICADO" : pass ? "PASA" : "NO PASA",
        layer: !has ? "sin-fuente" : "xbrl", fix: fix,
      });
    }
    xbrl("Crecimiento de ingresos (interanual)", "ingresos año actual ÷ ingresos año anterior − 1", revGrowth,
      function (v) { return pct(v, 2); }, "PASA si es > 0%", revGrowth > 0, revenue && revenue.concepto,
      "Los ingresos no crecieron frente al año anterior: busca la causa en el reporte anual.");
    xbrl("Margen neto", "utilidad neta ÷ ingresos", margin, function (v) { return pct(v); }, "PASA si es ≥ 10%",
      margin >= 10, netIncome && netIncome.concepto, "Margen bajo: revisa los costos de la empresa.");
    xbrl("Cuentas por cobrar crecen más que los ingresos", "crecimiento de cuentas por cobrar − crecimiento de ingresos",
      cxcDiff, function (v) { return (v >= 0 ? "+" : "") + v.toFixed(0) + " pts"; }, "PASA si es ≤ 5 pts", cxcDiff <= 5,
      receivables && receivables.concepto, "Las cuentas por cobrar crecen mucho más rápido que las ventas: señal de alerta clásica.");
    xbrl("Flujo de caja frente a utilidad neta", "flujo de caja operativo ÷ utilidad neta", flujoRatio,
      function (v) { return v.toFixed(2); }, "PASA si es ≥ 1.0", flujoRatio >= 1, ocf && ocf.concepto,
      "La utilidad neta no se refleja en caja: revisa la calidad de las ganancias.");
    // "Liabilities" (pasivos totales) es el último recurso de edgar_source.js
    // cuando la empresa no reporta deuda financiera por separado — nunca se
    // presenta como "deuda" sin más: el nombre del filtro mismo lo distingue
    // (QL-10, auditoría 2026-12-30), no solo la fuente entre paréntesis.
    var deudaEsPasivosTotales = !!(debt && debt.concepto === "Liabilities");
    xbrl(
      deudaEsPasivosTotales
        ? "Pasivos totales suben mucho más rápido que ingresos (no es deuda financiera)"
        : "Deuda sube mucho más rápido que ingresos",
      deudaEsPasivosTotales
        ? "crecimiento de pasivos totales − crecimiento de ingresos"
        : "crecimiento de deuda − crecimiento de ingresos",
      deudaDiff,
      function (v) { return (v >= 0 ? "+" : "") + v.toFixed(0) + " pts"; }, "PASA si es ≤ 5 pts", deudaDiff <= 5,
      debt && debt.concepto,
      deudaEsPasivosTotales
        ? "Los pasivos totales (no solo deuda financiera) crecen mucho más rápido que las ventas: esta empresa no reporta deuda financiera por separado, revisa qué compone sus pasivos antes de alarmarte."
        : "La deuda crece mucho más rápido que las ventas: señal de alerta clásica.",
    );

    var failed = filters.filter(function (x) { return x.state === "NO PASA"; });
    var passed = filters.filter(function (x) { return x.state === "PASA"; }).length;
    var missing = filters.filter(function (x) { return x.state === "NO VERIFICADO"; }).length;
    var verdict = failed.length ? "NO PASA" : missing ? "INCOMPLETO" : "PASA";
    var detail = passed + " pasan, " + failed.length + " no pasan, " + missing + " sin verificar · datos oficiales SEC, sin cita textual";
    var thesis = [
      ticker + " (datos oficiales de la SEC, sin cita textual) cumple " + passed + " de " + (filters.length - missing) + " filtros que se pudieron evaluar.",
      revGrowth === null ? "No hay suficiente historial de ingresos reportado por la SEC para calcular el crecimiento." :
        "Sus ingresos oficiales crecieron " + pct(revGrowth, 2) + " frente al año anterior (SEC EDGAR, dato XBRL sin cita textual).",
      "No se inventó una banda de \"precio justo\" para " + ticker + ": al no haber pasado por el análisis completo, no se fabrica un rango de valor razonable.",
    ];
    var against = (missing ? "Faltan " + missing + " dato(s) que la SEC no reporta o no se pudo traer ahora mismo: el resultado puede cambiar al conseguirlos. " : "Un buen pasado no garantiza el futuro. ") +
      "Son cifras oficiales pero sin la frase exacta citada del 10-K, y no hay una banda de precio ni una volatilidad calculada para comparar tu precio.";
    function metric(label, value, signed, suffix, note) {
      return { label: label, value: value, signed: signed, suffix: suffix, layer: value === null ? "sin-fuente" : "xbrl", note: value === null ? NV : note };
    }
    var metrics = [
      metric("P/E", pe, false, "", pe === null ? NV : "tu precio ÷ ganancia por acción real (" + (eps && eps.concepto) + ")"),
      metric("Crecimiento", revGrowth, true, "%", revGrowth === null ? NV : "Interanual, dato oficial SEC (" + (revenue && revenue.concepto) + ")"),
      metric("Margen neto", margin, false, "%", margin === null ? NV : "Calculado con cifras oficiales SEC"),
    ];
    return {
      ok: true, metrics: metrics, passed: passed, missing: missing, ticker: ticker, name: ticker, price: price,
      filters: filters, verdict: verdict, detail: detail, fixes: failed.map(function (x) { return x.fix; }), thesis: thesis, against: against,
    };
  }

  function level(value, greenOk, amberOk) { return greenOk(value) ? "Verde" : amberOk(value) ? "Amarillo" : "Rojo"; }
  function redFlags(ticker, examples) {
    if (!own(examples, ticker)) return null;
    var b = examples[ticker].banderas;
    var defs = [
      { name: "Cuentas por cobrar crecen más que los ingresos", formula: "crecimiento de cuentas por cobrar − crecimiento de ingresos", rule: "Verde ≤ 5 pts · Amarillo ≤ 15 pts · Rojo > 15 pts" },
      { name: "Flujo de caja frente a utilidad neta", formula: "flujo de caja operativo / utilidad neta", rule: "Verde ≥ 1.0 · Amarillo ≥ 0.8 · Rojo < 0.8" },
      { name: "Deuda sube mucho más rápido que ingresos", formula: "crecimiento de deuda − crecimiento de ingresos", rule: "Verde ≤ 5 pts · Amarillo ≤ 15 pts · Rojo > 15 pts" }
    ];
    var values = [null, null, null];
    if (b) values = [b.crec_cxc - b.crec_ingresos, b.flujo_operativo / b.utilidad_neta, b.crec_deuda - b.crec_ingresos];
    var items = defs.map(function (d, i) {
      var v = values[i], lvl = NV;
      if (v !== null) lvl = i === 1
        ? level(v, function (x) { return x >= 1; }, function (x) { return x >= 0.8; })
        : level(v, function (x) { return x <= 5; }, function (x) { return x <= 15; });
      return { name: d.name, formula: d.formula, rule: d.rule, level: lvl,
        value: v === null ? NV : i === 1 ? v.toFixed(2) : (v >= 0 ? "+" : "") + v.toFixed(0) + " pts",
        source: v === null ? NV : EJ + " (cifras inventadas)", date: NV };
    });
    var flags = items.filter(function (i) { return i.level === "Rojo" || i.level === "Amarillo"; }).length;
    var title = !b ? ticker + " - " + NV + ": no hay estados financieros de ejemplo, no se rellena con 0"
      : ticker + " (datos inventados de ejemplo) - " + (flags ? flags + (flags === 1 ? " bandera roja" : " banderas rojas") + ", ojo: revisar" : "sin banderas en este ejemplo");
    return { title: title, flags: flags, items: items };
  }

  // Filas [{ticker, pct}] -> valida; la suma nunca pasa de 100.
  function checkRows(rows, examples) {
    var seen = {}, total = 0, out = [];
    for (var i = 0; i < rows.length; i++) {
      var t = parseTicker(rows[i].ticker), p = parseNumber(rows[i].pct, 100);
      if (!t || p === null) return { ok: false, error: "Revisa el ticker (1 a 5 letras) y el % (mayor que 0, hasta 100)." };
      if (!own(examples, t)) return { ok: false, error: NOT_FOUND };
      if (own(seen, t)) return { ok: false, error: t + " está repetido: quítalo y vuelve a añadirlo." };
      seen[t] = true; total += p; out.push({ ticker: t, pct: p });
    }
    if (total > 100 + 1e-9) return { ok: false, error: "Te pasaste de 100%, ajusta los %" };
    return { ok: true, rows: out, total: total };
  }
  function parseAllocation(text, examples) {
    var parts = cleanText(text, 200).split(/[,;\n]+/).filter(function (s) { return s.trim(); });
    var rows = [];
    for (var i = 0; i < parts.length; i++) {
      var a = parts[i].trim().match(/^(\d{1,3}(?:\.\d{1,2})?)\s*%?\s+([A-Za-z]{1,5})$/);
      var b = parts[i].trim().match(/^([A-Za-z]{1,5})\s+(\d{1,3}(?:\.\d{1,2})?)\s*%?$/);
      if (!a && !b) return { ok: false, error: "Escribe así: 60% SPY, 30% AAPL, 10% BTC" };
      rows.push(a ? { pct: a[1], ticker: a[2] } : { ticker: b[1], pct: b[2] });
    }
    if (!rows.length) return { ok: false, error: "Escribe así: 60% SPY, 30% AAPL, 10% BTC" };
    return checkRows(rows, examples);
  }
  function rebalance(have, want, total) {
    var names = [];
    var h = {}, w = {};
    have.forEach(function (r) { h[r.ticker] = r.pct; names.push(r.ticker); });
    want.forEach(function (r) { w[r.ticker] = r.pct; if (names.indexOf(r.ticker) === -1) names.push(r.ticker); });
    function cash(m) { return 100 - Object.keys(m).reduce(function (s, k) { return s + m[k]; }, 0); }
    var ch = cash(h), cw = cash(w);
    if (ch > 0.005 || cw > 0.005) { names.push("Efectivo"); h.Efectivo = Math.max(ch, 0); w.Efectivo = Math.max(cw, 0); }
    return names.map(function (n) {
      var a = h[n] || 0, b = w[n] || 0, diff = b - a;
      var action = Math.abs(diff) < 0.5 ? "Mantener" : diff > 0 ? "Subir" : "Bajar";
      return { asset: n, have: a, want: b, diff: diff, action: action, amount: action === "Mantener" ? 0 : Math.abs(diff) / 100 * total };
    });
  }
  // Supuestos de ejemplo: correlación 0.3 entre activos y tasa libre de riesgo 3%.
  function portfolio(rows, examples, total) {
    var ret = 0, variance = 0, rho = 0.3, rf = 0.03;
    rows.forEach(function (r, i) {
      var wi = r.pct / 100, a = examples[r.ticker];
      ret += wi * a.mu_ejemplo;
      rows.forEach(function (q, j) {
        variance += wi * (q.pct / 100) * a.sigma_ejemplo * examples[q.ticker].sigma_ejemplo * (i === j ? 1 : rho);
      });
    });
    var invested = rows.reduce(function (s, r) { return s + r.pct; }, 0);
    ret += (1 - invested / 100) * rf;
    var vol = Math.sqrt(variance);
    return { ret: ret, vol: vol, sharpe: vol > 0 ? (ret - rf) / vol : null, rho: rho, rf: rf, invested: invested,
      rows: rows.map(function (r) { return { ticker: r.ticker, pct: r.pct, price: examples[r.ticker].precio_ejemplo, value: r.pct / 100 * total }; }) };
  }

  function diaryMarkdown(d) {
    function v(x) { return x ? x : "(vacío)"; }
    return ["# Diario de decisiones", "",
      "- Empresa: " + v(d.empresa), "- Ticker: " + v(d.ticker), "- Fecha: " + v(d.fecha), "- Precio: " + v(d.precio), "",
      "## Tesis en 3 frases", v(d.tesis), "", "## Argumento en contra", v(d.contra), "", "## Qué haría si cae 10%", v(d.caida), "",
      "## Capa A - VERIFICADO (o no verificado)", v(d.capaA), "", "## Capa B - SIMULADO (no es un dato real)", v(d.capaB), "",
      "## Veredicto", v(d.veredicto), "", "## Mi contexto (lo que vi yo)", v(d.contexto), "", "## Mi postura", v(d.postura), "",
      "---", "No es asesoría financiera. Herramienta para investigar y justificar. La decisión es tuya.", ""].join("\n");
  }

  return { NV: NV, EJ: EJ, CHIPS: CHIPS, NOT_FOUND: NOT_FOUND, HORIZONS: HORIZONS, XBRL_LABEL: XBRL_LABEL, LIVE_NOT_VERIFIED: LIVE_NOT_VERIFIED,
    parseTicker: parseTicker, parseNumber: parseNumber,
    cleanText: cleanText, suggest: suggest, own: own, money: money, pct: pct, figure: figure, parseEps: parseEps, forwardPE: forwardPE, evaluate: evaluate, evaluateLive: evaluateLive, redFlags: redFlags,
    checkRows: checkRows, parseAllocation: parseAllocation, rebalance: rebalance, portfolio: portfolio, diaryMarkdown: diaryMarkdown };
})();
if (typeof module !== "undefined") module.exports = QL;

// --- Riesgo y cartera (QR): puerto en JavaScript de calc/risk.py, calc/portfolio.py, calc/har.py y calc/copula.py.
// Sin DOM, sin red, sin almacenamiento. tests/test_risk_parity.py exige los mismos números que Python.
// Todo resultado es ESTIMACIÓN (sobre el pasado) o SIMULACIÓN (cartera). Si la entrada no sirve: null (nunca 0).
var QR = (function () {
  "use strict";
  var NV = "no verificado";
  var PERIODS_PER_YEAR = 252, MIN_RETURNS = 30, MAX_POINTS = 5000;
  var MAX_ASSETS = 20, UI_MAX_ASSETS = 5, UI_MAX_POINTS = 1500, MAX_TEXT = 60000;
  var WEEK = 5, MONTH = 22, MIN_DAYS = 120, MAX_DAYS = 5000;
  var MIN_OBS = 100, MAX_OBS = 1500, NU_GRID = [2, 3, 4, 5, 6, 8, 10, 15, 20, 30];

  function isNum(x) { return typeof x === "number" && isFinite(x); }
  function sum(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s; }

  // ---------- calc/risk.py ----------
  function validPrices(p) {
    if (!Array.isArray(p) || !(p.length > MIN_RETURNS && p.length <= MAX_POINTS)) return false;
    for (var i = 0; i < p.length; i++) if (!isNum(p[i]) || !(p[i] > 0)) return false;
    return true;
  }
  function simpleReturns(p) {
    if (!validPrices(p)) return null;
    var r = [];
    for (var i = 1; i < p.length; i++) r.push(p[i] / p[i - 1] - 1);
    return r;
  }
  function sharpe(returns, rf) {
    rf = rf || 0;
    if (returns.length < 2) return null;
    var ex = returns.map(function (r) { return r - rf / PERIODS_PER_YEAR; });
    var mean = sum(ex) / ex.length;
    var std = Math.sqrt(sum(ex.map(function (x) { return (x - mean) * (x - mean); })) / (ex.length - 1));
    if (std < 1e-12) return null;
    return mean / std * Math.sqrt(PERIODS_PER_YEAR);
  }
  function sortino(returns, rf) {
    rf = rf || 0;
    if (returns.length < 2) return null;
    var ex = returns.map(function (r) { return r - rf / PERIODS_PER_YEAR; });
    var down = Math.sqrt(sum(ex.map(function (x) { var m = Math.min(x, 0); return m * m; })) / ex.length);
    if (down < 1e-12) return null;
    return sum(ex) / ex.length / down * Math.sqrt(PERIODS_PER_YEAR);
  }
  function maxDrawdown(p) {
    if (!p || !p.length) return null;
    for (var i = 0; i < p.length; i++) if (!isNum(p[i]) || p[i] <= 0) return null;
    var peak = p[0], worst = 0;
    for (var j = 0; j < p.length; j++) { peak = Math.max(peak, p[j]); worst = Math.max(worst, 1 - p[j] / peak); }
    return worst;
  }

  function allFinite(v) { return v.every(isNum); }
  function volatility(r) {
    if (r.length < MIN_RETURNS || !allFinite(r)) return null;
    var mean = sum(r) / r.length;
    return Math.sqrt(sum(r.map(function (x) { return (x - mean) * (x - mean); })) / (r.length - 1) * PERIODS_PER_YEAR);
  }
  var VAR_MIN_RETURNS = 100; // con menos, el 5% peor son muy pocos días
  function varCvar(r) {
    if (r.length < VAR_MIN_RETURNS || !allFinite(r)) return null;
    var tail = r.slice().sort(function (a, b) { return a - b; }).slice(0, Math.floor(r.length * 5 / 100));
    return { "var": Math.max(0, -tail[tail.length - 1]), cvar: Math.max(0, -sum(tail) / tail.length), dias_cola: tail.length };
  }
  function beta(asset, market) {
    var n = asset.length;
    if (n !== market.length || n < MIN_RETURNS || !allFinite(asset) || !allFinite(market)) return null;
    var ma = sum(asset) / n, mm = sum(market) / n;
    var v = sum(market.map(function (m) { return (m - mm) * (m - mm); }));
    if (v / (n - 1) < 1e-12) return null;
    return sum(asset.map(function (a, i) { return (a - ma) * (market[i] - mm); })) / v;
  }

  // ---------- calc/portfolio.py ----------
  function covariance(rets) {
    var n = rets[0].length;
    var means = rets.map(function (r) { return sum(r) / n; });
    return rets.map(function (ri, i) {
      return rets.map(function (rj, j) {
        var s = 0;
        for (var k = 0; k < n; k++) s += (ri[k] - means[i]) * (rj[k] - means[j]);
        return s / (n - 1);
      });
    });
  }
  function correlation(cov) {
    return cov.map(function (row, i) {
      return row.map(function (_v, j) { return Math.max(-1, Math.min(1, cov[i][j] / Math.sqrt(cov[i][i] * cov[j][j]))); });
    });
  }
  function equalWeights(cov) { return cov.map(function () { return 1 / cov.length; }); }
  function projectSimplex(v) {
    var total = 0, theta = 0;
    var s = v.slice().sort(function (a, b) { return b - a; });
    for (var k = 1; k <= s.length; k++) {
      total += s[k - 1];
      var cand = (total - 1) / k;
      if (s[k - 1] - cand > 0) theta = cand;
    }
    return v.map(function (x) { return Math.max(x - theta, 0); });
  }
  function minVarianceWeights(cov, iterations) {
    iterations = iterations || 5000;
    var size = cov.length;
    var norm = Math.max.apply(null, cov.map(function (row) { return sum(row.map(Math.abs)); }));
    var step = 1 / (2 * norm);
    var w = []; for (var i = 0; i < size; i++) w.push(1 / size);
    for (var it = 0; it < iterations; it++) {
      var next = [];
      for (var a = 0; a < size; a++) {
        var g = 0;
        for (var b = 0; b < size; b++) g += cov[a][b] * w[b];
        next.push(w[a] - step * 2 * g);
      }
      w = projectSimplex(next);
    }
    return w;
  }
  function clusterTree(corr) {
    var size = corr.length;
    var dist = corr.map(function (row, i) { return row.map(function (_v, j) { return Math.sqrt(Math.max(0, (1 - corr[i][j]) / 2)); }); });
    var clusters = [], merges = []; for (var i = 0; i < size; i++) clusters.push([i]);
    while (clusters.length > 1) {
      var best = Infinity, ba = 0, bb = 1;
      for (var x = 0; x < clusters.length; x++) {
        for (var y = x + 1; y < clusters.length; y++) {
          var m = Infinity;
          clusters[x].forEach(function (i2) { clusters[y].forEach(function (j2) { if (dist[i2][j2] < m) m = dist[i2][j2]; }); });
          if (m < best) { best = m; ba = x; bb = y; }
        }
      }
      merges.push({ a: clusters[ba], b: clusters[bb], distancia: best });
      var merged = clusters[ba].concat(clusters[bb]);
      clusters = clusters.filter(function (_c, k) { return k !== ba && k !== bb; }).concat([merged]);
    }
    return { orden: clusters[0], uniones: merges };
  }
  function clusterOrder(corr) { return clusterTree(corr).orden; }
  function clusterVariance(cov, items) {
    var inv = items.map(function (i) { return 1 / cov[i][i]; });
    var total = sum(inv);
    var w = inv.map(function (x) { return x / total; });
    var s = 0;
    items.forEach(function (i, a) { items.forEach(function (j, b) { s += w[a] * w[b] * cov[i][j]; }); });
    return s;
  }
  function hrpWeights(cov) {
    var weights = cov.map(function () { return 1; });
    var pending = [clusterOrder(correlation(cov))];
    while (pending.length) {
      var items = pending.pop();
      if (items.length < 2) continue;
      var half = Math.floor(items.length / 2);
      var left = items.slice(0, half), right = items.slice(half);
      var vl = clusterVariance(cov, left), vr = clusterVariance(cov, right);
      var alpha = 1 - vl / (vl + vr);
      left.forEach(function (i) { weights[i] *= alpha; });
      right.forEach(function (i) { weights[i] *= 1 - alpha; });
      pending.push(left, right);
    }
    return weights;
  }
  var METHODS = [["hrp", hrpWeights], ["markowitz", minVarianceWeights], ["igual", equalWeights]];

  function compare(prices, lookback, step, rf) {
    lookback = lookback === undefined ? 120 : lookback; step = step === undefined ? 21 : step; rf = rf || 0;
    var names = Object.keys(prices);
    if (names.length < 2 || names.length > MAX_ASSETS) return null;
    var len0 = prices[names[0]].length;
    for (var q = 0; q < names.length; q++) if (prices[names[q]].length !== len0) return null;
    var rets = names.map(function (n) { return simpleReturns(prices[n]); });
    if (rets.some(function (r) { return r === null; })) return null;
    var total = rets[0].length;
    if (lookback < 30 || step < 1 || total < lookback + step) return null;
    var out = {};
    for (var m = 0; m < METHODS.length; m++) {
      var method = METHODS[m][0], weigh = METHODS[m][1];
      var series = [], turnovers = [], previous = null, weights = [];
      for (var start = lookback; start < total; start += step) {
        var cov = covariance(rets.map(function (r) { return r.slice(start - lookback, start); }));
        for (var d = 0; d < names.length; d++) if (cov[d][d] < 1e-12) return null;
        weights = weigh(cov);
        if (previous !== null) {
          var t = 0;
          for (var k = 0; k < weights.length; k++) t += Math.abs(weights[k] - previous[k]);
          turnovers.push(t / 2);
        }
        for (var day = start; day < Math.min(start + step, total); day++) {
          var s = 0;
          for (var a = 0; a < weights.length; a++) s += weights[a] * rets[a][day];
          series.push(s);
        }
        previous = weights;
      }
      var value = [1];
      series.forEach(function (r) { value.push(value[value.length - 1] * (1 + r)); });
      var mean = sum(series) / series.length;
      var varr = series.length > 1 ? sum(series.map(function (r) { return (r - mean) * (r - mean); })) / (series.length - 1) : 0;
      var now = {};
      names.forEach(function (n, i) { now[n] = weights[i]; });
      out[method] = {
        pesos_actuales: now, retorno_total: value[value.length - 1] - 1, volatilidad: Math.sqrt(varr * PERIODS_PER_YEAR),
        sharpe: sharpe(series, rf), sortino: sortino(series, rf), max_drawdown: maxDrawdown(value),
        rotacion: turnovers.length ? sum(turnovers) / turnovers.length : 0, dias_fuera_de_muestra: series.length
      };
    }
    return out;
  }

  // ---------- calc/har.py ----------
  function parkinson(highs, lows) {
    if (highs.length !== lows.length) return null;
    for (var i = 0; i < highs.length; i++) {
      var h = highs[i], l = lows[i];
      if (!(isNum(h) && isNum(l) && h >= l && l > 0)) return null;
    }
    return highs.map(function (h, i) { var v = Math.log(h / lows[i]); return v * v / (4 * Math.log(2)); });
  }
  function solve(a, b) {
    var n = b.length;
    var m = a.map(function (row, i) { return row.concat([b[i]]); });
    for (var col = 0; col < n; col++) {
      var pivot = col;
      for (var r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
      if (Math.abs(m[pivot][col]) < 1e-10) return null;
      var tmp = m[col]; m[col] = m[pivot]; m[pivot] = tmp;
      for (var r2 = col + 1; r2 < n; r2++) {
        var f = m[r2][col] / m[col][col];
        m[r2] = m[r2].map(function (x, k) { return x - f * m[col][k]; });
      }
    }
    var x = new Array(n).fill(0);
    for (var i = n - 1; i >= 0; i--) {
      var s = 0;
      for (var j = i + 1; j < n; j++) s += m[i][j] * x[j];
      x[i] = (m[i][n] - s) / m[i][i];
    }
    return x;
  }
  function features(rv, t) {
    var w = 0, mo = 0, k;
    for (k = t - WEEK + 1; k <= t; k++) w += rv[k];
    for (k = t - MONTH + 1; k <= t; k++) mo += rv[k];
    return [1, rv[t], w / WEEK, mo / MONTH];
  }
  function errors(pred, actual) {
    var diff = pred.map(function (p, i) { return p - actual[i]; });
    return { mae: sum(diff.map(Math.abs)) / diff.length, rmse: Math.sqrt(sum(diff.map(function (d) { return d * d; })) / diff.length) };
  }
  function evaluateHar(rv, trainFraction) {
    trainFraction = trainFraction === undefined ? 0.7 : trainFraction;
    if (!Array.isArray(rv) || rv.length < MIN_DAYS || rv.length > MAX_DAYS || !(trainFraction >= 0.5 && trainFraction <= 0.9)) return null;
    for (var i = 0; i < rv.length; i++) if (!isNum(rv[i]) || rv[i] < 0) return null;
    var cut = Math.floor(rv.length * trainFraction);
    var scale = sum(rv.slice(0, cut)) / cut;
    if (!(scale > 0)) return null;
    var s = rv.map(function (v) { return v / scale; });
    var xs = [], ys = [], t;
    for (t = MONTH - 1; t < cut - 1; t++) { xs.push(features(s, t)); ys.push(s[t + 1]); }
    var A = [], B = [];
    for (var a = 0; a < 4; a++) {
      A.push([]);
      for (var b = 0; b < 4; b++) A[a].push(sum(xs.map(function (x) { return x[a] * x[b]; })));
      B.push(sum(xs.map(function (x, k) { return x[a] * ys[k]; })));
    }
    var coef = solve(A, B);
    if (coef === null) return null;
    var predicted = [], actual = [], naive = [];
    for (t = cut - 1; t < rv.length - 1; t++) {
      var f = features(s, t), v = 0;
      for (var c = 0; c < 4; c++) v += coef[c] * f[c];
      predicted.push(Math.max(0, v) * scale); actual.push(rv[t + 1]); naive.push(rv[t]);
    }
    var har = errors(predicted, actual), base = errors(naive, actual);
    return { coeficientes: { c: coef[0] * scale, b_d: coef[1], b_w: coef[2], b_m: coef[3] }, predicho: predicted, real: actual,
      har: har, ingenuo: base, le_gana_al_ingenuo: har.rmse < base.rmse };
  }

  // ---------- calc/garch.py ----------
  function garchVariances(returns, meanVar, alpha, beta) {
    var omega = meanVar * (1 - alpha - beta), h = meanVar, out = [];
    for (var i = 0; i < returns.length; i++) { h = omega + alpha * returns[i] * returns[i] + beta * h; out.push(h); }
    return out;
  }
  function fitGarch(train) {
    var meanVar = sum(train.map(function (r) { return r * r; })) / train.length;
    if (!(meanVar > 0)) return null;
    var best = null, bestScore = -Infinity;
    for (var i = 1; i <= 30; i++) for (var j = 50; j <= 99; j++) {
      var alpha = i / 100, beta = j / 100;
      if (alpha + beta >= 0.999) continue;
      var h = [meanVar].concat(garchVariances(train.slice(0, -1), meanVar, alpha, beta));
      var score = 0;
      for (var k = 0; k < train.length; k++) score += Math.log(h[k]) + train[k] * train[k] / h[k];
      if (-score > bestScore) { best = [alpha, beta]; bestScore = -score; }
    }
    return [best[0], best[1], meanVar];
  }
  function compareWithHar(rv, returns, trainFraction) {
    trainFraction = trainFraction === undefined ? 0.7 : trainFraction;
    if (!Array.isArray(rv) || !Array.isArray(returns) || rv.length !== returns.length || rv.length < MIN_DAYS || rv.length > MAX_DAYS) return null;
    for (var i = 0; i < returns.length; i++) if (!isNum(returns[i]) || Math.abs(returns[i]) >= 1) return null;
    var base = evaluateHar(rv, trainFraction);
    if (base === null) return null;
    var cut = Math.floor(rv.length * trainFraction);
    var fitted = fitGarch(returns.slice(0, cut));
    if (fitted === null) return null;
    var variances = garchVariances(returns, fitted[2], fitted[0], fitted[1]);
    var scale = (sum(rv.slice(0, cut)) / cut) / fitted[2];
    var predicted = [];
    for (var t = cut - 1; t < rv.length - 1; t++) predicted.push(variances[t] * scale);
    var garch = errors(predicted, base.real);
    var best = "har", low = base.har.rmse;
    if (garch.rmse < low) { best = "garch"; low = garch.rmse; }
    if (base.ingenuo.rmse < low) best = "ingenuo";
    base.garch = garch; base.alpha = fitted[0]; base.beta = fitted[1]; base.mejor = best;
    return base;
  }

  // ---------- calc/bonds.py ----------
  function evaluateBond(price, face, couponRate, years, freq) {
    freq = freq === undefined ? 2 : freq;
    if (![price, face, couponRate, years].every(isNum)) return null;
    if (!(price > 0 && price <= 1e9 && face > 0 && face <= 1e9 && couponRate >= 0 && couponRate <= 1 &&
      years > 0 && years <= 100 && [1, 2, 4, 12].indexOf(freq) >= 0)) return null;
    var periods = years * freq, n = Math.round(periods);
    if (Math.abs(periods - n) > 1e-9 || n < 1) return null;
    var flows = [];
    for (var i = 0; i < n; i++) flows.push(face * couponRate / freq);
    flows[n - 1] += face;
    function priceAt(rate) { return sum(flows.map(function (f, k) { return f / Math.pow(1 + rate, k + 1); })); }
    var low = -0.5, high = 1;
    if (!(priceAt(high) <= price && price <= priceAt(low))) return null;
    for (var it = 0; it < 100; it++) {
      var mid = (low + high) / 2;
      if (priceAt(mid) > price) low = mid; else high = mid;
    }
    var r = (low + high) / 2;
    var macaulay = sum(flows.map(function (f, k) { return (k + 1) * f / Math.pow(1 + r, k + 1); })) / priceAt(r) / freq;
    var modified = macaulay / (1 + r);
    return { ytm: r * freq, macaulay: macaulay, modificada: modified, cambio_si_tasa_sube_1: -modified * 0.01 };
  }
  var BOND_RE = /^\d{1,9}(\.\d{1,6})?$/;
  // Texto de la página (cupón en %). Devuelve {ok, bond} o {ok:false, error}.
  function analyzeBond(price, face, coupon, years, freq) {
    var labels = ["Precio", "Valor nominal", "Cupón anual", "Años"];
    var raw = [price, face, coupon, years].map(function (v) { return String(v === undefined || v === null ? "" : v).trim(); });
    for (var i = 0; i < raw.length; i++) if (!BOND_RE.test(raw[i])) return { ok: false, error: labels[i] + ": escribe un número positivo (usa punto para decimales)." };
    var bond = evaluateBond(Number(raw[0]), Number(raw[1]), Number(raw[2]) / 100, Number(raw[3]), Number(freq));
    if (bond === null) return { ok: false, error: "No verificado: revisa que el precio y el nominal sean mayores que 0, el cupón esté entre 0 y 100 %, y los años cuadren con los pagos (máximo 100)." };
    return { ok: true, bond: bond };
  }

  // ---------- calc/copula.py ----------
  function lgamma(x) {
    if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
    var g = 7, c = [1 - 1.9007e-13, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
      -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    x -= 1;
    var a = c[0], t = x + g + 0.5;
    for (var i = 1; i < g + 2; i++) a += c[i] / (x + i);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
  }
  function betacf(a, b, x) {
    var tiny = 1e-300, c = 1, d = 1 - (a + b) * x / (a + 1);
    d = 1 / (Math.abs(d) > tiny ? d : tiny);
    var h = d;
    for (var m = 1; m < 200; m++) {
      var nums = [m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m)), -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1))];
      for (var k = 0; k < 2; k++) {
        var num = nums[k];
        d = 1 + num * d;
        d = 1 / (Math.abs(d) > tiny ? d : tiny);
        c = 1 + num / c;
        c = Math.abs(c) > tiny ? c : tiny;
        h *= d * c;
      }
      if (Math.abs(d * c - 1) < 1e-12) break;
    }
    return h;
  }
  function betainc(a, b, x) {
    if (x <= 0 || x >= 1) return x <= 0 ? 0 : 1;
    var front = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    if (x < (a + 1) / (a + b + 2)) return front * betacf(a, b, x) / a;
    return 1 - front * betacf(b, a, 1 - x) / b;
  }
  function tCdf(t, nu) {
    var tail = 0.5 * betainc(nu / 2, 0.5, nu / (nu + t * t));
    return t < 0 ? tail : 1 - tail;
  }
  function tPpf(p, nu) {
    var lo = -1, hi = 1;
    while (tCdf(lo, nu) > p) lo *= 2;
    while (tCdf(hi, nu) < p) hi *= 2;
    for (var i = 0; i < 60; i++) {
      var mid = (lo + hi) / 2;
      if (tCdf(mid, nu) < p) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }
  // Inversa de la normal estándar: algoritmo AS241 (Wichura), el mismo que usa Python.
  function normInv(p) {
    var q = p - 0.5, r, val;
    function poly(c, x) { var s = 0; for (var i = c.length - 1; i >= 0; i--) s = s * x + c[i]; return s; }
    if (Math.abs(q) <= 0.425) {
      r = 0.180625 - q * q;
      return q * poly([3.3871328727963666080, 133.14166789178437745, 1971.5909503065514427, 13731.693765509461125,
        45921.953931549871457, 67265.770927008700853, 33430.575583588128105, 2509.0809287301226727], r) /
        poly([1, 42.313330701600911252, 687.18700749205790830, 5394.1960214247511077, 21213.794301586595867,
          39307.895800092710610, 28729.085735721942674, 5226.4952788528545610], r);
    }
    r = q < 0 ? p : 1 - p;
    r = Math.sqrt(-Math.log(r));
    if (r <= 5) {
      r -= 1.6;
      val = poly([1.42343711074968357734, 4.63033784615654529590, 5.76949722146069140550, 3.64784832476320460504,
        1.27045825245236838258, 0.241780725177450611770, 0.0227238449892691845833, 0.000774545014278341407640], r) /
        poly([1, 2.05319162663775882187, 1.67638483018380384940, 0.689767334985100004550, 0.148103976427480074590,
          0.0151986665636164571966, 0.000547593808499534494600, 1.05075007164441684324e-9], r);
    } else {
      r -= 5;
      val = poly([6.65790464350110377720, 5.46378491116411436990, 1.78482653991729133580, 0.296560571828504891230,
        0.0265321895265761230930, 0.00124266094738807843860, 0.0000271155556874348757815, 2.01033439929228813265e-7], r) /
        poly([1, 0.599832206555887937690, 0.136929880922735805310, 0.0148753612908506148525,
          0.000786869131145613259100, 0.0000184631831751005468180, 1.42151175831644588870e-7, 2.04426310338993978564e-15], r);
    }
    return q < 0 ? -val : val;
  }
  function pseudoObservations(values) {
    var idx = values.map(function (_v, i) { return i; });
    idx.sort(function (a, b) { return values[a] - values[b] || a - b; });
    var ranks = new Array(values.length).fill(0), i = 0;
    while (i < idx.length) {
      var j = i;
      while (j + 1 < idx.length && values[idx[j + 1]] === values[idx[i]]) j++;
      for (var k = i; k <= j; k++) ranks[idx[k]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    return ranks.map(function (r) { return r / (values.length + 1); });
  }
  function kendallTau(x, y) {
    var score = 0;
    for (var i = 0; i < x.length; i++) for (var j = i + 1; j < x.length; j++) {
      var prod = (x[i] - x[j]) * (y[i] - y[j]);
      score += (prod > 0 ? 1 : 0) - (prod < 0 ? 1 : 0);
    }
    return score / (x.length * (x.length - 1) / 2);
  }
  function loglikGaussian(u, v, rho) {
    var total = 0;
    for (var i = 0; i < u.length; i++) {
      var a = normInv(u[i]), b = normInv(v[i]);
      total += -0.5 * Math.log(1 - rho * rho) - (rho * rho * (a * a + b * b) - 2 * rho * a * b) / (2 * (1 - rho * rho));
    }
    return total;
  }
  function loglikT(u, v, rho, nu, ppf) {
    var cst = lgamma((nu + 2) / 2) + lgamma(nu / 2) - 2 * lgamma((nu + 1) / 2);
    var total = 0;
    for (var i = 0; i < u.length; i++) {
      var a = ppf(u[i], nu), b = ppf(v[i], nu);
      var quad = (a * a - 2 * rho * a * b + b * b) / (nu * (1 - rho * rho));
      total += cst - 0.5 * Math.log(1 - rho * rho) - (nu + 2) / 2 * Math.log1p(quad) +
        (nu + 1) / 2 * (Math.log1p(a * a / nu) + Math.log1p(b * b / nu));
    }
    return total;
  }
  function lambdaLowerT(rho, nu) { return 2 * tCdf(-Math.sqrt((nu + 1) * (1 - rho) / (1 + rho)), nu + 1); }
  function tailDependence(x, y, q, cache) {
    q = q === undefined ? 0.05 : q;
    var n = x.length;
    if (n !== y.length || n < MIN_OBS || n > MAX_OBS || !(q >= 0.01 && q <= 0.25)) return null;
    for (var i = 0; i < n; i++) if (!isNum(x[i]) || !isNum(y[i])) return null;
    if (new Set(x).size < 10 || new Set(y).size < 10) return null;
    var u = pseudoObservations(x), v = pseudoObservations(y);
    var rho = Math.max(-0.99, Math.min(0.99, Math.sin(Math.PI / 2 * kendallTau(x, y))));
    // Mismo valor que tPpf, pero cada (p, nu) se calcula una sola vez (los rangos se repiten entre x e y).
    cache = cache || new Map();
    function ppf(p, nu) {
      var key = nu + ":" + p, hit = cache.get(key);
      if (hit === undefined) { hit = tPpf(p, nu); cache.set(key, hit); }
      return hit;
    }
    var fits = {}, nu = NU_GRID[0];
    NU_GRID.forEach(function (g) { fits[g] = loglikT(u, v, rho, g, ppf); if (fits[g] > fits[nu]) nu = g; });
    var gauss = loglikGaussian(u, v, rho);
    var bad = 0, together = 0;
    for (var k = 0; k < n; k++) if (u[k] <= q) { bad++; if (v[k] <= q) together++; }
    return { rho: rho, nu: nu, lambda_l_t: lambdaLowerT(rho, nu), lambda_l_gauss: 0, mejor: fits[nu] > gauss ? "t" : "gaussiana",
      caen_juntos: bad ? together / bad : null, dias_malos: bad };
  }

  var ALERT_LAMBDA = 0.25; // umbral elegido para este proyecto; no es una norma
  function diversificationAlert(rets, threshold) {
    threshold = threshold === undefined ? ALERT_LAMBDA : threshold;
    var names = Object.keys(rets), cache = new Map(), pairs = [];
    if (names.length < 2) return null;
    for (var i = 0; i < names.length; i++) for (var j = i + 1; j < names.length; j++) {
      var d = rets[names[i]] && rets[names[j]] ? tailDependence(rets[names[i]], rets[names[j]], 0.05, cache) : null;
      if (d === null) return null;
      // Avisa si lo dice el modelo (lambda_L) o lo que pasó en los datos (caen_juntos).
      var modelo = d.lambda_l_t >= threshold, datos = d.caen_juntos !== null && d.caen_juntos >= threshold;
      var motivo = modelo && datos ? "modelo y datos" : modelo ? "modelo" : datos ? "datos" : null;
      pairs.push({ a: names[i], b: names[j], lambda_l_t: d.lambda_l_t, caen_juntos: d.caen_juntos, dias_malos: d.dias_malos,
        alerta: modelo || datos, motivo: motivo });
    }
    return { umbral: threshold, pares: pairs, alerta: pairs.some(function (p) { return p.alerta; }) };
  }

  // ---------- entradas de la página ----------
  var NAME_RE = /^[A-Za-z0-9_.-]{1,12}$/, PRICE_RE = /^\d{1,9}(\.\d{1,8})?$/;
  function toNumbers(raw) {
    var parts = raw.split(/[\s,;]+/).filter(function (s) { return s !== ""; });
    var out = [];
    for (var i = 0; i < parts.length; i++) { if (!PRICE_RE.test(parts[i]) || Number(parts[i]) <= 0) return null; out.push(Number(parts[i])); }
    return out;
  }
  // "NOMBRE: 100 101.5 ..." una línea por activo. Devuelve {ok, series} o {ok:false, error}.
  function parseSeries(text) {
    var s = String(text === undefined || text === null ? "" : text);
    if (s.length > MAX_TEXT) return { ok: false, error: "Texto demasiado largo (máximo " + MAX_TEXT + " caracteres)." };
    var lines = s.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(function (l) { return l !== ""; });
    if (!lines.length) return { ok: false, error: "Falta pegar al menos una serie." };
    if (lines.length > UI_MAX_ASSETS) return { ok: false, error: "Máximo " + UI_MAX_ASSETS + " series." };
    var series = {};
    for (var i = 0; i < lines.length; i++) {
      var cut = lines[i].indexOf(":");
      if (cut < 1) return { ok: false, error: "Línea " + (i + 1) + ": usa el formato NOMBRE: 100 101 102 ..." };
      var name = lines[i].slice(0, cut).trim();
      if (!NAME_RE.test(name)) return { ok: false, error: "Línea " + (i + 1) + ": nombre no válido (letras, números, . _ -, hasta 12)." };
      if (Object.prototype.hasOwnProperty.call(series, name)) return { ok: false, error: "Nombre repetido: " + name + "." };
      var nums = toNumbers(lines[i].slice(cut + 1));
      if (nums === null) return { ok: false, error: "Línea " + (i + 1) + ": solo números positivos separados por espacio o coma." };
      if (nums.length <= MIN_RETURNS) return { ok: false, error: "Línea " + (i + 1) + ": hacen falta más de " + MIN_RETURNS + " precios." };
      if (nums.length > UI_MAX_POINTS) return { ok: false, error: "Línea " + (i + 1) + ": máximo " + UI_MAX_POINTS + " precios." };
      series[name] = nums;
    }
    return { ok: true, series: series };
  }
  function parseRate(raw) {
    var s = String(raw === undefined || raw === null ? "" : raw).trim();
    if (s === "") return { ok: true, value: 0 };
    if (!/^\d{1,2}(\.\d{1,4})?$/.test(s) || Number(s) > 50) return { ok: false, error: "Tasa libre de riesgo: número entre 0 y 50 (en %)." };
    return { ok: true, value: Number(s) / 100 };
  }
  function parseBand(text) {
    var s = String(text === undefined || text === null ? "" : text).trim();
    if (s === "") return { ok: true, empty: true };
    if (s.length > MAX_TEXT) return { ok: false, error: "Texto demasiado largo." };
    var lines = s.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(function (l) { return l !== ""; });
    if (lines.length !== 2) return { ok: false, error: "Máximos y mínimos: escribe dos líneas, MAX: ... y MIN: ..." };
    var got = {};
    for (var i = 0; i < 2; i++) {
      var m = /^(MAX|MIN)\s*:(.*)$/i.exec(lines[i]);
      if (!m) return { ok: false, error: "Máximos y mínimos: cada línea empieza con MAX: o MIN:" };
      var nums = toNumbers(m[2]);
      if (nums === null || nums.length > UI_MAX_POINTS) return { ok: false, error: "Máximos y mínimos: solo números positivos (hasta " + UI_MAX_POINTS + ")." };
      got[m[1].toUpperCase()] = nums;
    }
    if (!got.MAX || !got.MIN) return { ok: false, error: "Falta MAX: o MIN:" };
    return { ok: true, empty: false, highs: got.MAX, lows: got.MIN };
  }

  // ---------- serie de ejemplo (inventada, repetible) ----------
  function mulberry32(a) {
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function exampleData() {
    var rnd = mulberry32(2026);
    function gauss() { return Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd()); }
    var n = 400, common = [], k;
    for (k = 0; k < n; k++) common.push(gauss() * 0.008);
    var spec = [["EJ_A", 0.006, 0.8, 0.0004], ["EJ_B", 0.012, 1.0, 0.0002], ["EJ_C", 0.009, 0.5, 0.0003]];
    var series = {}, closeA = null;
    spec.forEach(function (sp) {
      var p = [100];
      for (var t = 0; t < n; t++) p.push(Math.round(p[p.length - 1] * (1 + sp[3] + sp[2] * common[t] + gauss() * sp[1]) * 1e4) / 1e4);
      series[sp[0]] = p;
      if (closeA === null) closeA = p;
    });
    var highs = [], lows = [];
    closeA.forEach(function (c) {
      highs.push(Math.round(c * (1 + Math.abs(gauss()) * 0.006 + 0.001) * 1e4) / 1e4);
      lows.push(Math.round(c * (1 - Math.abs(gauss()) * 0.006 - 0.001) * 1e4) / 1e4);
    });
    return { series: series, highs: highs, lows: lows };
  }
  function exampleText() {
    var d = exampleData();
    return {
      series: Object.keys(d.series).map(function (k) { return k + ": " + d.series[k].join(" "); }).join("\n"),
      band: "MAX: " + d.highs.join(" ") + "\nMIN: " + d.lows.join(" ")
    };
  }

  // ---------- análisis completo (lo que muestra la página) ----------
  function analyze(seriesText, bandText, rateText) {
    var ps = parseSeries(seriesText);
    if (!ps.ok) return ps;
    var rate = parseRate(rateText);
    if (!rate.ok) return rate;
    var band = parseBand(bandText);
    if (!band.ok) return band;
    var names = Object.keys(ps.series);
    var out = { ok: true, assets: [], portfolio: null, har: null, copula: null, alert: null, cluster: null, scatter: null, notes: [] };
    var base = simpleReturns(ps.series[names[0]]);
    out.betaBase = names[0];
    names.forEach(function (n) {
      var r = simpleReturns(ps.series[n]);
      var vc = r ? varCvar(r) : null;
      out.assets.push({ name: n, points: ps.series[n].length,
        sharpe: r ? sharpe(r, rate.value) : null, sortino: r ? sortino(r, rate.value) : null, max_drawdown: maxDrawdown(ps.series[n]),
        volatilidad: r ? volatility(r) : null, "var": vc ? vc["var"] : null, cvar: vc ? vc.cvar : null,
        beta: r && base && names.length > 1 ? beta(r, base) : null, retornos: r ? r.length : 0 });
    });
    if (names.length >= 2) {
      out.portfolio = compare(ps.series, 120, 21, rate.value);
      var a = simpleReturns(ps.series[names[0]]), b = simpleReturns(ps.series[names[1]]);
      out.copula = a && b ? tailDependence(a, b) : null;
      out.copulaPair = [names[0], names[1]];
      if (out.copula) out.scatter = { u: pseudoObservations(a), v: pseudoObservations(b) };
      var all = {};
      names.forEach(function (n) { all[n] = simpleReturns(ps.series[n]); });
      var sameLength = names.every(function (n) { return ps.series[n].length === ps.series[names[0]].length; });
      out.alert = sameLength ? diversificationAlert(all) : null;
      out.alertScatter = !out.alert ? [] : out.alert.pares.filter(function (p) {
        return p.alerta && !(p.a === names[0] && p.b === names[1]);
      }).slice(0, 3).map(function (p) {
        return { par: [p.a, p.b], u: pseudoObservations(all[p.a]), v: pseudoObservations(all[p.b]) };
      });
      if (sameLength && names.every(function (n) { return all[n] !== null; })) {
        var cov = covariance(names.map(function (n) { return all[n]; }));
        if (cov.every(function (row, i) { return row[i] >= 1e-12; })) {
          var corr = correlation(cov), tree = clusterTree(corr);
          out.cluster = { nombres: names, corr: corr, orden: tree.orden, uniones: tree.uniones };
        }
      }
    }
    var rv = null;
    if (!band.empty) { rv = parkinson(band.highs, band.lows); out.harSource = "Máximos y mínimos (Parkinson)"; }
    else {
      var r0 = simpleReturns(ps.series[names[0]]);
      if (r0) { rv = r0.map(function (x) { return x * x; }); out.harSource = "Aproximación con retorno² del cierre de " + names[0] + " (no es Parkinson)"; }
    }
    // GARCH necesita el retorno del mismo día que cada volatilidad.
    var closes = simpleReturns(ps.series[names[0]]), aligned = null;
    if (rv && closes) {
      if (band.empty) aligned = rv;
      else if (rv.length === closes.length + 1) aligned = rv.slice(1);
    }
    out.har = aligned ? compareWithHar(aligned, closes) : null;
    if (!out.har) out.har = rv ? evaluateHar(rv) : null;
    return out;
  }

  return { NV: NV, simpleReturns: simpleReturns, sharpe: sharpe, sortino: sortino, maxDrawdown: maxDrawdown,
    covariance: covariance, hrpWeights: hrpWeights, minVarianceWeights: minVarianceWeights, equalWeights: equalWeights, compare: compare,
    volatility: volatility, varCvar: varCvar, beta: beta, clusterTree: clusterTree, correlation: correlation, parkinson: parkinson, evaluateHar: evaluateHar, fitGarch: fitGarch, compareWithHar: compareWithHar,
    evaluateBond: evaluateBond, analyzeBond: analyzeBond, diversificationAlert: diversificationAlert, tCdf: tCdf, tPpf: tPpf, tailDependence: tailDependence,
    parseSeries: parseSeries, parseBand: parseBand, parseRate: parseRate, exampleData: exampleData, exampleText: exampleText, analyze: analyze };
})();
if (typeof module !== "undefined") module.exports = QR;

// --- Reglas por tipo de activo (QE). Copia de calc/evaluate.py. Sin DOM, sin red, sin almacenamiento.
var QE = (function () {
  "use strict";
  var R = typeof QR !== "undefined" ? QR : require("./risk.js");
  var PASA = "PASA", NO_PASA = "NO PASA", NV = "NO VERIFICADO", INFO = "INFORMATIVO";
  var RATINGS = ["AAA", "AA+", "AA", "AA-", "A+", "A", "A-", "BBB+", "BBB", "BBB-",
    "BB+", "BB", "BB-", "B+", "B", "B-", "CCC+", "CCC", "CCC-", "CC", "C", "D"];
  var GRADE = RATINGS.slice(0, RATINGS.indexOf("BBB-") + 1);

  function num(d, k) { var v = d[k]; return typeof v === "number" && isFinite(v) ? v : null; }
  function row(id, value, passes) { return { id: id, value: value, state: passes === null ? NV : passes ? PASA : NO_PASA }; }
  function info(id, value) { return { id: id, value: value, state: value === null ? NV : INFO }; }
  function ratio(a, b, scale) { return a === null || b === null || b <= 0 ? null : a / b * (scale || 1); }
  function atMost(id, value, limit) { return row(id, value, value === null || limit === null ? null : value <= limit); }
  function atLeast(id, value, limit) { return row(id, value, value === null ? null : value >= limit); }
  function positive(v) { return v !== null && v >= 0 ? v : null; }
  function percent(v) { return v !== null && v >= 0 && v <= 100 ? v : null; }

  function stock(d) {
    var price = num(d, "price"), eps = num(d, "eps"), fwd = num(d, "eps_forward");
    var revenue = num(d, "revenue"), prior = num(d, "revenue_prior");
    var debt = num(d, "debt"), ebitda = num(d, "ebitda"), income = num(d, "net_income");
    var ocf = num(d, "ocf"), capex = num(d, "capex");
    if (price !== null && price <= 0) price = null;
    var growth = ratio(revenue, prior, 100);
    if (growth !== null) growth -= 100;
    var implied = eps === null || fwd === null || eps <= 0 || fwd <= 0 ? null : (fwd / eps - 1) * 100;
    var leverage = debt !== null && ebitda !== null && ebitda <= 0 ? row("deuda_ebitda", null, false) : atMost("deuda_ebitda", ratio(debt, ebitda), 3);
    var fcf = ocf === null || capex === null ? null : ocf - Math.abs(capex);
    return [
      atMost("pe_trailing", ratio(price, eps), num(d, "pe_median")),
      info("pe_forward", ratio(price, fwd)),
      row("crecimiento_implicito", implied, implied === null || growth === null ? null : implied - growth <= 20),
      leverage,
      atLeast("roe", ratio(income, num(d, "equity"), 100), 10),
      atLeast("margen", ratio(income, revenue, 100), 10),
      row("flujo_libre", fcf, fcf === null ? null : fcf > 0),
      row("crecimiento_ingresos", growth, growth === null ? null : growth > 0)
    ];
  }
  function etf(d) {
    return [
      atMost("costo_anual", percent(num(d, "expense_ratio")), 0.5),
      atMost("concentracion", percent(num(d, "top10")), 50),
      atLeast("liquidez_etf", positive(num(d, "daily_volume")), 1000000)
    ];
  }
  function bond(d) {
    var rating = String(d.rating || "").trim().toUpperCase();
    var horizon = num(d, "horizon"), reference = num(d, "reference_yield");
    var args = ["price", "face", "coupon", "years"].map(function (k) { return num(d, k); });
    var result = null;
    if (args.every(function (a) { return a !== null; }))
      result = R.evaluateBond(args[0], args[1], args[2] / 100, args[3], Math.trunc(num(d, "freq") || 2));
    var ytm = result === null ? null : result.ytm * 100;
    return [
      row("calidad", null, RATINGS.indexOf(rating) < 0 ? null : GRADE.indexOf(rating) >= 0),
      info("rendimiento", ytm),
      info("diferencial_referencia", ytm === null || reference === null ? null : ytm - reference),
      atMost("riesgo_tasa", result === null ? null : result.modificada, horizon !== null && horizon > 0 ? horizon : null)
    ];
  }
  function series(d) {
    var prices = d.prices || [], returns = R.simpleReturns(prices);
    if (returns === null) return [null, null];
    var vol = R.volatility(returns), drop = R.maxDrawdown(prices);
    return [vol === null ? null : vol * 100, drop === null ? null : drop * 100];
  }
  function crypto(d) {
    var s = series(d), position = num(d, "position");
    var share = position === null || position < 0 ? null : ratio(position, num(d, "daily_volume"), 100);
    return [atMost("volatilidad_cripto", s[0], 80), atMost("caida_cripto", s[1], 50), atMost("liquidez_cripto", share, 1)];
  }
  function currency(d) {
    var s = series(d), a = num(d, "rate_a"), b = num(d, "rate_b");
    return [info("diferencial_tasas", a === null || b === null ? null : a - b), atMost("volatilidad_divisa", s[0], 15), info("caida_divisa", s[1])];
  }
  function insurance(d) {
    var premium = num(d, "premium"), read = d.exclusions_read, mixed = d.has_investment;
    function yesNo(v) { return v === "si" || v === "no"; }
    return [
      info("costo_cobertura", premium === null || premium < 0 ? null : ratio(premium, num(d, "coverage"), 100)),
      atMost("deducible", positive(num(d, "deductible")), num(d, "emergency_fund")),
      row("exclusiones", null, yesNo(read) ? read === "si" : null),
      row("proteccion_separada", null, yesNo(mixed) ? mixed === "no" : null)
    ];
  }
  var KINDS = { accion: stock, etf: etf, bono: bond, cripto: crypto, divisa: currency, seguro: insurance };
  function evaluate(kind, data) { return Object.prototype.hasOwnProperty.call(KINDS, kind) ? KINDS[kind](data) : null; }

  // ---------- texto escrito por la persona ----------
  var NUMBER_RE = /^-?\d{1,15}(\.\d{1,6})?$/;
  // fields: [[clave, tipo]] con tipo "n" (número), "s" (lista de precios) o "t" (opción).
  function parse(fields, raw) {
    var data = {};
    for (var i = 0; i < fields.length; i++) {
      var key = fields[i][0], type = fields[i][1];
      var text = String(raw[key] === undefined || raw[key] === null ? "" : raw[key]).trim();
      if (text === "") continue;
      if (type === "n") {
        if (!NUMBER_RE.test(text)) return { ok: false, field: key, error: "solo números, con punto decimal y sin comas" };
        data[key] = Number(text);
      } else if (type === "s") {
        var parsed = R.parseSeries("A: " + text);
        if (!parsed.ok) return { ok: false, field: key, error: "pega más de 30 precios positivos separados por espacio" };
        data[key] = parsed.series.A;
      } else data[key] = text.slice(0, 12);
    }
    return { ok: true, data: data };
  }
  return { evaluate: evaluate, parse: parse, RATINGS: RATINGS, PASA: PASA, NO_PASA: NO_PASA, NV: NV, INFO: INFO };
})();
if (typeof module !== "undefined") module.exports = QE;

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
  var SVG = "http://www.w3.org/2000/svg", INK = "#0f172a", SOFT = "#64748b", BLUE = "#1d4ed8", ORANGE = "#c2410c";
  function sv(tag, attrs, text) {
    var n = document.createElementNS(SVG, tag);
    Object.keys(attrs).forEach(function (k) { n.setAttribute(k, String(attrs[k])); });
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function label(x, y, text, anchor, color, size) {
    return sv("text", { x: x, y: y, "text-anchor": anchor || "start", fill: color || INK, "font-size": size || 11 }, text);
  }
  function figure(title, w, h, description, note) {
    var f = el("figure", "grafica"), s = sv("svg", { viewBox: "0 0 " + w + " " + h, role: "img", "aria-label": title + ". " + description });
    add(f, el("figcaption", "", title), s, el("small", "", note));
    return { box: f, svg: s };
  }
  // Azul = se mueven juntos, naranja = en sentido contrario, blanco = sin relación.
  function heat(v) {
    var end = v >= 0 ? [29, 78, 216] : [194, 65, 12], t = Math.min(1, Math.abs(v));
    return "rgb(" + end.map(function (c) { return Math.round(255 + (c - 255) * t); }).join(",") + ")";
  }
  function heatmap(c, order, title, note) {
    var n = order.length, left = 80, size = (340 - left) / n;
    var f = figure(title, 340, left + size * n, "Correlación entre cada par; los valores están dentro de cada cuadro.", note);
    order.forEach(function (i, row) {
      add(f.svg, label(left - 4, left + size * (row + 0.5) + 4, c.nombres[i], "end"));
      var top = label(0, 0, c.nombres[i]);
      top.setAttribute("transform", "translate(" + (left + size * (row + 0.5) + 4) + "," + (left - 4) + ") rotate(-90)");
      add(f.svg, top);
      order.forEach(function (j, col) {
        var v = c.corr[i][j];
        add(f.svg, sv("rect", { x: left + size * col, y: left + size * row, width: size, height: size, fill: heat(v), stroke: "#cbd5e1" }),
          label(left + size * (col + 0.5), left + size * (row + 0.5) + 4, v.toFixed(2), "middle", Math.abs(v) > 0.55 ? "#ffffff" : INK));
      });
    });
    return f.box;
  }
  function dendrogram(c) {
    var n = c.orden.length, left = 90, width = 230, gap = 26, h = n * gap + 24;
    var top = Math.max(c.uniones[c.uniones.length - 1].distancia, 0.01);
    var f = figure("Árbol de grupos (dendrograma)", 340, h, "Muestra qué activos se unen primero.",
      "Cuanto más a la izquierda se unen dos ramas, más parecidos se mueven.");
    var nodes = {};
    c.orden.forEach(function (i, row) {
      nodes[String(i)] = { x: left, y: gap * (row + 0.5) };
      add(f.svg, label(left - 6, gap * (row + 0.5) + 4, c.nombres[i], "end"));
    });
    c.uniones.forEach(function (u) {
      var a = nodes[u.a.join(",")], b = nodes[u.b.join(",")], x = left + width * u.distancia / top;
      add(f.svg, sv("path", { d: "M" + a.x + " " + a.y + "H" + x + "V" + b.y + "H" + b.x, fill: "none", stroke: BLUE, "stroke-width": 2 }));
      nodes[u.a.concat(u.b).join(",")] = { x: x, y: (a.y + b.y) / 2 };
    });
    add(f.svg, label(left, h - 6, "distancia 0", "start", SOFT, 10), label(left + width, h - 6, top.toFixed(2), "end", SOFT, 10));
    return f.box;
  }
  // RMSE castiga más los errores grandes y MAE mide el error típico: si no coinciden, se dice.
  function harVerdict(h) {
    var rmse = h.le_gana_al_ingenuo, mae = h.har.mae < h.ingenuo.mae;
    if (rmse === mae) return "HAR " + (rmse ? "le ganó" : "NO le ganó") + " a «mañana = hoy» en este periodo de prueba (RMSE y MAE coinciden).";
    return "Resultado mixto: HAR " + (rmse ? "le ganó" : "NO le ganó") + " a «mañana = hoy» en RMSE (errores grandes), pero " +
      (mae ? "le ganó" : "NO le ganó") + " en MAE (error típico).";
  }
  function harChart(har) {
    var real = har.real.map(function (v) { return Math.sqrt(v) * 100; }), pred = har.predicho.map(function (v) { return Math.sqrt(v) * 100; });
    var max = Math.max.apply(null, real.concat(pred)) || 1, n = real.length;
    var f = figure("Pronóstico HAR contra lo que pasó", 340, 180, "Volatilidad diaria en el periodo de prueba, " + n + " días.",
      "Gris: lo que pasó. Naranja: pronóstico HAR. Solo días de prueba.");
    function line(values, color, width) {
      return sv("polyline", { fill: "none", stroke: color, "stroke-width": width, points: values.map(function (v, i) {
        return (36 + 298 * (n > 1 ? i / (n - 1) : 0)).toFixed(1) + "," + (150 - 135 * v / max).toFixed(1);
      }).join(" ") });
    }
    add(f.svg, sv("path", { d: "M36 15V150H334", fill: "none", stroke: "#cbd5e1" }), line(real, "#94a3b8", 1), line(pred, ORANGE, 2),
      label(32, 19, max.toFixed(1) + "%", "end", SOFT, 10), label(32, 153, "0%", "end", SOFT, 10),
      label(36, 168, "inicio de la prueba", "start", SOFT, 10), label(334, 168, "último día", "end", SOFT, 10));
    return f.box;
  }
  function scatter(points, pair) {
    var f = figure("Cómo se ordenan juntos " + pair[0] + " y " + pair[1], 340, 340,
      "Cada punto es un día. La esquina inferior izquierda marcada son los peores días de ambos.",
      "Cada punto es un día (0 = su peor día, 1 = el mejor). Cuadro rojo: el 5% peor de los dos a la vez.");
    var x0 = 30, y0 = 310, side = 300;
    add(f.svg, sv("rect", { x: x0, y: y0 - side, width: side, height: side, fill: "none", stroke: "#cbd5e1" }),
      sv("rect", { x: x0, y: y0 - side * 0.05, width: side * 0.05, height: side * 0.05, fill: "#fee2e2", stroke: "#b91c1c" }));
    points.u.forEach(function (u, i) {
      var v = points.v[i], both = u <= 0.05 && v <= 0.05;
      add(f.svg, sv("circle", { cx: (x0 + side * u).toFixed(1), cy: (y0 - side * v).toFixed(1), r: both ? 3 : 1.8, fill: both ? "#b91c1c" : BLUE }));
    });
    add(f.svg, label(x0 + side / 2, 332, pair[0] + " →", "middle", SOFT));
    var up = label(0, 0, pair[1] + " →", "middle", SOFT);
    up.setAttribute("transform", "translate(18," + (y0 - side / 2) + ") rotate(-90)");
    add(f.svg, up);
    return f.box;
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
    var mb = block("ESTIMACIÓN", "Volatilidad, VaR, CVaR y Beta",
      "Volatilidad: cuánto se mueve en un año. VaR 95%: en 95 de cada 100 días la pérdida no pasó de esta cifra. CVaR: cuánto se perdió en promedio en el 5% de días peores. Beta: cuánto se mueve por cada 1% de " + res.betaBase + " (la primera serie que pegaste).",
      "salen de la ventana que pegaste, con datos diarios; no son un límite a lo que puedes perder. La Beta cambia si eliges otra referencia.");
    add(mb, table(["Activo", "Ventana", "Volatilidad anual", "VaR 1 día", "CVaR 1 día", "Beta"], res.assets.map(function (a) {
      return [a.name, a.retornos + " retornos diarios", pct(a.volatilidad, 1), pct(a["var"], 2), pct(a.cvar, 2), num(a.beta, 2)];
    })));
    add(out, mb);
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
    if (res.cluster) {
      var c = res.cluster;
      add(pb, el("p", "", "Mapa de correlación: 1.00 = se mueven igual, 0 = sin relación, negativo = al revés. HRP primero reordena los activos para juntar los parecidos."),
        heatmap(c, c.nombres.map(function (_n, i) { return i; }), "Antes de ordenar", "En el orden en que los pegaste."),
        heatmap(c, c.orden, "Después de ordenar", "Los parecidos quedan juntos."), dendrogram(c));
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
        el("p", "", harVerdict(res.har)),
        el("p", res.har.garch ? "" : "nv", res.har.garch ? "Menor error en este periodo: " + winners[res.har.mejor] + " (α = " + num(res.har.alpha, 2) + ", β = " + num(res.har.beta, 2) + ")."
          : "GARCH no verificado: los máximos y mínimos deben tener el mismo número de días que los precios."));
    }
    if (res.har) add(hb, harChart(res.har));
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
    if (res.copula && res.copula.caen_juntos !== null) add(cb, el("p", "", "En simple: en los peores días de " + res.copulaPair[0] + ", " + res.copulaPair[1] + " también estuvo en sus peores " + pct(res.copula.caen_juntos, 0) + " de las veces."));
    if (res.scatter) add(cb, scatter(res.scatter, res.copulaPair));
    (res.alertScatter || []).forEach(function (s) { add(cb, scatter(s, s.par)); });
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

// --- Interfaz de "Evaluar por tipo de activo". Solo createElement/textContent. Sin red ni almacenamiento.
(function () {
  "use strict";
  if (typeof QE === "undefined") return;
  var kindSelect = document.getElementById("kind-select");
  if (!kindSelect) return;
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }

  var YESNO = [["", "No sé"], ["si", "Sí"], ["no", "No"]];
  var RATING_OPTIONS = [["", "No sé"]].concat(QE.RATINGS.map(function (r) { return [r, r]; }));
  var FREQ = [["2", "2"], ["1", "1"], ["4", "4"], ["12", "12"]];
  // [clave, tipo, etiqueta, opciones]
  var FORMS = {
    accion: { note: "Usa las mismas unidades en todas las cifras (por ejemplo, millones).", fields: [
      ["price", "n", "Precio por acción"], ["eps", "n", "EPS últimos 12 meses"], ["eps_forward", "n", "EPS estimado próximos 12 meses (ESTIMACIÓN)"],
      ["pe_median", "n", "P/E mediano histórico o del sector"], ["revenue", "n", "Ingresos del último año"], ["revenue_prior", "n", "Ingresos del año anterior"],
      ["net_income", "n", "Utilidad neta"], ["equity", "n", "Patrimonio"], ["debt", "n", "Deuda total"], ["ebitda", "n", "EBITDA"],
      ["ocf", "n", "Flujo de caja operativo"], ["capex", "n", "Inversión en capital (capex)"]] },
    etf: { note: "Los datos salen de la ficha del fondo.", fields: [
      ["expense_ratio", "n", "Costo anual del fondo (%)"], ["top10", "n", "Peso de las 10 mayores posiciones (%)"], ["daily_volume", "n", "Volumen diario negociado (US$)"]] },
    bono: { note: "", fields: [
      ["rating", "t", "Calificación de crédito", RATING_OPTIONS], ["price", "n", "Precio"], ["face", "n", "Valor nominal"], ["coupon", "n", "Cupón anual (%)"],
      ["years", "n", "Años al vencimiento"], ["freq", "n", "Pagos por año", FREQ], ["horizon", "n", "En cuántos años necesitas el dinero"],
      ["reference_yield", "n", "Rendimiento de un bono del gobierno al mismo plazo (%)"]] },
    cripto: { note: "Activo ESPECULATIVO: no tiene ganancias, así que no se usa P/E.", fields: [
      ["prices", "s", "Precios diarios de cierre (más de 30)"], ["daily_volume", "n", "Volumen diario negociado (US$)"], ["position", "n", "Cuánto pondrías (US$)"]] },
    divisa: { note: "Una divisa no se valúa como una empresa.", fields: [
      ["prices", "s", "Tipo de cambio diario (más de 30)"], ["rate_a", "n", "Tasa de interés de la moneda que compras (%)"], ["rate_b", "n", "Tasa de interés de la moneda que vendes (%)"]] },
    seguro: { note: "Un seguro es protección. No se juzga como inversión.", fields: [
      ["premium", "n", "Costo anual (prima)"], ["coverage", "n", "Cobertura máxima"], ["deductible", "n", "Deducible"],
      ["emergency_fund", "n", "Dinero que tienes para imprevistos"], ["exclusions_read", "t", "¿Leíste las exclusiones?", YESNO],
      ["has_investment", "t", "¿Mezcla ahorro o inversión con el seguro?", YESNO]] }
  };
  // id: [nombre, unidad, umbral, explicación]
  var META = {
    pe_trailing: ["P/E trailing", "", "no mayor que la mediana que escribiste", "Cuántos años de ganancia actual pagas."],
    pe_forward: ["P/E forward (ESTIMACIÓN)", "", "sin umbral", "Depende de una predicción de ganancias."],
    crecimiento_implicito: ["Crecimiento implícito", "%", "hasta 20 puntos sobre el crecimiento de ingresos", "Cuánto crecimiento de ganancias espera la estimación."],
    deuda_ebitda: ["Deuda / EBITDA", "", "3 o menos", "Años de ganancia operativa para pagar la deuda. EBITDA en cero o negativo no pasa."],
    roe: ["ROE", "%", "10% o más", "Ganancia por cada dólar de los dueños."],
    margen: ["Margen neto", "%", "10% o más", "Cuánto queda de cada dólar vendido."],
    flujo_libre: ["Flujo de caja libre", "", "mayor que 0", "Efectivo que sobra después de invertir."],
    crecimiento_ingresos: ["Crecimiento de ingresos", "%", "mayor que 0%", "Si vende más que el año anterior."],
    costo_anual: ["Costo anual", "%", "0.5% o menos", "Lo que el fondo cobra cada año."],
    concentracion: ["Concentración", "%", "10 mayores: 50% o menos", "Cuánto depende de pocas empresas."],
    liquidez_etf: ["Liquidez", "US$", "1 000 000 o más al día", "Facilidad para vender."],
    calidad: ["Calidad crediticia", "", "BBB- o mejor", "Qué tan probable es que el emisor pague, según la agencia."],
    rendimiento: ["Rendimiento al vencimiento", "%", "sin umbral", "Lo que ganarías al año si el emisor paga todo."],
    diferencial_referencia: ["Extra sobre el bono del gobierno", "%", "sin umbral", "Lo que te pagan por asumir más riesgo."],
    riesgo_tasa: ["Riesgo de tasa (duración modificada)", "años", "no mayor que tu plazo", "Cuánto cae el precio si suben las tasas."],
    volatilidad_cripto: ["Volatilidad anual", "%", "80% o menos", "Cuánto se mueve en un año."],
    caida_cripto: ["Caída máxima", "%", "50% o menos", "La peor bajada en tus datos."],
    liquidez_cripto: ["Tu monto sobre el volumen diario", "%", "1% o menos", "Si podrías salir sin mover el precio."],
    diferencial_tasas: ["Diferencial de tasas", "puntos", "sin umbral", "Interés que ganas o pagas por tener esa moneda."],
    volatilidad_divisa: ["Volatilidad anual", "%", "15% o menos", "Cuánto se mueve el tipo de cambio en un año."],
    caida_divisa: ["Caída máxima", "%", "sin umbral", "La peor bajada en tus datos."],
    costo_cobertura: ["Costo frente a cobertura", "%", "sin umbral", "Cuánto pagas al año por cada 100 de cobertura."],
    deducible: ["Deducible", "", "no mayor que tu dinero para imprevistos", "Lo que pagas de tu bolsillo antes de que pague el seguro."],
    exclusiones: ["Exclusiones", "", "las leíste", "Lo que el seguro no cubre."],
    proteccion_separada: ["Protección separada", "", "sin mezclar ahorro", "Si mezcla ahorro, pide cuánto cuesta cada parte."]
  };

  function build() {
    var form = FORMS[kindSelect.value], box = $("kind-fields");
    clear(box); clear($("kind-result")); $("kind-error").hidden = true;
    $("kind-note").textContent = form.note;
    form.fields.forEach(function (f) {
      var wrap = el("div"), label = el("label", "try-it-label", f[2]), input;
      label.setAttribute("for", "kind-" + f[0]);
      if (f[3]) {
        input = el("select");
        f[3].forEach(function (o) { var opt = el("option", "", o[1]); opt.value = o[0]; input.appendChild(opt); });
        input.value = f[3][0][0];
      } else if (f[1] === "s") { input = el("textarea", "corta"); input.setAttribute("maxlength", "60000"); }
      else { input = el("input"); input.setAttribute("type", "text"); input.setAttribute("inputmode", "decimal"); input.setAttribute("maxlength", "24"); input.setAttribute("autocomplete", "off"); }
      input.id = "kind-" + f[0];
      wrap.appendChild(label); wrap.appendChild(input); box.appendChild(wrap);
    });
  }
  function shown(v, unit) {
    if (v === null) return "—";
    var t = Math.abs(v) >= 100000 ? String(Math.round(v)) : v.toFixed(2);
    return unit === "%" ? t + "%" : unit ? t + " " + unit : t;
  }
  function run() {
    var kind = kindSelect.value, form = FORMS[kind], raw = {}, err = $("kind-error"), out = $("kind-result");
    clear(out);
    form.fields.forEach(function (f) { raw[f[0]] = $("kind-" + f[0]).value; });
    var parsed = QE.parse(form.fields, raw);
    if (!parsed.ok) {
      var label = form.fields.filter(function (f) { return f[0] === parsed.field; })[0][2];
      err.textContent = label + ": " + parsed.error + "."; err.hidden = false; return;
    }
    err.hidden = true;
    var rows = QE.evaluate(kind, parsed.data), source = String($("kind-source").value || "").trim().slice(0, 200);
    var origin = source ? "Declarada por ti, no verificada: " + source : "NO VERIFICADO (no escribiste la fuente)";
    var headers = ["Regla", "Valor", "Umbral", "Resultado", "Qué significa"];
    var table = el("table", "tabla stack"), head = el("thead"), hr = el("tr"), body = el("tbody");
    headers.forEach(function (h) { hr.appendChild(el("th", "", h)); });
    head.appendChild(hr); table.appendChild(head);
    var count = {};
    rows.forEach(function (r) {
      var m = META[r.id], tr = el("tr");
      count[r.state] = (count[r.state] || 0) + 1;
      [m[0] + " — " + r.state, shown(r.value, m[1]), m[2], r.state, m[3]].forEach(function (c, i) {
        var td = el("td", "", c); td.setAttribute("data-label", headers[i]); tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    table.appendChild(body);
    out.appendChild(el("p", "", (count[QE.PASA] || 0) + " pasan, " + (count[QE.NO_PASA] || 0) + " no pasan, " + (count[QE.NV] || 0) + " sin verificar, " + (count[QE.INFO] || 0) + " informativos."));
    out.appendChild(el("span", "origen origen-est", "ESTIMACIÓN"));
    out.appendChild(el("p", "", "Fuente: " + origin + "."));
    out.appendChild(table);
    out.appendChild(el("p", "disclaimer-mini", "Umbrales elegidos para este proyecto, no son normas. Cuentas sobre datos que tú escribiste. No es consejo de compra o venta."));
  }
  kindSelect.addEventListener("change", build);
  $("kind-run").addEventListener("click", run);
  build();
})();

/* Cabecera, menú, enlaces entre páginas y animación del asistente. No calcula nada. */
(function () {
  "use strict";
  var doc = document, body = doc.body, page = body.getAttribute("data-page");
  var PAGE_OF = { buscar: "index", prueba: "evaluar", tipos: "tipos", reporte: "monitor", simulacion: "monte-carlo",
    modulos: "cartera", cartera: "cartera", riesgo: "riesgo", bonos: "bonos", diario: "diario", aprender: "aprender",
    "como-funciona": "aprender" };
  function $(id) { return doc.getElementById(id); }
  function all(s) { return Array.prototype.slice.call(doc.querySelectorAll(s)); }

  // enlaces internos que ahora viven en otra página
  all('a[href^="#"]').forEach(function (a) {
    var id = a.getAttribute("href").slice(1), to = PAGE_OF[id];
    if (to && to !== page) a.setAttribute("href", to + ".html#" + id);
  });

  var burger = $("q-burger");
  if (burger) burger.addEventListener("click", function () {
    var open = body.classList.toggle("q-menu");
    burger.setAttribute("aria-expanded", open ? "true" : "false");
  });

  // La empresa elegida y los controles de Monte Carlo se recuerdan solo en esta pestaña.
  function keep(k, v) { try { window.sessionStorage.setItem(k, v); } catch (e) { /* sin guardado */ } }
  function read(k) { try { return window.sessionStorage.getItem(k); } catch (e) { return null; } }
  var replaying = false;
  var ticker = read("qlb-ticker");
  if (ticker) {
    var chip = all("[data-ticker]").filter(function (b) { return b.getAttribute("data-ticker") === ticker; })[0];
    if (chip) {
      var real = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function () {};
      replaying = true; chip.click(); replaying = false;
      Element.prototype.scrollIntoView = real;
    }
  }
  doc.addEventListener("company-chosen", function (e) { if (!replaying && e.detail) keep("qlb-ticker", e.detail.ticker); });
  var mc = all("#simulacion input[id], #simulacion select[id]");
  var saved = {};
  try { saved = JSON.parse(read("qlb-mc") || "{}") || {}; } catch (e) { saved = {}; }
  mc.forEach(function (el) {
    if (Object.prototype.hasOwnProperty.call(saved, el.id) && el.type !== "file") {
      if (el.type === "checkbox" || el.type === "radio") el.checked = saved[el.id] === true;
      else el.value = saved[el.id];
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    el.addEventListener("change", function () {
      saved[el.id] = (el.type === "checkbox" || el.type === "radio") ? el.checked : el.value;
      keep("qlb-mc", JSON.stringify(saved));
    });
  });
  if (location.hash && $(location.hash.slice(1))) setTimeout(function () { $(location.hash.slice(1)).scrollIntoView(); }, 60);

  // Inicio: las sugerencias, el aviso y el resultado aparecen al usar el buscador.
  var finder = doc.querySelector(".q-hero-copy #buscar");
  if (finder) {
    ["focusin", "click"].forEach(function (ev) {
      finder.addEventListener(ev, function () { finder.classList.add("q-open"); });
    });
    var box = doc.getElementById("search-input");
    if (box) box.setAttribute("placeholder", "Escribe una empresa: SPGI, AAPL…");
    var go = doc.getElementById("search-btn");
    if (go) go.textContent = "Analizar →";
  }

  // Que se note cada pulsación, aunque el resultado salga igual que antes.
  doc.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("main button, .q-hero button");
    var sec = b && b.closest("section");
    if (!sec) return;
    sec.classList.remove("q-flash"); void sec.offsetWidth; sec.classList.add("q-flash");
  });

  // ---------- asistente: mismo logo, solo cambia la animación ----------
  function mascot(cls) {
    var m = doc.createElement("span"); m.className = "q-mascot " + cls; m.setAttribute("aria-hidden", "true");
    var img = doc.createElement("img"); img.src = "logo.png"; img.alt = ""; m.appendChild(img);
    ["q-eye q-eye-l", "q-eye q-eye-r", "q-dot", "q-orbit", "q-typing", "q-badge"].forEach(function (c) {
      var s = doc.createElement("span"); s.className = c; m.appendChild(s);
    });
    var t = m.querySelector(".q-typing");
    for (var i = 0; i < 3; i++) t.appendChild(doc.createElement("i"));
    return m;
  }
  var btn = $("bot-open"), avatar = doc.querySelector(".bot-avatar"), greet = doc.querySelector(".bot-greet"), log = $("bot-log");
  if (!btn) return;
  var fab = mascot("q-fab"), head = mascot("q-head");
  btn.textContent = ""; btn.appendChild(fab);
  function deco(tag, cls, text) { var e = doc.createElement(tag); e.className = cls; e.setAttribute("aria-hidden", "true"); if (text) e.textContent = text; return e; }
  var ring = deco("span", "q-ring");
  for (var k = 0; k < 3; k++) ring.appendChild(doc.createElement("i"));
  btn.insertBefore(ring, fab);
  btn.parentNode.appendChild(deco("span", "q-label", "Asistente"));
  if (avatar) { avatar.textContent = ""; avatar.appendChild(head); }
  if (greet) { greet.textContent = "¿Te ayudo?"; body.classList.add("q-hello"); // en pantallas angostas la burbuja se oculta sola para no tapar contenido
    if (window.matchMedia("(max-width: 700px)").matches) setTimeout(function () { body.classList.remove("q-hello"); }, 5000); }
  var timers = [];
  function state(name, ms) {
    [fab, head].forEach(function (m) { if (name) m.setAttribute("data-state", name); else m.removeAttribute("data-state"); });
    if (ms) timers.push(setTimeout(function () { state(""); }, ms));
  }
  btn.addEventListener("pointerdown", function () { fab.classList.remove("q-jelly"); void fab.offsetWidth; fab.classList.add("q-jelly"); });
  if (log && "MutationObserver" in window) new MutationObserver(function (list) {
    list.forEach(function (m) {
      Array.prototype.forEach.call(m.addedNodes, function (n) {
        if (!n.classList) return;
        if (n.classList.contains("chat-bubble-user")) { timers.forEach(clearTimeout); timers = []; state("pensando"); timers.push(setTimeout(function () { state("escribiendo"); }, 350)); }
        else if (n.classList.contains("chat-bubble-bot")) {
          timers.push(setTimeout(function () {
            var text = n.textContent;
            if (/no verificad|no tengo|no lo sé/i.test(text)) state("duda", 4000);
            else if (/verificad|10-K|CIK\d/i.test(text)) state("ok", 4000);  // solo con cita
            else state("");
          }, 900));
        }
      });
    });
  }).observe(log, { childList: true, subtree: true });
})();
