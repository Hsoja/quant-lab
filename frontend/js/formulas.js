// Módulo 1: las 9 fórmulas. Misma lógica que backend-python/models (linear, logistic, knn, pca)
// y que tests/test_formula_examples.py. Todo es ejemplo ilustrativo, sin datos reales.
"use strict";

const MAX_STEPS = 50; // tope de iteraciones del descenso de gradiente

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

function requireNumbers(values, name) {
  if (!Array.isArray(values) || values.length === 0 || !values.every(isNum)) {
    throw new Error(`${name}: se esperan números finitos (sin NaN ni infinito)`);
  }
}

// Texto de error si v no es un número finito dentro de [min, max]; "" si está bien.
function validateRange(v, min, max, name) {
  if (!isNum(v)) return `${name}: valor inválido (NaN o infinito).`;
  if (v < min || v > max) return `${name}: debe estar entre ${min} y ${max}.`;
  return "";
}

const sign = (v) => (v >= 0 ? 1 : -1); // sign(0) = +1 (convención documentada)

function sigmoid(z) {
  return 1 / (1 + Math.exp(-Math.max(-500, Math.min(500, z))));
}

function logistic(z) {
  if (!isNum(z)) throw new Error("z debe ser finito");
  return sigmoid(z);
}

// --- Linear Regression: mínimos cuadrados ---
function fitLine(xs, ys) {
  requireNumbers(xs, "x");
  requireNumbers(ys, "y");
  if (xs.length !== ys.length || xs.length < 2) throw new Error("x e y deben tener el mismo largo (mínimo 2)");
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let sxx = 0;
  let sxy = 0;
  xs.forEach((x, i) => {
    sxx += (x - mx) * (x - mx);
    sxy += (x - mx) * (ys[i] - my);
  });
  if (sxx === 0) throw new Error("x no puede ser constante");
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx };
}

function lineMse(xs, ys, slope, intercept) {
  return xs.reduce((s, x, i) => s + (slope * x + intercept - ys[i]) ** 2, 0) / xs.length;
}

// --- Gradient Descent: θ(t+1) = θ(t) - η ∇L(θ(t)) con L(θ) = θ² ---
function gradientDescent(grad, theta0, lr, steps) {
  if (!isNum(lr) || lr <= 0) throw new Error("η debe ser finito y mayor que 0");
  if (!Number.isInteger(steps) || steps < 0 || steps > MAX_STEPS) throw new Error(`pasos entre 0 y ${MAX_STEPS}`);
  if (!isNum(theta0)) throw new Error("θ inicial debe ser finito");
  const path = [theta0];
  let theta = theta0;
  for (let i = 0; i < steps; i++) {
    theta -= lr * grad(theta);
    if (!isNum(theta)) return { path, diverged: true };
    path.push(theta);
  }
  const loss = path.map((t) => t * t);
  // "no baja" = el error final no es menor que el inicial (η demasiado grande)
  return { path, diverged: steps > 0 && loss[0] > 0 && loss[loss.length - 1] >= loss[0] };
}

const quadraticGradient = (t) => 2 * t;

// --- KNN: distancia euclidiana y voto; empate → gana la etiqueta del vecino más cercano ---
function knnPredict(points, labels, query, k) {
  if (!Array.isArray(points) || points.length === 0) throw new Error("puntos vacíos");
  if (labels.length !== points.length) throw new Error("etiquetas y puntos deben tener el mismo largo");
  points.forEach((p) => requireNumbers(p, "punto"));
  requireNumbers(query, "consulta");
  if (!Number.isInteger(k) || k < 1 || k > points.length) throw new Error("k fuera de rango");
  const distances = points.map((p) => Math.sqrt(p.reduce((s, v, i) => s + (v - query[i]) ** 2, 0)));
  const order = distances.map((d, i) => i).sort((a, b) => distances[a] - distances[b]);
  const indices = order.slice(0, k);
  const votes = {};
  indices.forEach((i) => { votes[labels[i]] = (votes[labels[i]] || 0) + 1; });
  const best = Math.max(...Object.values(votes));
  const label = labels[indices.find((i) => votes[labels[i]] === best)];
  return { label, indices, distances };
}

// --- Naive Bayes: P(C|x) ∝ P(C) ∏ P(xi|C) ---
function naiveBayes(priors, likelihoods) {
  const raw = {};
  for (const c of Object.keys(priors)) {
    const probs = [priors[c], ...likelihoods[c]];
    requireNumbers(probs, "probabilidades");
    if (probs.some((q) => q < 0 || q > 1)) throw new Error("las probabilidades van entre 0 y 1");
    raw[c] = probs.reduce((a, b) => a * b, 1);
  }
  const total = Object.values(raw).reduce((a, b) => a + b, 0);
  if (total === 0) throw new Error("todas las clases tienen probabilidad 0");
  const post = {};
  for (const c of Object.keys(raw)) post[c] = raw[c] / total;
  return post;
}

// --- Perceptron: f(x) = sign(sum wi xi + w0) ---
function perceptron(x, w, w0) {
  requireNumbers(x, "x");
  requireNumbers(w, "w");
  if (!isNum(w0) || x.length !== w.length) throw new Error("x y w deben tener el mismo largo");
  return sign(x.reduce((s, v, i) => s + v * w[i], w0));
}

// --- Neural Network: f(x) = sigma(sum wi xi + b) por capa ---
function layer(x, weights, biases) {
  requireNumbers(x, "x");
  requireNumbers(biases, "sesgos");
  return weights.map((row, j) => {
    requireNumbers(row, "pesos");
    if (row.length !== x.length) throw new Error("pesos y entradas deben tener el mismo largo");
    return sigmoid(row.reduce((s, w, i) => s + w * x[i], biases[j]));
  });
}

// --- PCA (matriz simétrica 2x2): A v = λ v, f(x) = v^T (x - x̄) ---
function pcaTop(cov) {
  if (!Array.isArray(cov) || cov.length !== 2 || cov.some((r) => !Array.isArray(r) || r.length !== 2)) {
    throw new Error("la covarianza debe ser 2x2");
  }
  requireNumbers([...cov[0], ...cov[1]], "covarianza");
  const [[a, b], [c, d]] = cov;
  if (Math.abs(b - c) > 1e-9) throw new Error("la covarianza debe ser simétrica");
  const lambda = (a + d) / 2 + Math.sqrt(((a - d) / 2) ** 2 + b * b);
  let v = b !== 0 ? [lambda - d, b] : a >= d ? [1, 0] : [0, 1];
  const norm = Math.hypot(v[0], v[1]);
  v = v.map((t) => t / norm);
  const first = Math.abs(v[0]) > 1e-12 ? v[0] : v[1];
  if (first < 0) v = v.map((t) => -t);
  return { lambda, v };
}

function pcaProject(x, mean, v) {
  requireNumbers(x, "x");
  requireNumbers(mean, "media");
  requireNumbers(v, "v");
  if (x.length !== mean.length || x.length !== v.length) throw new Error("x, media y v deben tener el mismo largo");
  return v.reduce((s, t, i) => s + t * (x[i] - mean[i]), 0);
}

// --- SVM con kernel RBF: f(x) = sign(sum αi yi K(xi,x) + b) (α dados, no entrenados) ---
function rbf(a, b, sigma) {
  return Math.exp(-a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0) / (2 * sigma * sigma));
}

function svmScore(vectors, alphas, ys, x, sigma, b = 0) {
  if (!isNum(sigma) || sigma <= 0 || !isNum(b)) throw new Error("σ debe ser finito y mayor que 0");
  requireNumbers(x, "x");
  requireNumbers(alphas, "α");
  requireNumbers(ys, "y");
  if (!Array.isArray(vectors) || vectors.length !== alphas.length || alphas.length !== ys.length) {
    throw new Error("vectores, α e y deben tener el mismo largo");
  }
  vectors.forEach((v) => requireNumbers(v, "vector"));
  return vectors.reduce((s, v, i) => s + alphas[i] * ys[i] * rbf(v, x, sigma), b);
}

// Datos de los ejemplos (🧪 ilustrativos). Los mismos valores están en los tests de Python.
const KNN_POINTS = [[1, 0], [0, 2], [3, 0], [0, -4], [-5, 0]];
const KNN_LABELS = ["A", "A", "B", "B", "B"];
const LINE_X = [0, 1, 2];

if (typeof module !== "undefined") {
  module.exports = {
    MAX_STEPS, validateRange, sign, sigmoid, logistic, fitLine, lineMse, gradientDescent, quadraticGradient,
    knnPredict, naiveBayes, perceptron, layer, pcaTop, pcaProject, rbf, svmScore, KNN_POINTS, KNN_LABELS,
  };
}

// ---------------------------------------------------------------------------------------------
// Interfaz (solo en el navegador). Texto siempre con textContent; SVG con createElementNS.
// ---------------------------------------------------------------------------------------------
if (typeof document !== "undefined") {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const $ = (id) => document.getElementById(id);
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fmt = (v, d = 2) => (isNum(v) ? v.toFixed(d) : "—"); // nunca muestra NaN ni infinito
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function svgEl(name, attrs) {
    const el = document.createElementNS(SVG_NS, name);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function axes(svg, x1, y1, x2, y2) {
    svg.append(svgEl("line", { x1, y1: y2, x2, y2, class: "axis" }), svgEl("line", { x1, y1, x2: x1, y2, class: "axis" }));
  }

  // Lee un slider; si es inválido muestra el error y devuelve null.
  function readSlider(id, min, max, name, errorId) {
    const v = Number($(id).value);
    const err = validateRange(v, min, max, name);
    $(errorId).textContent = err;
    return err ? null : v;
  }

  // ---- Tarjetas estáticas: se calculan con las mismas funciones que prueban los tests ----
  function showStaticExamples() {
    const nb = naiveBayes({ spam: 0.4, ham: 0.6 }, { spam: [0.5, 0.1], ham: [0.05, 0.4] });
    $("ex-nb").textContent = `P(spam)=0.4, P(ham)=0.6, palabras «gratis» y «reunión» → P(spam|x) = ${fmt(nb.spam * 100, 1)} %, P(ham|x) = ${fmt(nb.ham * 100, 1)} %.`;
    const p1 = perceptron([1, 1], [1, 1], -1.5);
    const p2 = perceptron([1, 0], [1, 1], -1.5);
    $("ex-perceptron").textContent = `Compuerta AND con w=(1, 1), w0=-1.5: (1,1) → ${p1 > 0 ? "+1" : "-1"}, (1,0) → ${p2 > 0 ? "+1" : "-1"}. Convención: sign(0) = +1.`;
    const hidden = layer([1, 1], [[1, 1], [1, -2]], [-1, 0]);
    const out = layer(hidden, [[3, 1]], [-1])[0];
    $("ex-nn").textContent = `x=(1,1) → capa 1: ${fmt(hidden[0], 4)} y ${fmt(hidden[1], 4)} → salida ${fmt(out, 4)} (${fmt(out * 100, 1)} %).`;
    const { lambda, v } = pcaTop([[2, 1], [1, 2]]);
    $("ex-pca").textContent = `A=[[2,1],[1,2]] → λ=${fmt(lambda, 0)}, v=(${fmt(v[0], 4)}, ${fmt(v[1], 4)}). Punto (3,2) con media (1,1) → proyección ${fmt(pcaProject([3, 2], [1, 1], v), 4)}.`;
    const f = svmScore([[0, 0], [2, 0]], [1, 1], [1, -1], [0.5, 0], 1);
    $("ex-svm").textContent = `Vectores (0,0) con y=+1 y (2,0) con y=-1, α=1 dados (no entrenados), σ=1. Punto (0.5, 0): f = ${fmt(f, 4)} → ${sign(f) > 0 ? "+1" : "-1"}.`;
  }

  // ---- Linear Regression ----
  const linX = (x) => 30 + ((x + 0.5) / 3) * 250;
  const linY = (y) => 170 - (clamp(y, -1, 9) / 9) * 150;

  function updateLinear() {
    const ys = [0, 1, 2].map((i) => readSlider("ly" + i, 0, 8, `y del punto ${i + 1}`, "linear-error"));
    if (ys.some((y) => y === null)) return;
    ys.forEach((y, i) => { $("lyo" + i).textContent = fmt(y, 1); });
    const { slope, intercept } = fitLine(LINE_X, ys);
    const error = lineMse(LINE_X, ys, slope, intercept);
    const svg = $("linear-svg");
    clear(svg);
    axes(svg, 30, 10, 280, 170);
    svg.append(svgEl("line", { x1: linX(-0.5), y1: linY(intercept - 0.5 * slope), x2: linX(2.5), y2: linY(intercept + 2.5 * slope), class: "curve" }));
    LINE_X.forEach((x, i) => svg.append(svgEl("circle", { cx: linX(x), cy: linY(ys[i]), r: 6, class: "dot" })));
    $("linear-out").textContent = `f(x) = ${fmt(slope)}·x + ${fmt(intercept)} · error cuadrático medio = ${fmt(error)}`;
  }

  // ---- Logistic Regression ----
  const logX = (z) => 10 + ((z + 6) / 12) * 280;
  const logY = (p) => 150 - p * 140;

  function updateLogistic() {
    const z = readSlider("lz", -6, 6, "z", "logistic-error");
    if (z === null) return;
    const p = logistic(z);
    $("lzo").textContent = fmt(z, 1);
    const svg = $("logistic-svg");
    clear(svg);
    axes(svg, 10, 10, 290, 150);
    let d = "";
    for (let t = -6; t <= 6.01; t += 0.25) d += (d ? "L" : "M") + logX(t).toFixed(1) + " " + logY(sigmoid(t)).toFixed(1);
    svg.append(svgEl("path", { d, class: "curve" }), svgEl("circle", { cx: logX(z), cy: logY(p), r: 7, class: "dot" }));
    $("logistic-out").textContent = `z = ${fmt(z, 1)} → P(y=1|x) = ${fmt(p * 100, 1)} %`;
  }

  // ---- KNN ----
  const knnX = (x) => 150 + (x / 6) * 135;
  const knnY = (y) => 150 - (y / 6) * 135;

  function updateKnn() {
    const qx = readSlider("kx", -6, 6, "x de la consulta", "knn-error");
    const qy = readSlider("ky", -6, 6, "y de la consulta", "knn-error");
    const k = Number(document.querySelector('input[name="k"]:checked').value);
    if (qx === null || qy === null) return;
    $("kxo").textContent = fmt(qx, 1);
    $("kyo").textContent = fmt(qy, 1);
    const res = knnPredict(KNN_POINTS, KNN_LABELS, [qx, qy], k);
    const svg = $("knn-svg");
    clear(svg);
    axes(svg, 15, 15, 285, 285);
    res.indices.forEach((i) => svg.append(svgEl("line", { x1: knnX(qx), y1: knnY(qy), x2: knnX(KNN_POINTS[i][0]), y2: knnY(KNN_POINTS[i][1]), class: "link" })));
    KNN_POINTS.forEach((p, i) => {
      const group = svgEl("g", {});
      group.append(svgEl("circle", { cx: knnX(p[0]), cy: knnY(p[1]), r: 8, class: KNN_LABELS[i] === "A" ? "ptA" : "ptB" }));
      const text = svgEl("text", { x: knnX(p[0]), y: knnY(p[1]) + 4, "text-anchor": "middle", class: "ptlabel" });
      text.textContent = KNN_LABELS[i];
      group.append(text);
      svg.append(group);
    });
    svg.append(svgEl("circle", { cx: knnX(qx), cy: knnY(qy), r: 7, class: "dot" }));
    const votes = res.indices.map((i) => KNN_LABELS[i]);
    $("knn-out").textContent = `k=${k}: vecinos ${votes.join(", ")} → etiqueta ${res.label}`;
  }

  // ---- Gradient Descent ----
  const gdX = (t) => 10 + ((clamp(t, -3, 3) + 3) / 6) * 280;
  const gdY = (l) => 170 - (clamp(l, 0, 9) / 9) * 160;
  let gdTimer = null;

  function drawGradient(path, shown) {
    const svg = $("gd-svg");
    clear(svg);
    axes(svg, 10, 10, 290, 170);
    let d = "";
    for (let t = -3; t <= 3.01; t += 0.2) d += (d ? "L" : "M") + gdX(t).toFixed(1) + " " + gdY(t * t).toFixed(1);
    svg.append(svgEl("path", { d, class: "curve" }));
    path.slice(0, shown).forEach((t, i) => {
      svg.append(svgEl("circle", { cx: gdX(t), cy: gdY(t * t), r: i === shown - 1 ? 7 : 4, class: i === shown - 1 ? "dot" : "step" }));
    });
  }

  function updateGradient(animate) {
    if (gdTimer !== null) { window.clearTimeout(gdTimer); gdTimer = null; }
    const theta0 = readSlider("gt", -3, 3, "θ inicial", "gd-error");
    const lr = readSlider("gl", 0.01, 1.2, "η", "gd-error");
    const steps = readSlider("gs", 1, MAX_STEPS, "pasos", "gd-error");
    if (theta0 === null || lr === null || steps === null) return;
    $("gto").textContent = fmt(theta0, 1);
    $("glo").textContent = fmt(lr, 2);
    $("gso").textContent = String(steps);
    const { path, diverged } = gradientDescent(quadraticGradient, theta0, lr, steps);
    const list = $("gd-steps");
    clear(list);
    path.slice(0, 6).forEach((t, i) => {
      const li = document.createElement("li");
      li.textContent = `paso ${i}: θ = ${fmt(t, 4)} · error = ${fmt(t * t, 4)}`;
      list.append(li);
    });
    if (path.length > 6) {
      const li = document.createElement("li");
      li.textContent = `… paso ${path.length - 1}: θ = ${fmt(path[path.length - 1], 4)} · error = ${fmt(path[path.length - 1] ** 2, 4)}`;
      list.append(li);
    }
    $("gd-warn").textContent = diverged ? "Aviso: el error no baja. η es demasiado grande y el descenso diverge; prueba un valor menor." : "";
    if (!animate || reduceMotion) { drawGradient(path, path.length); return; }
    let shown = 1;
    const tick = () => {
      drawGradient(path, shown);
      if (shown < path.length) { shown += 1; gdTimer = window.setTimeout(tick, 350); } else { gdTimer = null; }
    };
    tick();
  }

  // ---- Botones "Probar" (teclado y ratón; aria-expanded) ----
  document.querySelectorAll("button.try").forEach((btn) => {
    btn.addEventListener("click", () => {
      const panel = $(btn.getAttribute("aria-controls"));
      const open = panel.hidden;
      panel.hidden = !open;
      btn.setAttribute("aria-expanded", String(open));
      btn.textContent = open ? "Cerrar" : "Probar";
    });
  });

  showStaticExamples();
  ["ly0", "ly1", "ly2"].forEach((id) => $(id).addEventListener("input", updateLinear));
  $("lz").addEventListener("input", updateLogistic);
  ["kx", "ky"].forEach((id) => $(id).addEventListener("input", updateKnn));
  document.querySelectorAll('input[name="k"]').forEach((r) => r.addEventListener("change", updateKnn));
  ["gt", "gl", "gs"].forEach((id) => $(id).addEventListener("input", () => updateGradient(false)));
  $("gd-play").addEventListener("click", () => updateGradient(true));
  updateLinear();
  updateLogistic();
  updateKnn();
  updateGradient(false);
}
