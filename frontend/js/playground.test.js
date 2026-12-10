"use strict";
// Fija en Node las mismas cifras que las pruebas de Python.
const assert = require("node:assert");
const p = require("./playground.js");

const ROWS = [[1, 2], [2, 1], [8, 8], [9, 9], [10, 10], [16, 15]];
const bytes = (text) => new TextEncoder().encode(text);

assert.deepStrictEqual(p.parseBytes(bytes(p.SAMPLE_CSV)), { names: ["x", "y"], rows: ROWS });
for (const cell of ["12abc", "NaN", "Infinity", "1e5", "+1", ".5", "5.", "007", "0x10", "", " 1", "--1"]) {
  assert.throws(() => p.parseBytes(bytes(`a,b\n1,${cell}\n1,1\n1,1\n`)), `acepta ${JSON.stringify(cell)}`);
}
assert.throws(() => p.checkSize(p.MAX_BYTES + 1));
p.checkSize(p.MAX_BYTES);

const result = p.kmeans(ROWS, 2);
assert.deepStrictEqual(result.history.map((s) => s.labels.map((l) => l + 1).join("")), ["111222", "112222", "112222"]);
assert.deepStrictEqual(result.history[0].distances, [[0, 394], [2, 392], [85, 113], [113, 85], [145, 61], [394, 0]]);
assert.deepStrictEqual(result.centers, [[1.5, 1.5], [10.75, 10.5]]);
assert.strictEqual(result.sse, 68.75);
assert.deepStrictEqual(p.initCenters(ROWS, 3), [[1, 2], [16, 15], [8, 8]]);
assert.deepStrictEqual(p.updateCenters([[1, 1], [3, 3]], [0, 0], [[0, 0], [99, 99]]), [[2, 2], [99, 99]]);
assert.deepStrictEqual(p.standardize([[7, 1], [7, 2], [7, 3]]).map((r) => r[0]), [0, 0, 0]);
for (const k of [1, 6, 2.5]) assert.throws(() => p.kmeans(ROWS, k));
for (const it of [0, 101]) assert.throws(() => p.kmeans(ROWS, 2, it));

assert.strictEqual(p.cFactor(2), 1);
assert.ok(Math.abs(p.cFactor(6) - 2.9) < 1e-12);
const forest = p.isolationForest(ROWS, 3);
assert.deepStrictEqual(forest.path_lengths, [[2, 2, 3], [2, 2, 3], [4, 4, 3], [4, 4, 3], [3, 3, 2], [2, 2, 2]]);
assert.deepStrictEqual(forest.scores.map((s) => s.toFixed(4)), ["0.5725", "0.5725", "0.4163", "0.4163", "0.5287", "0.6200"]);
for (const bad of [0, 101]) assert.throws(() => p.isolationForest(ROWS, bad));
for (const bad of [1, 257]) assert.throws(() => p.isolationForest(ROWS, 3, bad));

console.log("playground.test.js: OK");
