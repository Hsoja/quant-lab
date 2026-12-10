"""Isolation Forest con semilla. Mismas reglas que frontend/js/playground.js.

Puntuación s = 2^(-E[h] / c(muestra)): más cerca de 1, más fácil de aislar (más rara).
"""
from models.kmeans import check_int, check_rows, total
from models.rng import mulberry32

SEED = 42
TREES = 100
MAX_TREES = 100
MIN_SAMPLE, MAX_SAMPLE = 2, 256


def c_factor(n):
    """c(n) = 2·H(n-1) - 2(n-1)/n, con H sumada término a término; 0 si n <= 1."""
    if n <= 1:
        return 0.0
    harmonic = 0.0
    for i in range(1, n):
        harmonic += 1 / i
    return 2 * harmonic - 2 * (n - 1) / n


def height_limit(sample_size):
    limit = 0
    while (1 << limit) < sample_size:
        limit += 1
    return limit


def sample_indices(n, size, rand):
    """Fisher-Yates parcial; si la muestra es todo el conjunto, no gasta números."""
    indices = list(range(n))
    if size >= n:
        return indices
    for i in range(size):
        j = i + int(rand() * (n - i))
        indices[i], indices[j] = indices[j], indices[i]
    return indices[:size]


def build_tree(rows, ids, depth, limit, rand):
    if len(ids) <= 1 or depth >= limit:
        return {"size": len(ids)}
    spans = []
    for feature in range(len(rows[0])):
        values = [rows[i][feature] for i in ids]
        low, high = min(values), max(values)
        if low < high:
            spans.append((feature, low, high))
    if not spans:
        return {"size": len(ids)}
    u1, u2 = rand(), rand()
    feature, low, high = spans[int(u1 * len(spans))]
    threshold = low + u2 * (high - low)
    left = build_tree(rows, [i for i in ids if rows[i][feature] < threshold], depth + 1, limit, rand)
    right = build_tree(rows, [i for i in ids if rows[i][feature] >= threshold], depth + 1, limit, rand)
    return {"feature": feature, "threshold": threshold, "left": left, "right": right}


def path_length(tree, point):
    depth = 0
    while "size" not in tree:
        tree = tree["left"] if point[tree["feature"]] < tree["threshold"] else tree["right"]
        depth += 1
    return depth + c_factor(tree["size"])


def isolation_forest(rows, n_trees=TREES, sample_size=MAX_SAMPLE, seed=SEED):
    check_rows(rows)
    check_int(n_trees, 1, MAX_TREES, "El número de árboles")
    check_int(sample_size, MIN_SAMPLE, MAX_SAMPLE, "La muestra por árbol")
    rand = mulberry32(seed)
    size = min(sample_size, len(rows))
    limit = height_limit(size)
    trees, samples = [], []
    for _ in range(n_trees):
        samples.append(sample_indices(len(rows), size, rand))
        trees.append(build_tree(rows, samples[-1], 0, limit, rand))
    lengths = [[path_length(tree, row) for tree in trees] for row in rows]
    expected = [total(h) / n_trees for h in lengths]
    scores = [2.0 ** (-e / c_factor(size)) for e in expected]
    return {"trees": trees, "samples": samples, "sample_size": size, "height_limit": limit,
            "path_lengths": lengths, "expected": expected, "scores": scores}
