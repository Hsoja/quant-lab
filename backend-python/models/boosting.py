"""Gradient Boosting para regresión con tocones (un corte sobre x).

F0 es la media de y. Cada paso ajusta un tocón a los residuos y - F y suma tasa x media del lado.
Mismas reglas y mismo orden de operaciones que frontend/js/trees.js.
"""
import math
from numbers import Real

MAX_ROWS = 200
MAX_ROUNDS = 50
MAX_ABS = 1e6
TOLERANCE = 1e-12


def _is_number(value):
    return isinstance(value, Real) and not isinstance(value, bool) and math.isfinite(value)


def check_series(x, y):
    if not 1 <= len(x) <= MAX_ROWS or len(x) != len(y):
        raise ValueError(f"x e y deben tener el mismo largo, de 1 a {MAX_ROWS} filas.")
    if any(not _is_number(v) or abs(v) > MAX_ABS for v in list(x) + list(y)):
        raise ValueError("Cada valor debe ser un número finito entre -1e6 y 1e6.")


def _mean(values):
    total = 0.0
    for value in values:  # suma simple: igual que en JavaScript
        total += value
    return total / len(values)


def _sse(values):
    mean = _mean(values)
    total = 0.0
    for value in values:
        total += (value - mean) * (value - mean)
    return total


def best_stump(x, residuals):
    """Corte con menor suma de errores al cuadrado, o None si todos los x son iguales."""
    check_series(x, residuals)
    values = sorted(set(x))
    best = None
    for low, high in zip(values, values[1:]):
        threshold = (low + high) / 2
        left = [r for xi, r in zip(x, residuals) if xi <= threshold]
        right = [r for xi, r in zip(x, residuals) if xi > threshold]
        if not left or not right:
            continue
        sse = _sse(left) + _sse(right)
        if best is None or sse < best["sse"] - TOLERANCE:
            best = {"threshold": threshold, "left": _mean(left), "right": _mean(right), "sse": sse}
    return best


def mean_squared_error(y, predictions):
    check_series(y, predictions)
    total = 0.0
    for yi, pi in zip(y, predictions):
        total += (yi - pi) * (yi - pi)
    return total / len(y)


def boost(x, y, rounds=2, learning_rate=0.5):
    """Devuelve F0, los tocones, las predicciones y el MSE de cada paso (m = 0..rounds)."""
    check_series(x, y)
    if type(rounds) is not int or not 0 <= rounds <= MAX_ROUNDS:
        raise ValueError(f"Los pasos deben ser un entero de 0 a {MAX_ROUNDS}.")
    if not _is_number(learning_rate) or not 0 < learning_rate <= 1:
        raise ValueError("La tasa de aprendizaje debe ser mayor que 0 y hasta 1.")
    f0 = _mean(y)
    current = [f0] * len(y)
    history, errors, stumps = [current], [mean_squared_error(y, current)], []
    for _ in range(rounds):
        stump = best_stump(x, [yi - pi for yi, pi in zip(y, current)])
        if stump is None:
            break
        current = [pi + learning_rate * (stump["left"] if xi <= stump["threshold"] else stump["right"])
                   for xi, pi in zip(x, current)]
        stumps.append(stump)
        history.append(current)
        errors.append(mean_squared_error(y, current))
    return {"f0": f0, "stumps": stumps, "predictions": history, "mse": errors}
