"""Regenera examples/reporte_ejemplo.html SIN red, a partir de las cifras ya
citadas en examples/spgi_report.json (las mismas de la página publicada).
Para datos nuevos desde EDGAR usa `python cli.py SPGI`.

    python scripts/build_page.py
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from calc.fcf import CagrResult, FcfResult  # noqa: E402
from extract.facts import Citation, CitedValue  # noqa: E402
from report.html_report import build_html_report  # noqa: E402


def _load(name: str) -> dict:
    return json.loads((ROOT / "examples" / name).read_text(encoding="utf-8"))


def _cited(doc_id: str, key: str, item: dict) -> CitedValue:
    quote = item.get("citation")
    citation = Citation(doc_id, quote["seccion"], quote["frase_exacta"], "") if quote else None
    return CitedValue(concept=key, label=item.get("label", key), value=item["value"], citation=citation,
                      derivado=bool(item.get("derivado")), nota=item.get("nota") or "")


def build() -> str:
    data = _load("spgi_report.json")
    doc_id = data["filing_doc_id"]
    verified = {k: _cited(doc_id, k, v) for k, v in data["figures"].items()}
    verified["net_income"] = _cited(doc_id, "net_income", data["net_income"])
    verified["revenue_series"] = [
        CitedValue(concept="revenue", label="Ingresos", value=p["value"], citation=None, period_end=p["period_end"])
        for p in data["revenue_series"]
    ]
    return build_html_report(
        empresa_ejemplo=data["ticker"], filing_doc_id=doc_id, verified=verified,
        fcf=FcfResult(value=None, componentes_no_verificados=["Variación de capital de trabajo"], nota=data["fcf_nota"]),
        cagr=CagrResult(value=data["cagr"]["value"], years=2.0, inicio=None, fin=None, nota=data["cagr"]["nota"]),
        companies=_load("companies.json"), evaluator_examples=_load("evaluator_examples.json"),
        report_date=data["report_date"], generated_at=datetime.now(timezone.utc),
    )


if __name__ == "__main__":
    (ROOT / "examples" / "reporte_ejemplo.html").write_text(build(), encoding="utf-8")
    print("examples/reporte_ejemplo.html regenerado")
