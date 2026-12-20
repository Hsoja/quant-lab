"""CLI del MVP: corre el pipeline completo para un ticker en SEC EDGAR.

    python cli.py SPGI --archivo ~/Downloads/spgi-20251231.htm

Con --archivo lee un 10-K que ya descargaste (sin API, sin correo y sin red).
Sin él, descarga el 10-K más reciente (pide EDGAR_CONTACT). En ambos casos, lo guarda con su hash, extrae y verifica las
cifras, calcula FCF y CAGR, y escribe el reporte en Markdown y en HTML
(reporte.md, reporte.html) en la carpeta de salida.
"""

from __future__ import annotations

import argparse
import dataclasses
import json
import os
import re
from pathlib import Path

from dotenv import load_dotenv

from calc.fcf import compute_fcf, compute_revenue_cagr
from extract.facts import CitedValue, extract_core_facts
from ingest.edgar import download_filing, get_cik, list_10k_filings, save_filing
from ingest.local import LocalFilingError, open_filing, read_document
from report.html_report import build_html_report
from report.report import build_report
from verify.verifier import verify_all

_EXAMPLES_COMPANIES_PATH = Path(__file__).resolve().parent / "examples" / "companies.json"
_EVALUATOR_EXAMPLES_PATH = Path(__file__).resolve().parent / "examples" / "evaluator_examples.json"


def _load_example_companies() -> dict | None:
    """Datos precalculados para "Pruébalo con una acción" (ver SPEC.md 9).
    Si el archivo no existe o no se puede leer, la página simplemente no
    muestra esa sección — nunca se inventan empresas de ejemplo."""
    try:
        return json.loads(_EXAMPLES_COMPANIES_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None


def _load_evaluator_examples() -> dict | None:
    """Datos de ejemplo (EJEMPLO - NO VERIFICADO) para el Evaluador por ticker.
    Nunca provienen de una fuente en vivo; si el archivo falta, la sección
    de evaluador simplemente no aparece."""
    try:
        return json.loads(_EVALUATOR_EXAMPLES_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None


_EXAMPLE_REPORT_PATH = Path(__file__).resolve().parent / "examples" / "spgi_report.json"
_EXAMPLE_TICKER = "SPGI"
_EXAMPLE_URL = "https://www.sec.gov/Archives/edgar/data/64040/000006404026000013/spgi-20251231.htm"
_EXAMPLE_FIGURES = (
    "revenue", "operating_income", "depreciation_amortization", "ebitda",
    "income_tax_expense", "income_tax_paid", "capex", "working_capital_change",
)


def _figure(cv) -> dict:
    return {
        "label": cv.label, "value": cv.value, "derivado": cv.derivado,
        "citation": dataclasses.asdict(cv.citation) if cv.citation else None, "nota": cv.nota,
    }


def write_example(path: Path, ticker: str, filing, verified: dict, fcf, cagr) -> None:
    """Guarda las cifras de esta corrida (citas, hash y sección confirmada) para
    que scripts/build_page.py regenere la página sin red."""
    if verified["revenue"].value is None:
        raise SystemExit("Sin ingresos verificados: no se sobrescribe el ejemplo.")
    data = {
        "ticker": ticker,
        "filing_doc_id": filing.doc_id,
        "report_date": filing.report_date,
        "figures": {key: _figure(verified[key]) for key in _EXAMPLE_FIGURES},
        "net_income": _figure(verified["net_income"]),
        "fcf_value": fcf.value,
        "fcf_componentes_no_verificados": fcf.componentes_no_verificados,
        "fcf_nota": fcf.nota,
        "cagr": {"value": cagr.value, "years": cagr.years, "nota": cagr.nota},
        "revenue_series": [
            {"period_end": cv.period_end, **_figure(cv)} for cv in verified["revenue_series"]
        ],
    }
    if verified.get("working_capital_lines"):  # total derivado: se guardan sus líneas
        data["figures"]["working_capital_change"]["completo"] = verified["working_capital_change"].completo
        data["working_capital_lines"] = [
            {"concept": cv.concept, **_figure(cv)} for cv in verified["working_capital_lines"]
        ]
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def run(ticker: str, out_dir: str, update_example: bool = False,
        archivo: str | None = None, url: str | None = None) -> None:
    if not re.fullmatch(r"[A-Z]{1,5}", ticker):
        raise SystemExit("El ticker son de 1 a 5 letras, ej. SPGI.")
    if update_example and ticker != _EXAMPLE_TICKER:
        raise SystemExit(f"--update-example solo aplica a {_EXAMPLE_TICKER}.")
    lookups = {}
    if archivo:  # sin red: el documento ya está en la computadora
        url = url or (_EXAMPLE_URL if ticker == _EXAMPLE_TICKER else None)
        if not url:
            raise SystemExit("Con --archivo pega también --url (el link del documento en sec.gov).")
        try:
            content = read_document(archivo)
            filing, fy_value, periods = open_filing(content, url, ticker)
        except LocalFilingError as exc:
            raise SystemExit(str(exc)) from None
        cik = filing.cik
        lookups = {"fy_value": fy_value, "periods_for_filing": periods}
    else:
        cik = get_cik(ticker)
        filings = list_10k_filings(cik, limit=1)
        if not filings:
            raise SystemExit(f"{ticker} no tiene 10-K en SEC EDGAR.")
        filing = filings[0]
        content = download_filing(filing)

    os.makedirs(out_dir, exist_ok=True)
    doc_path = os.path.join(out_dir, f"{ticker.lower()}_{filing.accession_no_dashes}.htm")
    doc_hash = save_filing(content, doc_path)
    html_text = content.decode("utf-8", errors="replace")

    facts = extract_core_facts(cik=cik, filing=filing, html_text=html_text, doc_hash=doc_hash, **lookups)
    verified = verify_all(facts, content)
    fcf = compute_fcf(verified)
    cagr = compute_revenue_cagr(verified["revenue_series"])

    md = build_report(
        empresa_ejemplo=ticker, filing_doc_id=filing.doc_id, verified=verified, fcf=fcf, cagr=cagr
    )
    html = build_html_report(
        empresa_ejemplo=ticker, filing_doc_id=filing.doc_id, verified=verified, fcf=fcf, cagr=cagr,
        companies=_load_example_companies(),
        evaluator_examples=_load_evaluator_examples(),
        report_date=filing.report_date,
    )

    Path(out_dir, "reporte.md").write_text(md, encoding="utf-8")
    Path(out_dir, "reporte.html").write_text(html, encoding="utf-8")

    if update_example:
        write_example(_EXAMPLE_REPORT_PATH, ticker, filing, verified, fcf, cagr)
        print(f"Ejemplo actualizado: {_EXAMPLE_REPORT_PATH}")

    unconfirmed = [
        cv.label for key, cv in verified.items()
        if isinstance(cv, CitedValue) and cv.value is not None and cv.citation is not None
        and not cv.citation.seccion_confirmada
    ]
    if unconfirmed:
        print("Sección sin confirmar (salen NO VERIFICADO): " + ", ".join(unconfirmed))
    print(f"Documento original guardado en: {doc_path}")
    print(f"Reporte Markdown: {os.path.join(out_dir, 'reporte.md')}")
    print(f"Reporte web:      {os.path.join(out_dir, 'reporte.html')}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Quant Lab: reporte de un 10-K con citas verificables.")
    parser.add_argument("ticker", help="Ticker en SEC EDGAR, ej. SPGI (sin bancos: el MVP no les aplica)")
    parser.add_argument("--out-dir", default="salida", help="Carpeta de salida (por defecto: salida/)")
    parser.add_argument("--archivo", help="10-K .htm que ya descargaste: no usa API, correo ni internet")
    parser.add_argument("--url", help="Link de ese documento en sec.gov (para SPGI ya viene puesto)")
    parser.add_argument("--update-example", action="store_true",
                        help="Guarda las cifras verificadas en examples/spgi_report.json (solo SPGI)")
    args = parser.parse_args()
    if not args.archivo:
        load_dotenv()  # solo el modo con descarga usa .env (EDGAR_CONTACT)
    run(args.ticker.upper(), args.out_dir, args.update_example, args.archivo, args.url)


if __name__ == "__main__":
    main()
