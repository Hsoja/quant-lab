"""Una neurona: z = sum(w*x) + b y sigmoide. NumPy puro."""
import numpy as np


def validate_inputs(x, w, b):
    """Valida entradas. Lanza ValueError con mensaje claro."""
    x = np.asarray(x, dtype=float)
    w = np.asarray(w, dtype=float)
    if x.size == 0 or w.size == 0:
        raise ValueError("inputs and weights must not be empty")
    if x.shape != w.shape or x.ndim != 1:
        raise ValueError("inputs and weights must be 1-D with the same length")
    if not (np.all(np.isfinite(x)) and np.all(np.isfinite(w)) and np.isfinite(b)):
        raise ValueError("NaN or inf is not allowed")
    if np.any(x < 0) or np.any(x > 1):
        raise ValueError("inputs must be between 0 and 1")
    return x, w, float(b)


def sigmoid(z):
    """Sigmoide 1 / (1 + e^-z), estable para z grandes."""
    return 1.0 / (1.0 + np.exp(-np.clip(z, -500, 500)))


def neuron(x, w, b):
    """Devuelve (z, probabilidad)."""
    x, w, b = validate_inputs(x, w, b)
    z = float(np.dot(w, x) + b)
    return z, float(sigmoid(z))
