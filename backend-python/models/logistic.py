"""Regresión logística: P(y=1|x) = 1 / (1 + e^-z). NumPy puro."""
import numpy as np

from models.neuron import sigmoid


def logistic(z):
    """Probabilidad para un z finito."""
    if not np.isfinite(z):
        raise ValueError("z must be finite")
    return float(sigmoid(z))


def predict_proba(x, w, b):
    """P(y=1|x) con z = sum(w*x) + b. Aquí x no tiene que estar entre 0 y 1."""
    x = np.asarray(x, dtype=float)
    w = np.asarray(w, dtype=float)
    if x.ndim != 1 or x.shape != w.shape or x.size == 0:
        raise ValueError("x and w must be non-empty 1-D with the same length")
    if not (np.all(np.isfinite(x)) and np.all(np.isfinite(w)) and np.isfinite(b)):
        raise ValueError("NaN or inf is not allowed")
    return logistic(float(np.dot(w, x) + b))
