"""Ejemplos numéricos de las 5 tarjetas estáticas (🧪 valores simulados, replicables a mano).

Las funciones mínimas viven aquí para fijar el número esperado; PCA está en models/pca.py.
Convención: sign(0) = +1.
"""
import math
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from models.neuron import sigmoid  # noqa: E402
from models.pca import project, top_component  # noqa: E402


def sign(value):
    """sign(0) = +1 (convención documentada)."""
    return 1 if value >= 0 else -1


def _finite(*arrays):
    for a in arrays:
        if not np.all(np.isfinite(np.asarray(a, dtype=float))):
            raise ValueError("NaN or inf is not allowed")


# --- Naive Bayes: P(C|x) ∝ P(C) ∏ P(xi|C) ---
def naive_bayes(priors, likelihoods):
    """priors: {clase: P(C)}; likelihoods: {clase: [P(xi|C), ...]}. Devuelve P(C|x) normalizada."""
    for c, p in priors.items():
        probs = [p, *likelihoods[c]]
        _finite(probs)
        if any(not 0 <= q <= 1 for q in probs):
            raise ValueError("probabilities must be between 0 and 1")
    raw = {c: priors[c] * math.prod(likelihoods[c]) for c in priors}
    total = sum(raw.values())
    if total == 0:
        raise ValueError("all classes have probability 0")
    return {c: v / total for c, v in raw.items()}


def test_naive_bayes_spam_example():
    post = naive_bayes({"spam": 0.4, "ham": 0.6},
                       {"spam": [0.5, 0.1], "ham": [0.05, 0.4]})  # gratis, reunión
    assert 0.4 * 0.5 * 0.1 == pytest.approx(0.02)   # a mano: spam sin normalizar
    assert 0.6 * 0.05 * 0.4 == pytest.approx(0.012)  # a mano: ham sin normalizar
    assert post["spam"] == pytest.approx(0.625)
    assert post["ham"] == pytest.approx(0.375)
    assert sum(post.values()) == pytest.approx(1.0)


def test_naive_bayes_invalid():
    with pytest.raises(ValueError):
        naive_bayes({"a": 1.2}, {"a": [0.5]})
    with pytest.raises(ValueError):
        naive_bayes({"a": 0.0}, {"a": [0.5]})
    with pytest.raises(ValueError):
        naive_bayes({"a": math.nan}, {"a": [0.5]})


# --- Perceptron: f(x) = sign(sum wi xi + w0) ---
def perceptron(x, w, w0):
    _finite(x, w, [w0])
    if len(x) != len(w) or len(x) == 0:
        raise ValueError("x and w must be non-empty and have the same length")
    return sign(float(np.dot(w, x) + w0))


def test_perceptron_and_gate():
    assert perceptron([1, 1], [1, 1], -1.5) == 1    # 1 + 1 - 1.5 = 0.5
    assert perceptron([1, 0], [1, 1], -1.5) == -1   # 1 + 0 - 1.5 = -0.5


def test_perceptron_sign_zero_is_plus_one():
    assert perceptron([1, 1], [1, 1], -2.0) == 1    # suma exacta 0 → +1


def test_perceptron_invalid():
    with pytest.raises(ValueError):
        perceptron([1], [1, 1], 0)
    with pytest.raises(ValueError):
        perceptron([math.nan, 1], [1, 1], 0)


# --- Neural Network: f(x) = σ(sum wi xi + b) por capa ---
def layer(x, weights, biases):
    _finite(x, weights, biases)
    return sigmoid(np.asarray(weights, dtype=float) @ np.asarray(x, dtype=float) + np.asarray(biases, dtype=float))


def test_neural_network_two_layers():
    hidden = layer([1, 1], [[1, 1], [1, -2]], [-1, 0])
    assert hidden == pytest.approx([0.7311, 0.2689], abs=0.0001)   # σ(1) y σ(-1)
    z = 3 * hidden[0] + 1 * hidden[1] - 1
    assert z == pytest.approx(1.4621, abs=0.0001)
    out = layer(hidden, [[3, 1]], [-1])
    assert out[0] == pytest.approx(0.8119, abs=0.0001)


def test_neural_network_invalid():
    with pytest.raises(ValueError):
        layer([math.inf, 1], [[1, 1]], [0])


# --- PCA: A v = λ v, f(x) = v^T (x - x̄) ---
def test_pca_example():
    cov = [[2, 1], [1, 2]]
    lam, v = top_component(cov)
    assert lam == pytest.approx(3.0)
    assert v == pytest.approx([1 / math.sqrt(2), 1 / math.sqrt(2)])
    assert np.asarray(cov) @ v == pytest.approx(lam * v)          # A v = λ v
    assert project([3, 2], [1, 1], v) == pytest.approx(2.1213, abs=0.0001)  # 3/√2


def test_pca_invalid():
    with pytest.raises(ValueError):
        top_component([[1, 2], [3, 4]])      # no simétrica
    with pytest.raises(ValueError):
        top_component([[1, 2, 3]])           # no cuadrada
    with pytest.raises(ValueError):
        project([1, 2], [1], [1, 0])


# --- SVM: f(x) = sign(sum αi yi K(xi,x) + b), kernel RBF ---
def rbf(a, b, sigma):
    return math.exp(-float(np.sum((np.asarray(a, float) - np.asarray(b, float)) ** 2)) / (2 * sigma ** 2))


def svm_score(vectors, alphas, ys, x, sigma, b=0.0):
    """Ilustrativo: los α vienen dados, no se entrenó ningún SVM."""
    _finite(vectors, alphas, ys, x, [sigma, b])
    if sigma <= 0:
        raise ValueError("sigma must be > 0")
    if not (len(vectors) == len(alphas) == len(ys) > 0):
        raise ValueError("vectors, alphas and ys must be non-empty and have the same length")
    return sum(a * y * rbf(v, x, sigma) for v, a, y in zip(vectors, alphas, ys)) + b


VECTORS, ALPHAS, YS = [[0, 0], [2, 0]], [1, 1], [1, -1]


def test_svm_rbf_example():
    assert rbf([0, 0], [0.5, 0], 1) == pytest.approx(0.8825, abs=0.0001)
    assert rbf([2, 0], [0.5, 0], 1) == pytest.approx(0.3247, abs=0.0001)
    f = svm_score(VECTORS, ALPHAS, YS, [0.5, 0], 1)
    assert f == pytest.approx(0.5578, abs=0.0001)
    assert sign(f) == 1


def test_svm_sign_zero_is_plus_one():
    f = svm_score(VECTORS, ALPHAS, YS, [1, 0], 1)   # punto medio: K1 = K2
    assert f == pytest.approx(0.0)
    assert sign(f) == 1


def test_svm_invalid():
    with pytest.raises(ValueError):
        svm_score(VECTORS, ALPHAS, YS, [0.5, 0], 0)


# --- Frontend de la Fase 2: paridad JS ↔ Python y fórmulas exactas del Manual ---
import json  # noqa: E402
import re  # noqa: E402
import shutil  # noqa: E402
import subprocess  # noqa: E402

from models.knn import distances as py_distances, predict as py_knn  # noqa: E402
from models.linear import fit_line, gradient_descent, mse  # noqa: E402
from models.logistic import logistic as py_logistic  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
FORMULAS_JS = ROOT / "frontend" / "js" / "formulas.js"
HAS_NODE = shutil.which("node") is not None


def _node(expr):
    code = f"const f=require(process.argv[1]);console.log(JSON.stringify({expr}))"
    out = subprocess.run(["node", "-e", code, str(FORMULAS_JS)], capture_output=True, text=True, encoding="utf-8", check=True).stdout
    return json.loads(out)


@pytest.mark.skipif(not HAS_NODE, reason="node not installed")
def test_js_matches_python_models():
    js = _node("""({
      line: f.fitLine([0,1,2],[1,3,5]),
      mse: f.lineMse([0,1,2],[1,3,6],1.5,1.1666666666666667),
      logistic: [0,2,1.35].map(f.logistic),
      knn3: f.knnPredict(f.KNN_POINTS,f.KNN_LABELS,[0,0],3),
      knn5: f.knnPredict(f.KNN_POINTS,f.KNN_LABELS,[0,0],5),
      gd: f.gradientDescent(f.quadraticGradient,1,0.1,3).path,
      pca: f.pcaTop([[2,1],[1,2]]),
      proj: f.pcaProject([3,2],[1,1],[Math.SQRT1_2,Math.SQRT1_2]),
      nb: f.naiveBayes({spam:0.4,ham:0.6},{spam:[0.5,0.1],ham:[0.05,0.4]}),
      nn: f.layer(f.layer([1,1],[[1,1],[1,-2]],[-1,0]),[[3,1]],[-1]),
      svm: f.svmScore([[0,0],[2,0]],[1,1],[1,-1],[0.5,0],1)
    })""")
    slope, intercept = fit_line([0, 1, 2], [1, 3, 5])
    assert js["line"]["slope"] == pytest.approx(slope) and js["line"]["intercept"] == pytest.approx(intercept)
    assert js["mse"] == pytest.approx(mse([0, 1, 2], [1, 3, 6], 1.5, 1.1666666666666667))
    assert js["logistic"] == pytest.approx([py_logistic(z) for z in (0, 2, 1.35)])
    points = [[1, 0], [0, 2], [3, 0], [0, -4], [-5, 0]]
    labels = ["A", "A", "B", "B", "B"]
    assert js["knn3"]["label"] == py_knn(points, labels, [0, 0], 3)
    assert js["knn5"]["label"] == py_knn(points, labels, [0, 0], 5)
    assert js["knn3"]["distances"] == pytest.approx(list(py_distances(points, [0, 0])))
    assert js["gd"] == pytest.approx([float(t) for t in gradient_descent(lambda t: 2 * t, 1.0, 0.1, 3)])
    lam, v = top_component([[2, 1], [1, 2]])
    assert js["pca"]["lambda"] == pytest.approx(lam) and js["pca"]["v"] == pytest.approx(list(v))
    assert js["proj"] == pytest.approx(project([3, 2], [1, 1], v))
    post = naive_bayes({"spam": 0.4, "ham": 0.6}, {"spam": [0.5, 0.1], "ham": [0.05, 0.4]})
    assert js["nb"] == pytest.approx(post)
    hidden = layer([1, 1], [[1, 1], [1, -2]], [-1, 0])
    assert js["nn"] == pytest.approx(list(layer(hidden, [[3, 1]], [-1])))
    assert js["svm"] == pytest.approx(svm_score(VECTORS, ALPHAS, YS, [0.5, 0], 1))


@pytest.mark.skipif(not HAS_NODE, reason="node not installed")
def test_node_formulas_test_passes():
    subprocess.run(["node", str(ROOT / "frontend" / "js" / "formulas.test.js")], check=True)


def _manual_formulas():
    """Fórmulas de la sección 2 del Manual (docs/temario.md), tal como están escritas."""
    text = (ROOT / "docs" / "temario.md").read_text(encoding="utf-8")
    block = text.split("Fórmulas exactas:")[1].split("### Video 3")[0]
    return dict(re.findall(r"^- ([^:]+): (.+)$", block, flags=re.MULTILINE))


def test_cards_use_exact_manual_formulas():
    manual = _manual_formulas()
    assert len(manual) == 9
    html = (ROOT / "frontend" / "formulas.html").read_text(encoding="utf-8")
    cards = re.findall(r'<h2 id="t-[a-z]+">([^<]+)</h2>.*?<p class="formula">([^<]+)</p>', html, flags=re.DOTALL)
    assert len(cards) == 9
    for name, formula in cards:
        assert manual[name].strip() == formula.strip(), f"{name}: la fórmula no coincide con el Manual"


def test_cards_are_marked_illustrative_and_have_required_parts():
    html = (ROOT / "frontend" / "formulas.html").read_text(encoding="utf-8")
    articles = re.findall(r"<article.*?</article>", html, flags=re.DOTALL)
    assert len(articles) == 9
    for card in articles:
        for part in ("Tipo:", "Analogía:", "Cuándo usarlo:", "🧪 Ejemplo ilustrativo", 'class="try"'):
            assert part in card
    assert html.count('id="p-') == 9 and len(re.findall(r'class="try-panel" hidden', html)) == 9


@pytest.mark.parametrize("vectors,alphas,ys", [
    (VECTORS, [1], YS),            # faltan alphas
    (VECTORS, ALPHAS, [1]),        # faltan etiquetas
    (VECTORS + [[1, 1]], ALPHAS, YS),  # sobra un vector
    ([], [], []),                  # vacío
])
def test_svm_score_rejects_mismatched_lengths(vectors, alphas, ys):
    with pytest.raises(ValueError):
        svm_score(vectors, alphas, ys, [0.5, 0], 1)
