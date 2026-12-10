"""Árbol de decisión CART con Gini y cortes binarios (variable <= umbral).

Mismas reglas que frontend/js/trees.js:
- Los umbrales son puntos medios entre valores distintos consecutivos.
- En un empate gana la variable de menor índice y luego el umbral menor.
- Una hoja con las clases empatadas predice 0 ("No").
"""
import math
from numbers import Real

FEATURES = ("sueño", "cansancio")
RANGES = ((0, 12), (0, 10))
MAX_ROWS = 200
MAX_DEPTH = 4
TOLERANCE = 1e-12


def _is_number(value):
    return isinstance(value, Real) and not isinstance(value, bool) and math.isfinite(value)


def check_labels(labels):
    if not 1 <= len(labels) <= MAX_ROWS:
        raise ValueError(f"Se necesitan entre 1 y {MAX_ROWS} filas.")
    if any(type(v) is not int or v not in (0, 1) for v in labels):
        raise ValueError("Cada etiqueta debe ser 0 o 1.")


def check_point(point):
    if len(point) != len(FEATURES):
        raise ValueError("Se necesitan dos valores: sueño y cansancio.")
    for value, name, (low, high) in zip(point, FEATURES, RANGES):
        if not _is_number(value):
            raise ValueError(f"Valor inválido en {name} (NaN, infinito o no numérico).")
        if not low <= value <= high:
            raise ValueError(f"{name} debe estar entre {low} y {high}.")


def check_data(rows, labels):
    check_labels(labels)
    if len(rows) != len(labels):
        raise ValueError("Las filas y las etiquetas deben tener el mismo largo.")
    for row in rows:
        check_point(row)


def check_depth(depth):
    if type(depth) is not int or not 1 <= depth <= MAX_DEPTH:
        raise ValueError(f"La profundidad debe ser un entero de 1 a {MAX_DEPTH}.")


def gini(labels):
    check_labels(labels)  # una lista vacía se rechaza: no hay división entre cero
    p = sum(labels) / len(labels)
    return 1 - p * p - (1 - p) * (1 - p)


def entropy(labels):
    check_labels(labels)
    p = sum(labels) / len(labels)
    # El término con probabilidad 0 vale 0: nunca se evalúa log(0).
    return sum(-q * math.log2(q) for q in (p, 1 - p) if q > 0)


def split_impurity(left, right, measure=gini):
    """Impureza ponderada de un corte. Un lado vacío es un error."""
    if not left or not right:
        raise ValueError("Un corte no puede dejar un lado vacío.")
    return (len(left) * measure(left) + len(right) * measure(right)) / (len(left) + len(right))


def candidate_splits(rows, labels):
    """Todos los cortes posibles, ordenados por variable y umbral."""
    check_data(rows, labels)
    splits = []
    for feature in range(len(FEATURES)):
        values = sorted({row[feature] for row in rows})
        for low, high in zip(values, values[1:]):
            threshold = (low + high) / 2
            left = [y for row, y in zip(rows, labels) if row[feature] <= threshold]
            right = [y for row, y in zip(rows, labels) if row[feature] > threshold]
            if not left or not right:  # solo posible con valores casi idénticos
                continue
            splits.append({"feature": feature, "threshold": threshold, "left": left, "right": right,
                           "gini": split_impurity(left, right),
                           "entropy": split_impurity(left, right, entropy)})
    return splits


def best_split(rows, labels):
    """El corte de menor Gini, o None si no hay ninguno."""
    best = None
    for split in candidate_splits(rows, labels):
        if best is None or split["gini"] < best["gini"] - TOLERANCE:
            best = split
    return best


def _leaf(labels):
    ones = sum(labels)
    zeros = len(labels) - ones
    return {"leaf": True, "pred": 1 if ones > zeros else 0, "n0": zeros, "n1": ones}


def _grow(rows, labels, depth):
    if depth == 0 or len(set(labels)) == 1:
        return _leaf(labels)
    split = best_split(rows, labels)
    if split is None:  # todas las filas son iguales
        return _leaf(labels)
    feature, threshold = split["feature"], split["threshold"]
    sides = []
    for goes_left in (True, False):
        chosen = [i for i, row in enumerate(rows) if (row[feature] <= threshold) == goes_left]
        sides.append(_grow([rows[i] for i in chosen], [labels[i] for i in chosen], depth - 1))
    return {"leaf": False, "feature": feature, "threshold": threshold, "left": sides[0], "right": sides[1]}


def build_tree(rows, labels, max_depth=2):
    check_data(rows, labels)
    check_depth(max_depth)
    return _grow(rows, labels, max_depth)


def predict(tree, point):
    check_point(point)
    while not tree["leaf"]:
        tree = tree["left"] if point[tree["feature"]] <= tree["threshold"] else tree["right"]
    return tree["pred"]


def accuracy(model_predict, rows, labels):
    """Fracción de aciertos de una función de predicción."""
    check_data(rows, labels)
    return sum(model_predict(row) == y for row, y in zip(rows, labels)) / len(labels)
