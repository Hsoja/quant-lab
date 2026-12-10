"""Isolation Forest: ejemplo de 6 filas con 3 árboles, c(n), muestreo y topes."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from models.isolation import (c_factor, height_limit, isolation_forest, path_length,  # noqa: E402
                              sample_indices)
from models.rng import mulberry32  # noqa: E402

ROWS = [[1, 2], [2, 1], [8, 8], [9, 9], [10, 10], [16, 15]]
MANY = [[i % 17, (i * 7) % 23] for i in range(300)]


def test_c_factor():
    assert [c_factor(n) for n in (0, 1, 2)] == [0, 0, 1]
    assert c_factor(3) == pytest.approx(5 / 3)
    assert c_factor(6) == pytest.approx(2.9)


def test_six_row_example_with_three_trees():
    forest = isolation_forest(ROWS, n_trees=3)
    assert forest["sample_size"] == 6 and forest["height_limit"] == 3
    assert forest["path_lengths"] == [[2, 2, 3], [2, 2, 3], [4, 4, 3], [4, 4, 3], [3, 3, 2], [2, 2, 2]]
    assert forest["expected"] == pytest.approx([7 / 3, 7 / 3, 11 / 3, 11 / 3, 8 / 3, 2])
    assert [round(s, 4) for s in forest["scores"]] == [0.5725, 0.5725, 0.4163, 0.4163, 0.5287, 0.62]


def test_default_forest_is_repeatable_and_ranks_the_outlier_first():
    first, second = isolation_forest(ROWS), isolation_forest(ROWS)
    assert first["scores"] == second["scores"] and len(first["trees"]) == 100
    assert first["scores"].index(max(first["scores"])) == 5


def test_identical_rows_do_not_split_or_divide_by_zero():
    forest = isolation_forest([[3, 3]] * 4, n_trees=2)
    assert forest["trees"] == [{"size": 4}, {"size": 4}]
    assert forest["scores"] == pytest.approx([0.5] * 4)


def test_sampling():
    rand = mulberry32(42)
    assert sample_indices(6, 6, rand) == [0, 1, 2, 3, 4, 5]
    assert rand() == mulberry32(42)()  # no gastó números
    sample = sample_indices(300, 256, mulberry32(42))
    assert len(set(sample)) == 256 and all(0 <= i < 300 for i in sample)
    assert [height_limit(n) for n in (2, 3, 4, 5, 256)] == [1, 2, 2, 3, 8]


def test_path_length_goes_left_only_below_the_threshold():
    tree = {"feature": 0, "threshold": 5, "left": {"size": 1}, "right": {"size": 2}}
    assert path_length(tree, [4.9]) == 1 and path_length(tree, [5]) == 2


@pytest.mark.parametrize("trees,ok", [(0, False), (1, True), (100, True), (101, False)])
def test_tree_limits(trees, ok):
    check(lambda: isolation_forest(ROWS, n_trees=trees), ok)


@pytest.mark.parametrize("size,ok", [(1, False), (2, True), (256, True), (257, False)])
def test_sample_limits(size, ok):
    check(lambda: isolation_forest(MANY, n_trees=2, sample_size=size), ok)


@pytest.mark.parametrize("seed,ok", [(-1, False), (0, True), (4294967295, True), (4294967296, False)])
def test_seed_limits(seed, ok):
    check(lambda: isolation_forest(ROWS, n_trees=1, seed=seed), ok)


def check(call, ok):
    if ok:
        call()
    else:
        with pytest.raises(ValueError):
            call()
