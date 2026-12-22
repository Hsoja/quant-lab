import math
import random

import pytest

from calc import copula, har, portfolio, risk


def series(seed, n=300, vol=0.01, common=None, beta=0.0):
    rng = random.Random(seed)
    prices = [100.0]
    for t in range(n):
        shock = rng.gauss(0, vol) + (beta * common[t] if common else 0.0)
        prices.append(prices[-1] * (1 + shock))
    return prices


def test_max_drawdown_by_hand():
    assert risk.max_drawdown([100, 120, 90, 130]) == pytest.approx(0.25)


def test_sharpe_and_sortino_by_hand():
    r = [0.02, -0.01, 0.02, -0.01]
    assert risk.sharpe(r) == pytest.approx(0.005 / math.sqrt(0.0003) * math.sqrt(252))
    assert risk.sortino(r) == pytest.approx(0.005 / math.sqrt(0.00005) * math.sqrt(252))


@pytest.mark.parametrize("bad", [[], [1.0] * 10, [1.0] * 40 + [0.0], [1.0] * 40 + [float("nan")]])
def test_bad_prices_give_none(bad):
    assert risk.simple_returns(bad) is None


def test_flat_series_has_no_sharpe():
    assert risk.sharpe([0.0] * 40) is None


def test_hrp_two_assets_is_inverse_variance():
    assert portfolio.hrp_weights([[0.04, 0.0], [0.0, 0.01]]) == pytest.approx([0.2, 0.8])


def test_min_variance_two_assets():
    assert portfolio.min_variance_weights([[0.04, 0.0], [0.0, 0.01]]) == pytest.approx([0.2, 0.8], abs=1e-4)


def test_compare_is_out_of_sample_and_weights_sum_to_one():
    prices = {"A": series(1), "B": series(2, vol=0.02), "C": series(3, vol=0.015)}
    result = portfolio.compare(prices)
    assert set(result) == {"hrp", "markowitz", "igual"}
    for row in result.values():
        assert sum(row["pesos_actuales"].values()) == pytest.approx(1)
        assert min(row["pesos_actuales"].values()) >= 0
        assert row["dias_fuera_de_muestra"] == 180
    assert result["igual"]["rotacion"] == 0


def test_compare_rejects_uneven_or_flat_series():
    assert portfolio.compare({"A": series(1), "B": series(2, n=200)}) is None
    assert portfolio.compare({"A": series(1), "B": [100.0] * 301}) is None


def test_har_recovers_a_predictable_process_and_beats_naive():
    rng = random.Random(7)
    rv = [1e-4]
    for _ in range(499):
        rv.append(max(1e-6, 5e-5 + 0.5 * rv[-1] + rng.gauss(0, 2e-5)))
    result = har.evaluate_har(rv)
    assert result["le_gana_al_ingenuo"]
    assert len(result["predicho"]) == len(result["real"])


def test_har_rejects_short_or_invalid_input():
    assert har.evaluate_har([1e-4] * 50) is None
    assert har.parkinson([10.0], [11.0]) is None


def test_t_distribution_reference_values():
    assert copula.t_cdf(2.0, 1) == pytest.approx(0.5 + math.atan(2) / math.pi)
    assert copula.t_ppf(0.975, 10) == pytest.approx(2.228139, abs=1e-5)


def test_tail_dependence_identical_vs_independent():
    rng = random.Random(3)
    x = [rng.gauss(0, 1) for _ in range(300)]
    y = [rng.gauss(0, 1) for _ in range(300)]
    same = copula.tail_dependence(x, list(x))
    apart = copula.tail_dependence(x, y)
    assert same["caen_juntos"] == 1 and same["lambda_l_t"] > 0.8
    assert apart["caen_juntos"] < 0.4 and apart["lambda_l_t"] < same["lambda_l_t"]


def test_tail_dependence_rejects_bad_input():
    assert copula.tail_dependence([1.0] * 200, [2.0] * 200) is None
    assert copula.tail_dependence([1.0, 2.0], [1.0, 2.0]) is None
