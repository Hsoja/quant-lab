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


VAR_MIN_RETURNS = 100  # con menos, el 5% peor son muy pocos días


def volatility(returns: list[float]) -> float | None:
    """Desviación muestral anualizada."""
    if len(returns) < MIN_RETURNS or not all(math.isfinite(r) for r in returns):
        return None
    mean = sum(returns) / len(returns)
    return math.sqrt(sum((r - mean) ** 2 for r in returns) / (len(returns) - 1) * PERIODS_PER_YEAR)


def var_cvar(returns: list[float]) -> dict | None:
    """VaR y CVaR históricos de un día al 95%, como pérdida positiva."""
    if len(returns) < VAR_MIN_RETURNS or not all(math.isfinite(r) for r in returns):
        return None
    tail = sorted(returns)[: len(returns) * 5 // 100]
    return {"var": max(0.0, -tail[-1]), "cvar": max(0.0, -sum(tail) / len(tail)), "dias_cola": len(tail)}


def beta(asset: list[float], market: list[float]) -> float | None:
    """Cuánto se mueve el activo por cada 1% de la serie de referencia."""
    n = len(asset)
    if n != len(market) or n < MIN_RETURNS or not all(math.isfinite(r) for r in asset + market):
        return None
    ma, mm = sum(asset) / n, sum(market) / n
    var = sum((m - mm) ** 2 for m in market)
    if var / (n - 1) < 1e-12:
        return None
    return sum((a - ma) * (m - mm) for a, m in zip(asset, market)) / var
