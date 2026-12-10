// Prueba de paridad con Python. Se corre con: node frontend/js/formulas.test.js
const assert = require("node:assert/strict");
const f = require("./formulas.js");

const close = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} no está cerca de ${b}`);
const closeList = (a, b, tol) => { assert.equal(a.length, b.length); a.forEach((v, i) => close(v, b[i], tol)); };

// Linear
let line = f.fitLine([0, 1, 2], [1, 3, 5]);
close(line.slope, 2, 1e-12); close(line.intercept, 1, 1e-12);
close(f.lineMse([0, 1, 2], [1, 3, 5], line.slope, line.intercept), 0, 1e-12);
assert.throws(() => f.fitLine([1, 1, 1], [1, 2, 3]));
assert.throws(() => f.fitLine([0, NaN], [1, 2]));
assert.throws(() => f.fitLine([1], [1]));

// Logistic
close(f.logistic(0), 0.5, 1e-12); close(f.logistic(2), 0.8808, 1e-4); close(f.logistic(1.35), 0.7941, 1e-4);
for (const bad of [NaN, Infinity, -Infinity]) assert.throws(() => f.logistic(bad));

// KNN (consulta (0,0)): k=3 → A, k=5 → B
closeList(f.knnPredict(f.KNN_POINTS, f.KNN_LABELS, [0, 0], 3).distances, [1, 2, 3, 4, 5], 1e-12);
assert.equal(f.knnPredict(f.KNN_POINTS, f.KNN_LABELS, [0, 0], 3).label, "A");
assert.equal(f.knnPredict(f.KNN_POINTS, f.KNN_LABELS, [0, 0], 5).label, "B");
assert.equal(f.knnPredict([[1, 0], [2, 0]], ["X", "Y"], [0, 0], 2).label, "X"); // empate → el más cercano
for (const k of [0, 6, 2.5, -1]) assert.throws(() => f.knnPredict(f.KNN_POINTS, f.KNN_LABELS, [0, 0], k));
assert.throws(() => f.knnPredict(f.KNN_POINTS, f.KNN_LABELS, [NaN, 0], 3));

// Gradient Descent: θ² con θ0=1, η=0.1
let gd = f.gradientDescent(f.quadraticGradient, 1, 0.1, 3);
closeList(gd.path, [1, 0.8, 0.64, 0.512], 1e-12);
closeList(gd.path.map((t) => t * t), [1, 0.64, 0.4096, 0.262144], 1e-12);
assert.equal(gd.diverged, false);
assert.equal(f.gradientDescent(f.quadraticGradient, 1, 1.1, 10).diverged, true); // η grande: el error no baja
for (const lr of [0, -0.1, NaN, Infinity]) assert.throws(() => f.gradientDescent(f.quadraticGradient, 1, lr, 3));
assert.throws(() => f.gradientDescent(f.quadraticGradient, 1, 0.1, f.MAX_STEPS + 1));
assert.throws(() => f.gradientDescent(f.quadraticGradient, 1, 0.1, 2.5));
assert.equal(f.gradientDescent(() => Infinity, 1, 0.1, 3).diverged, true); // no muestra infinito

// Naive Bayes
let nb = f.naiveBayes({ spam: 0.4, ham: 0.6 }, { spam: [0.5, 0.1], ham: [0.05, 0.4] });
close(nb.spam, 0.625, 1e-12); close(nb.ham, 0.375, 1e-12);
assert.throws(() => f.naiveBayes({ a: 1.2 }, { a: [0.5] }));
assert.throws(() => f.naiveBayes({ a: 0 }, { a: [0.5] }));
assert.throws(() => f.naiveBayes({ a: NaN }, { a: [0.5] }));

// Perceptron (sign(0) = +1)
assert.equal(f.perceptron([1, 1], [1, 1], -1.5), 1);
assert.equal(f.perceptron([1, 0], [1, 1], -1.5), -1);
assert.equal(f.perceptron([1, 1], [1, 1], -2), 1);
assert.throws(() => f.perceptron([1], [1, 1], 0));
assert.throws(() => f.perceptron([NaN, 1], [1, 1], 0));

// Neural Network
const hidden = f.layer([1, 1], [[1, 1], [1, -2]], [-1, 0]);
closeList(hidden, [0.7311, 0.2689], 1e-4);
close(f.layer(hidden, [[3, 1]], [-1])[0], 0.8119, 1e-4);
assert.throws(() => f.layer([Infinity, 1], [[1, 1]], [0]));

// PCA
const pca = f.pcaTop([[2, 1], [1, 2]]);
close(pca.lambda, 3, 1e-12); closeList(pca.v, [Math.SQRT1_2, Math.SQRT1_2], 1e-12);
close(f.pcaProject([3, 2], [1, 1], pca.v), 2.1213, 1e-4);
assert.throws(() => f.pcaTop([[1, 2], [3, 4]]));
assert.throws(() => f.pcaTop([[1, 2, 3]]));
assert.throws(() => f.pcaProject([1, 2], [1], [1, 0]));

// SVM RBF (α dados, no entrenados)
const V = [[0, 0], [2, 0]];
close(f.rbf([0, 0], [0.5, 0], 1), 0.8825, 1e-4); close(f.rbf([2, 0], [0.5, 0], 1), 0.3247, 1e-4);
const score = f.svmScore(V, [1, 1], [1, -1], [0.5, 0], 1);
close(score, 0.5578, 1e-4); assert.equal(f.sign(score), 1);
close(f.svmScore(V, [1, 1], [1, -1], [1, 0], 1), 0, 1e-12); assert.equal(f.sign(0), 1);
assert.throws(() => f.svmScore(V, [1, 1], [1, -1], [0.5, 0], 0));
// Largos distintos o vacíos: debe rechazarse (antes no se validaba)
assert.throws(() => f.svmScore(V, [1], [1, -1], [0.5, 0], 1));
assert.throws(() => f.svmScore(V, [1, 1], [1], [0.5, 0], 1));
assert.throws(() => f.svmScore([...V, [1, 1]], [1, 1], [1, -1], [0.5, 0], 1));
assert.throws(() => f.svmScore([], [], [], [0.5, 0], 1));

// Validación de los controles
assert.equal(f.validateRange(1, 0, 2, "x"), "");
for (const bad of [NaN, Infinity, -1, 3, "a", null]) assert.notEqual(f.validateRange(bad, 0, 2, "x"), "");

console.log("formulas.test.js: OK");
