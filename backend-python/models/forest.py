"""Bosque simplificado (bagging): árboles sobre muestras con semilla y voto mayoritario.

No sortea variables (solo hay dos), así que es una versión reducida de Random Forest.
"""
from models.rng import mulberry32
from models.tree import MAX_ROWS, build_tree, check_data, check_depth, check_point, predict

MAX_TREES = 25


def check_tree_count(n_trees):
    # Impar para que el voto nunca empate.
    if type(n_trees) is not int or not 1 <= n_trees <= MAX_TREES or n_trees % 2 == 0:
        raise ValueError(f"El número de árboles debe ser impar, de 1 a {MAX_TREES}.")


def bootstrap_indices(n_rows, n_trees, seed):
    """Filas sorteadas (desde 0) para cada árbol; un solo flujo alimenta a todos en orden."""
    if type(n_rows) is not int or not 1 <= n_rows <= MAX_ROWS:
        raise ValueError(f"Se necesitan entre 1 y {MAX_ROWS} filas.")
    check_tree_count(n_trees)
    rand = mulberry32(seed)
    return [[int(rand() * n_rows) for _ in range(n_rows)] for _ in range(n_trees)]


def build_forest(rows, labels, n_trees=3, max_depth=2, seed=42):
    check_data(rows, labels)
    check_depth(max_depth)
    return [build_tree([rows[i] for i in sample], [labels[i] for i in sample], max_depth)
            for sample in bootstrap_indices(len(rows), n_trees, seed)]


def majority_vote(votes):
    if len(votes) % 2 == 0 or any(type(v) is not int or v not in (0, 1) for v in votes):
        raise ValueError("Se necesita un número impar de votos 0 o 1.")
    return 1 if 2 * sum(votes) > len(votes) else 0


def predict_forest(forest, point):
    check_point(point)
    votes = [predict(tree, point) for tree in forest]
    return {"votes": votes, "pred": majority_vote(votes)}
