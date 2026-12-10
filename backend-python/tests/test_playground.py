"""Paridad Python/JavaScript, página del playground y documento contra código."""
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from models.dataset import parse_bytes  # noqa: E402
from models.isolation import c_factor, isolation_forest  # noqa: E402
from models.kmeans import kmeans, standardize  # noqa: E402
from models.rng import mulberry32  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
FRONTEND = ROOT / "frontend"
JS = FRONTEND / "js" / "playground.js"
SAMPLE = ROOT / "backend-python" / "data" / "sample_data.csv"
ROWS = [[1, 2], [2, 1], [8, 8], [9, 9], [10, 10], [16, 15]]
SEEDS = [0, 1, 42, 123456, 4294967295]
FULL_CSP = ("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; "
            "connect-src 'none'; base-uri 'none'; form-action 'none'")
needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")


def run_node(expr, payload=None):
    """Evalúa expr en Node con p = playground.js e input = payload (por la entrada estándar)."""
    code = ("const p=require(process.argv[1]);const input=JSON.parse(require('fs').readFileSync(0,'utf8'));"
            f"console.log(JSON.stringify({expr}))")
    out = subprocess.run(["node", "-e", code, str(JS)], input=json.dumps(payload), capture_output=True,
                         text=True, check=True).stdout
    return json.loads(out)


def dataset(n):
    rand = mulberry32(7)
    return [[round(rand() * 100, 3), round(rand() * 5, 3), int(rand() * 4)] for _ in range(n)]


# --- Paridad ---
@needs_node
def test_generator_and_c_factor_match():
    got = run_node("input.map(s=>{const r=p.mulberry32(s);return Array.from({length:1000},r)})", SEEDS)
    for seed, values in zip(SEEDS, got):
        rand = mulberry32(seed)
        assert values == [rand() for _ in range(1000)]
    sizes = list(range(0, 260))
    assert run_node("input.map(p.cFactor)", sizes) == [c_factor(n) for n in sizes]


@needs_node
@pytest.mark.parametrize("rows", [ROWS, dataset(300)], ids=["6", "300"])
@pytest.mark.parametrize("seed", SEEDS)
def test_isolation_forest_matches(rows, seed):
    py = isolation_forest(rows, n_trees=20, seed=seed)
    js = run_node("p.isolationForest(input.rows,20,256,input.seed)", {"rows": rows, "seed": seed})
    assert js["samples"] == py["samples"] and js["trees"] == py["trees"]
    assert js["path_lengths"] == py["path_lengths"]
    assert js["scores"] == pytest.approx(py["scores"], abs=1e-12)


@needs_node
@pytest.mark.parametrize("k", [2, 3, 5])
def test_kmeans_and_scaling_match(k):
    rows = dataset(120)
    assert run_node("p.standardize(input)", rows) == standardize(rows)
    py = kmeans(standardize(rows), k)
    js = run_node("p.kmeans(p.standardize(input.rows),input.k)", {"rows": rows, "k": k})
    assert (js["labels"], js["centers"], js["sse"], js["iterations"]) == (
        py["labels"], py["centers"], py["sse"], py["iterations"])


CSV_CASES = [
    "a,b\n1,2\n3,4\n5,6\n", "﻿a,b\r\n1,2\r\n3,4\r\n-5.5,0", "año,Precio 1\n1,2\n3,4\n5,6",
    "__proto__,b\n1,2\n1,2\n1,2", "a,b\n1000000000,2\n1,2\n1,2", "a,b\n1000000001,2\n1,2\n1,2",
    "a,b\n12abc,2\n1,2\n1,2", "a,b\nNaN,2\n1,2\n1,2", "a,b\nInfinity,2\n1,2\n1,2", "a,b\n,2\n1,2\n1,2",
    "a,a\n1,2\n1,2\n1,2", "a,A\n1,2\n1,2\n1,2", "a,b\n\"1\",2\n1,2\n1,2", "a;b\n1;2\n1;2\n1;2",
    "a,b\n1,5,2\n1,2\n1,2", "a,b\r1,2\r1,2\r1,2", "a,b\n1,2\n1,2\n1,2\n\n", "﻿﻿a,b\n1,2\n1,2\n1,2",
    "a,b\n1,\x002\n1,2\n1,2", "a,b\n1,2 \n1,2\n1,2", "a,b\n١,2\n1,2\n1,2", "<b>,c\n1,2\n1,2\n1,2",
    "a,b\n=1,2\n1,2\n1,2", "1,2\n1,2\n1,2\n1,2", "a ,b\n1,2\n1,2\n1,2", "", "a,b\n1,2\n1,2",
    "a" * 31 + ",b\n1,2\n1,2\n1,2", "a,b\n0." + "1" * 19 + ",2\n1,2\n1,2",
    "a,b\n" + "1,2\n" * 501, "a,b\n" + "1,2\n" * 500,
]


@needs_node
def test_csv_reader_matches():
    def py(data):
        try:
            return parse_bytes(data)
        except ValueError as error:
            return {"error": str(error)}

    cases = [list(c.encode("utf-8")) for c in CSV_CASES] + [[97, 44, 98, 10, 255, 44, 50]]
    js = run_node("input.map(b=>{try{return p.parseBytes(Uint8Array.from(b))}catch(e){return {error:e.message}}})", cases)
    assert js == [py(bytes(c)) for c in cases]


@needs_node
def test_node_parity_file_passes():
    subprocess.run(["node", str(FRONTEND / "js" / "playground.test.js")], check=True, capture_output=True)


def test_embedded_example_equals_the_csv_file():
    js = JS.read_text(encoding="utf-8")
    embedded = re.search(r'const SAMPLE_CSV = "([^"]*)";', js).group(1).replace("\\n", "\n")
    assert embedded == SAMPLE.read_text(encoding="utf-8").replace("\r\n", "\n")


# --- Página ---
def page():
    return (FRONTEND / "playground.html").read_text(encoding="utf-8")


def test_page_has_the_exact_csp_and_labels():
    assert f'<meta http-equiv="Content-Security-Policy" content="{FULL_CSP}">' in page()
    assert "Ejemplo, no verificado" in page() and "<form" not in page()
    assert not re.search(r"\b(compra|vende)\b", page() + JS.read_text(encoding="utf-8"), re.IGNORECASE)


def test_script_has_no_dangerous_apis():
    js = JS.read_text(encoding="utf-8")
    assert not re.search(r"parseFloat|parseInt|location\.|URLSearchParams|document\.write|indexedDB|"
                         r"createObjectURL|\bimport\s*\(|sendBeacon|Worker|setTimeout", js)


def test_file_size_is_checked_before_reading():
    body = JS.read_text(encoding="utf-8").split("async function useFile")[1]
    assert body.index("checkSize(file.size)") < body.index("file.arrayBuffer()")
