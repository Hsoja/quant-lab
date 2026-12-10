"""Reglas comunes de todas las páginas de ML Lab: CSP, enlaces, rótulos y accesibilidad."""
import re
from html.parser import HTMLParser
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
FRONTEND = ROOT / "frontend"
CSS = (FRONTEND / "css" / "style.css").read_text(encoding="utf-8")
# Lista fija: una página nueva hace fallar la prueba hasta que se revise y se añada.
PAGES = ["formulas.html", "index.html", "neuron.html", "playground.html", "trees.html"]
EXACT_CSP = ("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; "
             "connect-src 'none'; base-uri 'none'; form-action 'none'")


class Page(HTMLParser):
    def __init__(self, name):
        super().__init__()
        self.html = (FRONTEND / name).read_text(encoding="utf-8")
        self.elements = []  # (etiqueta, atributos, ¿dentro de un <label>?)
        self._labels = 0
        self.feed(self.html)

    def handle_starttag(self, tag, attrs):
        self.elements.append((tag, dict(attrs), self._labels > 0))
        self._labels += tag == "label"

    def handle_endtag(self, tag):
        self._labels -= tag == "label"

    def all(self, tag):
        return [attrs for name, attrs, _ in self.elements if name == tag]


def test_the_list_of_pages_is_complete():
    assert sorted(p.relative_to(FRONTEND).as_posix() for p in FRONTEND.rglob("*.html")) == PAGES


@pytest.mark.parametrize("name", PAGES)
def test_exact_csp(name):
    page = Page(name)
    csp = [a for a in page.all("meta") if (a.get("http-equiv") or "").lower() == "content-security-policy"]
    assert [a["content"] for a in csp] == [EXACT_CSP]
    first_resource = min(i for i, (tag, _, _) in enumerate(page.elements) if tag in ("link", "script"))
    assert page.elements.index(("meta", csp[0], False)) < first_resource  # la CSP va antes de cargar nada


@pytest.mark.parametrize("name", PAGES)
def test_metadata(name):
    page = Page(name)
    assert page.all("html")[0].get("lang") == "es"
    metas = {a.get("name"): a.get("content") for a in page.all("meta")}
    assert metas["viewport"] == "width=device-width, initial-scale=1"
    assert metas["referrer"] == "no-referrer" and len(metas["description"]) > 20
    assert any(a.get("rel") == "icon" for a in page.all("link"))
    assert len(page.all("h1")) == 1
    if page.all("script"):
        assert page.all("noscript"), "falta el aviso sin JavaScript"


@pytest.mark.parametrize("name", PAGES)
def test_internal_links_and_resources_exist(name):
    page = Page(name)
    ids = {a["id"] for _, a, _ in page.elements if "id" in a}
    for _, attrs, _ in page.elements:
        for key in ("href", "src"):
            if key in attrs:
                assert not re.match(r"[a-z]+:|//|/|#$", attrs[key]), f"{name}: enlace no relativo {attrs[key]}"
                assert (FRONTEND / attrs[key]).is_file(), f"{name}: roto {attrs[key]}"
        for key in ("for", "aria-controls", "aria-labelledby", "aria-describedby"):
            for target in (attrs.get(key) or "").split():
                assert target in ids, f"{name}: {key} apunta a un id que no existe: {target}"


@pytest.mark.parametrize("name", PAGES)
def test_labels_say_example_not_verified_and_never_recommend(name):
    html = Page(name).html
    assert "Ejemplo, no verificado" in html
    assert not re.search(r"\b(compra|compre|vende|venda)\b", html, re.IGNORECASE)


@pytest.mark.parametrize("name", PAGES)
def test_controls_charts_and_scroll_areas_have_names(name):
    page = Page(name)
    labelled = {a["for"] for a in page.all("label") if "for" in a}
    for tag, attrs, inside_label in page.elements:
        if tag in ("input", "select"):
            assert inside_label or attrs.get("id") in labelled, f"{name}: control sin etiqueta {attrs}"
        if tag == "svg":
            assert attrs.get("role") == "img" and attrs.get("aria-label"), f"{name}: gráfico sin nombre"
        if "scroll" in (attrs.get("class") or "").split():
            assert attrs.get("tabindex") == "0" and attrs.get("aria-label") and attrs.get("role") == "region"
        assert int(attrs.get("tabindex") or 0) <= 0, f"{name}: no se altera el orden del teclado"


def test_scripts_do_not_open_external_links():
    for script in (FRONTEND / "js").glob("*.js"):
        assert not re.search(r"window\.open|\.href\s*=|location\s*=", script.read_text(encoding="utf-8")), script.name


# --- Movimiento y foco ---
def test_reduced_motion_covers_everything():
    block = CSS.split("@media (prefers-reduced-motion: reduce)")[1].splitlines()[0]
    assert "*, *::before, *::after" in block
    assert "transition:none !important" in block and "animation:none !important" in block
    assert "prefers-reduced-motion" in (FRONTEND / "js" / "formulas.js").read_text(encoding="utf-8")


def test_focus_is_visible_on_every_kind_of_control():
    rule = re.search(r"^([^\n{]*:focus-visible[^{]*)\{([^}]*)\}", CSS, re.M)
    for selector in ("a", "input", "button", "select", "[tabindex]"):
        assert f"{selector}:focus-visible" in rule.group(1)
    assert "outline:3px solid" in rule.group(2)
    assert not re.search(r"outline\s*:\s*(none|0)", CSS)


# --- Contraste (WCAG 2.1) leído del CSS ---
def variable(name):
    return re.search(rf"--{name}:\s*(#[0-9A-Fa-f]{{3,6}})", CSS).group(1)


def color_of(selector):
    return re.search(rf"^{re.escape(selector)} \{{[^}}]*?(?<![-\w])color:\s*(#[0-9A-Fa-f]{{3,6}})", CSS, re.M).group(1)


def luminance(hex_color):
    value = hex_color.lstrip("#")
    value = "".join(c * 2 for c in value) if len(value) == 3 else value
    channels = [int(value[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    r, g, b = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a, b):
    high, low = sorted((luminance(a), luminance(b)), reverse=True)
    return (high + 0.05) / (low + 0.05)


def test_contrast_formula():
    assert contrast("#000", "#fff") == pytest.approx(21)


@pytest.mark.parametrize("foreground", ["ink", "link", "error"])
@pytest.mark.parametrize("background", ["bg", "soft"])
def test_text_contrast(foreground, background):
    color = {"ink": variable("ink"), "link": color_of("a"), "error": color_of(".error")}[foreground]
    assert contrast(color, variable(background)) >= 4.5


def test_button_and_highlight_contrast():
    assert contrast("#000", variable("blue")) >= 4.5
    best = re.search(r"\.best td \{[^}]*background:(#[0-9A-Fa-f]{6})", CSS).group(1)
    assert contrast(variable("ink"), best) >= 4.5


@pytest.mark.parametrize("background", ["bg", "soft"])
def test_focus_and_lines_contrast(background):
    assert contrast(variable("blue"), variable(background)) >= 3


# --- README ---
def test_readme_names_only_pages_that_exist():
    readme = (ROOT / "README.md").read_text(encoding="utf-8").split("## ML Lab module")[1]
    names = re.findall(r"`(?:frontend/)?([a-z]+\.html)`", readme)
    assert set(names) == set(PAGES)
