"""K-Means con inicio determinista. Mismas reglas que frontend/js/playground.js.

Se suma con un bucle, no con sum(): así Python y JavaScript redondean igual.
"""
import math

from models.dataset import MAX_COLS, MAX_ROWS

K_MIN, K_MAX = 2, 5
MAX_ITER = 100


def total(values):
    result = 0.0
    for value in values:
        result += value
    return result


def check_int(value, low, high, name):
    if type(value) is not int or not low <= value <= high:
        raise ValueError(f"{name} debe ser un entero entre {low} y {high}.")


def check_rows(rows):
    if not isinstance(rows, list) or not 2 <= len(rows) <= MAX_ROWS:
        raise ValueError(f"Se necesitan de 2 a {MAX_ROWS} filas.")
    width = len(rows[0]) if isinstance(rows[0], list) else 0
    if not 1 <= width <= MAX_COLS:
        raise ValueError(f"Cada fila necesita de 1 a {MAX_COLS} columnas.")
    for row in rows:
        if not isinstance(row, list) or len(row) != width:
            raise ValueError("Todas las filas necesitan las mismas columnas.")
        for v in row:
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
                raise ValueError("Todos los valores deben ser números finitos.")


def distance2(a, b):
    return total((x - y) * (x - y) for x, y in zip(a, b))


def standardize(rows):
    """Escala z con desviación poblacional; una columna constante queda en 0."""
    check_rows(rows)
    n = len(rows)
    columns = []
    for column in zip(*rows):
        mean = total(column) / n
        std = math.sqrt(total((v - mean) * (v - mean) for v in column) / n)
        constant = min(column) == max(column) or std == 0
        columns.append([0.0 if constant else (v - mean) / std for v in column])
    return [list(row) for row in zip(*columns)]


def init_centers(rows, k):
    """Fila 1 y, después, la fila más lejana de su centro más cercano (empate: la primera)."""
    centers = [list(rows[0])]
    while len(centers) < k:
        gaps = [min(distance2(row, c) for c in centers) for row in rows]
        centers.append(list(rows[gaps.index(max(gaps))]))
    return centers


def update_centers(rows, labels, centers):
    """Promedio de cada grupo; un grupo vacío conserva su centro."""
    result = []
    for group, old in enumerate(centers):
        members = [row for row, label in zip(rows, labels) if label == group]
        result.append([total(column) / len(members) for column in zip(*members)] if members else list(old))
    return result


def run_kmeans(rows, centers, max_iter=MAX_ITER):
    check_int(max_iter, 1, MAX_ITER, "El número de iteraciones")
    history, previous, converged = [], None, False
    for _ in range(max_iter):
        distances = [[distance2(row, c) for c in centers] for row in rows]
        labels = [d.index(min(d)) for d in distances]  # empate: centro de menor índice
        history.append({"centers": centers, "distances": distances, "labels": labels})
        if labels == previous:
            converged = True
            break
        previous = labels
        if len(history) < max_iter:
            centers = update_centers(rows, labels, centers)
    last = history[-1]
    sse = total(d[label] for d, label in zip(last["distances"], last["labels"]))
    return {"labels": last["labels"], "centers": last["centers"], "sse": sse,
            "iterations": len(history), "converged": converged, "history": history}


def kmeans(rows, k=2, max_iter=MAX_ITER):
    check_rows(rows)
    check_int(k, K_MIN, K_MAX, "K")
    if k > len({tuple(row) for row in rows}):
        raise ValueError("K no puede ser mayor que el número de filas distintas.")
    return run_kmeans(rows, init_centers(rows, k), max_iter)
