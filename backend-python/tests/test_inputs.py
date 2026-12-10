"""Entradas malas en cada función de los modelos de los módulos 0 y 1."""
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from models import knn, linear, logistic, neuron, pca  # noqa: E402

NAN, INF = float("nan"), float("inf")
POINTS, LABELS = [[0, 0], [1, 1], [2, 2]], ["a", "a", "b"]

CALLS = {
    "neuron": lambda v: neuron.neuron([0.5, v], [1, 1], 0),
    "neuron_bias": lambda v: neuron.neuron([0.5], [1], v),
    "logistic": logistic.logistic,
    "predict_proba": lambda v: logistic.predict_proba([v, 1], [1, 1], 0),
    "fit_line": lambda v: linear.fit_line([0, 1, 2], [0, v, 2]),
    "line_predict": lambda v: linear.predict(1, 0, [v]),
    "mse": lambda v: linear.mse([0, 1], [0, v], 1, 0),
    "gradient_theta": lambda v: linear.gradient_descent(lambda t: 2 * t, v, 0.1, 3),
    "gradient_rate": lambda v: linear.gradient_descent(lambda t: 2 * t, 1, v, 3),
    "knn_point": lambda v: knn.predict([[0, v], [1, 1]], ["a", "b"], [0, 0], 1),
    "knn_query": lambda v: knn.predict(POINTS, LABELS, [v, 0], 1),
    "pca": lambda v: pca.top_component([[v, 0], [0, 1]]),
    "project": lambda v: pca.project([v, 0], [0, 0], [1, 0]),
}


@pytest.mark.parametrize("bad", [NAN, INF, -INF])
@pytest.mark.parametrize("name", sorted(CALLS))
def test_non_finite_values_are_rejected(name, bad):
    with pytest.raises(ValueError):
        CALLS[name](bad)


@pytest.mark.parametrize("call", [
    lambda: neuron.neuron([], [], 0),
    lambda: logistic.predict_proba([], [], 0),
    lambda: linear.fit_line([], []),
    lambda: linear.fit_line([1, 1], [1, 2]),
    lambda: knn.predict([], [], [0], 1),
    lambda: knn.predict(POINTS, LABELS, [0, 0], 0),
    lambda: knn.predict(POINTS, LABELS, [0, 0], 4),
    lambda: knn.predict(POINTS, LABELS, [0], 1),
    lambda: pca.top_component([]),
    lambda: pca.project([], [], []),
])
def test_empty_or_mismatched_inputs_are_rejected(call):
    with pytest.raises(ValueError):
        call()


@pytest.mark.parametrize("call", [
    lambda: linear.fit_line([0, 1], [-1e308, 1e308]),
    lambda: linear.mse([0, 1], [1e308, -1e308], 1, 0),
])
def test_overflow_is_reported_instead_of_returning_nan(call):
    with pytest.raises(ValueError):
        call()


def test_huge_but_finite_values_stay_finite():
    assert neuron.neuron([1], [1e308], 0)[1] == 1.0
    assert np.isfinite(logistic.logistic(-1e308))
