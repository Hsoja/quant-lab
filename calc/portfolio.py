"""Cartera: HRP vs mínima varianza (Markowitz) vs peso igual (manual, módulo 4).

Todo es SIMULACIÓN. La comparación es fuera de muestra: los pesos se calculan
solo con datos anteriores al periodo en que se miden. No incluye comisiones,
impuestos ni deslizamiento. Solo posiciones largas (sin ventas en corto).
"""

from __future__ import annotations

import math

from calc.risk import PERIODS_PER_YEAR, max_drawdown, sharpe, simple_returns, sortino

MAX_ASSETS = 20


def covariance(returns: list[list[float]]) -> list[list[float]]:
    """Covarianza muestral. `returns` es una lista por activo, todas del mismo largo."""
    n = len(returns[0])
    means = [sum(r) / n for r in returns]
    return [
        [
            sum((a - means[i]) * (b - means[j]) for a, b in zip(returns[i], returns[j])) / (n - 1)
            for j in range(len(returns))
        ]
        for i in range(len(returns))
    ]


def correlation(cov: list[list[float]]) -> list[list[float]]:
    size = len(cov)
    return [
        [max(-1.0, min(1.0, cov[i][j] / math.sqrt(cov[i][i] * cov[j][j]))) for j in range(size)]
        for i in range(size)
    ]


def equal_weights(cov: list[list[float]]) -> list[float]:
    return [1 / len(cov)] * len(cov)


def _project_simplex(v: list[float]) -> list[float]:
    """Proyección a pesos >= 0 que suman 1."""
    total, theta = 0.0, 0.0
    for k, value in enumerate(sorted(v, reverse=True), start=1):
        total += value
        candidate = (total - 1) / k
        if value - candidate > 0:
            theta = candidate
    return [max(x - theta, 0.0) for x in v]


def min_variance_weights(cov: list[list[float]], iterations: int = 5000) -> list[float]:
    """Markowitz de mínima varianza, largo solamente (gradiente proyectado)."""
    size = len(cov)
    # La norma infinito acota el mayor autovalor: paso seguro.
    step = 1 / (2 * max(sum(abs(x) for x in row) for row in cov))
    w = [1 / size] * size
    for _ in range(iterations):
        grad = [2 * sum(cov[i][j] * w[j] for j in range(size)) for i in range(size)]
        w = _project_simplex([w[i] - step * grad[i] for i in range(size)])
    return w


def cluster_tree(corr: list[list[float]]) -> tuple[list[int], list[dict]]:
    """Agrupación jerárquica de enlace simple: (orden casi diagonal, uniones del dendrograma)."""
    size = len(corr)
    dist = [[math.sqrt(max(0.0, (1 - corr[i][j]) / 2)) for j in range(size)] for i in range(size)]
    clusters = [[i] for i in range(size)]
    merges = []
    while len(clusters) > 1:
        a, b = min(
            ((x, y) for x in range(len(clusters)) for y in range(x + 1, len(clusters))),
            key=lambda pair: min(dist[i][j] for i in clusters[pair[0]] for j in clusters[pair[1]]),
        )
        merges.append({"a": clusters[a], "b": clusters[b],
                       "distancia": min(dist[i][j] for i in clusters[a] for j in clusters[b])})
        merged = clusters[a] + clusters[b]
        clusters = [c for k, c in enumerate(clusters) if k not in (a, b)] + [merged]
    return clusters[0], merges


def cluster_order(corr: list[list[float]]) -> list[int]:
    """Orden casi diagonal."""
    return cluster_tree(corr)[0]


def _cluster_variance(cov: list[list[float]], items: list[int]) -> float:
    inv = [1 / cov[i][i] for i in items]
    total = sum(inv)
    w = [x / total for x in inv]
    return sum(w[a] * w[b] * cov[i][j] for a, i in enumerate(items) for b, j in enumerate(items))


def hrp_weights(cov: list[list[float]]) -> list[float]:
    """Hierarchical Risk Parity (López de Prado): no invierte la matriz."""
    weights = [1.0] * len(cov)
    pending = [cluster_order(correlation(cov))]
    while pending:
        items = pending.pop()
        if len(items) < 2:
            continue
        left, right = items[: len(items) // 2], items[len(items) // 2 :]
        var_left, var_right = _cluster_variance(cov, left), _cluster_variance(cov, right)
        alpha = 1 - var_left / (var_left + var_right)
        for i in left:
            weights[i] *= alpha
        for i in right:
            weights[i] *= 1 - alpha
        pending += [left, right]
    return weights


METHODS = {"hrp": hrp_weights, "markowitz": min_variance_weights, "igual": equal_weights}


def compare(prices: dict[str, list[float]], lookback: int = 120, step: int = 21,
            rf_annual: float = 0.0) -> dict | None:
    """Backtest walk-forward de los tres métodos sobre las mismas fechas.

    None si los datos no alcanzan, las series no miden lo mismo o alguna no varía.
    """
    names = list(prices)
    if not 2 <= len(names) <= MAX_ASSETS or len({len(p) for p in prices.values()}) != 1:
        return None
    rets = [simple_returns(prices[n]) for n in names]
    if any(r is None for r in rets):
        return None
    total = len(rets[0])
    if lookback < 30 or step < 1 or total < lookback + step:
        return None

    out: dict[str, dict] = {}
    for method, weigh in METHODS.items():
        series: list[float] = []
        turnovers: list[float] = []
        previous: list[float] | None = None
        weights: list[float] = []
        for start in range(lookback, total, step):
            cov = covariance([r[start - lookback : start] for r in rets])
            if any(cov[i][i] < 1e-12 for i in range(len(names))):
                return None
            weights = weigh(cov)
            if previous is not None:
                turnovers.append(sum(abs(a - b) for a, b in zip(weights, previous)) / 2)
            # Pesos constantes hasta el siguiente rebalanceo.
            for t in range(start, min(start + step, total)):
                series.append(sum(w * r[t] for w, r in zip(weights, rets)))
            previous = weights
        value = [1.0]
        for r in series:
            value.append(value[-1] * (1 + r))
        mean = sum(series) / len(series)
        var = sum((r - mean) ** 2 for r in series) / (len(series) - 1) if len(series) > 1 else 0.0
        out[method] = {
            "pesos_actuales": dict(zip(names, weights)),
            "retorno_total": value[-1] - 1,
            "volatilidad": math.sqrt(var * PERIODS_PER_YEAR),
            "sharpe": sharpe(series, rf_annual),
            "sortino": sortino(series, rf_annual),
            "max_drawdown": max_drawdown(value),
            "rotacion": sum(turnovers) / len(turnovers) if turnovers else 0.0,
            "dias_fuera_de_muestra": len(series),
        }
    return out
