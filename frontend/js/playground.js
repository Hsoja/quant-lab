"use strict";
// Playground: K-Means e Isolation Forest sobre un CSV. Mismas reglas que backend-python/models.

const MAX_BYTES = 102400;
const MIN_ROWS = 3;
const MAX_ROWS = 500;
const MIN_COLS = 2;
const MAX_COLS = 8;
const MAX_NAME = 30;
const MAX_CELL = 20;
const MAX_ABS = 1e9;
const K_MIN = 2;
const K_MAX = 5;
const MAX_ITER = 100;
const TREES = 100;
const MAX_TREES = 100;
const MIN_SAMPLE = 2;
const MAX_SAMPLE = 256;
const SEED = 42;

// Ejemplo, no verificado. Copia exacta de backend-python/data/sample_data.csv (hay una prueba).
const SAMPLE_CSV = "x,y\n1,2\n2,1\n8,8\n9,9\n10,10\n16,15\n";

const NAME = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9 _-]+$/;
const LETTER = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/;
const NUMBER = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/;
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/;

function fail(message) {
  throw new Error(message);
}

function checkInt(value, low, high, name) {
  if (!Number.isInteger(value) || value < low || value > high) fail(`${name} debe ser un entero entre ${low} y ${high}.`);
}

// ---------- Lectura estricta del CSV ----------
function checkSize(bytes) {
  if (bytes > MAX_BYTES) fail(`Archivo demasiado grande: máximo ${MAX_BYTES} bytes.`);
}

function checkNames(names) {
  if (names.length < MIN_COLS || names.length > MAX_COLS) fail(`Se necesitan de ${MIN_COLS} a ${MAX_COLS} columnas.`);
  names.forEach((name, i) => {
    if (name.length > MAX_NAME || name.startsWith(" ") || name.endsWith(" ") || !NAME.test(name) || !LETTER.test(name)) {
      fail(`Encabezado inválido en la columna ${i + 1}: de 1 a ${MAX_NAME} letras, números, espacio, _ o -, con al menos una letra.`);
    }
  });
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) fail("Hay encabezados repetidos.");
}

function toNumber(cell, line, column) {
  const where = `fila ${line}, columna ${column}`;
  if (cell === "") fail(`Celda vacía en la ${where}.`);
  if (cell.length > MAX_CELL || !NUMBER.test(cell)) fail(`Número inválido en la ${where} (usa punto decimal, por ejemplo -12.5).`);
  const value = Number(cell);
  if (Math.abs(value) > MAX_ABS) fail(`Valor fuera de rango en la ${where} (entre -1e9 y 1e9).`);
  return value;
}

function parseBytes(data) {
  checkSize(data.length);
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
  } catch (error) {
    fail("El archivo no es texto UTF-8 válido.");
  }
  if (text.startsWith("﻿")) text = text.slice(1); // un solo BOM al inicio
  if (text.includes("﻿")) fail("Hay un carácter BOM dentro del archivo.");
  if (text.includes('"') || text.includes("'")) fail("No se admiten comillas.");
  if (text.includes(";") || text.includes("\t")) fail("El separador debe ser la coma, con punto decimal (no ; ni tabulador).");
  text = text.split("\r\n").join("\n");
  if (CONTROL.test(text)) fail("Hay caracteres de control o finales de línea no admitidos.");
  if (text.endsWith("\n")) text = text.slice(0, -1);
  const lines = text.split("\n");
  if (lines.includes("")) fail("El archivo está vacío o tiene líneas vacías.");
  const names = lines[0].split(",");
  checkNames(names);
  if (lines.length - 1 < MIN_ROWS || lines.length - 1 > MAX_ROWS) fail(`Se necesitan de ${MIN_ROWS} a ${MAX_ROWS} filas de datos.`);
  const rows = lines.slice(1).map((line, r) => {
    const cells = line.split(",");
    if (cells.length !== names.length) {
      fail(`La fila ${r + 1} tiene ${cells.length} celdas y se esperaban ${names.length}. Revisa que no uses coma decimal.`);
    }
    return cells.map((cell, i) => toNumber(cell, r + 1, i + 1));
  });
  return { names, rows };
}

// ---------- Cálculo ----------
function total(values) {
  let result = 0;
  for (const value of values) result += value;
  return result;
}

function checkRows(rows) {
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > MAX_ROWS) fail(`Se necesitan de 2 a ${MAX_ROWS} filas.`);
  const width = Array.isArray(rows[0]) ? rows[0].length : 0;
  if (width < 1 || width > MAX_COLS) fail(`Cada fila necesita de 1 a ${MAX_COLS} columnas.`);
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== width) fail("Todas las filas necesitan las mismas columnas.");
    if (!row.every(Number.isFinite)) fail("Todos los valores deben ser números finitos.");
  }
}

function distance2(a, b) {
  return total(a.map((x, i) => (x - b[i]) * (x - b[i])));
}

function standardize(rows) {
  checkRows(rows);
  const n = rows.length;
  const columns = rows[0].map((_, j) => {
    const column = rows.map((row) => row[j]);
    const mean = total(column) / n;
    const std = Math.sqrt(total(column.map((v) => (v - mean) * (v - mean))) / n);
    const constant = column.every((v) => v === column[0]) || std === 0;
    return column.map((v) => (constant ? 0 : (v - mean) / std));
  });
  return rows.map((_, i) => columns.map((column) => column[i]));
}

function initCenters(rows, k) {
  const centers = [rows[0].slice()];
  while (centers.length < k) {
    const gaps = rows.map((row) => Math.min(...centers.map((c) => distance2(row, c))));
    centers.push(rows[gaps.indexOf(Math.max(...gaps))].slice());
  }
  return centers;
}

function updateCenters(rows, labels, centers) {
  return centers.map((old, group) => {
    const members = rows.filter((_, i) => labels[i] === group);
    if (!members.length) return old.slice();
    return old.map((_, j) => total(members.map((row) => row[j])) / members.length);
  });
}

function runKmeans(rows, centers, maxIter = MAX_ITER) {
  checkInt(maxIter, 1, MAX_ITER, "El número de iteraciones");
  const history = [];
  let previous = null;
  let converged = false;
  let current = centers;
  for (let i = 0; i < maxIter; i += 1) {
    const distances = rows.map((row) => current.map((c) => distance2(row, c)));
    const labels = distances.map((d) => d.indexOf(Math.min(...d))); // empate: centro de menor índice
    history.push({ centers: current, distances, labels });
    if (previous && labels.every((label, r) => label === previous[r])) {
      converged = true;
      break;
    }
    previous = labels;
    if (history.length < maxIter) current = updateCenters(rows, labels, current);
  }
  const last = history[history.length - 1];
  const sse = total(last.distances.map((d, r) => d[last.labels[r]]));
  return { labels: last.labels, centers: last.centers, sse, iterations: history.length, converged, history };
}

function kmeans(rows, k = 2, maxIter = MAX_ITER) {
  checkRows(rows);
  checkInt(k, K_MIN, K_MAX, "K");
  if (k > new Set(rows.map((row) => row.join(","))).size) fail("K no puede ser mayor que el número de filas distintas.");
  return runKmeans(rows, initCenters(rows, k), maxIter);
}

function mulberry32(seed) {
  checkInt(seed, 0, 4294967295, "La semilla");
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cFactor(n) {
  if (n <= 1) return 0;
  let harmonic = 0;
  for (let i = 1; i < n; i += 1) harmonic += 1 / i;
  return 2 * harmonic - (2 * (n - 1)) / n;
}

function heightLimit(sampleSize) {
  let limit = 0;
  while (1 << limit < sampleSize) limit += 1;
  return limit;
}

function sampleIndices(n, size, rand) {
  const indices = Array.from({ length: n }, (_, i) => i);
  if (size >= n) return indices;
  for (let i = 0; i < size; i += 1) {
    const j = i + Math.floor(rand() * (n - i));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return indices.slice(0, size);
}

function buildTree(rows, ids, depth, limit, rand) {
  if (ids.length <= 1 || depth >= limit) return { size: ids.length };
  const spans = [];
  rows[0].forEach((_, feature) => {
    const values = ids.map((i) => rows[i][feature]);
    const low = Math.min(...values);
    const high = Math.max(...values);
    if (low < high) spans.push({ feature, low, high });
  });
  if (!spans.length) return { size: ids.length };
  const u1 = rand();
  const u2 = rand();
  const { feature, low, high } = spans[Math.floor(u1 * spans.length)];
  const threshold = low + u2 * (high - low);
  const left = buildTree(rows, ids.filter((i) => rows[i][feature] < threshold), depth + 1, limit, rand);
  const right = buildTree(rows, ids.filter((i) => rows[i][feature] >= threshold), depth + 1, limit, rand);
  return { feature, threshold, left, right };
}

function pathLength(tree, point) {
  let node = tree;
  let depth = 0;
  while (node.size === undefined) {
    node = point[node.feature] < node.threshold ? node.left : node.right;
    depth += 1;
  }
  return depth + cFactor(node.size);
}

function isolationForest(rows, nTrees = TREES, sampleSize = MAX_SAMPLE, seed = SEED) {
  checkRows(rows);
  checkInt(nTrees, 1, MAX_TREES, "El número de árboles");
  checkInt(sampleSize, MIN_SAMPLE, MAX_SAMPLE, "La muestra por árbol");
  const rand = mulberry32(seed);
  const size = Math.min(sampleSize, rows.length);
  const limit = heightLimit(size);
  const trees = [];
  const samples = [];
  for (let t = 0; t < nTrees; t += 1) {
    samples.push(sampleIndices(rows.length, size, rand));
    trees.push(buildTree(rows, samples[t], 0, limit, rand));
  }
  const pathLengths = rows.map((row) => trees.map((tree) => pathLength(tree, row)));
  const expected = pathLengths.map((h) => total(h) / nTrees);
  const scores = expected.map((e) => 2 ** (-e / cFactor(size)));
  return { trees, samples, sample_size: size, height_limit: limit, path_lengths: pathLengths, expected, scores };
}

// ---------- Página ----------
if (typeof document !== "undefined") {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const dom = (id) => document.getElementById(id);
  const show = (v) => String(Number(v.toFixed(4)));
  let data = null;
  let origin = "";

  function node(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  }

  function fillTable(table, header, rows, classes) {
    const head = node("tr");
    header.forEach((text) => {
      const th = node("th", text);
      th.scope = "col";
      head.append(th);
    });
    const body = rows.map((cells, i) => {
      const tr = node("tr", undefined, classes ? classes[i] : "");
      cells.forEach((cell) => tr.append(node("td", cell)));
      return tr;
    });
    table.replaceChildren(head, ...body);
  }

  function shape(tag, attrs, text) {
    const el = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, String(value)));
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function draw(labels, unusual) {
    const ax = Number(dom("axis-x").value);
    const ay = Number(dom("axis-y").value);
    const scale = (column, from, to) => {
      const values = data.rows.map((row) => row[column]);
      const low = Math.min(...values);
      const span = Math.max(...values) - low;
      return (v) => (span ? from + ((v - low) / span) * (to - from) : (from + to) / 2);
    };
    const px = scale(ax, 28, 278);
    const py = scale(ay, 200, 18);
    const items = [
      shape("line", { x1: 12, y1: 213, x2: 292, y2: 213, class: "axis" }),
      shape("line", { x1: 12, y1: 8, x2: 12, y2: 213, class: "axis" }),
      shape("text", { x: 290, y: 223, "text-anchor": "end", class: "ptlabel" }, data.names[ax]),
      shape("text", { x: 17, y: 10, class: "ptlabel" }, data.names[ay]),
    ];
    data.rows.forEach((row, i) => {
      const cx = px(row[ax]);
      const cy = py(row[ay]);
      items.push(shape("circle", { cx, cy, r: 7, class: `g${labels[i] + 1}` }));
      items.push(shape("text", { x: cx, y: cy + 3, "text-anchor": "middle", class: "ptlabel" }, String(labels[i] + 1)));
      if (unusual[i]) items.push(shape("circle", { cx, cy, r: 11, class: "ring" }));
    });
    dom("chart").replaceChildren(...items);
  }

  function clearResults(message) {
    dom("error").textContent = message;
    dom("results").hidden = true;
    ["data-table", "centers-table", "rows-table", "chart"].forEach((id) => dom(id).replaceChildren());
  }

  function compute() {
    if (!data) return;
    try {
      const rows = dom("scale").checked ? standardize(data.rows) : data.rows;
      const k = Number(dom("k").value);
      const threshold = Number(dom("threshold").value);
      dom("k-value").textContent = String(k);
      dom("threshold-value").textContent = threshold.toFixed(2);
      const groups = kmeans(rows, k);
      const forest = isolationForest(rows);
      const unusual = forest.scores.map((s) => s >= threshold);
      dom("error").textContent = "";
      dom("results").hidden = false;
      dom("summary").textContent = `${origin}. K-Means: ${groups.iterations} vueltas`
        + `${groups.converged ? "" : " (llegó al tope sin estabilizarse)"}, suma de distancias² = ${show(groups.sse)}.`;
      dom("small").textContent = data.rows.length < 20 ? "Con menos de 20 filas la puntuación de rareza es inestable." : "";
      fillTable(dom("centers-table"), ["Grupo", ...data.names, "Filas"], groups.centers.map((c, g) => (
        [String(g + 1), ...c.map(show), String(groups.labels.filter((l) => l === g).length)])));
      fillTable(dom("rows-table"), ["Fila", "Grupo K-Means", "Puntuación de rareza", "¿Sobre el umbral?"],
        forest.scores.map((s, i) => [String(i + 1), String(groups.labels[i] + 1), s.toFixed(4), unusual[i] ? "Sí" : "No"]),
        unusual.map((u) => (u ? "best" : "")));
      draw(groups.labels, unusual);
    } catch (error) {
      dom("results").hidden = true;
      dom("error").textContent = error.message;
    }
  }

  function load(bytes, label) {
    try {
      data = parseBytes(bytes);
    } catch (error) {
      data = null;
      clearResults(error.message);
      return;
    }
    origin = label;
    dom("origin").textContent = `${label}. ${data.rows.length} filas, ${data.names.length} columnas.`;
    fillTable(dom("data-table"), ["Fila", ...data.names], data.rows.map((row, i) => [String(i + 1), ...row.map(String)]));
    for (const [id, selected] of [["axis-x", 0], ["axis-y", 1]]) {
      dom(id).replaceChildren(...data.names.map((name, i) => {
        const option = node("option", name);
        option.value = String(i);
        return option;
      }));
      dom(id).value = String(selected);
    }
    compute();
  }

  function useSample() {
    dom("file").value = "";
    load(new TextEncoder().encode(SAMPLE_CSV), "Ejemplo, no verificado");
  }

  async function useFile() {
    const file = dom("file").files[0];
    if (!file) return;
    try {
      checkSize(file.size); // antes de leer el contenido
      load(new Uint8Array(await file.arrayBuffer()), "Tus datos, sin verificar");
    } catch (error) {
      data = null;
      dom("origin").textContent = "";
      clearResults(error.message);
    }
  }

  dom("file").addEventListener("change", useFile);
  dom("use-sample").addEventListener("click", useSample);
  ["k", "scale", "threshold", "axis-x", "axis-y"].forEach((id) => dom(id).addEventListener("input", compute));
  useSample();
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    MAX_BYTES, SAMPLE_CSV, checkSize, parseBytes, total, distance2, standardize, initCenters, updateCenters,
    runKmeans, kmeans, mulberry32, cFactor, heightLimit, sampleIndices, buildTree, pathLength, isolationForest,
  };
}
