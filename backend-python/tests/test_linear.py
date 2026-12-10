import math
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from models.linear import fit_line, gradient_descent, mse, predict  # noqa: E402


def test_fit_line_exact_points():
    slope, intercept = fit_line([0, 1, 2], [1, 3, 5])
    assert slope == pytest.approx(2.0)
    assert intercept == pytest.approx(1.0)
    assert mse([0, 1, 2], [1, 3, 5], slope, intercept) == pytest.approx(0.0)
    assert predict(slope, intercept, 3) == pytest.approx(7.0)


@pytest.mark.parametrize("x,y", [([1], [1]), ([], []), ([1, 2], [1]), ([1, 1, 1], [1, 2, 3]),
                                 ([0, math.nan], [1, 2]), ([0, 1], [math.inf, 2])])
def test_fit_line_invalid(x, y):
    with pytest.raises(ValueError):
        fit_line(x, y)


def test_gradient_descent_quadratic():
    path = gradient_descent(lambda t: 2 * t, 1.0, 0.1, 3)
    assert [float(t) for t in path] == pytest.approx([1.0, 0.8, 0.64, 0.512])
    loss = [float(t) ** 2 for t in path]
    assert loss == pytest.approx([1.0, 0.64, 0.4096, 0.262144])
    assert all(a > b for a, b in zip(loss, loss[1:]))  # el error baja en cada paso


@pytest.mark.parametrize("lr", [0, -0.1, math.nan, math.inf])
def test_gradient_descent_invalid_lr(lr):
    with pytest.raises(ValueError):
        gradient_descent(lambda t: 2 * t, 1.0, lr, 3)


def test_gradient_descent_invalid_steps_and_divergence():
    with pytest.raises(ValueError):
        gradient_descent(lambda t: 2 * t, 1.0, 0.1, -1)
    with pytest.raises(ValueError):
        gradient_descent(lambda t: 2 * t, 1.0, 0.1, 2.5)
    with pytest.raises(ValueError):  # η demasiado grande: el valor explota
        gradient_descent(lambda t: 2 * t, 1.0, 1e200, 5)
