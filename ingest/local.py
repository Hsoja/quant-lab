"""Lee un 10-K que la dueña descargó con su navegador: sin API, sin correo y
sin ninguna petición de red. Las cifras salen de las etiquetas iXBRL del
propio documento; el link oficial se pega y se comprueba que sea de la misma
empresa, pero no se abre."""

from __future__ import annotations

import re
from datetime import date
from pathlib import Path

from extract.ixbrl import IxFact, parse_ixbrl, to_number
from ingest.edgar import ConceptPeriod, FilingRef

MAX_BYTES = 40 * 1024 * 1024
_URL_RE = re.compile(
    r"https://www\.sec\.gov/Archives/edgar/data/(\d{1,10})/(\d{18})/([A-Za-z0-9._-]+\.html?)"
)


# Marcas que deja el traductor del navegador al guardar la página: una "frase
# exacta" traducida ya no es la del documento oficial.
_TRANSLATED_RE = re.compile(
    r"""class=["'][^"']*\btranslated-(?:ltr|rtl)\b|<font[^>]+vertical-align:\s*inherit"""
)


class LocalFilingError(ValueError):
    pass


def read_document(path: str) -> bytes:
    file = Path(path).expanduser()
    if not file.is_file():
        raise LocalFilingError(f"No existe el archivo: {path}")
    if file.stat().st_size > MAX_BYTES:
        raise LocalFilingError("El archivo es demasiado grande para ser un 10-K (más de 40 MB).")
    return file.read_bytes()


def _text(facts: list[IxFact], local_name: str) -> list[str]:
    return [f.raw_text.strip() for f in facts if f.name == f"dei:{local_name}"]


def open_filing(content: bytes, url: str, ticker: str):
    """(filing, fy_value, periods_for_filing) a partir del documento mismo."""
    match = _URL_RE.fullmatch(url.strip())
    if not match:
        raise LocalFilingError(
            "El link debe ser el del documento en https://www.sec.gov/Archives/edgar/data/… (terminado en .htm)."
        )
    cik, accession, name = match.groups()
    cik = cik.zfill(10)
    html_text = content.decode("utf-8", errors="replace")
    if _TRANSLATED_RE.search(html_text):
        raise LocalFilingError(
            "El navegador tradujo la página antes de guardarla. Guárdala otra vez en el inglés original."
        )
    _plain, facts = parse_ixbrl(html_text)
    if not any(f.tag == "ix:nonfraction" for f in facts):
        raise LocalFilingError(
            "El archivo no trae etiquetas iXBRL: guarda el documento .htm original, no la vista del visor."
        )
    if cik not in [value.zfill(10) for value in _text(facts, "EntityCentralIndexKey")]:
        raise LocalFilingError("El archivo y el link no son de la misma empresa.")
    symbols = _text(facts, "TradingSymbol")
    if symbols and ticker not in symbols:
        raise LocalFilingError(f"El documento no es de {ticker}.")
    if "10-K" not in _text(facts, "DocumentType"):
        raise LocalFilingError("El documento no es un 10-K.")
    ends = [f.period_end for f in facts if f.name == "dei:DocumentPeriodEndDate" and f.period_end]
    if not ends:
        raise LocalFilingError("El documento no dice qué periodo cubre.")
    try:
        date.fromisoformat(ends[0])
    except ValueError:
        raise LocalFilingError("Las fechas del documento fueron modificadas: no es el original.") from None
    filing = FilingRef(
        cik=cik, accession_number=f"{accession[:10]}-{accession[10:12]}-{accession[12:]}",
        filing_date="", report_date=ends[0], primary_document=name,
    )

    def periods_for_filing(_cik: str, concept: str, _accession: str) -> list[ConceptPeriod]:
        """Años completos del total consolidado. Dos valores distintos para el
        mismo periodo se descartan: no se adivina cuál es."""
        found: dict[tuple[str, str], set[float]] = {}
        for fact in facts:
            if (fact.name != f"us-gaap:{concept}" or fact.tag != "ix:nonfraction" or fact.dimensional
                    or not fact.period_start or not fact.period_end):
                continue
            try:
                days = (date.fromisoformat(fact.period_end) - date.fromisoformat(fact.period_start)).days
            except ValueError:
                continue
            value = to_number(fact.raw_text, fact.sign, fact.scale)
            if 350 <= days <= 380 and value is not None:
                found.setdefault((fact.period_start, fact.period_end), set()).add(value)
        return [
            ConceptPeriod(start=start, end=end, value=next(iter(values)))
            for (start, end), values in sorted(found.items(), key=lambda item: item[0][1])
            if len(values) == 1
        ]

    def fy_value(_cik: str, concept: str, ref: FilingRef) -> float | None:
        for period in periods_for_filing(_cik, concept, ref.accession_number):
            if period.end == ref.report_date:
                return period.value
        return None

    return filing, fy_value, periods_for_filing
