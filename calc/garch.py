"""GARCH(1,1) como segunda línea base para HAR (manual 5.1). ESTIMACIÓN.

    var(t+1) = omega + alpha*r(t)^2 + beta*var(t)

Con "variance targeting" (omega = var_media*(1-alpha-beta)) y una rejilla fija
de alpha y beta elegida por verosimilitud SOLO en el tramo de entrenamiento.
Es una aproximación, no un ajuste por máxima verosimilitud exacta.

GARCH se ajusta con retornos de cierre a cierre y Parkinson mide el rango del
día: no están en la misma escala. Por eso se reescala el pronóstico con el
cociente de medias del tramo de entrenamiento.
"""

from __future__ import annotations

import math

from calc.har import MAX_DAYS, MIN_DAYS, evaluate_har

ALPHAS = tuple(i / 100 for i in range(1, 31))
BETAS = tuple(i / 100 for i in range(50, 100))


def _variances(returns: list[float], mean_var: float, alpha: float, beta: float) -> list[float]:
    """variances[t] es el pronóstico para t+1 usando datos hasta t."""
    omega = mean_var * (1 - alpha - beta)
    h, out = mean_var, []
    for r in returns:
        h = omega + alpha * r * r + beta * h
        out.append(h)
    return out


def fit(train: list[float]) -> tuple[float, float, float] | None:
    """(alpha, beta, varianza media) con mayor verosimilitud en el entrenamiento."""
    mean_var = sum(r * r for r in train) / len(train)
    if mean_var <= 0:
        return None
    best, best_score = None, -math.inf
    for alpha in ALPHAS:
        for beta in BETAS:
            if alpha + beta >= 0.999:
                continue
            h = [mean_var] + _variances(train[:-1], mean_var, alpha, beta)
            score = -sum(math.log(v) + r * r / v for v, r in zip(h, train))
            if score > best_score:
                best, best_score = (alpha, beta), score
    return best[0], best[1], mean_var


def compare_with_har(rv: list[float], returns: list[float], train_fraction: float = 0.7) -> dict | None:
    """returns[t] es el retorno del mismo día que rv[t]. None si no sirven."""
    if len(rv) != len(returns) or not MIN_DAYS <= len(rv) <= MAX_DAYS:
        return None
    if any(not math.isfinite(r) or abs(r) >= 1 for r in returns):
        return None
    base = evaluate_har(rv, train_fraction)
    if base is None:
        return None
    cut = int(len(rv) * train_fraction)
    fitted = fit(returns[:cut])
    if fitted is None:
        return None
    alpha, beta, mean_var = fitted
    variances = _variances(returns, mean_var, alpha, beta)
    scale = (sum(rv[:cut]) / cut) / mean_var
    predicted = [variances[t] * scale for t in range(cut - 1, len(rv) - 1)]
    diff = [p - a for p, a in zip(predicted, base["real"])]
    garch = {
        "mae": sum(abs(d) for d in diff) / len(diff),
        "rmse": math.sqrt(sum(d * d for d in diff) / len(diff)),
    }
    errors = {"har": base["har"]["rmse"], "garch": garch["rmse"], "ingenuo": base["ingenuo"]["rmse"]}
    return {
        **base,
        "garch": garch,
        "alpha": alpha,
        "beta": beta,
        "mejor": min(errors, key=errors.get),
    }
