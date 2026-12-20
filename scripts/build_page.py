"""Regenera examples/reporte_ejemplo.html SIN red, a partir de las cifras ya
citadas en examples/spgi_report.json (las mismas de la página publicada).
Para datos nuevos desde EDGAR usa `python cli.py SPGI`.

    python scripts/build_page.py

Para refrescar esas cifras con el 10-K que descargaste (sin API ni correo):

    python cli.py SPGI --archivo ~/Downloads/spgi-20251231.htm --update-example && python scripts/build_page.py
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
from report.report import build_report  # noqa: E402


def _load(name: str) -> dict:
    return json.loads((ROOT / "examples" / name).read_text(encoding="utf-8"))


def _cited(doc_id: str, key: str, item: dict) -> CitedValue:
    quote = item.get("citation")
    # Sin hash guardado no se acepta la confirmación de sección.
    citation = Citation(
        doc_id, quote["seccion"], quote["frase_exacta"], quote.get("hash") or "",
        bool(quote.get("hash")) and quote.get("seccion_confirmada") is True,
    ) if quote else None
    return CitedValue(concept=key, label=item.get("label", key), value=item["value"], citation=citation,
                      derivado=bool(item.get("derivado")), nota=item.get("nota") or "",
                      period_end=item.get("period_end"), completo=item.get("completo") is True)


def _inputs(data: dict) -> dict:
    """Lo que comparten el reporte web y el Markdown."""
    doc_id = data["filing_doc_id"]
    verified = {k: _cited(doc_id, k, v) for k, v in data["figures"].items()}
    verified["net_income"] = _cited(doc_id, "net_income", data["net_income"])
    verified["revenue_series"] = [_cited(doc_id, "revenue", p) for p in data["revenue_series"]]
    if data.get("working_capital_lines"):
        verified["working_capital_lines"] = [
            _cited(doc_id, p["concept"], p) for p in data["working_capital_lines"]
        ]
    return dict(
        empresa_ejemplo=data["ticker"], filing_doc_id=doc_id, verified=verified,
        fcf=FcfResult(
            value=data.get("fcf_value"), nota=data["fcf_nota"],
            componentes_no_verificados=data.get("fcf_componentes_no_verificados",
                                                ["Variación de capital de trabajo"]),
        ),
        cagr=CagrResult(value=data["cagr"]["value"], years=data["cagr"].get("years", 2.0),
                        inicio=None, fin=None, nota=data["cagr"]["nota"]),
    )


def build(data: dict | None = None) -> str:
    data = data or _load("spgi_report.json")
    return build_html_report(
        **_inputs(data),
        companies=_load("companies.json"), evaluator_examples=_load("evaluator_examples.json"),
        report_date=data["report_date"], generated_at=datetime.now(timezone.utc),
    )


def build_markdown(data: dict | None = None) -> str:
    return build_report(**_inputs(data or _load("spgi_report.json")))


if __name__ == "__main__":
    (ROOT / "examples" / "reporte_ejemplo.html").write_text(build(), encoding="utf-8")
    (ROOT / "examples" / "reporte_ejemplo.md").write_text(build_markdown(), encoding="utf-8")
    print("examples/reporte_ejemplo.html y .md regenerados")
