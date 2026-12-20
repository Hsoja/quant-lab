import time
import pytest

from calc.fcf import CagrResult
from extract.facts import Citation, CitedValue
from extract.ixbrl import find_section, parse_ixbrl
from ingest.edgar import sha256_hex
from verify.verifier import check_quote
from verify.verifier import (
    CALCULADO, NO_VERIFICADO, check_stored, gate_cagr, official_url, sanitize_company, seal,
    verify_citation, verify_cited_value,
)

DOC = b"<html><body><table><tr><td>Operating income</td><td>1,000</td></tr></table></body></html>"
DOC_HASH = sha256_hex(DOC)


def test_verify_citation_accepts_literal_phrase_present_in_document():
    text, _facts = parse_ixbrl(DOC.decode("utf-8"))
    citation = Citation(doc_id="D", seccion="S", frase_exacta=text.strip(), hash=DOC_HASH)
    result = verify_citation(citation, DOC)
    assert result.ok


def test_verify_citation_rejects_fabricated_phrase():
    """Caso central del verificador: una cita inventada DEBE ser rechazada."""
    citation = Citation(
        doc_id="D",
        seccion="S",
        frase_exacta="Esta frase nunca aparece en el documento guardado",
        hash=DOC_HASH,
    )
    result = verify_citation(citation, DOC)
    assert not result.ok
    assert "literal" in result.reason.lower()


def test_verify_citation_rejects_hash_mismatch():
    citation = Citation(doc_id="D", seccion="S", frase_exacta="Operating income", hash="hash-que-no-es")
    result = verify_citation(citation, DOC)
    assert not result.ok
    assert "hash" in result.reason.lower()


def test_verify_citation_rejects_empty_frase():
    citation = Citation(doc_id="D", seccion="S", frase_exacta="   ", hash=DOC_HASH)
    result = verify_citation(citation, DOC)
    assert not result.ok


def test_verify_cited_value_discards_value_and_citation_on_fabricated_citation():
    fabricated = CitedValue(
        concept="x",
        label="X",
        value=999.0,
        citation=Citation(
            doc_id="D", seccion="S", frase_exacta="algo inventado que no está ahí", hash=DOC_HASH
        ),
    )
    result = verify_cited_value(fabricated, DOC)
    assert result.value is None
    assert result.citation is None
    assert "rechazada" in result.nota.lower()


def test_verify_cited_value_keeps_value_when_citation_is_valid():
    result = verify_cited_value(_figure(1_000_000_000.0), IX_DOC)
    assert result.value == 1_000_000_000.0
    assert result.citation is not None


def test_verify_cited_value_passes_through_values_already_sin_cita():
    sin_cita = CitedValue(concept="x", label="X", value=None, citation=None, nota="no verificado")
    result = verify_cited_value(sin_cita, DOC)
    assert result is sin_cita


# ---------- V2 ----------
IX_DOC = (b'<html><body><table><tr><td>Operating income</td><td>'
          b'<ix:nonFraction name="us-gaap:OperatingIncomeLoss" scale="6">1,000</ix:nonFraction>'
          b'</td></tr></table></body></html>')
GOOD_ID = "CIK0000000001-0000000001-26-000001"


IX_PHRASE = parse_ixbrl(IX_DOC.decode("utf-8"))[0].strip()  # literal, con los espacios del parser


def _citation(frase=IX_PHRASE, doc_id=GOOD_ID, seccion="Estado de resultados"):
    return Citation(doc_id=doc_id, seccion=seccion, frase_exacta=frase, hash=sha256_hex(IX_DOC),
                    seccion_confirmada=True)


def _figure(value, citation=None, key="operating_income", derivado=False):
    return CitedValue(concept=key, label=key, value=value, derivado=derivado,
                      citation=citation if derivado is False and citation else (None if derivado else _citation()))


def test_v2_accepts_scaled_value_that_matches_document_fact():
    assert verify_cited_value(_figure(1_000_000_000.0), IX_DOC).value == 1_000_000_000.0


@pytest.mark.parametrize("value,citation", [
    (999.0, _citation()),                                     # número distinto de la frase
    (1000.0, _citation(doc_id="D")),                          # sin link oficial
    (1000.0, _citation(seccion="  ")),                        # sin sección
    (1000.0, _citation(frase="Operating income")),            # frase sin número
    (1.0, _citation(frase="Operating income 1")),             # recorte de "1,000": no es el hecho
    (float("nan"), _citation()),
])
def test_v2_rejects_incomplete_or_altered_citations(value, citation):
    result = verify_cited_value(_figure(value, citation), IX_DOC)
    assert result.value is None and result.citation is None


def test_v2_official_url_only_for_valid_edgar_ids():
    assert official_url(GOOD_ID) == "https://www.sec.gov/Archives/edgar/data/1/000000000126000001/"
    assert official_url("CIK1-../../x") is None and official_url("D") is None


def test_v2_derived_value_falls_with_its_component():
    facts = {
        "operating_income": _figure(1000.0),
        "depreciation_amortization": CitedValue(concept="d", label="D", value=5.0, citation=_citation()),
        "ebitda": _figure(1005.0, key="ebitda", derivado=True),
    }
    checked = check_stored(facts)
    assert checked["depreciation_amortization"].value is None
    assert checked["ebitda"].value is None
    assert seal("ebitda", checked) == (NO_VERIFICADO, [])


def test_v2_derived_value_is_calculated_when_components_pass():
    facts = {
        "operating_income": _figure(1000.0),
        "depreciation_amortization": CitedValue(
            concept="d", label="D", value=5.0, citation=_citation(frase="D&A 5")),
        "ebitda": _figure(1005.0, key="ebitda", derivado=True),
    }
    state, parts = seal("ebitda", check_stored(facts))
    assert state == CALCULADO and len(parts) == 2


def test_v2_cagr_needs_both_years_cited():
    def year(end, value, frase):
        return CitedValue(concept="revenue", label="Ingresos", value=value, period_end=end,
                          citation=_citation(frase=frase) if frase else None)

    cagr = CagrResult(value=0.10, years=1.0, inicio=None, fin=None, nota="n")
    ok = [year("2024", 100.0, "Revenue 100"), year("2025", 110.0, "Revenue 110")]
    assert gate_cagr(cagr, ok).value == 0.10
    assert gate_cagr(cagr, [year("2024", 100.0, None), ok[1]]).value is None


def test_v2_company_data_drops_unofficial_price_and_free_text():
    item = {"filing_doc_id": GOOD_ID, "figures": {"revenue": {"label": "I", "value": 100.0, "citation": None}},
            "valuation": {"price": 1.0}, "qa": [{"respuesta": "US$ 1"}], "cagr": {"value": 0.5},
            "revenue_series": [{"value": 1.0}], "report_date": "2025-12-31"}
    clean = sanitize_company(item)
    assert "qa" not in clean and "valuation" not in clean and clean["revenue_series"] == []
    assert clean["figures"]["revenue"]["value"] is None and clean["cagr"]["value"] is None
    assert item["figures"]["revenue"]["value"] == 100.0  # no modifica el original


_HEADING = "<p>Consolidated Statements of Income (in millions) Year Ended December 31</p>"
_BODY = ('<p>Revenue <ix:nonFraction name="us-gaap:Revenues" contextRef="FY2025" unitRef="USD" '
         'scale="6" decimals="-6">1,000</ix:nonFraction></p>')


def _section_case(html_doc: str, seccion: str) -> CitedValue:
    doc = html_doc.encode("utf-8")
    text, facts = parse_ixbrl(html_doc)
    frase = text[max(0, facts[0].text_start - 20) : facts[0].text_end].strip()
    citation = Citation(GOOD_ID, seccion, frase, sha256_hex(doc))
    return verify_cited_value(CitedValue("revenue", "Ingresos", 1_000_000_000.0, citation), doc)


def test_section_is_confirmed_only_when_it_is_the_documents_heading():
    ok = _section_case(_HEADING + _BODY, "Consolidated Statements of Income")
    assert ok.citation.seccion_confirmada
    wrong = _section_case(_HEADING + _BODY, "Consolidated Statements of Cash Flows")
    assert wrong.value is not None and not wrong.citation.seccion_confirmada


def test_section_without_heading_or_too_far_stays_unconfirmed():
    assert not _section_case(_BODY, "Estado de resultados").citation.seccion_confirmada
    far = _HEADING + "<p>" + "x " * 6000 + "</p>" + _BODY
    assert not _section_case(far, "Consolidated Statements of Income").citation.seccion_confirmada


def test_nearest_heading_wins_and_note_titles_count():
    text = "Consolidated Statements of Income (in millions) 5  12. Segment Information   Total $ 7"
    assert find_section(text, len(text)) == "12. Segment Information"
    assert find_section("See the statements of income for details. 7", 40) == ""


def test_unconfirmed_section_shows_no_verificado_but_keeps_the_quote():
    citation = Citation(GOOD_ID, "Estado de resultados", "Revenue 1,000", "h")
    facts = {"revenue": CitedValue("revenue", "Ingresos", 1_000_000_000.0, citation)}
    state, parts = seal("revenue", facts)
    assert state == NO_VERIFICADO and parts


def test_confirmation_without_document_hash_does_not_count():
    citation = Citation(GOOD_ID, "Consolidated Statements of Income", "Revenue 1,000", "", True)
    facts = {"revenue": CitedValue("revenue", "Ingresos", 1_000_000_000.0, citation)}
    assert seal("revenue", facts)[0] == NO_VERIFICADO


def test_long_note_needs_the_next_note_to_prove_the_figure_is_inside():
    note = "12. Segment Information  " + "x " * 6000 + "Total $ 7 "
    assert find_section(note, len(note)) == ""
    full = note + " 13. Commitments  more"
    assert find_section(full, len(note)) == "12. Segment Information"


# --- F2-1: espacios en blanco largos en frase_exacta -----------------------------------

def test_f2_1_long_whitespace_is_rejected_quickly():
    citation = _citation(frase="Operating income 600" + " " * 50_000 + "x")
    start = time.perf_counter()
    result = check_quote(600.0, citation)
    elapsed = time.perf_counter() - start
    assert not result.ok
    assert elapsed < 1.0, f"tardó {elapsed:.1f} s"


def test_f2_1_valid_phrase_with_extra_whitespace_is_still_accepted():
    citation = _citation(frase="Operating income $ (600" + " \n\t" * 2_000 + ")")
    assert check_quote(600.0, citation).ok


def test_f2_1_overlong_phrase_is_rejected():
    result = check_quote(600.0, _citation(frase="x" * 1_001 + " 600"))
    assert not result.ok
    assert "demasiado larga" in result.reason
