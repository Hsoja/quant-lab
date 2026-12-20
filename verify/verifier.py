"""Fase 4: verificador automático de citas — se construye ANTES del resumen
con LLM a propósito (SPEC.md sección 6): cualquier afirmación, venga del LLM
o de extract/, pasa por este mismo filtro. Vuelve a abrir el documento
guardado por su hash y confirma que `frase_exacta` existe ahí, literal, con
el MISMO parser que usó extract/ (extract.ixbrl.parse_ixbrl), para que "el
documento" signifique lo mismo de los dos lados.

Si una cita no pasa, la afirmación se descarta por completo (valor y cita),
nunca se "arregla" ni se adivina: queda "no verificado".

V2: además de que la frase exista, exige fuente, sección, link oficial y que la
frase TERMINE en el mismo número que se muestra. Sin documento a la vista
(página armada desde datos guardados) se aplican todas las reglas menos la de
reabrirlo. La sección debe ser el título literal más cercano a la cifra en el
documento; mientras no se confirme así, la cifra se muestra NO VERIFICADO.
"""

from __future__ import annotations

import dataclasses
import math
import re
from dataclasses import dataclass
from urllib.parse import urlsplit

from calc.fcf import CagrResult, FcfResult
from extract import working_capital
from extract.facts import Citation, CitedValue
from extract.ixbrl import find_section, parse_ixbrl, to_number
from ingest.edgar import ARCHIVES_BASE, sha256_hex

VERIFICADO = "VERIFICADO"
CALCULADO = "CALCULADO"
NO_VERIFICADO = "NO VERIFICADO"

OFFICIAL_HOSTS = frozenset(
    {"www.sec.gov", "data.sec.gov", "www.bankofcanada.ca", "www.sedarplus.ca", "fred.stlouisfed.org"}
)
_EDGAR_DOC_ID = re.compile(r"CIK(\d{1,10})-(\d{10}-\d{2}-\d{6})")
_LAST_NUMBER = re.compile(r"(?<![\d.,])(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*\)?\s*%?$")
_SCALES = (1, 1e3, 1e6, 1e9)  # los estados dicen "en miles" o "en millones"
_MAX_FRASE = 1_000  # caracteres, ya con los espacios colapsados

# Cifras calculadas: (componentes citados, operación).
DERIVED = {
    "ebitda": (("operating_income", "depreciation_amortization"), lambda a, b: a + b),
    "eps": (("net_income", "diluted_shares"), lambda a, b: a / b),
}


@dataclass(frozen=True)
class VerificationResult:
    ok: bool
    reason: str
    seccion_confirmada: bool = False


def verify_citation(citation: Citation, document_bytes: bytes) -> VerificationResult:
    """Confirma que `citation.frase_exacta` existe, literal, en el documento."""
    actual_hash = sha256_hex(document_bytes)
    if actual_hash != citation.hash:
        return VerificationResult(
            ok=False,
            reason=(
                f"El hash del documento ({actual_hash}) no coincide con el de la cita "
                f"({citation.hash}): no se confía en este archivo para verificarla."
            ),
        )
    if not citation.frase_exacta or not citation.frase_exacta.strip():
        return VerificationResult(ok=False, reason="La cita no tiene frase_exacta.")
    full_text, _facts = parse_ixbrl(document_bytes.decode("utf-8", errors="replace"))
    if citation.frase_exacta not in full_text:
        return VerificationResult(
            ok=False, reason="La frase_exacta no existe, literal, en el documento guardado."
        )
    return VerificationResult(ok=True, reason="La frase existe literal en el documento citado.")


def official_url(doc_id: str) -> str | None:
    """Link a la carpeta del filing en SEC EDGAR, o None si el id no es válido."""
    match = _EDGAR_DOC_ID.fullmatch(doc_id or "")
    if match is None:
        return None
    url = f"{ARCHIVES_BASE}/{int(match[1])}/{match[2].replace('-', '')}/"
    parts = urlsplit(url)
    return url if parts.scheme == "https" and parts.hostname in OFFICIAL_HOSTS else None


def _is_number(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def check_quote(value: float | None, citation: Citation | None) -> VerificationResult:
    """Reglas que no necesitan el documento: fuente, sección, frase, link y número."""

    def fail(reason: str) -> VerificationResult:
        return VerificationResult(ok=False, reason=reason)

    if not _is_number(value):
        return fail("No hay un número que verificar.")
    if citation is None:
        return fail("No tiene cita.")
    if official_url(citation.doc_id) is None:
        return fail("La fuente no tiene un link oficial válido.")
    if not (citation.seccion or "").strip():
        return fail("La cita no tiene sección.")
    if not (citation.frase_exacta or "").strip():
        return fail("La cita no tiene frase_exacta.")
    # Sin colapsar, _LAST_NUMBER tarda un tiempo cuadrático con espacios largos.
    frase = " ".join(citation.frase_exacta.split())
    if len(frase) > _MAX_FRASE:
        return fail("La frase es demasiado larga.")
    match = _LAST_NUMBER.search(frase)
    if match is None:
        return fail("La frase no termina en un número.")
    quoted = float(match[1].replace(",", "") + (match[2] or ""))
    # Se compara la magnitud: en el texto el signo a veces es solo formato.
    if not any(math.isclose(abs(value), quoted * scale, rel_tol=1e-9) for scale in _SCALES):
        return fail("El número de la frase no coincide con la cifra.")
    return VerificationResult(ok=True, reason="Fuente, sección, frase y número coinciden.")


def _check_fact_in_document(value: float, citation: Citation, document_bytes: bytes) -> VerificationResult:
    """La frase debe terminar en un hecho iXBRL cuyo valor sea la cifra mostrada."""
    text, facts = parse_ixbrl(document_bytes.decode("utf-8", errors="replace"))
    tolerance = 1.0 if abs(value) > 1000 else 1e-6
    phrase = citation.frase_exacta
    position = text.find(phrase)
    matched = False
    while position != -1:
        end = position + len(phrase)
        for fact in facts:
            if fact.text_end >= end and not text[end : fact.text_end].strip():
                number = to_number(fact.raw_text, fact.sign, fact.scale)
                if number is not None and abs(number - value) <= tolerance:
                    matched = True
                    if citation.seccion == find_section(text, fact.text_end):
                        return VerificationResult(ok=True, reason="Cifra y sección confirmadas.",
                                                  seccion_confirmada=True)
        position = text.find(phrase, position + 1)
    if matched:
        return VerificationResult(ok=True, reason="Cifra confirmada; sección sin confirmar.")
    return VerificationResult(ok=False, reason="En el documento, esa frase no termina en esta cifra.")


def _reject(cited_value: CitedValue, reason: str) -> CitedValue:
    return dataclasses.replace(
        cited_value, value=None, citation=None, nota=f"Cita rechazada por el verificador: {reason}"
    )


def verify_cited_value(cited_value: CitedValue, document_bytes: bytes) -> CitedValue:
    """Re-verifica un `CitedValue`; si la cita no pasa, lo descarta por completo.

    Si `cited_value` ya llegó sin cita (por ejemplo, un concepto no reportado
    o derivado), se devuelve tal cual: no hay nada que re-verificar.
    """
    if cited_value.citation is None:
        return cited_value
    result = verify_citation(cited_value.citation, document_bytes)
    if result.ok:
        result = check_quote(cited_value.value, cited_value.citation)
    if result.ok:
        result = _check_fact_in_document(cited_value.value, cited_value.citation, document_bytes)
    if not result.ok:
        return _reject(cited_value, result.reason)
    citation = dataclasses.replace(cited_value.citation, seccion_confirmada=result.seccion_confirmada)
    return dataclasses.replace(cited_value, citation=citation)


_WK, _WK_LINES = "working_capital_change", "working_capital_lines"


def _lines_add_up(total: CitedValue, lines: list) -> bool:
    """El total sumado vale solo si se comprobó completo y cada línea sigue citada."""
    if not total.completo or not lines:
        return False
    if not all(
        isinstance(p, CitedValue) and p.citation is not None and p.value is not None
        and p.concept in working_capital.LINES for p in lines
    ):
        return False
    suma = sum(working_capital.contribution(p.concept, p.value) for p in lines)
    return math.isclose(suma, total.value, abs_tol=1.0)


def _mark_completeness(facts: dict, verified: dict, document_bytes: bytes) -> None:
    """Vuelve a buscar el bloque en el documento: no se fía de lo que trae extract/."""
    total = verified.get(_WK)
    if not isinstance(total, CitedValue) or not total.derivado or total.value is None:
        return
    text, ix_facts = parse_ixbrl(document_bytes.decode("utf-8", errors="replace"))
    block = working_capital.analyze(text, ix_facts, total.period_end)
    claimed = [(p.concept, p.value) for p in facts.get(_WK_LINES, [])]
    completo = (
        block.total is not None
        and math.isclose(block.total, total.value, abs_tol=1.0)
        and sorted(claimed) == sorted((tag, value) for tag, _fact, value in block.lines)
    )
    verified[_WK] = dataclasses.replace(total, completo=completo)


def _check_derived(facts: dict) -> dict:
    """Una cifra calculada solo vale si TODOS sus componentes siguen verificados
    y la cuenta da lo mismo."""
    checked = dict(facts)
    for key, value in facts.items():
        if not isinstance(value, CitedValue) or not value.derivado or value.value is None:
            continue
        if key == _WK:
            if not _lines_add_up(value, facts.get(_WK_LINES) or []):
                checked[key] = _reject(value, "falta verificar alguna línea o el bloque no está completo.")
            continue
        components, operation = DERIVED.get(key, ((), None))
        parts = [facts.get(name) for name in components]
        ok = bool(parts) and all(
            isinstance(p, CitedValue) and p.citation is not None and p.value is not None for p in parts
        )
        if ok:
            numbers = [p.value for p in parts]
            ok = not (key == "eps" and numbers[1] == 0) and math.isclose(
                operation(*numbers), value.value, rel_tol=1e-9
            )
        if not ok:
            checked[key] = _reject(value, "falta verificar alguno de sus componentes.")
    return checked


def _confirmed(cv: object) -> bool:
    return (isinstance(cv, CitedValue) and cv.value is not None and cv.citation is not None
            and bool(cv.citation.hash) and cv.citation.seccion_confirmada)


def check_stored(facts: dict) -> dict:
    """Compuerta antes de mostrar: toda cifra sin las pruebas completas se queda
    sin valor. Se puede aplicar dos veces sin cambiar el resultado."""

    def one(cv: object) -> object:
        if not isinstance(cv, CitedValue) or cv.derivado or cv.value is None:
            return cv
        result = check_quote(cv.value, cv.citation)
        return cv if result.ok else _reject(cv, result.reason)

    checked = {k: [one(v) for v in x] if isinstance(x, list) else one(x) for k, x in facts.items()}
    return _check_derived(checked)


def gate_cagr(cagr: CagrResult, series: list | None) -> CagrResult:
    """El CAGR solo sale si el primer y el último año están verificados."""
    if cagr.value is None:
        return cagr
    points = sorted(series or [], key=lambda cv: cv.period_end or "")
    if (
        len(points) >= 2 and cagr.years and cagr.years > 0
        and _confirmed(points[0]) and _confirmed(points[-1])
        and points[0].value > 0 and points[-1].value > 0
        and math.isclose((points[-1].value / points[0].value) ** (1 / cagr.years) - 1, cagr.value, abs_tol=1e-4)
    ):
        return cagr
    return dataclasses.replace(
        cagr, value=None, nota="No verificado: falta la frase de los ingresos del año inicial o final."
    )


def gate_fcf(fcf: FcfResult, facts: dict) -> FcfResult:
    needed = ("ebitda", "income_tax_expense", "capex", "working_capital_change")
    if fcf.value is None or all(seal(k, facts)[0] != NO_VERIFICADO for k in needed):
        return fcf
    return dataclasses.replace(fcf, value=None, nota="No verificado: falta verificar algún componente.")


def sanitize_company(item: dict) -> dict:
    """Aplica la compuerta a una empresa de examples/companies.json antes de
    meterla en la página. No toca el archivo. Se quitan `valuation` (usa un
    precio de fuente no oficial) y `qa` (texto libre con cifras sin cita)."""
    doc_id = item.get("filing_doc_id")
    facts: dict = {}
    for key, figure in (item.get("figures") or {}).items():
        quote = figure.get("citation")
        citation = (
            Citation(quote.get("doc_id") or doc_id, quote.get("seccion", ""), quote.get("frase_exacta", ""), "")
            if quote else None
        )
        facts[key] = CitedValue(
            concept=key, label=figure.get("label", key), value=figure.get("value"), citation=citation,
            derivado=bool(figure.get("derivado")), nota=figure.get("nota") or "",
        )
    checked = check_stored(facts)
    figures = {}
    for key, cv in checked.items():
        figures[key] = {
            **item["figures"][key],
            "value": cv.value,
            "nota": cv.nota or None,
            "no_verificado": seal(key, checked)[0] == NO_VERIFICADO,
            "citation": None if cv.citation is None else item["figures"][key]["citation"],
        }
    clean = {k: v for k, v in item.items() if k not in ("figures", "valuation", "qa", "revenue_series", "cagr", "fcf")}
    no_value = {"value": None, "nota": "No verificado."}
    # La serie guardada no trae frases por año, así que no hay CAGR verificable.
    return {**clean, "figures": figures, "revenue_series": [], "cagr": dict(no_value), "fcf": dict(no_value)}


def seal(key: str, facts: dict) -> tuple[str, list[tuple[str, CitedValue, str]]]:
    """(estado, [(nombre, cifra citada, link oficial)]) de una cifra ya filtrada.
    Con cita pero sin sección confirmada: NO VERIFICADO, y se enseña la cita."""
    cv = facts.get(key)
    if not isinstance(cv, CitedValue) or cv.value is None:
        return NO_VERIFICADO, []
    if cv.derivado and key == _WK:
        components = facts.get(_WK_LINES) or []
    else:
        names = DERIVED.get(key, ((), None))[0] if cv.derivado else (key,)
        components = [facts.get(name) for name in names]
    parts = []
    for component in components:
        if component is None or component.value is None or component.citation is None:
            return NO_VERIFICADO, []
        url = official_url(component.citation.doc_id)
        if url is None:
            return NO_VERIFICADO, []
        parts.append((component.label, component, url))
    if not parts:
        return NO_VERIFICADO, []
    if not all(_confirmed(component) for _name, component, _url in parts):
        return NO_VERIFICADO, parts
    return (CALCULADO if cv.derivado else VERIFICADO), parts


def verify_all(facts: dict[str, object], document_bytes: bytes) -> dict[str, object]:
    """Aplica `verify_cited_value` a todos los `CitedValue` de un dict de
    resultados de extract/ (incluida la serie `revenue_series`)."""
    verified: dict[str, object] = {}
    for key, value in facts.items():
        if isinstance(value, CitedValue):
            verified[key] = verify_cited_value(value, document_bytes)
        elif isinstance(value, list):
            verified[key] = [
                verify_cited_value(v, document_bytes) if isinstance(v, CitedValue) else v
                for v in value
            ]
        else:
            verified[key] = value
    _mark_completeness(facts, verified, document_bytes)
    return _check_derived(verified)
