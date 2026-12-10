import math
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from models.logistic import logistic, predict_proba  # noqa: E402


def test_logistic_values():
    assert logistic(0) == pytest.approx(0.5)
    assert logistic(2) == pytest.approx(0.8808, abs=0.0001)
    assert logistic(1.35) == pytest.approx(0.7941, abs=0.0001)


def test_logistic_extremes_are_stable():
    assert logistic(1000) == pytest.approx(1.0)
    assert logistic(-1000) == pytest.approx(0.0)


@pytest.mark.parametrize("z", [math.nan, math.inf, -math.inf])
def test_logistic_invalid_z(z):
    with pytest.raises(ValueError):
        logistic(z)


def test_predict_proba():
    assert predict_proba([0.9, 0.7, 0.2], [2.5, 2.0, -3.5], -1.6) == pytest.approx(0.794, abs=0.001)
    with pytest.raises(ValueError):
        predict_proba([1, 2], [1], 0)
    with pytest.raises(ValueError):
        predict_proba([1, 2], [1, 2], math.nan)
