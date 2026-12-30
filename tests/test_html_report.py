import base64
import hashlib
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from calc.fcf import CagrResult, FcfResult
from extract.facts import Citation, CitedValue
from report.html_report import build_html_report


def _node_check(js: str, tmp_dir=None):
    """`node --check` sobre un archivo temporal (/dev/stdin no existe en todos los entornos)."""
    import tempfile
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as fh:
        fh.write(js)
        path = fh.name
    try:
        return subprocess.run(["node", "--check", path], capture_output=True, text=True, encoding="utf-8", timeout=10)
    finally:
        import os
        os.unlink(path)


def _cv(value, label, citation_text=None, derivado=False, nota=""):
    citation = (
        Citation(doc_id="CIK0000000001-0000000001-26-000001", seccion="Estado de resultados", frase_exacta=citation_text, hash="h",
                 seccion_confirmada=True)
        if citation_text is not None
        else None
    )
    return CitedValue(concept=label, label=label, value=value, citation=citation, derivado=derivado, nota=nota)


def _verified_fixture(xss_payload=None):
    frase = xss_payload or "Revenue $ 1,100"
    return {
        "revenue": _cv(1100.0, "Ingresos", frase),
        "operating_income": _cv(600.0, "Utilidad operativa", "Operating income $ 600"),
        "depreciation_amortization": _cv(100.0, "Depreciación y amortización", "D&A $ 100"),
        "ebitda": _cv(700.0, "EBITDA (derivado)", derivado=True, nota="EBITDA = ..."),
        "income_tax_expense": _cv(80.0, "Gasto por impuestos (devengado)", "Tax expense $ 80"),
        "income_tax_paid": _cv(90.0, "Impuestos pagados en efectivo (referencia)", "Taxes paid $ 90"),
        "capex": _cv(50.0, "CAPEX", "Capex $ 50"),
        "working_capital_change": CitedValue(
            concept="wk", label="Variación de capital de trabajo", value=None, citation=None,
            nota="no reporta línea agregada (no verificado)",
        ),
    }


def _fcf_cagr():
    fcf = FcfResult(value=None, componentes_no_verificados=["Variación de capital de trabajo"], nota="falta ΔWK")
    cagr = CagrResult(value=0.05, years=1.0, inicio=None, fin=None, nota="CAGR de prueba")
    return fcf, cagr


def test_html_report_escapes_xss_payload_in_citation():
    payload = "<img src=x onerror=alert(1)>"
    # termina en el número para que el verificador la deje pasar y se pinte
    verified = _verified_fixture(xss_payload=payload + " 1,100")
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr,
    )
    assert "<img src=x onerror=alert(1)>" not in html
    assert "&lt;img src=x onerror=alert(1)&gt;" in html


def test_html_report_escapes_xss_in_change_summary():
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr,
        resumen_cambios="<script>alert(1)</script>",
    )
    assert "<script>alert(1)</script>" not in html
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in html


def test_html_report_escapes_xss_in_company_name_and_doc_id():
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="<script>alert(1)</script>", filing_doc_id="\"><svg onload=alert(1)>",
        verified=verified, fcf=fcf, cagr=cagr,
    )
    assert "<script>alert(1)</script>" not in html
    assert "<svg onload=alert(1)>" not in html


def test_html_report_has_strict_csp_and_no_external_resources():
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr,
    )
    assert "Content-Security-Policy" in html
    assert "default-src 'none'" in html
    # No se carga ningún recurso de terceros (scripts, estilos, imágenes, fuentes):
    # ni <script src=, ni <link ... href=, ni fuentes de CDN o de Google Fonts.
    assert "<script src=" not in html.lower()
    assert "<link " not in html.lower()
    assert "cdn." not in html.lower()
    assert "fonts.googleapis" not in html.lower()
    # El único https:// permitido fuera de la CSP es: el enlace al repositorio
    # (navegación decidida por la persona), las referencias a TradingView dentro
    # del <script> (solo se usan para armar el src de un <iframe> con sandbox,
    # nunca un script ni un estilo cargado por nuestra cuenta), y las URL fijas
    # del Worker de precio en vivo (SPEC.md 14.3/14.6) y de fundamentales en
    # vivo (SPEC.md 14.8) — los dos únicos fetch() autorizados, mismo origen.
    http_links = [line for line in html.splitlines() if "http://" in line or "https://" in line]
    assert all(
        "Content-Security-Policy" in line
        or "tradingview.com" in line
        or 'href="https://www.sec.gov/Archives/edgar/data/' in line  # link oficial de la cita
        or 'indexOf("https://www.sec.gov/") === 0' in line  # el navegador solo enlaza a la SEC
        or "tradingview-widget.com" in line
        or "www.w3.org/2000/svg" in line  # identificador de espacio de nombres SVG, no un recurso
        or ("github.com/Hsoja/quant-lab" in line and 'rel="noopener noreferrer"' in line)
        or 'var WORKER_BASE_URL = "https://quant-lab-price-worker.katherinemauricio7.workers.dev";' in line
        or 'var FUNDAMENTALS_WORKER_URL = "https://quant-lab-price-worker.katherinemauricio7.workers.dev";' in line
        for line in http_links
    )


def test_html_report_has_no_dangerous_js_patterns():
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr,
    )
    for forbidden in ("innerHTML", "eval(", "new Function", "document.write", "onerror=", "onclick="):
        assert forbidden not in html


def test_html_report_risk_section_appears_before_figures_and_never_recommends():
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr,
    )
    assert html.index("Riesgo y limitaciones") < html.index("Cifras con fuente")
    for forbidden in ("compra esta acción", "vende ahora", "recomendamos comprar"):
        assert forbidden not in html.lower()
    assert "no es asesoría financiera" in html.lower()


def test_html_report_respects_prefers_reduced_motion():
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr,
    )
    assert "prefers-reduced-motion" in html


def test_inline_script_is_allowed_by_its_own_csp():
    """Caso real que pasó: la CSP decía `script-src 'self'` sin permitir el
    <script> inline de la propia página. El navegador lo bloqueaba en
    silencio (sin error visible) y TODO el contenido con clase `.reveal`
    (riesgo, pasos, tarjetas, confianza) se quedaba en opacity:0 para
    siempre, porque el script que agrega `.is-visible` nunca llegaba a
    correr. Esta prueba recalcula, igual que haría un navegador, el hash
    SHA-256 del <script> tal como quedó en el HTML y confirma que SÍ está
    en la lista de permitidos de la CSP."""
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr,
    )
    script_match = re.search(r"<script>(.*?)</script>", html, re.DOTALL)
    assert script_match, "no se encontró el <script> de la página"
    digest = base64.b64encode(hashlib.sha256(script_match.group(1).encode("utf-8")).digest()).decode("ascii")

    csp_match = re.search(r'Content-Security-Policy" content="([^"]+)"', html)
    assert csp_match, "no se encontró la Content-Security-Policy"
    csp = csp_match.group(1)

    assert f"sha256-{digest}" in csp, (
        "el script-src de la CSP no permite este <script> exacto: "
        "el navegador lo bloquearía y la página se quedaría en blanco"
    )
    assert "'unsafe-inline'" not in csp.split("script-src")[1].split(";")[0], (
        "no debe depender de 'unsafe-inline' para scripts: el hash es la protección real"
    )


@pytest.mark.skipif(shutil.which("node") is None, reason="node no está disponible en este entorno")
def test_inline_script_has_no_syntax_errors():
    """Confirma, con un intérprete de JS de verdad, que el <script> no tiene
    errores de sintaxis — una prueba de texto no lo detectaría."""
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr,
    )
    script_match = re.search(r"<script>(.*?)</script>", html, re.DOTALL)
    assert script_match
    result = _node_check(script_match.group(1))
    assert result.returncode == 0, result.stderr


def test_reveal_content_is_visible_by_default_without_javascript():
    """Defensa en profundidad: si el script no corre por CUALQUIER motivo
    (no solo el de la prueba anterior), el contenido .reveal nunca debe
    depender de JS para mostrarse. Solo se "pre-esconde" bajo `.js-ready`,
    una clase que el propio script agrega como primera línea; sin JS, esa
    clase nunca existe y el valor por defecto del CSS es visible."""
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr,
    )
    style_match = re.search(r"<style>(.*?)</style>", html, re.DOTALL)
    assert style_match
    css = style_match.group(1)
    # Ninguna línea cuyo selector EMPIECE en ".reveal" (bare, sin ".js-ready"
    # antes) puede esconderlo (opacity: 0) — eso sería volver al bug original.
    bare_hidden_rules = [
        line for line in css.splitlines()
        if re.match(r"\s*\.reveal\s*\{", line) and "opacity: 0" in line
    ]
    assert not bare_hidden_rules, f"`.reveal` se esconde sin `.js-ready` por delante: {bare_hidden_rules}"
    assert ".js-ready .reveal" in css
    assert 'classList.add("js-ready")' in html


def _sample_companies():
    return {
        "FAKE": {
            "ticker": "FAKE",
            "filing_doc_id": "CIK0000000001-0000000001-26-000001",
            "report_date": "2025-12-31",
            "figures": {
                "revenue": {
                    "label": "Ingresos", "value": 1100.0, "derivado": False, "no_verificado": False,
                    "nota": None, "citation": {"doc_id": "CIK0000000001-0000000001-26-000001", "seccion": "S", "frase_exacta": "Revenue $ 1,100"},
                },
            },
            "fcf": {"value": None, "nota": "falta ΔWK"},
            "cagr": {"value": 0.05, "nota": "CAGR de prueba"},
            "valuation": {
                "price": 10.0, "price_as_of": "2025-12-31",
                "price_citation": {"doc_id": "YAHOO-CHART:FAKE", "seccion": "Cotización", "frase_exacta": '"regularMarketPrice":10'},
                "pe": 12.5, "fcf_yield": None, "market_cap": 1000.0, "veredicto": "barata",
                "nota": "Lectura automática simple; es una prueba.",
            },
        }
    }


def test_try_it_section_absent_without_companies_data():
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr, companies=None,
    )
    # El script siempre menciona estos IDs (debe degradarse sin datos), pero
    # el HTML de la sección en sí solo existe si se le dieron empresas.
    assert 'data-json=' not in html
    assert 'id="evaluator-form"' not in html
    assert '<h2 id="try-it-title">' not in html


def test_try_it_section_has_warning_and_bot_avatar():
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr, companies=_sample_companies(),
        evaluator_examples=_load_real_evaluator_examples(),
    )
    assert "EJEMPLO - NO VERIFICADO" in html
    assert "no es asesoría financiera" in html.lower() or "asesoría financiera" in html
    assert "bot-avatar" in html
    assert 'id="evaluator-form"' in html
    assert 'id="evaluator-result"' in html


def test_try_it_section_escapes_embedded_company_data():
    companies = _sample_companies()
    companies["FAKE"]["figures"]["revenue"]["citation"]["frase_exacta"] = "<script>alert(1)</script>"
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr, companies=companies,
        evaluator_examples=_load_real_evaluator_examples(),
    )
    assert "<script>alert(1)</script>" not in html
    # El JSON va dentro de un atributo HTML (data-json), nunca en un <script> propio.
    assert 'id="companies-data"' in html
    assert re.search(r'<script[^>]*>\s*\{', html) is None


def test_try_it_section_js_has_no_syntax_errors():
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr, companies=_sample_companies(),
    )
    script_match = re.search(r"<script>(.*?)</script>", html, re.DOTALL)
    assert script_match
    if shutil.which("node") is None:
        pytest.skip("node no está disponible en este entorno")
    result = _node_check(script_match.group(1))
    assert result.returncode == 0, result.stderr


# --- Evaluador por ticker ("Pruébalo con una empresa", EJEMPLO - NO VERIFICADO) ---

_EVALUATOR_EXAMPLES_PATH = (
    Path(__file__).resolve().parent.parent / "examples" / "evaluator_examples.json"
)


def _load_real_evaluator_examples():
    return json.loads(_EVALUATOR_EXAMPLES_PATH.read_text(encoding="utf-8"))


def test_evaluator_examples_file_covers_aapl_spy_btc_with_required_fields():
    data = _load_real_evaluator_examples()
    for ticker in ("SPGI", "AAPL", "MSFT", "NVDA", "SPY", "BTC"):
        item = data[ticker]
        assert item["ticker"] == ticker
        assert item["nombre"]
        assert item["sector"]
        assert item["tipo_activo"]
        assert item["banda_valor_justo_baja"] < item["banda_valor_justo_alta"]
        assert item["horizonte_minimo_anios"] > 0
        assert item["fuente"] == "EJEMPLO - NO VERIFICADO"


def test_evaluator_section_renders_form_and_embeds_example_data():
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr, companies=None,
        evaluator_examples=_load_real_evaluator_examples(),
    )
    for element_id in ("evaluator-form", "evaluator-ticker", "evaluator-price", "evaluator-horizon", "evaluator-error", "evaluator-result"):
        assert f'id="{element_id}"' in html
    assert 'id="evaluator-data"' in html
    for ticker in ("AAPL", "MSFT", "NVDA", "SPY", "BTC"):
        assert ticker in html  # el JSON va escapado dentro del atributo data-json
    assert "EJEMPLO - NO VERIFICADO" in html
    # El "_meta" del archivo de datos nunca debe llegar al navegador como ticker.
    assert '"_meta"' not in html


def test_evaluator_section_validation_and_not_found_messages_are_in_the_script():
    from report.html_report import _SCRIPT

    assert "Revisa el ticker / precio." in _SCRIPT
    assert "Empresa de ejemplo no encontrada." in _SCRIPT
    assert "/^[A-Z]{1,5}$/" in _SCRIPT
    assert '"PASA"' in _SCRIPT and "NO PASA" in _SCRIPT
    assert "Qué arreglar primero" in _SCRIPT


def test_evaluator_has_qlib_style_flow_stepper():
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr, companies=None,
        evaluator_examples=_load_real_evaluator_examples(),
    )
    assert 'class="flow-stepper"' in html
    for label in ("Señal", "Riesgo", "Cartera", "Ejecución", "Journal"):
        assert label in html
    # Ejecución no existe como sección: nunca se enlaza. Cartera ya funciona.
    assert html.count("(próximamente)") == 1
    assert 'href="#cartera"' in html and 'id="cartera"' in html
    assert 'href="#prueba"' in html
    assert 'href="#simulacion"' in html
    assert 'href="#diario"' in html
    assert "github.com/microsoft/qlib" in html
    assert "RD-Agent" not in html  # RD-Agent es otro repo: no se instala ni se menciona en la página


def test_evaluator_js_has_no_syntax_errors():
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr, companies=_sample_companies(),
        evaluator_examples=_load_real_evaluator_examples(),
    )
    script_match = re.search(r"<script>(.*?)</script>", html, re.DOTALL)
    assert script_match
    if shutil.which("node") is None:
        pytest.skip("node no está disponible en este entorno")
    result = _node_check(script_match.group(1))
    assert result.returncode == 0, result.stderr


def _sample_companies_with_qa():
    companies = _sample_companies()
    companies["FAKE"]["tradingview_symbol"] = "NYSE:FAKE"
    companies["FAKE"]["qa"] = [
        {"pregunta": "¿Cómo le fue en ingresos?", "respuesta": "Los ingresos fueron de US$ 1,100,000,000."},
        {"pregunta": "¿Cuál es el riesgo?", "respuesta": "El FCF no se pudo calcular (no verificado)."},
    ]
    return companies


def test_live_widgets_use_sandboxed_iframe_with_no_dangerous_permissions():
    # La cinta de precios (ticker-tape) es el único widget de TradingView que
    # queda en la página desde que "Pruébalo con una empresa" pasó a correr
    # con datos de ejemplo (ver _SCRIPT, función tvFrame): se prueba ahí.
    html = _plain_html()
    assert "sandbox" in html
    for dangerous in ("allow-forms", "allow-top-navigation", "allow-modals", "allow-pointer-lock"):
        assert dangerous not in html
    assert "embed-widget/" in html
    assert '"ticker-tape"' in html


def test_chat_section_warns_it_is_not_a_live_chat_and_never_recommends():
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr, companies=_sample_companies_with_qa(),
    )
    assert "no es un chat en vivo" in html
    for forbidden in ("compra esta acción", "vende ahora", "recomendamos comprar"):
        assert forbidden not in html.lower()


# --- Diseño v2: capas, simulación y diario ---------------------------------

def _plain_html(companies=None):
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    return build_html_report(
        empresa_ejemplo="Empresa de Ejemplo", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr, companies=companies,
    )


def test_page_order_matches_the_brief():
    html = _full_html()
    ids = ["buscar", "prueba", "reporte", "simulacion", "modulos", "cartera", "diario", "como-funciona"]
    positions = [html.index(f'<section class="{c}" id="{i}"') for c, i in (
        ("panel", "buscar"), ("panel", "prueba"), ("layer layer-a", "reporte"), ("layer layer-b", "simulacion"),
        ("panel", "modulos"), ("panel", "cartera"), ("layer", "diario"), ("pipeline", "como-funciona"))]
    assert positions == sorted(positions), ids
    assert "pronto" not in html.split('class="wrap hero-tabs"')[1].split("</nav>")[0]
    assert "No es asesoría financiera. Herramienta para investigar y justificar. La decisión es tuya." in html


def _full_html():
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    return build_html_report(
        empresa_ejemplo="SPGI", filing_doc_id="CIK0000000001-0000000001-26-000001", verified=verified, fcf=fcf, cagr=cagr,
        evaluator_examples=_load_real_evaluator_examples(), report_date="2025-12-31",
    )


def test_every_figure_card_shows_source_and_report_date():
    html = _full_html()
    assert "Fuente: 10-K SEC EDGAR · Fecha del reporte: 2025-12-31" in html
    assert "Fuente: no verificado · Fecha del reporte: no verificado" in html


def test_layers_are_ordered_and_separated_by_a_frontier():
    html = _plain_html()
    assert html.index("CAPA A · HECHOS VERIFICADOS") < html.index('role="separator"') < html.index("CAPA B · SIMULADO")
    assert html.index("CAPA B · SIMULADO") < html.index('id="diario"')


def test_simulation_layer_has_no_citations_and_says_it_is_not_a_prediction():
    html = _plain_html()
    layer_b = html[html.index('id="simulacion"'):html.index('id="diario"')]
    assert "no un hecho ni una predicción" in layer_b
    assert "<blockquote" not in layer_b  # nada citado dentro de lo simulado
    assert "no están validadas" in layer_b or "no están validadas con un" in layer_b


def test_layer_a_has_no_simulated_numbers():
    html = _plain_html()
    layer_a = html[html.index('id="reporte"'):html.index('role="separator"')]
    for word in ("Monte Carlo", "VaR 95", "P50", "SIMULADO"):
        assert word not in layer_a


def test_diary_keeps_facts_and_scenario_apart_and_nothing_leaves_the_browser():
    html = _plain_html()
    assert 'id="diary-capaA"' in html and 'id="diary-capaB"' in html and 'id="diary-caida"' in html
    for forbidden in ("sessionStorage", "document.cookie", "XMLHttpRequest", "sendBeacon", "WebSocket"):
        assert forbidden not in html
    # Únicas excepciones autorizadas (SPEC.md 14.3/14.6/14.8): el precio y los
    # fundamentales en vivo del Worker propio, siempre a una URL fija (nunca
    # construida con datos del usuario). El diario, la cartera y el contexto
    # nunca deben viajar en un fetch().
    assert 'var WORKER_BASE_URL = "https://quant-lab-price-worker.katherinemauricio7.workers.dev";' in html
    assert 'var FUNDAMENTALS_WORKER_URL = "https://quant-lab-price-worker.katherinemauricio7.workers.dev";' in html
    fetch_targets = re.findall(r"fetch\(([^)]*)\)", html)
    assert fetch_targets, "se esperaba el fetch de precio y de fundamentales en vivo al Worker (SPEC.md 14.3/14.8)"
    for target in fetch_targets:
        stripped = target.strip()
        assert stripped.startswith("WORKER_BASE_URL") or stripped.startswith("FUNDAMENTALS_WORKER_URL"), target
        for leak in ("diary", "cartera", "ctx-text", "reb-have", "reb-want"):
            assert leak not in target
    assert "<form" not in html.lower()
    # localStorage: solo cartera y contexto de ejemplo, con dos llaves fijas y borrables.
    assert "quantlab.cartera.v1" in html and "quantlab.contexto.v1" in html
    assert 'id="ctx-clear"' not in html  # sin datos de ejemplo no hay módulos


def test_figure_cards_expose_labels_for_the_diary():
    html = _plain_html()
    assert 'data-figure-label="Ingresos"' in html


def test_monte_carlo_math_is_correct_in_node():
    """Corre el motor de simulación del navegador en Node y revisa propiedades matemáticas."""
    import json
    import re as _re
    from report.html_report import _SCRIPT

    start = _SCRIPT.index("function mulberry32")
    end = _SCRIPT.index("// --- Panel de simulación")
    math_js = _SCRIPT[start:end]
    assert "document." not in math_js and "window." not in math_js
    program = (
        math_js
        + """
var base = { s0: 100, mu: 0.1, sigma: 0.0, days: 252, paths: 200, capital: 1000, seed: 7 };
var flat = summarize(simulateGBM(base));
var noisy = summarize(simulateGBM({ s0: 100, mu: 0.1, sigma: 0.3, days: 90, paths: 4000, capital: 1000, seed: 7 }));
var again = summarize(simulateGBM({ s0: 100, mu: 0.1, sigma: 0.3, days: 90, paths: 4000, capital: 1000, seed: 7 }));
var other = summarize(simulateGBM({ s0: 100, mu: 0.1, sigma: 0.3, days: 90, paths: 4000, capital: 1000, seed: 8 }));
console.log(JSON.stringify({ flat: flat.p50, flatSpread: flat.p95 - flat.p5, noisy: noisy, same: noisy.p50 === again.p50, diff: noisy.p50 !== other.p50 }));
"""
    )
    import subprocess, tempfile, os
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as fh:
        fh.write(program)
        path = fh.name
    try:
        out = subprocess.run(["node", path], capture_output=True, text=True, encoding="utf-8", timeout=30)
    finally:
        os.unlink(path)
    assert out.returncode == 0, out.stderr
    data = json.loads(out.stdout)
    assert abs(data["flat"] - 1000 * 2.718281828459045 ** 0.1) < 1e-6  # sigma=0: determinista
    assert data["flatSpread"] < 1e-6
    n = data["noisy"]
    assert n["p5"] < n["p50"] < n["p95"]
    assert 0 <= n["pLoss10"] <= 1 and 0 <= n["pUp"] <= 1 and n["pGain20"] <= n["pUp"]
    assert n["var95"] >= 0
    assert abs(n["var95"] - max(0, 1000 - n["p5"])) < 1e-9
    assert sum(n["hist"]["bins"]) == 4000
    assert data["same"] and data["diff"]


# --- Diseño v3: fuentes embebidas, TradingView, asistente flotante ---------------


def test_fonts_are_embedded_as_data_uris_and_csp_allows_only_data_fonts():
    html = _plain_html()
    assert html.count("src: url(data:font/woff2;base64,") == 2
    for family in ("Inter", "IBM Plex Mono"):
        assert f'font-family: "{family}"' in html
    csp = re.search(r'Content-Security-Policy" content="([^"]+)"', html).group(1)
    assert "font-src data:" in csp
    assert "fonts.gstatic" not in html and "fonts.googleapis" not in html


def test_csp_frame_src_only_allows_the_tradingview_widget_host():
    html = _plain_html()
    csp = re.search(r'Content-Security-Policy" content="([^"]+)"', html).group(1)
    assert "frame-src https://www.tradingview-widget.com;" in csp
    assert "s.tradingview.com" not in html
    assert "script-src 'sha256-" in csp


def test_tradingview_widgets_pass_their_config_in_the_url_hash_never_a_script():
    from report.html_report import _SCRIPT

    assert 'TV_BASE = "https://www.tradingview-widget.com/embed-widget/"' in _SCRIPT
    assert 'encodeURIComponent(JSON.stringify(config))' in _SCRIPT
    for widget in ("ticker-tape",):
        assert f'"{widget}"' in _SCRIPT
    assert "createElement(\"script\")" not in _SCRIPT and "createElement('script')" not in _SCRIPT


def test_floating_bot_is_present_and_declares_it_is_not_live():
    html = _plain_html()
    for element_id in ("bot-open", "bot-drawer", "bot-input", "bot-log", "bot-chips", "bot-data"):
        assert f'id="{element_id}"' in html
    assert "no es un chat en vivo" in html
    assert 'data-kb="' in html
    # Sin red en el asistente: nada de fetch/XHR/WebSocket en el script.
    from report.html_report import _SCRIPT

    for forbidden in ("WebSocket", "EventSource", "sendBeacon"):
        assert forbidden not in _SCRIPT


def test_bot_knowledge_base_uses_only_report_figures_and_never_recommends():
    import json
    from report.html_report import _bot_kb

    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    kb = _bot_kb("EJEMPLO", "CIK0000000001-0000000001-26-000001", verified, fcf, cagr)
    texts = " ".join(item["respuesta"] for item in kb).lower()
    assert "us$ 1,100" in texts  # ingreso de la fixture, tomado de verified
    assert "falta Δwk".lower() in texts  # el motivo real del FCF faltante
    for forbidden in ("compra esta acción", "vende ahora", "recomendamos comprar"):
        assert forbidden not in texts
    assert all({"pregunta", "respuesta", "keywords"} <= set(item) for item in kb)
    json.dumps(kb)  # serializable


def test_bot_data_is_escaped_inside_its_attribute():
    verified = _verified_fixture()
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo='"><script>alert(1)</script>', filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr,
    )
    assert "<script>alert(1)</script>" not in html


def test_hero_counts_match_the_verified_figures():
    html = _plain_html()
    # fixture: 6 citadas, 1 derivada (EBITDA), 1 sin verificar (capital de trabajo)
    assert re.search(r"<small>Citadas</small><b>6</b>", html)
    assert re.search(r"<small>Derivadas</small><b>1</b>", html)
    assert re.search(r"<small>Sin verificar</small><b>1</b>", html)


def test_hero_title_animates_by_letter_and_stays_readable():
    html = _full_html()
    assert 'aria-label="Decide con datos, no con corazonadas."' in html
    assert html.count('class="ltr"') == len("Decidecondatos,noconcorazonadas.")


def test_search_has_accessible_suggestion_list():
    html = _full_html()
    assert 'role="combobox"' in html and 'id="search-suggest" role="listbox"' in html


def test_page_blocks_framing_and_loads_no_third_party_until_asked():
    from report.html_report import _SCRIPT

    html = _full_html()
    assert _SCRIPT.startswith("if (window.top !== window.self)")
    assert "<iframe" not in html and 'id="ticker-load"' in html and 'id="privacidad"' in html
    assert "require-trusted-types-for 'script'" in html and "'self'" not in html.split("Content-Security-Policy")[1].split('">')[0]


def test_every_figure_card_shows_a_seal_next_to_the_number():
    html = _plain_html()
    cards = re.findall(r'<article class="card reveal spot"[^>]*data-key=.*?</article>', html, re.S)
    assert len(cards) == 8
    for card in cards:
        assert "sello-no" in card or ("sello-si" in card and "<q>" in card and "Fuente" in card)


def test_figure_with_altered_number_is_not_shown_as_verified():
    verified = _verified_fixture()
    verified["revenue"] = _cv(9999.0, "Ingresos", "Revenue $ 1,100")
    fcf, cagr = _fcf_cagr()
    html = build_html_report(
        empresa_ejemplo="X", filing_doc_id="CIK0000000001-0000000001-26-000001",
        verified=verified, fcf=fcf, cagr=cagr,
    )
    assert "9,999" not in html and "9999" not in html


def test_every_learn_entry_has_formula_example_and_warning():
    from report import sections

    html = sections.learn_section()
    total = sum(len(items) for _, items in sections.LEARN)
    assert total >= 14 and 'id="aprender"' in html
    for marker in ("<summary>", "Fórmula:", "Ejemplo:", "Cuándo engaña:"):
        assert html.count(marker) == total


def test_monte_carlo_contributions_in_node():
    """Sin volatilidad el resultado con aportaciones se puede calcular a mano; sin aportación no cambia nada."""
    import json
    import math
    import subprocess

    from report.html_report import _SCRIPT

    math_js = _SCRIPT[_SCRIPT.index("function mulberry32"):_SCRIPT.index("// --- Panel de simulación")]
    program = math_js + """
var base = { s0: 100, mu: 0.1, sigma: 0.0, days: 252, paths: 100, capital: 1000, seed: 7 };
var none = summarize(simulateGBM(base));
var zero = summarize(simulateGBM(Object.assign({ contrib: 0 }, base)));
var withC = summarize(simulateGBM(Object.assign({ contrib: 100 }, base)));
console.log(JSON.stringify({ none: none.p50, zero: zero.p50, p50: withC.p50, invested: withC.capital, n: withC.contribs, up: withC.pUp }));
"""
    out = subprocess.run(["node", "-"], input=program, capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert out.returncode == 0, out.stderr
    got = json.loads(out.stdout)
    growth = lambda days: math.exp(0.1 * days / 252)  # noqa: E731
    expected = 1000 * growth(252) + sum(100 * growth(252 - 21 * k) for k in range(1, 13))
    assert got["none"] == got["zero"] == pytest.approx(1000 * growth(252))
    assert got["p50"] == pytest.approx(expected) and got["invested"] == 2200 and got["n"] == 12 and got["up"] == 1
