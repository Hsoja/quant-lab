"""PCA: A v = λ v y proyección f(x) = v^T (x - x̄). NumPy puro."""
import numpy as np


def top_component(cov):
    """Mayor autovalor λ y su autovector v (norma 1, primera componente no nula positiva)."""
    cov = np.asarray(cov, dtype=float)
    if cov.ndim != 2 or cov.shape[0] != cov.shape[1] or cov.size == 0:
        raise ValueError("covariance must be a non-empty square matrix")
    if not np.all(np.isfinite(cov)):
        raise ValueError("NaN or inf is not allowed")
    if not np.allclose(cov, cov.T):
        raise ValueError("covariance must be symmetric")
    values, vectors = np.linalg.eigh(cov)  # autovalores en orden ascendente
    v = vectors[:, -1]
    first = v[np.flatnonzero(np.abs(v) > 1e-12)[0]]
    return float(values[-1]), (v if first > 0 else -v)


def project(x, mean, v):
    """f(x) = v^T (x - x̄)."""
    x, mean, v = (np.asarray(a, dtype=float) for a in (x, mean, v))
    if x.shape != mean.shape or x.shape != v.shape or x.ndim != 1 or x.size == 0:
        raise ValueError("x, mean and v must be non-empty 1-D with the same length")
    if not (np.all(np.isfinite(x)) and np.all(np.isfinite(mean)) and np.all(np.isfinite(v))):
        raise ValueError("NaN or inf is not allowed")
    return float(v @ (x - mean))
