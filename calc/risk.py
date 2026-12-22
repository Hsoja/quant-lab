"""Métricas de riesgo sobre series de precios (manual, módulo 2).

Todo resultado es ESTIMACIÓN sobre el pasado, no una predicción. Si la entrada
no sirve (pocos datos, precios <= 0, NaN), la función devuelve None: nunca se
rellena con 0.
"""

from __future__ import annotations

import math

PERIODS_PER_YEAR = 252
MIN_RETURNS = 30
MAX_POINTS = 5000


def valid_prices(prices: list[float]) -> bool:
    return (
        MIN_RETURNS < len(prices) <= MAX_POINTS
        and all(isinstance(p, (int, float)) and math.isfinite(p) and p > 0 for p in prices)
    )


def simple_returns(prices: list[float]) -> list[float] | None:
    if not valid_prices(prices):
        return None
    return [b / a - 1 for a, b in zip(prices, prices[1:])]


def sharpe(returns: list[float], rf_annual: float = 0.0) -> float | None:
    """(media del exceso / desviación muestral) anualizado. None si no hay variación."""
    if len(returns) < 2:
        return None
    excess = [r - rf_annual / PERIODS_PER_YEAR for r in returns]
    mean = sum(excess) / len(excess)
    std = math.sqrt(sum((x - mean) ** 2 for x in excess) / (len(excess) - 1))
    if std < 1e-12:
        return None
    return mean / std * math.sqrt(PERIODS_PER_YEAR)


def sortino(returns: list[float], rf_annual: float = 0.0) -> float | None:
    """Como Sharpe, pero solo castiga las bajadas (objetivo: la tasa libre de riesgo)."""
    if len(returns) < 2:
        return None
    excess = [r - rf_annual / PERIODS_PER_YEAR for r in returns]
    downside = math.sqrt(sum(min(x, 0.0) ** 2 for x in excess) / len(excess))
    if downside < 1e-12:
        return None
    return sum(excess) / len(excess) / downside * math.sqrt(PERIODS_PER_YEAR)


def max_drawdown(prices: list[float]) -> float | None:
    """Peor caída de pico a valle, como fracción positiva (0.25 = -25 %)."""
    if not prices or any(not math.isfinite(p) or p <= 0 for p in prices):
        return None
    peak, worst = prices[0], 0.0
    for p in prices:
        peak = max(peak, p)
        worst = max(worst, 1 - p / peak)
    return worst
