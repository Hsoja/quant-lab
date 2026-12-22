import math
import random

import pytest

from calc.bonds import evaluate_bond
from calc.garch import compare_with_har, fit


def garch_sample(seed=11, n=600, alpha=0.1, beta=0.85, mean_var=1e-4):
    rng, h, returns, ranges = random.Random(seed), mean_var, [], []
    for _ in range(n):
        r = math.sqrt(h) * rng.gauss(0, 1)
        returns.append(r)
        ranges.append(h * (0.5 + rng.random()))
        h = mean_var * (1 - alpha - beta) + alpha * r * r + beta * h
    return ranges, returns


def test_fit_finds_persistence_close_to_the_true_one():
    _, returns = garch_sample(n=2000)
    alpha, beta, _ = fit(returns)
    assert alpha + beta == pytest.approx(0.95, abs=0.05)


def test_compare_reports_the_lowest_error():
    rv, returns = garch_sample()
    result = compare_with_har(rv, returns)
    errors = {k: result[k]["rmse"] for k in ("har", "garch", "ingenuo")}
    assert result["mejor"] == min(errors, key=errors.get)


def test_no_future_leak_in_the_fit():
    rv, returns = garch_sample()
    changed = returns[:-50] + [0.2] * 50
    assert compare_with_har(rv, returns)["alpha"] == compare_with_har(rv, changed)["alpha"]


def test_compare_rejects_bad_input():
    rv, returns = garch_sample()
    assert compare_with_har(rv, returns[:-1]) is None
    assert compare_with_har(rv, [float("nan")] * len(rv)) is None


def test_par_bond_yields_its_coupon():
    result = evaluate_bond(1000, 1000, 0.05, 10)
    assert result.ytm == pytest.approx(0.05)
    assert result.modificada == pytest.approx(result.macaulay / 1.025)


def test_zero_coupon_duration_is_its_maturity():
    result = evaluate_bond(1000 / 1.04**5, 1000, 0.0, 5, freq=1)
    assert result.ytm == pytest.approx(0.04)
    assert result.macaulay == pytest.approx(5)


@pytest.mark.parametrize("args", [(0, 1000, 0.05, 10), (1000, 1000, float("nan"), 10),
                                  (1000, 1000, 0.05, 10.3), (1e-3, 1000, 0.05, 1)])
def test_bad_bond_input_gives_none(args):
    assert evaluate_bond(*args) is None
