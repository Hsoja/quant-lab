"""Copula: ¿se estrellan juntos? (manual 5.2). Siempre ESTIMACIÓN.

Compara copula gaussiana contra t-copula. La gaussiana no tiene dependencia
de cola (lambda_L = 0); la t sí. rho sale de la tau de Kendall y los grados de
libertad se eligen por verosimilitud en una rejilla fija.
"""

from __future__ import annotations

import math
from statistics import NormalDist

MIN_OBSERVATIONS = 100
MAX_OBSERVATIONS = 1500
NU_GRID = (2, 3, 4, 5, 6, 8, 10, 15, 20, 30)


def _betacf(a: float, b: float, x: float) -> float:
    """Fracción continua de la beta incompleta (método de Lentz)."""
    tiny = 1e-300
    c, d = 1.0, 1 - (a + b) * x / (a + 1)
    d = 1 / (d if abs(d) > tiny else tiny)
    h = d
    for m in range(1, 200):
        for num in (
            m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m)),
            -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1)),
        ):
            d = 1 + num * d
            d = 1 / (d if abs(d) > tiny else tiny)
            c = 1 + num / c
            c = c if abs(c) > tiny else tiny
            h *= d * c
        if abs(d * c - 1) < 1e-12:
            break
    return h


def _betainc(a: float, b: float, x: float) -> float:
    if x <= 0 or x >= 1:
        return 0.0 if x <= 0 else 1.0
    front = math.exp(
        math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log(1 - x)
    )
    if x < (a + 1) / (a + b + 2):
        return front * _betacf(a, b, x) / a
    return 1 - front * _betacf(b, a, 1 - x) / b


def t_cdf(t: float, nu: float) -> float:
    tail = 0.5 * _betainc(nu / 2, 0.5, nu / (nu + t * t))
    return tail if t < 0 else 1 - tail


def t_ppf(p: float, nu: float) -> float:
    lo, hi = -1.0, 1.0
    while t_cdf(lo, nu) > p:
        lo *= 2
    while t_cdf(hi, nu) < p:
        hi *= 2
    for _ in range(60):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if t_cdf(mid, nu) < p else (lo, mid)
    return (lo + hi) / 2


def pseudo_observations(values: list[float]) -> list[float]:
    """Rango / (n + 1); empates reciben el rango promedio."""
    order = sorted(range(len(values)), key=values.__getitem__)
    ranks = [0.0] * len(values)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and values[order[j + 1]] == values[order[i]]:
            j += 1
        for k in range(i, j + 1):
            ranks[order[k]] = (i + j) / 2 + 1
        i = j + 1
    return [r / (len(values) + 1) for r in ranks]


def kendall_tau(x: list[float], y: list[float]) -> float:
    score = 0
    for i in range(len(x)):
        for j in range(i + 1, len(x)):
            prod = (x[i] - x[j]) * (y[i] - y[j])
            score += (prod > 0) - (prod < 0)
    return score / (len(x) * (len(x) - 1) / 2)


def _loglik_gaussian(u: list[float], v: list[float], rho: float) -> float:
    inv = NormalDist().inv_cdf
    total = 0.0
    for a, b in zip(map(inv, u), map(inv, v)):
        total += -0.5 * math.log(1 - rho**2) - (
            rho**2 * (a * a + b * b) - 2 * rho * a * b
        ) / (2 * (1 - rho**2))
    return total


def _loglik_t(u: list[float], v: list[float], rho: float, nu: float) -> float:
    const = math.lgamma((nu + 2) / 2) + math.lgamma(nu / 2) - 2 * math.lgamma((nu + 1) / 2)
    total = 0.0
    for p, q in zip(u, v):
        a, b = t_ppf(p, nu), t_ppf(q, nu)
        quad = (a * a - 2 * rho * a * b + b * b) / (nu * (1 - rho**2))
        total += (
            const - 0.5 * math.log(1 - rho**2) - (nu + 2) / 2 * math.log1p(quad)
            + (nu + 1) / 2 * (math.log1p(a * a / nu) + math.log1p(b * b / nu))
        )
    return total


def lambda_lower_t(rho: float, nu: float) -> float:
    return 2 * t_cdf(-math.sqrt((nu + 1) * (1 - rho) / (1 + rho)), nu + 1)


def tail_dependence(x: list[float], y: list[float], q: float = 0.05) -> dict | None:
    """x, y: retornos de dos activos en las mismas fechas. None si no sirven."""
    n = len(x)
    if n != len(y) or not MIN_OBSERVATIONS <= n <= MAX_OBSERVATIONS or not 0.01 <= q <= 0.25:
        return None
    if any(not math.isfinite(a) for a in x + y) or len(set(x)) < 10 or len(set(y)) < 10:
        return None
    u, v = pseudo_observations(x), pseudo_observations(y)
    rho = max(-0.99, min(0.99, math.sin(math.pi / 2 * kendall_tau(x, y))))
    fits = {nu: _loglik_t(u, v, rho, nu) for nu in NU_GRID}
    nu = max(fits, key=fits.__getitem__)
    gauss = _loglik_gaussian(u, v, rho)
    bad_x = [a <= q for a in u]
    together = sum(a and b <= q for a, b in zip(bad_x, v))
    return {
        "rho": rho,
        "nu": nu,
        "lambda_l_t": lambda_lower_t(rho, nu),
        "lambda_l_gauss": 0.0,
        "mejor": "t" if fits[nu] > gauss else "gaussiana",
        # De los peores días de x, en qué fracción y también estaba en sus peores.
        "caen_juntos": together / sum(bad_x) if any(bad_x) else None,
        "dias_malos": sum(bad_x),
    }


ALERT_LAMBDA = 0.25  # umbral elegido para este proyecto; no es una norma


def diversification_alert(returns: dict[str, list[float]], threshold: float = ALERT_LAMBDA) -> dict | None:
    """Alerta si el modelo (lambda_L) o lo observado (caen_juntos) llega al umbral.
    Todos los pares. None si alguno no se puede medir (no se asume que está bien)."""
    names = list(returns)
    if len(names) < 2:
        return None
    pairs = []
    for i, a in enumerate(names):
        for b in names[i + 1 :]:
            d = tail_dependence(returns[a], returns[b])
            if d is None:
                return None
            modelo = d["lambda_l_t"] >= threshold
            datos = d["caen_juntos"] is not None and d["caen_juntos"] >= threshold
            motivo = "modelo y datos" if modelo and datos else "modelo" if modelo else "datos" if datos else None
            pairs.append({"a": a, "b": b, "lambda_l_t": d["lambda_l_t"], "caen_juntos": d["caen_juntos"],
                          "dias_malos": d["dias_malos"], "alerta": modelo or datos, "motivo": motivo})
    return {"umbral": threshold, "pares": pairs, "alerta": any(p["alerta"] for p in pairs)}
