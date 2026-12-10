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
// Topes con números literales: en el límite pasa, justo fuera falla.
const ok = (name, call) => assert.doesNotThrow(call, name);
const ko = (name, call) => assert.throws(call, undefined, name);
const parse = (text) => () => p.parseBytes(bytes(text));
const table = (rows, cols, cell = "1") => {
  const header = Array.from({ length: cols }, (_, i) => `c${i}`).join(",");
  return `${header}\n${`${Array(cols).fill(cell).join(",")}\n`.repeat(rows)}`;
};
ok("bytes 102400", () => p.checkSize(102400));
ko("bytes 102401", () => p.checkSize(102401));
ko("filas 2", parse(table(2, 2)));
ok("filas 3", parse(table(3, 2)));
ok("filas 500", parse(table(500, 2)));
ko("filas 501", parse(table(501, 2)));
ko("columnas 1", parse(table(3, 1)));
ok("columnas 2", parse(table(3, 2)));
ok("columnas 8", parse(table(3, 8)));
ko("columnas 9", parse(table(3, 9)));
ok("nombre 30", parse(`${"a".repeat(30)},b\n1,2\n1,2\n1,2`));
ko("nombre 31", parse(`${"a".repeat(31)},b\n1,2\n1,2\n1,2`));
ok("celda 20", parse(table(3, 2, `0.${"1".repeat(18)}`)));
ko("celda 21", parse(table(3, 2, `0.${"1".repeat(19)}`)));
for (const v of ["1000000000", "-1000000000"]) ok(v, parse(table(3, 2, v)));
for (const v of ["1000000001", "-1000000001"]) ko(v, parse(table(3, 2, v)));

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

for (const k of [2, 5]) ok(`K ${k}`, () => p.kmeans(ROWS, k));
for (const it of [1, 100]) ok(`vueltas ${it}`, () => p.kmeans(ROWS, 2, it));
for (const t of [1, 100]) ok(`árboles ${t}`, () => p.isolationForest(ROWS, t));
for (const s of [2, 256]) ok(`muestra ${s}`, () => p.isolationForest(ROWS, 2, s));
for (const s of [0, 4294967295]) ok(`semilla ${s}`, () => p.isolationForest(ROWS, 1, 256, s));
for (const s of [-1, 4294967296]) ko(`semilla ${s}`, () => p.isolationForest(ROWS, 1, 256, s));

console.log("playground.test.js: OK");
