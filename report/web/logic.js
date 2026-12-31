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
