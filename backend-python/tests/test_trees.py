"""Fase 3: árboles. El conjunto de 6 filas está documentado en docs/temario.md (Módulo 2)."""
import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from models.rng import mulberry32  # noqa: E402
from models.tree import (best_split, build_tree, candidate_splits, entropy,  # noqa: E402
                         gini, predict, split_impurity)

# Conjunto fijo (ejemplo inventado, no verificado): [horas de sueño, cansancio], ¿va al gym?
ROWS = [[8, 2], [7, 3], [8, 8], [4, 2], [6, 4], [7, 9]]
LABELS = [1, 1, 0, 0, 1, 0]


def h(ones, zeros):
    """Entropía escrita a mano para las pruebas."""
    n = ones + zeros
    return sum(-(k / n) * math.log2(k / n) for k in (ones, zeros) if k)


def test_root_impurity():
    assert gini(LABELS) == pytest.approx(0.5)
    assert entropy(LABELS) == pytest.approx(1.0)


# (variable, umbral, Gini ponderado, entropía ponderada) calculados paso a paso en docs/temario.md
ROOT_SPLITS = [
    (0, 5.0, 5 / 6 * (12 / 25), 5 / 6 * h(3, 2)),
    (0, 6.5, 0.5, 1.0),
    (0, 7.5, 0.5, 1.0),
    (1, 2.5, 0.5, 1.0),
    (1, 3.5, 4 / 9, h(2, 1)),
    (1, 6.0, 4 / 6 * (6 / 16), 4 / 6 * h(3, 1)),
    (1, 8.5, 5 / 6 * (12 / 25), 5 / 6 * h(3, 2)),
]


def test_every_root_split_matches_the_hand_table():
    splits = candidate_splits(ROWS, LABELS)
    assert [(s["feature"], s["threshold"]) for s in splits] == [(f, t) for f, t, _, _ in ROOT_SPLITS]
    for split, (_, _, g, e) in zip(splits, ROOT_SPLITS):
        assert split["gini"] == pytest.approx(g)
        assert split["entropy"] == pytest.approx(e)


def test_best_root_split_and_information_gain():
    best = best_split(ROWS, LABELS)
    assert (best["feature"], best["threshold"]) == (1, 6.0)
    assert best["gini"] == pytest.approx(0.25)
    assert entropy(LABELS) - best["entropy"] == pytest.approx(0.4591, abs=1e-4)


def test_tree_structure_and_predictions():
    assert build_tree(ROWS, LABELS, 2) == {
        "leaf": False, "feature": 1, "threshold": 6.0,
        "left": {"leaf": False, "feature": 0, "threshold": 5.0,
                 "left": {"leaf": True, "pred": 0, "n0": 1, "n1": 0},
                 "right": {"leaf": True, "pred": 1, "n0": 0, "n1": 3}},
        "right": {"leaf": True, "pred": 0, "n0": 2, "n1": 0},
    }
    tree = build_tree(ROWS, LABELS, 2)
    assert [predict(tree, p) for p in ([8, 2], [4, 3], [6, 7])] == [1, 0, 0]


# --- Casos límite ---
def test_single_class_node_is_a_leaf():
    assert gini([1, 1, 1]) == 0 and entropy([1, 1, 1]) == 0 and entropy([0]) == 0
    assert build_tree([[8, 2], [7, 3]], [1, 1], 3) == {"leaf": True, "pred": 1, "n0": 0, "n1": 2}


def test_identical_rows_have_no_split_and_tie_predicts_no():
    rows = [[7, 3]] * 4
    assert candidate_splits(rows, [1, 0, 1, 0]) == []
    assert best_split(rows, [1, 0, 1, 0]) is None
    assert build_tree(rows, [1, 0, 1, 0], 2) == {"leaf": True, "pred": 0, "n0": 2, "n1": 2}
    assert build_tree(rows, [1, 1, 1, 0], 2)["pred"] == 1


@pytest.mark.parametrize("left,right", [([], [0, 1]), ([0, 1], []), ([], [])])
def test_split_with_an_empty_side_is_rejected(left, right):
    with pytest.raises(ValueError):
        split_impurity(left, right)


@pytest.mark.parametrize("measure", [gini, entropy])
def test_empty_node_is_rejected_instead_of_dividing_by_zero(measure):
    with pytest.raises(ValueError):
        measure([])


# --- Validaciones ---
@pytest.mark.parametrize("rows,labels", [
    ([], []), ([[8, 2]], [1, 0]), ([[8, 2]], [2]), ([[8, 2]], [True]), ([[8, 2]], [1.0]),
    ([[float("nan"), 2]], [1]), ([[8, float("inf")]], [1]), ([[13, 2]], [1]), ([[8, 11]], [1]),
    ([[-1, 2]], [1]), ([["8", 2]], [1]), ([[8]], [1]), ([[8, 2]] * 201, [1] * 201),
])
def test_bad_data_is_rejected(rows, labels):
    with pytest.raises(ValueError):
        build_tree(rows, labels, 2)


@pytest.mark.parametrize("depth", [0, 5, 1.5, "2", True])
def test_bad_depth_is_rejected(depth):
    with pytest.raises(ValueError):
        build_tree(ROWS, LABELS, depth)


@pytest.mark.parametrize("seed", [-1, 2**32, 1.5, "42", True, None])
def test_bad_seed_is_rejected(seed):
    with pytest.raises(ValueError):
        mulberry32(seed)


def test_mulberry32_known_values():
    rand = mulberry32(42)
    assert [round(rand(), 6) for _ in range(6)] == [0.601104, 0.448291, 0.852466, 0.669734, 0.174814, 0.526593]


# --- Bosque con semilla 42 ---
from models.forest import (bootstrap_indices, build_forest, majority_vote,  # noqa: E402
                           predict_forest)


def test_bootstrap_rows_with_seed_42():
    samples = bootstrap_indices(6, 3, 42)
    assert [[i + 1 for i in sample] for sample in samples] == [
        [4, 3, 6, 5, 2, 4], [2, 4, 6, 3, 2, 6], [5, 2, 2, 4, 5, 4]]


def test_forest_votes_by_majority():
    forest = build_forest(ROWS, LABELS, 3, 2, 42)
    assert [(t["feature"], t["threshold"]) for t in forest] == [(0, 5.0), (1, 5.5), (0, 5.0)]
    assert predict_forest(forest, [6, 7]) == {"votes": [0, 0, 1], "pred": 0}
    assert predict_forest(forest, [4, 3]) == {"votes": [0, 0, 0], "pred": 0}
    assert predict_forest(forest, [8, 2]) == {"votes": [1, 1, 1], "pred": 1}
    assert majority_vote([1, 0, 1]) == 1 and majority_vote([0, 0, 1]) == 0


@pytest.mark.parametrize("votes", [[], [1, 0], [1, 2, 0], [True, 0, 1]])
def test_bad_votes_are_rejected(votes):
    with pytest.raises(ValueError):
        majority_vote(votes)


@pytest.mark.parametrize("n_trees", [0, 2, 27, 3.0, "3", True])
def test_bad_tree_count_is_rejected(n_trees):
    with pytest.raises(ValueError):
        build_forest(ROWS, LABELS, n_trees)


# --- Boosting: datos y tasa documentados en docs/temario.md ---
from models.boosting import best_stump, boost  # noqa: E402

BX = [1, 2, 3, 4]
BY = [2, 4, 8, 10]


def test_boosting_matches_the_hand_calculation():
    result = boost(BX, BY, rounds=2, learning_rate=0.5)
    assert result["f0"] == 6
    assert result["predictions"] == [[6, 6, 6, 6], [4.5, 4.5, 7.5, 7.5], [3.75, 3.75, 8.25, 8.25]]
    assert result["mse"] == [10, 3.25, 1.5625]
    assert [(s["threshold"], s["left"], s["right"]) for s in result["stumps"]] == [(2.5, -3, 3), (2.5, -1.5, 1.5)]


def test_residual_stump_errors_of_the_first_step():
    stump = best_stump(BX, [-4, -2, 2, 4])
    assert (stump["threshold"], stump["sse"]) == (2.5, 4)


def test_boosting_mse_never_goes_up_and_stays_finite():
    errors = boost(BX, BY, rounds=50)["mse"]
    assert len(errors) == 51
    assert all(math.isfinite(e) and e >= 0 for e in errors)
    assert all(b <= a + 1e-12 for a, b in zip(errors, errors[1:]))


def test_equal_x_values_stop_without_dividing_by_zero():
    result = boost([2, 2, 2], [1, 2, 3], rounds=5)
    assert result["stumps"] == [] and result["predictions"] == [[2, 2, 2]]


@pytest.mark.parametrize("kwargs", [
    {"rounds": -1}, {"rounds": 51}, {"rounds": 1.5}, {"learning_rate": 0}, {"learning_rate": 1.1},
    {"learning_rate": float("nan")}, {"learning_rate": True},
])
def test_bad_boosting_parameters_are_rejected(kwargs):
    with pytest.raises(ValueError):
        boost(BX, BY, **kwargs)


@pytest.mark.parametrize("x,y", [([], []), ([1], [1, 2]), ([float("nan")], [1]), ([1], [float("inf")]),
                                 ([1], [2e6]), (["1"], [1]), ([1] * 201, [1] * 201)])
def test_bad_boosting_data_is_rejected(x, y):
    with pytest.raises(ValueError):
        boost(x, y)


# --- Paridad Python <-> JavaScript ---
import json  # noqa: E402
import shutil  # noqa: E402
import subprocess  # noqa: E402

from models.tree import accuracy  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
TREES_JS = ROOT / "frontend" / "js" / "trees.js"
needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
SEEDS = [0, 1, 42, 123456, 4294967295]


def run_node(expr):
    code = f"const t=require(process.argv[1]);console.log(JSON.stringify({expr}))"
    out = subprocess.run(["node", "-e", code, str(TREES_JS)], capture_output=True, text=True, encoding="utf-8", check=True).stdout
    return json.loads(out)


@needs_node
def test_seeded_generator_is_identical_in_js():
    js = run_node(f"{SEEDS}.map(s=>{{const r=t.mulberry32(s);return Array.from({{length:500}},r)}})")
    python = []
    for seed in SEEDS:
        rand = mulberry32(seed)
        python.append([rand() for _ in range(500)])
    assert js == python  # igualdad exacta, no aproximada


@needs_node
def test_samples_trees_and_votes_match_js():
    for seed in SEEDS:
        js = run_node(f"({{s:t.bootstrapIndices(6,5,{seed}),f:t.buildForest(t.ROWS,t.LABELS,5,3,{seed})}})")
        forest = build_forest(ROWS, LABELS, 5, 3, seed)
        assert js["s"] == bootstrap_indices(6, 5, seed)
        assert js["f"] == forest
        points = [[s, c] for s in (4, 5.5, 6, 7, 8) for c in (2, 3, 6, 7, 10)]
        votes = run_node(f"{points}.map(p=>t.predictForest(t.buildForest(t.ROWS,t.LABELS,5,3,{seed}),p))")
        assert votes == [predict_forest(forest, p) for p in points]


@needs_node
def test_boosting_matches_js():
    js = run_node("t.boost(t.BOOST_X,t.BOOST_Y,14,0.5)")
    python = boost(BX, BY, 14, 0.5)
    assert js["mse"] == pytest.approx(python["mse"])
    for a, b in zip(js["predictions"], python["predictions"]):
        assert a == pytest.approx(b)


@needs_node
def test_overfit_demo_numbers_are_the_same_and_not_retouched():
    data = run_node("[t.OVER_TRAIN_ROWS,t.OVER_TRAIN_LABELS,t.OVER_TEST_ROWS,t.OVER_TEST_LABELS]")
    train_x, train_y, test_x, test_y = data
    tree = build_tree(train_x, train_y, 4)
    forest = build_forest(train_x, train_y, 15, 4, 42)
    models = (lambda p: predict(tree, p), lambda p: predict_forest(forest, p)["pred"])
    hits = [(round(accuracy(m, train_x, train_y) * 12), round(accuracy(m, test_x, test_y) * 12)) for m in models]
    # En este ejemplo el bosque NO generaliza mejor que el árbol profundo.
    assert hits == [(12, 11), (12, 11)]


@needs_node
def test_node_trees_test_passes():
    subprocess.run(["node", str(ROOT / "frontend" / "js" / "trees.test.js")], check=True)


# --- Seguridad y contenido de la página ---
import re  # noqa: E402

FRONTEND = ROOT / "frontend"
FULL_CSP = ("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; "
            "connect-src 'none'; base-uri 'none'; form-action 'none'")
# Los estilos solo pueden venir de clases CSS.
INLINE_STYLE = re.compile(r"""style\s*=|<style\b|\.style\b|cssText|setAttribute(NS)?\([^)]*["']style["']"""
                          r"""|createElement\(\s*["']style["']""", re.IGNORECASE)


def page():
    return (FRONTEND / "trees.html").read_text(encoding="utf-8")


def test_trees_page_has_the_exact_csp():
    assert f'<meta http-equiv="Content-Security-Policy" content="{FULL_CSP}">' in page()


def test_no_inline_styles_anywhere_in_the_frontend():
    files = [p for p in FRONTEND.rglob("*") if p.suffix in {".html", ".js"}]
    assert len(files) >= 7
    for f in files:
        assert not INLINE_STYLE.search(f.read_text(encoding="utf-8")), f.name


@pytest.mark.parametrize("bad", ['<p style="color:red">', "<style>p{}</style>", 'el.style.color = "red"',
                                 'el.style["color"] = 1', 'el.cssText = "x"', 'el.setAttribute("style", "x")',
                                 "el.setAttribute('style','x')", 'document.createElement("style")'])
def test_inline_style_rule_catches_bad_code(bad):
    assert INLINE_STYLE.search(bad)


def test_trees_script_does_not_read_the_url_or_write_markup():
    js = TREES_JS.read_text(encoding="utf-8")
    assert not re.search(r"location\.|URLSearchParams|document\.write|setTimeout\(\s*[\"']", js)


def test_page_table_matches_the_fixed_data():
    rows = re.findall(r"<tr><td>\d</td><td>(\d+)</td><td>(\d+)</td><td>(Sí|No)</td></tr>", page())
    assert [[int(s), int(c)] for s, c, _ in rows] == ROWS
    assert [1 if v == "Sí" else 0 for _, _, v in rows] == LABELS


def test_page_is_marked_as_unverified_example():
    html = page()
    assert "Ejemplo, no verificado" in html
    assert not re.search(r"\b(compra|vende)\b", html, re.IGNORECASE)


def test_manual_figures_without_data_are_not_shown():
    for f in FRONTEND.rglob("*"):
        if f.is_file():
            assert not re.search(r"0\.0102|0\.0007", f.read_text(encoding="utf-8")), f.name


# --- El documento y el código deben coincidir ---
DOC = ROOT / "docs" / "temario.md"
SPLIT_ROW = re.compile(r"^\| (sueño|cansancio) ≤ ([\d.]+) \| (\d)/(\d) \| (\d)/(\d) \| (\d\.\d{4}) \| (\d\.\d{4}) \|$", re.M)


def doc_section(start, end):
    module = DOC.read_text(encoding="utf-8").split("## MÓDULO 2 — ÁRBOLES")[1]
    assert start in module and end in module, f"falta la sección {start!r}"
    return module.split(start)[1].split(end)[0]


def code_rows(rows, labels):
    out = []
    for s in candidate_splits(rows, labels):
        sides = [str(v) for side in (s["left"], s["right"]) for v in (sum(side), len(side) - sum(side))]
        out.append((("sueño", "cansancio")[s["feature"]], f"{s['threshold']:g}", *sides,
                    f"{s['gini']:.4f}", f"{s['entropy']:.4f}"))
    return out


def test_document_matches_the_code():
    data = doc_section("### Conjunto fijo de 6 filas", "### Reglas del cálculo")
    table = re.findall(r"^\| (\d) \| (\d+) \| (\d+) \| (Sí|No) \|$", data, re.M)
    assert [int(n) for n, *_ in table] == [1, 2, 3, 4, 5, 6]
    assert [[int(s), int(c)] for _, s, c, _ in table] == ROWS
    assert [int(v == "Sí") for *_, v in table] == LABELS
    if shutil.which("node"):
        assert run_node("[t.ROWS,t.LABELS]") == [ROWS, LABELS]

    root = doc_section("### Paso 1", "### Paso 2")
    assert SPLIT_ROW.findall(root) == code_rows(ROWS, LABELS)
    left = [i for i, row in enumerate(ROWS) if row[1] <= 6]
    branch = doc_section("### Paso 2", "### Árbol y predicciones")
    assert SPLIT_ROW.findall(branch) == code_rows([ROWS[i] for i in left], [LABELS[i] for i in left])


def test_document_filas_of_each_split_match_the_code():
    for start, end, ids in (("### Paso 1", "### Paso 2", [1, 2, 3, 4, 5, 6]),
                            ("### Paso 2", "### Árbol y predicciones", [1, 2, 4, 5])):
        found = re.findall(r"^\| (sueño|cansancio) ≤ ([\d.]+) \| ([\d,]+) \| ([\d,]+) \| \(", doc_section(start, end), re.M)
        assert found
        for name, threshold, left, right in found:
            feature = ("sueño", "cansancio").index(name)
            expected = [i for i in ids if ROWS[i - 1][feature] <= float(threshold)]
            assert [int(v) for v in left.split(",")] == expected
            assert [int(v) for v in right.split(",")] == [i for i in ids if i not in expected]


def test_document_forest_boosting_and_overfit_match_the_code():
    forest_doc = doc_section("### Bosque: semilla 42", "### Boosting")
    rows = re.findall(r"^\| (\d) \| ([\d. ]+) \| ([\d,]+) \| (sueño|cansancio) ≤ ([\d.]+) \|$", forest_doc, re.M)
    forest = build_forest(ROWS, LABELS, 3, 2, 42)
    rand = mulberry32(42)
    assert len(rows) == 3
    for (_, values, sample, name, threshold), tree, indices in zip(rows, forest, bootstrap_indices(6, 3, 42)):
        assert values.split() == [f"{rand():.6f}" for _ in range(6)]
        assert [int(v) for v in sample.split(",")] == [i + 1 for i in indices]
        assert (("sueño", "cansancio")[tree["feature"]], f"{tree['threshold']:g}") == (name, threshold)

    result = boost(BX, BY, 2, 0.5)
    table = re.findall(r"^\| (\d) \| ([\d., ]+) \| ([\d.,−\- ]+) \| ([\d.]+) \|$", doc_section("### Boosting", "### Memorizar"), re.M)
    assert len(table) == 3
    for (m, predictions, residuals, mse), expected, error in zip(table, result["predictions"], result["mse"]):
        assert [float(v) for v in predictions.split(",")] == expected
        assert [float(v.replace("−", "-")) for v in residuals.split(",")] == [y - p for y, p in zip(BY, expected)]
        assert float(mse) == error

    assert doc_section("### Memorizar", "### Replicar").count("| 12 de 12 | 11 de 12 |") == 2
