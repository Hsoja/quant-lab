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
