import json

import pytest

import cli
from ingest.local import LocalFilingError, open_filing
from scripts import build_page

URL = cli._EXAMPLE_URL


def _context(name, year, segment=False):
    extra = "<xbrli:segment>x</xbrli:segment>" if segment else ""
    return (f'<xbrli:context id="{name}"><xbrli:entity>{extra}</xbrli:entity><xbrli:period>'
            f"<xbrli:startDate>{year}-01-01</xbrli:startDate><xbrli:endDate>{year}-12-31</xbrli:endDate>"
            "</xbrli:period></xbrli:context>")


def _fact(concept, context, value):
    return (f'<p>{concept} <ix:nonFraction name="us-gaap:{concept}" contextRef="{context}" unitRef="USD" '
            f'scale="6" decimals="-6">{value}</ix:nonFraction></p>')


def _document(cik="0000064040", symbol="SPGI"):
    dei = "".join(
        f'<ix:nonNumeric name="dei:{key}" contextRef="FY25">{value}</ix:nonNumeric> '
        for key, value in (("EntityCentralIndexKey", cik), ("TradingSymbol", symbol),
                           ("DocumentType", "10-K"), ("DocumentPeriodEndDate", "December 31, 2025"))
    )
    revenue = "RevenueFromContractWithCustomerExcludingAssessedTax"
    return (
        "<html><body><div>" + _context("FY25", 2025) + _context("FY24", 2024)
        + _context("SEG", 2025, segment=True) + dei + "</div>"
        + "<p>Segment table " + _fact("DepreciationDepletionAndAmortization", "SEG", "90") + "</p>"
        + "<p>Consolidated Statements of Income (in millions) Year Ended December 31</p>"
        + _fact(revenue, "FY24", "900") + _fact(revenue, "FY25", "1,100")
        + _fact("OperatingIncomeLoss", "FY25", "500")
        + _fact("DepreciationDepletionAndAmortization", "FY25", "200")
        + "</body></html>"
    ).encode("utf-8")


def _no_network(*_args, **_kwargs):
    raise AssertionError("el modo --archivo no debe usar la red")


def test_offline_run_uses_no_network_or_email(tmp_path, monkeypatch):
    for name in ("get_cik", "list_10k_filings", "download_filing"):
        monkeypatch.setattr(cli, name, _no_network)
    import extract.facts
    monkeypatch.setattr(extract.facts, "company_concept_fy_value", _no_network)
    monkeypatch.setattr(extract.facts, "company_concept_periods_for_filing", _no_network)
    monkeypatch.delenv("EDGAR_CONTACT", raising=False)
    target = tmp_path / "spgi_report.json"
    monkeypatch.setattr(cli, "_EXAMPLE_REPORT_PATH", target)
    doc = tmp_path / "spgi.htm"
    doc.write_bytes(_document())

    cli.run("SPGI", str(tmp_path / "salida"), update_example=True, archivo=str(doc))

    data = json.loads(target.read_text(encoding="utf-8"))
    assert data["filing_doc_id"] == "CIK0000064040-0000064040-26-000013"
    # total consolidado, no la tabla de segmentos
    assert data["figures"]["depreciation_amortization"]["value"] == 200_000_000.0
    assert data["figures"]["revenue"]["citation"]["seccion_confirmada"]
    assert data["cagr"]["value"] == pytest.approx(0.2224, abs=0.001)
    assert 'class="sello sello-si"' in build_page.build(data)


@pytest.mark.parametrize("content,url", [
    (_document(cik="0000000999"), URL),
    (_document(symbol="AAPL"), URL),
    (b"<html><body>visor</body></html>", URL),
    (_document(), "https://example.com/spgi.htm"),
    (_document(), "http://www.sec.gov/Archives/edgar/data/64040/000006404026000013/spgi-20251231.htm"),
])
def test_offline_rejects_wrong_file_or_link(content, url):
    with pytest.raises(LocalFilingError):
        open_filing(content, url, "SPGI")


def test_offline_rejects_missing_file_and_bad_ticker(tmp_path):
    with pytest.raises(SystemExit):
        cli.run("SPGI", str(tmp_path), archivo=str(tmp_path / "no-existe.htm"))
    with pytest.raises(SystemExit):
        cli.run("../X", str(tmp_path), archivo="x.htm")


@pytest.mark.parametrize("content", [
    _document().replace(b"<html>", b'<html class="translated-ltr">'),
    _document().replace(b"<body>", b'<body><font style="vertical-align: inherit;">Ingresos</font>'),
    _document().replace(b">2025-12-31<", b">31/12/2025<"),
])
def test_offline_rejects_translated_or_altered_document(content):
    with pytest.raises(LocalFilingError):
        open_filing(content, URL, "SPGI")
