import math
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from models.knn import distances, neighbors, predict  # noqa: E402

POINTS = [[1, 0], [0, 2], [3, 0], [0, -4], [-5, 0]]
LABELS = ["A", "A", "B", "B", "B"]
QUERY = [0, 0]


def test_distances():
    assert distances(POINTS, QUERY) == pytest.approx([1, 2, 3, 4, 5])


def test_k3_gives_A_and_k5_gives_B():
    assert list(neighbors(POINTS, LABELS, QUERY, 3)) == [0, 1, 2]
    assert predict(POINTS, LABELS, QUERY, 3) == "A"  # 2 de A contra 1 de B
    assert predict(POINTS, LABELS, QUERY, 5) == "B"  # 3 de B contra 2 de A


def test_tie_goes_to_nearest_neighbor():
    assert predict([[1, 0], [2, 0]], ["X", "Y"], QUERY, 2) == "X"


@pytest.mark.parametrize("k", [0, -1, 6, 2.0, "3"])
def test_invalid_k(k):
    with pytest.raises(ValueError):
        predict(POINTS, LABELS, QUERY, k)


@pytest.mark.parametrize("points,labels,query", [
    ([], [], [0, 0]), (POINTS, LABELS[:-1], QUERY), (POINTS, LABELS, [0]),
    (POINTS, LABELS, [math.nan, 0]), ([[math.inf, 0]], ["A"], QUERY)])
def test_invalid_inputs(points, labels, query):
    with pytest.raises(ValueError):
        predict(points, labels, query, 1)
