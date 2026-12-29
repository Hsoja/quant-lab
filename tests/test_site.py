"""Las páginas separadas: mismos controles que la hoja original, enlaces vivos y CSP estricta."""

import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
PAGES = ["index", "evaluar", "tipos", "monitor", "monte-carlo", "cartera", "riesgo", "bonos", "diario",
         "aprender", "privacidad", "terminos"]


@pytest.fixture(scope="module")
def site() -> dict:
    subprocess.run([sys.executable, str(ROOT / "scripts" / "build_site.py")], check=True)
    return {n: (ROOT / "site" / f"{n}.html").read_text(encoding="utf-8") for n in PAGES}


def test_every_control_id_survives(site):
    original = (ROOT / "examples" / "reporte_ejemplo.html").read_text(encoding="utf-8")
    body = original[original.index("<body"):original.rindex("\n  <script>")]
    ids = set(re.findall(r'<(?:input|button|select|textarea|section)\b[^>]*?\bid="([^"]+)"', body))
    for name, html in site.items():
        missing = {i for i in ids if f'id="{i}"' not in html}
        assert not missing, f"{name}: {missing}"


def test_ids_are_unique(site):
    for name, html in site.items():
        ids = re.findall(r'<[a-z][^>]*?\sid="([^"]+)"', html[html.index("<body"):])
        assert not {i for i in ids if ids.count(i) > 1}, name


def test_no_inline_script_no_external_load_and_links_exist(site):
    for name, html in site.items():
        assert re.findall(r"<script[^>]*>", html, re.IGNORECASE) == ['<script src="lab-app.js">'], name
        assert "script-src 'self'" in html
        assert not re.search(r'(?:src)="https?://', html), name
        for href in re.findall(r'<a [^>]*href="([^"#]+)', html):
            if not href.startswith("https://"):
                assert (ROOT / "site" / href).exists(), f"{name}: {href}"
        assert html.count('src="logo.png"') >= 2


def test_shell_uses_no_forbidden_apis_and_headers_block_framing(site):
    shell = (ROOT / "report" / "redesign" / "shell.js").read_text(encoding="utf-8")
    assert not re.search(r"innerHTML|eval\(|fetch\(|XMLHttpRequest|WebSocket|localStorage|document\.cookie", shell)
    headers = (ROOT / "site" / "_headers").read_text(encoding="utf-8")
    assert "frame-ancestors 'none'" in headers and "nosniff" in headers and "Strict-Transport-Security" in headers and "! Access-Control-Allow-Origin" in headers


def test_script_name_is_not_one_that_ad_blockers_drop(site):
    # EasyPrivacy bloquea "/quant.js" (rastreador de Quantcast): la página quedaba sin código
    for name, html in site.items():
        assert "quant.js" not in html, name


def test_monte_carlo_connect_src_survives_pages_html_redirect(site):
    # Cloudflare Pages redirige /monte-carlo.html -> /monte-carlo (comportamiento propio
    # de Pages, "Serving Pages": no configurable desde este repo). La cabecera connect-src
    # solo se aplica a la ruta final servida, así que _headers debe cubrir ambas rutas o
    # el navegador bloquea el fetch() al Worker después del redirect.
    headers = (ROOT / "site" / "_headers").read_text(encoding="utf-8")
    blocks = headers.split("\n\n")
    mc_blocks = [b for b in blocks if b.splitlines()[0] in ("/monte-carlo", "/monte-carlo.html")]
    assert len(mc_blocks) == 2, "se esperaban bloques de _headers para /monte-carlo y /monte-carlo.html"
    for block in mc_blocks:
        assert "connect-src" in block and "quant-lab-price-worker" in block
