"""HAR: pronóstico de volatilidad (manual 5.1). Siempre ESTIMACIÓN.

    RV(t+1) = c + b_d*RV_día + b_w*RV_semana + b_m*RV_mes

Sin datos intradía, RV se aproxima con Parkinson (máximo y mínimo del día).
Se ajusta con el pasado, se prueba fuera de muestra y se compara contra
"mañana = hoy". La comparación contra GARCH todavía NO está implementada.
"""

from __future__ import annotations

import math

WEEK, MONTH = 5, 22
MIN_DAYS = 120
MAX_DAYS = 5000


def parkinson(highs: list[float], lows: list[float]) -> list[float] | None:
    """Varianza diaria aproximada: ln(H/L)^2 / (4 ln 2)."""
    if len(highs) != len(lows) or any(
        not (math.isfinite(h) and math.isfinite(l) and h >= l > 0) for h, l in zip(highs, lows)
    ):
        return None
    return [math.log(h / l) ** 2 / (4 * math.log(2)) for h, l in zip(highs, lows)]


def _solve(a: list[list[float]], b: list[float]) -> list[float] | None:
    """Eliminación de Gauss con pivoteo parcial. None si la matriz es singular."""
    n = len(b)
    m = [row[:] + [b[i]] for i, row in enumerate(a)]
    for col in range(n):
        pivot = max(range(col, n), key=lambda r: abs(m[r][col]))
        if abs(m[pivot][col]) < 1e-10:
            return None
        m[col], m[pivot] = m[pivot], m[col]
        for r in range(col + 1, n):
            f = m[r][col] / m[col][col]
            m[r] = [x - f * y for x, y in zip(m[r], m[col])]
    x = [0.0] * n
    for i in range(n - 1, -1, -1):
        x[i] = (m[i][n] - sum(m[i][j] * x[j] for j in range(i + 1, n))) / m[i][i]
    return x


def _features(rv: list[float], t: int) -> list[float]:
    """Solo usa datos hasta t inclusive: sin fuga de futuro."""
    return [1.0, rv[t], sum(rv[t - WEEK + 1 : t + 1]) / WEEK, sum(rv[t - MONTH + 1 : t + 1]) / MONTH]


def _errors(predicted: list[float], actual: list[float]) -> dict[str, float]:
    diff = [p - a for p, a in zip(predicted, actual)]
    return {
        "mae": sum(abs(d) for d in diff) / len(diff),
        "rmse": math.sqrt(sum(d * d for d in diff) / len(diff)),
    }


def evaluate_har(rv: list[float], train_fraction: float = 0.7) -> dict | None:
    """Ajusta con la primera parte y mide en el resto. None si no se puede."""
    if not MIN_DAYS <= len(rv) <= MAX_DAYS or not 0.5 <= train_fraction <= 0.9:
        return None
    if any(not math.isfinite(v) or v < 0 for v in rv):
        return None
    cut = int(len(rv) * train_fraction)
    scale = sum(rv[:cut]) / cut  # se escala para que el sistema esté bien condicionado
    if scale <= 0:
        return None
    s = [v / scale for v in rv]
    xs = [_features(s, t) for t in range(MONTH - 1, cut - 1)]
    ys = [s[t + 1] for t in range(MONTH - 1, cut - 1)]
    coef = _solve(
        [[sum(x[i] * x[j] for x in xs) for j in range(4)] for i in range(4)],
        [sum(x[i] * y for x, y in zip(xs, ys)) for i in range(4)],
    )
    if coef is None:
        return None
    test = range(cut - 1, len(rv) - 1)
    predicted = [max(0.0, sum(c * f for c, f in zip(coef, _features(s, t)))) * scale for t in test]
    actual = [rv[t + 1] for t in test]
    naive = [rv[t] for t in test]
    har, base = _errors(predicted, actual), _errors(naive, actual)
    return {
        "coeficientes": {"c": coef[0] * scale, "b_d": coef[1], "b_w": coef[2], "b_m": coef[3]},
        "predicho": predicted,
        "real": actual,
        "har": har,
        "ingenuo": base,
        "le_gana_al_ingenuo": har["rmse"] < base["rmse"],
    }
