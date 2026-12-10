"""KNN: distancia euclidiana D = sqrt(sum (xik - xjk)^2) y voto de los k vecinos. NumPy puro."""
import numpy as np


def _clean(points, labels, query, k):
    points = np.asarray(points, dtype=float)
    query = np.asarray(query, dtype=float)
    if points.ndim != 2 or points.shape[0] == 0 or points.shape[1] == 0:
        raise ValueError("points must be a non-empty 2-D array")
    if len(labels) != points.shape[0]:
        raise ValueError("labels and points must have the same length")
    if query.shape != (points.shape[1],):
        raise ValueError("query must have the same number of features as the points")
    if not (np.all(np.isfinite(points)) and np.all(np.isfinite(query))):
        raise ValueError("NaN or inf is not allowed")
    if not (isinstance(k, int) and 1 <= k <= points.shape[0]):
        raise ValueError("k must be an integer between 1 and the number of points")
    return points, query


def distances(points, query):
    """Distancia euclidiana de cada punto a la consulta."""
    return np.sqrt(((np.asarray(points, dtype=float) - np.asarray(query, dtype=float)) ** 2).sum(axis=1))


def neighbors(points, labels, query, k):
    """Índices de los k vecinos más cercanos (empates: gana el que viene primero)."""
    points, query = _clean(points, labels, query, k)
    return np.argsort(distances(points, query), kind="stable")[:k]


def predict(points, labels, query, k):
    """Etiqueta por voto mayoritario. Si hay empate, gana la del vecino más cercano."""
    idx = neighbors(points, labels, query, k)
    votes = {}
    for i in idx:
        votes[labels[i]] = votes.get(labels[i], 0) + 1
    best = max(votes.values())
    for i in idx:  # idx va de más cercano a más lejano
        if votes[labels[i]] == best:
            return labels[i]
