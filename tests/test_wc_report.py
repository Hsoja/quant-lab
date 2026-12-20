"""ΔWK derivado: cómo se muestra y cómo se guarda."""

import cli
from report.html_report import build_html_report
from report.report import build_report
from scripts import build_page
from tests.wc_sample import FILING, document, run

LABEL = "Componentes de la variación de capital de trabajo"


def _outputs():
    verified, fcf, cagr = run(document())
    args = dict(empresa_ejemplo="EJ", filing_doc_id=FILING.doc_id, verified=verified, fcf=fcf, cagr=cagr)
    return verified, fcf, cagr, build_report(**args), build_html_report(**args)


def test_reports_show_the_derived_total_and_its_components():
    _verified, _fcf, _cagr, md, html = _outputs()
    assert LABEL in md and "derivado de cifras citadas" in md
    assert "US$ 5,623,000,000" in md and "US$ 5,623,000,000" in html
    section = md[md.index(LABEL):md.index("## 🧮")]
    assert section.count("Consolidated Statements of Cash Flows") == 7


def test_stored_example_keeps_components(tmp_path):
    verified, fcf, cagr, _md, _html = _outputs()
    verified["revenue"] = verified["operating_income"]  # el guardado exige ingresos
    path = tmp_path / "example.json"
    cli.write_example(path, "SPGI", FILING, verified, fcf, cagr)
    import json
    data = json.loads(path.read_text(encoding="utf-8"))
    assert "US$ 5,623,000,000" in build_page.build_markdown(data)
    assert LABEL in build_page.build_markdown(data)


def test_cli_handles_the_list_of_lines(tmp_path, monkeypatch):
    content = document().encode("utf-8")
    from tests.wc_sample import VALUES
    monkeypatch.setattr(cli, "read_document", lambda _path: content)
    monkeypatch.setattr(cli, "open_filing", lambda *_args: (
        FILING, lambda _cik, concept, _filing: VALUES.get(concept), lambda *_a: []))
    cli.run("EJ", str(tmp_path), archivo="x.htm", url="https://example.com/x.htm")
    assert "US$ 5,623,000,000" in (tmp_path / "reporte.md").read_text(encoding="utf-8")
