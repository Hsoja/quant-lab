// Prueba de paridad con Python. Se corre con: node frontend/js/neuron.test.js
const assert = require("node:assert/strict");
const { neuron, validateInputs } = require("./neuron.js");

const close = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} no está cerca de ${b}`);

let r = neuron([0.9, 0.7, 0.2]);
close(r.z, 1.35, 1e-9);
close(r.p, 0.794, 0.001);

r = neuron([0.9, 0.7, 0.9]);
close(r.z, -1.1, 1e-9);
close(r.p, 0.25, 0.001);

assert.equal(validateInputs([0.5, 0.5, 0.5]), "");
for (const bad of [[], [0.5, 0.5], [NaN, 0, 0], [Infinity, 0, 0], [1.1, 0, 0], [-0.1, 0, 0], null, ["a", 0, 0]]) {
  assert.notEqual(validateInputs(bad), "", `debía rechazar ${JSON.stringify(bad)}`);
}
console.log("neuron.test.js: OK");
