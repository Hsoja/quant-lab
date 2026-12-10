// Módulo 2: árboles. Mismas reglas que backend-python/models/{rng,tree,forest,boosting}.py.
const FEATURES = ["sueño", "cansancio"];
const RANGES = [[0, 12], [0, 10]];
const MAX_ROWS = 200;
const MAX_DEPTH = 4;
const MAX_TREES = 25;
const MAX_ROUNDS = 50;
const MAX_ABS = 1e6;
const TOLERANCE = 1e-12;
const SEED = 42;

// Todos los datos son inventados para aprender (docs/temario.md, Módulo 2).
const ROWS = [[8, 2], [7, 3], [8, 8], [4, 2], [6, 4], [7, 9]];
const LABELS = [1, 1, 0, 0, 1, 0];
const BOOST_X = [1, 2, 3, 4];
const BOOST_Y = [2, 4, 8, 10];
// Sobreajuste: la regla es "va si cansancio <= 5"; la fila [7, 3] está mal etiquetada a propósito.
const OVER_TRAIN_ROWS = [[8, 1], [7, 2], [6, 3], [5, 4], [8, 4], [7, 3], [8, 6], [7, 7], [6, 8], [5, 9], [6, 6], [9, 8]];
const OVER_TRAIN_LABELS = [1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
// Puntos de prueba: cuadrícula fija, etiquetada con la regla.
const OVER_TEST_ROWS = [[5.5, 2], [5.5, 3.5], [5.5, 6.5], [5.5, 8], [6.5, 2], [6.5, 3.5], [6.5, 6.5], [6.5, 8],
  [7.5, 2], [7.5, 3.5], [7.5, 6.5], [7.5, 8]];
const OVER_TEST_LABELS = [1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0];

function fail(message) {
  throw new Error(message);
}

function isNumber(v) {
  return typeof v === "number" && Number.isFinite(v);
}

function isInteger(v, low, high) {
  return Number.isInteger(v) && v >= low && v <= high;
}

function mulberry32(seed) {
  if (!isInteger(seed, 0, 4294967295)) fail("La semilla debe ser un entero entre 0 y 4294967295.");
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function checkLabels(labels) {
  if (!Array.isArray(labels) || labels.length < 1 || labels.length > MAX_ROWS) fail("Se necesitan entre 1 y " + MAX_ROWS + " filas.");
  if (labels.some((v) => v !== 0 && v !== 1)) fail("Cada etiqueta debe ser 0 o 1.");
}

function checkPoint(point) {
  if (!Array.isArray(point) || point.length !== FEATURES.length) fail("Se necesitan dos valores: sueño y cansancio.");
  point.forEach((value, i) => {
    if (!isNumber(value)) fail("Valor inválido en " + FEATURES[i] + " (NaN, infinito o no numérico).");
    if (value < RANGES[i][0] || value > RANGES[i][1]) fail(FEATURES[i] + " debe estar entre " + RANGES[i][0] + " y " + RANGES[i][1] + ".");
  });
}

function checkData(rows, labels) {
  checkLabels(labels);
  if (!Array.isArray(rows) || rows.length !== labels.length) fail("Las filas y las etiquetas deben tener el mismo largo.");
  rows.forEach(checkPoint);
}

function checkDepth(depth) {
  if (!isInteger(depth, 1, MAX_DEPTH)) fail("La profundidad debe ser un entero de 1 a " + MAX_DEPTH + ".");
}

const countOnes = (labels) => labels.reduce((sum, v) => sum + v, 0);

function gini(labels) {
  checkLabels(labels); // una lista vacía se rechaza: no hay división entre cero
  const p = countOnes(labels) / labels.length;
  return 1 - p * p - (1 - p) * (1 - p);
}

function entropy(labels) {
  checkLabels(labels);
  const p = countOnes(labels) / labels.length;
  // El término con probabilidad 0 vale 0: nunca se evalúa log(0).
  return [p, 1 - p].filter((q) => q > 0).reduce((sum, q) => sum - q * Math.log2(q), 0);
}

function splitImpurity(left, right, measure = gini) {
  if (!left.length || !right.length) fail("Un corte no puede dejar un lado vacío.");
  return (left.length * measure(left) + right.length * measure(right)) / (left.length + right.length);
}

function candidateSplits(rows, labels) {
  checkData(rows, labels);
  const splits = [];
  FEATURES.forEach((_, feature) => {
    const values = [...new Set(rows.map((r) => r[feature]))].sort((a, b) => a - b);
    for (let k = 0; k + 1 < values.length; k++) {
      const threshold = (values[k] + values[k + 1]) / 2;
      const left = labels.filter((_y, i) => rows[i][feature] <= threshold);
      const right = labels.filter((_y, i) => rows[i][feature] > threshold);
      if (!left.length || !right.length) continue;
      splits.push({ feature, threshold, left, right, gini: splitImpurity(left, right), entropy: splitImpurity(left, right, entropy) });
    }
  });
  return splits;
}

function bestSplit(rows, labels) {
  let best = null;
  for (const split of candidateSplits(rows, labels)) {
    if (best === null || split.gini < best.gini - TOLERANCE) best = split;
  }
  return best;
}

function leaf(labels) {
  const ones = countOnes(labels);
  const zeros = labels.length - ones;
  return { leaf: true, pred: ones > zeros ? 1 : 0, n0: zeros, n1: ones };
}

function grow(rows, labels, depth) {
  if (depth === 0 || new Set(labels).size === 1) return leaf(labels);
  const split = bestSplit(rows, labels);
  if (split === null) return leaf(labels); // todas las filas son iguales
  const { feature, threshold } = split;
  const [left, right] = [true, false].map((goesLeft) => {
    const chosen = rows.map((_, i) => i).filter((i) => (rows[i][feature] <= threshold) === goesLeft);
    return grow(chosen.map((i) => rows[i]), chosen.map((i) => labels[i]), depth - 1);
  });
  return { leaf: false, feature, threshold, left, right };
}

function buildTree(rows, labels, maxDepth = 2) {
  checkData(rows, labels);
  checkDepth(maxDepth);
  return grow(rows, labels, maxDepth);
}

function predict(tree, point) {
  checkPoint(point);
  let node = tree;
  while (!node.leaf) node = point[node.feature] <= node.threshold ? node.left : node.right;
  return node.pred;
}

function accuracy(modelPredict, rows, labels) {
  checkData(rows, labels);
  return rows.filter((row, i) => modelPredict(row) === labels[i]).length / labels.length;
}

function checkTreeCount(nTrees) {
  // Impar para que el voto nunca empate.
  if (!isInteger(nTrees, 1, MAX_TREES) || nTrees % 2 === 0) fail("El número de árboles debe ser impar, de 1 a " + MAX_TREES + ".");
}

function bootstrapIndices(nRows, nTrees, seed) {
  if (!isInteger(nRows, 1, MAX_ROWS)) fail("Se necesitan entre 1 y " + MAX_ROWS + " filas.");
  checkTreeCount(nTrees);
  const rand = mulberry32(seed);
  return Array.from({ length: nTrees }, () => Array.from({ length: nRows }, () => Math.floor(rand() * nRows)));
}

function buildForest(rows, labels, nTrees = 3, maxDepth = 2, seed = SEED) {
  checkData(rows, labels);
  checkDepth(maxDepth);
  return bootstrapIndices(rows.length, nTrees, seed)
    .map((sample) => buildTree(sample.map((i) => rows[i]), sample.map((i) => labels[i]), maxDepth));
}

function majorityVote(votes) {
  if (!Array.isArray(votes) || votes.length % 2 === 0 || votes.some((v) => v !== 0 && v !== 1)) fail("Se necesita un número impar de votos 0 o 1.");
  return 2 * countOnes(votes) > votes.length ? 1 : 0;
}

function predictForest(forest, point) {
  checkPoint(point);
  const votes = forest.map((tree) => predict(tree, point));
  return { votes, pred: majorityVote(votes) };
}

function checkSeries(x, y) {
  if (!Array.isArray(x) || !Array.isArray(y) || x.length < 1 || x.length > MAX_ROWS || x.length !== y.length) {
    fail("x e y deben tener el mismo largo, de 1 a " + MAX_ROWS + " filas.");
  }
  if ([...x, ...y].some((v) => !isNumber(v) || Math.abs(v) > MAX_ABS)) fail("Cada valor debe ser un número finito entre -1e6 y 1e6.");
}

const mean = (values) => values.reduce((total, v) => total + v, 0) / values.length;

function sse(values) {
  const m = mean(values);
  return values.reduce((total, v) => total + (v - m) * (v - m), 0);
}

function bestStump(x, residuals) {
  checkSeries(x, residuals);
  const values = [...new Set(x)].sort((a, b) => a - b);
  let best = null;
  for (let k = 0; k + 1 < values.length; k++) {
    const threshold = (values[k] + values[k + 1]) / 2;
    const left = residuals.filter((_, i) => x[i] <= threshold);
    const right = residuals.filter((_, i) => x[i] > threshold);
    if (!left.length || !right.length) continue;
    const total = sse(left) + sse(right);
    if (best === null || total < best.sse - TOLERANCE) best = { threshold, left: mean(left), right: mean(right), sse: total };
  }
  return best;
}

function meanSquaredError(y, predictions) {
  checkSeries(y, predictions);
  return y.reduce((total, v, i) => total + (v - predictions[i]) * (v - predictions[i]), 0) / y.length;
}

function boost(x, y, rounds = 2, learningRate = 0.5) {
  checkSeries(x, y);
  if (!isInteger(rounds, 0, MAX_ROUNDS)) fail("Los pasos deben ser un entero de 0 a " + MAX_ROUNDS + ".");
  if (!isNumber(learningRate) || learningRate <= 0 || learningRate > 1) fail("La tasa de aprendizaje debe ser mayor que 0 y hasta 1.");
  const f0 = mean(y);
  let current = y.map(() => f0);
  const predictions = [current];
  const mse = [meanSquaredError(y, current)];
  const stumps = [];
  for (let m = 0; m < rounds; m++) {
    const stump = bestStump(x, y.map((v, i) => v - current[i]));
    if (stump === null) break;
    current = current.map((p, i) => p + learningRate * (x[i] <= stump.threshold ? stump.left : stump.right));
    stumps.push(stump);
    predictions.push(current);
    mse.push(meanSquaredError(y, current));
  }
  return { f0, stumps, predictions, mse };
}

if (typeof module !== "undefined") {
  module.exports = {
    ROWS, LABELS, BOOST_X, BOOST_Y, OVER_TRAIN_ROWS, OVER_TRAIN_LABELS, OVER_TEST_ROWS, OVER_TEST_LABELS,
    mulberry32, gini, entropy, splitImpurity, candidateSplits, bestSplit, buildTree, predict, accuracy,
    bootstrapIndices, buildForest, majorityVote, predictForest, bestStump, meanSquaredError, boost,
  };
}

if (typeof document !== "undefined") {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const dom = (id) => document.getElementById(id);
  const answer = (pred) => (pred ? "Sí va" : "No va");
  const num = (v, decimals = 4) => String(Number(v.toFixed(decimals)));

  function node(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  }

  function tableRow(cells, className) {
    const tr = node("tr", undefined, className);
    cells.forEach((c) => tr.append(node("td", c)));
    return tr;
  }

  function shape(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  function ruleList(tree) {
    const ul = node("ul", undefined, "rules");
    if (tree.leaf) {
      ul.append(node("li", "→ " + answer(tree.pred) + " (" + tree.n1 + " sí, " + tree.n0 + " no)"));
      return ul;
    }
    [["≤", tree.left], [">", tree.right]].forEach(([sign, child]) => {
      const li = node("li", "Si " + FEATURES[tree.feature] + " " + sign + " " + num(tree.threshold));
      li.append(ruleList(child));
      ul.append(li);
    });
    return ul;
  }

  function rootRule(tree) {
    return tree.leaf ? "siempre " + answer(tree.pred) : FEATURES[tree.feature] + " ≤ " + num(tree.threshold);
  }

  function drawSplits() {
    const body = dom("splits");
    const best = bestSplit(ROWS, LABELS);
    const count = (side) => countOnes(side) + " / " + (side.length - countOnes(side));
    candidateSplits(ROWS, LABELS).forEach((s) => {
      const isBest = s.feature === best.feature && s.threshold === best.threshold;
      body.append(tableRow([FEATURES[s.feature] + " ≤ " + num(s.threshold) + (isBest ? " ★" : ""), count(s.left), count(s.right),
        s.gini.toFixed(4), s.entropy.toFixed(4)], isBest ? "best" : ""));
    });
  }

  function updateTreeAndForest() {
    const point = [Number(dom("sleep").value), Number(dom("tired").value)];
    const depth = Number(dom("depth").value);
    const nTrees = Number(dom("ntrees").value);
    dom("sleep-out").textContent = num(point[0]);
    dom("tired-out").textContent = num(point[1]);
    dom("depth-out").textContent = num(depth);
    dom("ntrees-out").textContent = num(nTrees);
    try {
      const tree = buildTree(ROWS, LABELS, depth);
      dom("rules").replaceChildren(ruleList(tree));
      dom("tree-pred").textContent = "Un árbol: " + answer(predict(tree, point));
      const samples = bootstrapIndices(ROWS.length, nTrees, SEED);
      const forest = buildForest(ROWS, LABELS, nTrees, depth, SEED);
      const result = predictForest(forest, point);
      dom("votes").replaceChildren(...forest.map((t, i) => tableRow(
        [String(i + 1), samples[i].map((r) => r + 1).join(", "), rootRule(t), answer(result.votes[i])])));
      const inFavor = result.votes.filter((v) => v === result.pred).length;
      dom("forest-pred").textContent = "El bosque: " + answer(result.pred) + " (" + inFavor + " de " + nTrees + " votos)";
      dom("tree-error").textContent = "";
    } catch (error) {
      dom("tree-error").textContent = error.message;
    }
  }

  function drawBoost() {
    const rounds = Number(dom("rounds").value);
    dom("rounds-out").textContent = num(rounds);
    try {
      const result = boost(BOOST_X, BOOST_Y, rounds, 0.5);
      const now = result.predictions[result.predictions.length - 1];
      dom("boost-rows").replaceChildren(...BOOST_X.map((x, i) => tableRow(
        [num(x), num(BOOST_Y[i]), num(now[i]), num(BOOST_Y[i] - now[i])])));
      dom("mse-now").textContent = "m = " + rounds + " · MSE = " + num(result.mse[result.mse.length - 1]);
      const top = result.mse[0] || 1;
      const px = (m) => 30 + (rounds ? (m / rounds) * 260 : 0);
      const py = (e) => 140 - (e / top) * 120;
      const path = result.mse.map((e, m) => (m ? "L" : "M") + px(m).toFixed(1) + " " + py(e).toFixed(1)).join("");
      const labelTop = shape("text", { x: 2, y: 14, class: "ptlabel" });
      labelTop.textContent = "MSE " + num(top, 2);
      const labelX = shape("text", { x: 130, y: 156, class: "ptlabel" });
      labelX.textContent = "pasos (m)";
      dom("mse-chart").replaceChildren(
        shape("line", { x1: 30, y1: 140, x2: 292, y2: 140, class: "axis" }),
        shape("line", { x1: 30, y1: 18, x2: 30, y2: 140, class: "axis" }),
        shape("path", { d: path, class: "curve" }),
        ...result.mse.map((e, m) => shape("circle", { cx: px(m).toFixed(1), cy: py(e).toFixed(1), r: 3, class: "step" })),
        labelTop, labelX);
      dom("boost-error").textContent = "";
    } catch (error) {
      dom("boost-error").textContent = error.message;
    }
  }

  function drawOverfit() {
    const tree = buildTree(OVER_TRAIN_ROWS, OVER_TRAIN_LABELS, MAX_DEPTH);
    const forest = buildForest(OVER_TRAIN_ROWS, OVER_TRAIN_LABELS, 15, MAX_DEPTH, SEED);
    const models = [["Un árbol profundo", (p) => predict(tree, p)], ["Bosque de 15 árboles", (p) => predictForest(forest, p).pred]];
    const hits = (model, rows, labels) => Math.round(accuracy(model, rows, labels) * labels.length) + " de " + labels.length;
    dom("overfit").replaceChildren(...models.map(([name, model]) => tableRow(
      [name, hits(model, OVER_TRAIN_ROWS, OVER_TRAIN_LABELS), hits(model, OVER_TEST_ROWS, OVER_TEST_LABELS)])));
    const [single, many] = models.map(([, model]) => accuracy(model, OVER_TEST_ROWS, OVER_TEST_LABELS));
    const verdict = many > single ? "el bosque acierta más que el árbol" : many < single ? "el bosque acierta menos que el árbol" : "el bosque no mejora al árbol";
    dom("overfit-note").textContent = "En este ejemplo, con puntos nuevos " + verdict + ". Con tan pocos datos, un bosque no garantiza generalizar mejor.";
  }

  drawSplits();
  drawOverfit();
  ["sleep", "tired", "depth", "ntrees"].forEach((id) => dom(id).addEventListener("input", updateTreeAndForest));
  dom("rounds").addEventListener("input", drawBoost);
  updateTreeAndForest();
  drawBoost();
}
