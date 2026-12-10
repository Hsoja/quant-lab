// Módulo 0: la neurona. Misma lógica que backend-python/models/neuron.py.
const WEIGHTS = [2.5, 2.0, -3.5];
const BIAS = -1.6;

function sigmoid(z) {
  return 1 / (1 + Math.exp(-Math.max(-500, Math.min(500, z))));
}

// Valida las señales: devuelve texto de error o "" si todo está bien.
function validateInputs(x) {
  if (!Array.isArray(x) || x.length !== WEIGHTS.length) return "Faltan señales.";
  for (const v of x) {
    if (typeof v !== "number" || !Number.isFinite(v)) return "Valor inválido (NaN o infinito).";
    if (v < 0 || v > 1) return "Cada señal debe estar entre 0 y 1.";
  }
  return "";
}

function neuron(x) {
  const z = x.reduce((sum, v, i) => sum + v * WEIGHTS[i], BIAS);
  return { z, p: sigmoid(z) };
}

if (typeof module !== "undefined") module.exports = { sigmoid, validateInputs, neuron };

if (typeof document !== "undefined") {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const sliders = [0, 1, 2].map((i) => document.getElementById("x" + i));
  const dom = (id) => document.getElementById(id);
  // Convierte z (-6..6) y p (0..1) a coordenadas del SVG
  const px = (z) => 10 + ((z + 6) / 12) * 280;
  const py = (p) => 150 - p * 140;

  function line(x1, y1, x2, y2) {
    const el = document.createElementNS(SVG_NS, "line");
    for (const [k, v] of Object.entries({ x1, y1, x2, y2, class: "axis" })) el.setAttribute(k, String(v));
    return el;
  }

  function drawStatic() {
    const svg = dom("curve");
    svg.append(line(10, 150, 290, 150), line(150, 10, 150, 150));
    const path = document.createElementNS(SVG_NS, "path");
    let d = "";
    for (let z = -6; z <= 6.01; z += 0.25) d += (d ? "L" : "M") + px(z).toFixed(1) + " " + py(sigmoid(z)).toFixed(1);
    path.setAttribute("d", d);
    path.setAttribute("class", "curve");
    const dot = document.createElementNS(SVG_NS, "circle");
    dot.setAttribute("r", "7");
    dot.setAttribute("class", "dot");
    dot.setAttribute("id", "dot");
    svg.append(path, dot);
  }

  function update() {
    const x = sliders.map((s) => Number(s.value));
    const err = validateInputs(x);
    dom("error").textContent = err;
    if (err) return;
    const { z, p } = neuron(x);
    x.forEach((v, i) => {
      dom("o" + i).textContent = v.toFixed(2);
      dom("w" + i).textContent = "peso " + WEIGHTS[i];
    });
    dom("calc").textContent = x.map((v, i) => `${WEIGHTS[i]}×${v.toFixed(2)}`).join(" + ") + ` + (${BIAS}) = ${z.toFixed(2)}`;
    dom("pct").textContent = Math.round(p * 100) + " %";
    dom("label").textContent = p >= 0.5 ? "Ir al gym 💪" : "Rest day 😴";
    const zc = Math.max(-6, Math.min(6, z));
    dom("dot").setAttribute("cx", px(zc).toFixed(1));
    dom("dot").setAttribute("cy", py(p).toFixed(1));
  }

  drawStatic();
  sliders.forEach((s) => s.addEventListener("input", update));
  update();
}
