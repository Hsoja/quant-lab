"""K-Means: ejemplo de 6 filas, inicio determinista, grupo vacío, varianza cero y topes."""
import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from models.kmeans import init_centers, kmeans, run_kmeans, standardize, update_centers  # noqa: E402

ROWS = [[1, 2], [2, 1], [8, 8], [9, 9], [10, 10], [16, 15]]


def test_six_row_example_step_by_step():
    result = kmeans(ROWS, k=2)
    assert [[label + 1 for label in step["labels"]] for step in result["history"]] == [
        [1, 1, 1, 2, 2, 2], [1, 1, 2, 2, 2, 2], [1, 1, 2, 2, 2, 2]]
    assert result["history"][0]["centers"] == [[1, 2], [16, 15]]
    assert result["history"][0]["distances"] == [[0, 394], [2, 392], [85, 113], [113, 85], [145, 61], [394, 0]]
    assert result["history"][1]["centers"][0] == pytest.approx([11 / 3, 11 / 3])
    assert result["history"][1]["centers"][1] == pytest.approx([35 / 3, 34 / 3])
    assert result["centers"] == [[1.5, 1.5], [10.75, 10.5]]
    assert result["sse"] == 68.75 and result["converged"] and result["iterations"] == 3


def test_initial_centers_are_farthest_first_and_ties_take_the_first_row():
    assert init_centers(ROWS, 3) == [[1, 2], [16, 15], [8, 8]]  # filas 3 y 4 empatan en 85: gana la 3
    assert init_centers([[0, 0], [2, 0], [0, 2], [-2, 0]], 2) == [[0, 0], [2, 0]]


def test_tie_in_assignment_takes_the_first_center():
    assert run_kmeans([[1, 0], [0, 0], [2, 0]], [[0, 0], [2, 0]], 1)["labels"] == [0, 0, 1]


def test_empty_group_keeps_its_center():
    assert update_centers([[1, 1], [3, 3]], [0, 0], [[0, 0], [99, 99]]) == [[2, 2], [99, 99]]
    result = run_kmeans(ROWS, [[5, 5], [500, 500]])
    assert result["centers"][1] == [500, 500] and set(result["labels"]) == {0}
    assert all(math.isfinite(v) for center in result["centers"] for v in center)


def test_constant_column_scales_to_zero():
    scaled = standardize([[7, 1], [7, 2], [7, 3]])
    assert [row[0] for row in scaled] == [0, 0, 0]
    assert [row[1] for row in scaled] == pytest.approx([-1.2247448714, 0, 1.2247448714])
    assert standardize([[5, 5], [5, 5]]) == [[0, 0], [0, 0]]


def test_scaled_first_column_of_the_example():
    assert [round(row[0], 4) for row in standardize(ROWS)] == [-1.3188, -1.1209, 0.0659, 0.2638, 0.4616, 1.6485]


@pytest.mark.parametrize("k,ok", [(1, False), (2, True), (5, True), (6, False), (2.0, False), (True, False)])
def test_k_limits(k, ok):
    check(lambda: kmeans(ROWS, k=k), ok)


def test_k_cannot_exceed_distinct_rows():
    rows = [[1, 1], [1, 1], [2, 2], [3, 3]]
    kmeans(rows, k=3)
    with pytest.raises(ValueError, match="distintas"):
        kmeans(rows, k=4)


@pytest.mark.parametrize("max_iter,ok", [(0, False), (1, True), (100, True), (101, False)])
def test_iteration_limits(max_iter, ok):
    check(lambda: kmeans(ROWS, max_iter=max_iter), ok)


def test_stopping_at_the_iteration_cap_is_reported():
    result = kmeans(ROWS, max_iter=1)
    assert result["iterations"] == 1 and not result["converged"]


@pytest.mark.parametrize("rows", [[], [[1, 2]], [[1], [1, 2]], [[1, float("nan")], [1, 2]],
                                  [[1, float("inf")], [1, 2]], [[1, "2"], [1, 2]], [[], []],
                                  [[1] * 9, [2] * 9], [[i] for i in range(501)]])
def test_bad_rows_are_rejected(rows):
    with pytest.raises(ValueError):
        kmeans(rows)


def check(call, ok):
    if ok:
        call()
    else:
        with pytest.raises(ValueError):
            call()
