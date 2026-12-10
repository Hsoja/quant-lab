"""Regresión lineal simple y descenso de gradiente. NumPy puro."""
import numpy as np


def _clean_xy(x, y):
    """Valida puntos (x, y): 1-D, mismo largo, al menos 2, sin NaN/inf."""
    x = np.asarray(x, dtype=float)
    y = np.asarray(y, dtype=float)
    if x.ndim != 1 or y.ndim != 1 or x.shape != y.shape:
        raise ValueError("x and y must be 1-D with the same length")
    if x.size < 2:
        raise ValueError("at least 2 points are needed")
    if not (np.all(np.isfinite(x)) and np.all(np.isfinite(y))):
        raise ValueError("NaN or inf is not allowed")
    return x, y


def fit_line(x, y):
    """Mínimos cuadrados: devuelve (pendiente, intercepto)."""
    x, y = _clean_xy(x, y)
    dx = x - x.mean()
    if np.all(dx == 0):
        raise ValueError("x must not be constant")
    with np.errstate(over="ignore", invalid="ignore"):  # el desborde se detecta abajo
        slope = float(np.dot(dx, y - y.mean()) / np.dot(dx, dx))
        intercept = float(y.mean() - slope * x.mean())
    if not (np.isfinite(slope) and np.isfinite(intercept)):
        raise ValueError("values are too large to fit a line")
    return slope, intercept


def predict(slope, intercept, x):
    """f(x) = slope * x + intercept."""
    if not (np.isfinite(slope) and np.isfinite(intercept) and np.all(np.isfinite(x))):
        raise ValueError("NaN or inf is not allowed")
    return slope * np.asarray(x, dtype=float) + intercept


def mse(x, y, slope, intercept):
    """Error cuadrático medio de la línea sobre los puntos."""
    x, y = _clean_xy(x, y)
    with np.errstate(over="ignore", invalid="ignore"):
        result = float(np.mean((predict(slope, intercept, x) - y) ** 2))
    if not np.isfinite(result):
        raise ValueError("values are too large for the mean squared error")
    return result


def gradient_descent(grad, theta0, lr, steps):
    """θ_{t+1} = θ_t - η ∇L(θ_t). Devuelve la lista [θ_0, ..., θ_steps]."""
    if not (np.isfinite(lr) and lr > 0):
        raise ValueError("learning rate must be finite and > 0")
    if not (isinstance(steps, int) and 0 <= steps <= 10_000):
        raise ValueError("steps must be an integer between 0 and 10000")
    theta = np.asarray(theta0, dtype=float)
    if not np.all(np.isfinite(theta)):
        raise ValueError("NaN or inf is not allowed")
    path = [theta.copy()]
    for _ in range(steps):
        with np.errstate(over="ignore", invalid="ignore"):  # el desborde se detecta abajo
            theta = theta - lr * np.asarray(grad(theta), dtype=float)
        if not np.all(np.isfinite(theta)):
            raise ValueError("gradient descent diverged; use a smaller learning rate")
        path.append(theta.copy())
    return path
