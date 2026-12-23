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
