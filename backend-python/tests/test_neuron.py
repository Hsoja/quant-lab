import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from models.neuron import neuron  # noqa: E402

W = [2.5, 2.0, -3.5]
B = -1.6


def test_gym_example():
    z, p = neuron([0.9, 0.7, 0.2], W, B)
    assert z == pytest.approx(1.35)
    assert p == pytest.approx(0.794, abs=0.001)


def test_legs_high_gives_rest_day():
    z, p = neuron([0.9, 0.7, 0.9], W, B)
    assert z == pytest.approx(-1.10)
    assert p == pytest.approx(0.25, abs=0.001)


@pytest.mark.parametrize("x", [[], [0.9, 0.7], [1.1, 0.5, 0.5], [-0.1, 0.5, 0.5],
                               [math.nan, 0.5, 0.5], [math.inf, 0.5, 0.5]])
def test_invalid_inputs(x):
    with pytest.raises(ValueError):
        neuron(x, W, B)


def test_invalid_bias():
    with pytest.raises(ValueError):
        neuron([0.5, 0.5, 0.5], W, math.nan)


# --- Pruebas estáticas del frontend (MODO A) ---
import json
import re
import shutil
import subprocess

FRONTEND = Path(__file__).resolve().parents[2] / "frontend"
FORBIDDEN = [r"innerHTML", r"outerHTML", r"insertAdjacentHTML", r"\beval\s*\(", r"new Function",
             r"\bfetch\s*\(", r"XMLHttpRequest", r"WebSocket", r"document\.cookie", r"localStorage", r"sessionStorage", r"http://"]


def _frontend_files():
    return [p for p in FRONTEND.rglob("*") if p.suffix in {".html", ".js", ".css"}]


@pytest.mark.parametrize("pattern", FORBIDDEN)
def test_no_forbidden_apis(pattern):
    for f in _frontend_files():
        text = f.read_text(encoding="utf-8")
        # 'http://' permitido solo como namespace SVG del estándar
        text = text.replace("http://www.w3.org/2000/svg", "")
        assert not re.search(pattern, text), f"{pattern} found in {f.name}"


# Lista fija de scripts permitidos (rutas relativas a frontend/). Añadir uno requiere decisión explícita.
ALLOWED_SCRIPTS = {"js/neuron.js", "js/formulas.js", "js/trees.js", "js/playground.js"}
REQUIRED_CSP = ["default-src 'none'", "script-src 'self'", "connect-src 'none'",
                "base-uri 'none'", "form-action 'none'"]


def _pages():
    """Páginas con contenido (las de fases futuras siguen vacías y se saltan)."""
    pages = {}
    for page in sorted(FRONTEND.glob("*.html")):
        html = page.read_text(encoding="utf-8")
        if html.strip():
            pages[page.name] = html
    return pages


def _csp(html):
    m = re.search(r'<meta[^>]+http-equiv="Content-Security-Policy"[^>]+content="([^"]*)"', html)
    assert m, "página sin CSP en <meta>"
    return m.group(1)


def _script_tags(html):
    return re.findall(r"<script\b([^>]*)>", html, flags=re.IGNORECASE)


@pytest.mark.parametrize("name", sorted(_pages()))
def test_csp_keeps_required_directives(name):
    csp = _csp(_pages()[name])
    directives = [d.strip() for d in csp.split(";")]
    for required in REQUIRED_CSP:
        assert required in directives, f"{name}: falta {required}"
    assert "unsafe-inline" not in csp and "unsafe-eval" not in csp


@pytest.mark.parametrize("name", sorted(_pages()))
def test_no_inline_scripts_or_event_handlers(name):
    html = _pages()[name]
    for attrs in _script_tags(html):
        assert re.search(r"\bsrc\s*=", attrs), f"{name}: script inline"
    # <script>...</script> con contenido entre las etiquetas
    for body in re.findall(r"<script\b[^>]*>(.*?)</script>", html, flags=re.IGNORECASE | re.DOTALL):
        assert not body.strip(), f"{name}: script inline"
    assert not re.search(r"<[a-z][^>]*\son[a-z]+\s*=", html, flags=re.IGNORECASE), f"{name}: manejador onclick/onload"
    assert not re.search(r"javascript:", html, flags=re.IGNORECASE), f"{name}: URL javascript:"


@pytest.mark.parametrize("name", sorted(_pages()))
def test_no_external_scripts_or_resources(name):
    html = _pages()[name]
    for attrs in _script_tags(html):
        m = re.search(r"\bsrc\s*=\s*[\"']([^\"']*)[\"']", attrs)
        assert m and not re.match(r"(?i)(https?:|//|data:|blob:)", m.group(1)), f"{name}: script externo"
    assert not re.search(r"(src|href)=\"(https?:)?//", html), f"{name}: recurso externo"


@pytest.mark.parametrize("name", sorted(_pages()))
def test_only_allowed_scripts(name):
    for attrs in _script_tags(_pages()[name]):
        m = re.search(r"\bsrc\s*=\s*[\"']([^\"']*)[\"']", attrs)
        assert m and m.group(1) in ALLOWED_SCRIPTS, f"{name}: script no permitido {m and m.group(1)}"


def test_csp_test_helpers_catch_bad_pages():
    """Comprueba que las reglas fallan con páginas malas (el test no es vacío)."""
    bad_inline = '<script>alert(1)</script>'
    assert re.search(r"<script\b[^>]*>(.*?)</script>", bad_inline, flags=re.DOTALL).group(1).strip()
    assert re.search(r"<[a-z][^>]*\son[a-z]+\s*=", '<button onclick="x()">', flags=re.IGNORECASE)
    assert re.match(r"(?i)(https?:|//|data:|blob:)", "https://cdn.example/x.js")
    assert "js/otro.js" not in ALLOWED_SCRIPTS


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_js_matches_python():
    code = ("const n=require(process.argv[1]);"
            "console.log(JSON.stringify(n.neuron([0.9,0.7,0.2])))")
    out = subprocess.run(["node", "-e", code, str(FRONTEND / "js" / "neuron.js")],
                         capture_output=True, text=True, encoding="utf-8", check=True).stdout
    js = json.loads(out)
    z, p = neuron([0.9, 0.7, 0.2], W, B)
    assert js["z"] == pytest.approx(z) and js["p"] == pytest.approx(p)


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_node_parity_file_passes():
    subprocess.run(["node", str(FRONTEND / "js" / "neuron.test.js")], check=True)
