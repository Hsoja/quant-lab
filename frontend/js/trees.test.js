const assert = require("node:assert/strict");
const t = require("./trees.js");

// Conjunto fijo (ejemplo inventado, no verificado), documentado en docs/temario.md, Módulo 2.
const ROWS = [[8, 2], [7, 3], [8, 8], [4, 2], [6, 4], [7, 9]];
const LABELS = [1, 1, 0, 0, 1, 0];
assert.deepEqual(t.ROWS, ROWS);
assert.deepEqual(t.LABELS, LABELS);

const close = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);
const h = (a, b) => [a, b].filter((k) => k).reduce((s, k) => s - (k / (a + b)) * Math.log2(k / (a + b)), 0);

// Raíz y todos los cortes, calculados paso a paso en el documento.
close(t.gini(LABELS), 0.5);
close(t.entropy(LABELS), 1);
const HAND = [[0, 5, (5 / 6) * (12 / 25), (5 / 6) * h(3, 2)], [0, 6.5, 0.5, 1], [0, 7.5, 0.5, 1], [1, 2.5, 0.5, 1],
  [1, 3.5, 4 / 9, h(2, 1)], [1, 6, (4 / 6) * (6 / 16), (4 / 6) * h(3, 1)], [1, 8.5, (5 / 6) * (12 / 25), (5 / 6) * h(3, 2)]];
const splits = t.candidateSplits(ROWS, LABELS);
assert.equal(splits.length, HAND.length);
HAND.forEach(([feature, threshold, g, e], i) => {
  assert.equal(splits[i].feature, feature);
  assert.equal(splits[i].threshold, threshold);
  close(splits[i].gini, g);
  close(splits[i].entropy, e);
});
assert.equal(t.bestSplit(ROWS, LABELS).threshold, 6);
const tree = t.buildTree(ROWS, LABELS, 2);
assert.deepEqual([[8, 2], [4, 3], [6, 7]].map((p) => t.predict(tree, p)), [1, 0, 0]);

// Casos límite.
assert.equal(t.gini([1, 1, 1]), 0);
assert.equal(t.entropy([0]), 0);
assert.deepEqual(t.buildTree([[8, 2], [7, 3]], [1, 1], 3), { leaf: true, pred: 1, n0: 0, n1: 2 });
assert.equal(t.bestSplit([[7, 3], [7, 3]], [1, 0]), null);
assert.deepEqual(t.buildTree([[7, 3], [7, 3]], [1, 0], 2), { leaf: true, pred: 0, n0: 1, n1: 1 });
for (const [left, right] of [[[], [0, 1]], [[0, 1], []], [[], []]]) assert.throws(() => t.splitImpurity(left, right), /lado vacío/);
assert.throws(() => t.gini([]), /filas/);
assert.throws(() => t.entropy([]), /filas/);

// Rechazos.
for (const rows of [[[NaN, 2]], [[8, Infinity]], [[13, 2]], [[8, 11]], [["8", 2]], [[8]]]) assert.throws(() => t.buildTree(rows, [1], 2));
for (const labels of [[2], [true], ["1"]]) assert.throws(() => t.buildTree([[8, 2]], labels, 2));
assert.throws(() => t.buildTree(Array(201).fill([8, 2]), Array(201).fill(1), 2));
for (const depth of [0, 5, 1.5, "2"]) assert.throws(() => t.buildTree(ROWS, LABELS, depth));
for (const seed of [-1, 2 ** 32, 1.5, "42"]) assert.throws(() => t.mulberry32(seed));
for (const n of [0, 2, 27, 1.5]) assert.throws(() => t.buildForest(ROWS, LABELS, n));
for (const votes of [[], [1, 0], [1, 2, 0]]) assert.throws(() => t.majorityVote(votes));
for (const [rounds, rate] of [[-1, 0.5], [51, 0.5], [1.5, 0.5], [2, 0], [2, 1.1], [2, NaN]]) assert.throws(() => t.boost(t.BOOST_X, t.BOOST_Y, rounds, rate));
for (const [x, y] of [[[], []], [[1], [1, 2]], [[NaN], [1]], [[1], [2e6]]]) assert.throws(() => t.boost(x, y));

// Generador con semilla 42 y bosque.
const rand = t.mulberry32(42);
assert.deepEqual(Array.from({ length: 18 }, () => rand().toFixed(6)), [
  "0.601104", "0.448291", "0.852466", "0.669734", "0.174814", "0.526593",
  "0.273228", "0.624745", "0.865475", "0.472317", "0.249924", "0.882059",
  "0.745738", "0.307002", "0.197254", "0.500729", "0.686612", "0.610621"]);
assert.deepEqual(t.bootstrapIndices(6, 3, 42).map((s) => s.map((i) => i + 1)), [
  [4, 3, 6, 5, 2, 4], [2, 4, 6, 3, 2, 6], [5, 2, 2, 4, 5, 4]]);
const forest = t.buildForest(ROWS, LABELS, 3, 2, 42);
assert.deepEqual(t.predictForest(forest, [6, 7]), { votes: [0, 0, 1], pred: 0 });
assert.deepEqual(t.predictForest(forest, [4, 3]), { votes: [0, 0, 0], pred: 0 });

// Boosting: 10 -> 3.25 -> 1.5625 con tasa 0.5.
const boosted = t.boost(t.BOOST_X, t.BOOST_Y, 2, 0.5);
assert.deepEqual(boosted.mse, [10, 3.25, 1.5625]);
assert.deepEqual(boosted.predictions[2], [3.75, 3.75, 8.25, 8.25]);
assert.deepEqual(t.boost([2, 2, 2], [1, 2, 3], 5).stumps, []);

console.log("trees.test.js: OK");
