"""Lógica del navegador (report/web/logic.js), probada en Node con SPGI, AAPL y BTC."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node no está disponible")


def _run(expression: str):
    program = (
        f"const QL=require({json.dumps(str(ROOT / 'report/web/logic.js'))});"
        f"const ex=require({json.dumps(str(ROOT / 'examples/evaluator_examples.json'))});"
        "const cited={AAPL:{fuente:'10-K SEC EDGAR',fecha:'2026-09-26',cagr:{value:0.1},figures:{"
        "revenue:{value:100,citation:{frase_exacta:'R 100'}},net_income:{value:20,citation:{frase_exacta:'N 20'}}}}};"
        f"console.log(JSON.stringify({expression}));"
    )
    out = subprocess.run(["node", "-e", program], capture_output=True, text=True, encoding="utf-8", timeout=20)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


@pytest.mark.parametrize("ticker,price", [("SPGI", "500"), ("AAPL", "190"), ("BTC", "45000")])
def test_evaluator_works_and_every_filter_is_complete(ticker, price):
    r = _run(f"QL.evaluate({{ticker:'{ticker}',price:'{price}',horizon:'1'}},ex,cited)")
    assert r["ok"] and r["verdict"] in ("INCOMPLETO", "NO PASA") and len(r["thesis"]) == 3
    for f in r["filters"]:
        assert all(f[k] for k in ("name", "formula", "value", "rule", "source", "date", "state"))
    assert len(r["fixes"]) == sum(f["state"] == "NO PASA" for f in r["filters"])


def test_missing_source_is_not_verified_and_never_zero():
    r = _run("QL.evaluate({ticker:'btc',price:'45000',horizon:'1'},ex,cited)")
    missing = [f for f in r["filters"] if f["layer"] == "sin-fuente"]
    assert len(missing) == 2
    assert all(f["value"] == f["source"] == f["date"] == "no verificado" and f["state"] == "NO VERIFICADO" for f in missing)


@pytest.mark.parametrize("ticker,price,horizon", [
    ("AAPL1", "10", "1"), ("TOOLONG", "10", "1"), ("", "10", "1"), ("<b>", "10", "1"),
    ("AAPL", "0", "1"), ("AAPL", "-5", "1"), ("AAPL", "1e9", "1"), ("AAPL", "abc", "1"), ("AAPL", "10", "2"),
])
def test_invalid_input_is_not_calculated(ticker, price, horizon):
    r = _run(f"QL.evaluate({{ticker:{json.dumps(ticker)},price:'{price}',horizon:'{horizon}'}},ex,cited)")
    assert r == {"ok": False, "error": "Revisa el ticker / precio."}


def test_unknown_ticker_and_prototype_names_are_not_invented():
    for ticker in ("XOM", "VALUE"):
        r = _run(f"QL.evaluate({{ticker:'{ticker}',price:'10',horizon:'1'}},ex,cited)")
        assert not r["ok"] and r["error"].startswith("Empresa de ejemplo no encontrada.")


def test_rebalance_actions_and_amounts():
    rows = _run("QL.rebalance(QL.parseAllocation('60% SPY, 30% AAPL, 10% BTC',ex).rows,"
                "QL.parseAllocation('50% SPY, 30% AAPL, 20% BTC',ex).rows,10000)")
    assert [(r["asset"], r["action"], round(r["amount"])) for r in rows] == [
        ("SPY", "Bajar", 1000), ("AAPL", "Mantener", 0), ("BTC", "Subir", 1000)]


def test_allocation_over_100_is_rejected():
    r = _run("QL.parseAllocation('80% SPY, 30% AAPL',ex)")
    assert r == {"ok": False, "error": "Te pasaste de 100%, ajusta los %"}


def test_red_flags_levels_and_wording():
    spgi = _run("QL.redFlags('SPGI',ex)")
    assert spgi["flags"] == 2 and "2 banderas rojas, ojo" in spgi["title"] and "inventados" in spgi["title"]
    btc = _run("QL.redFlags('BTC',ex)")
    assert all(i["value"] == i["level"] == "no verificado" for i in btc["items"])
    assert "fraude" not in json.dumps([spgi, btc]).lower()


def test_portfolio_summary_and_diary_fields():
    p = _run("QL.portfolio([{ticker:'SPY',pct:100}],ex,10000)")
    assert p["ret"] == pytest.approx(0.08) and p["vol"] == pytest.approx(0.16) and p["sharpe"] == pytest.approx(0.3125)
    md = _run("QL.diaryMarkdown({ticker:'AAPL'})")
    for label in ("Empresa", "Ticker", "Fecha", "Tesis en 3 frases", "Argumento en contra", "Precio",
                  "Qué haría si cae 10%", "Capa A", "Capa B", "Veredicto"):
        assert label in md


def test_suggestions_by_ticker_prefix():
    assert _run("QL.suggest('aa',ex)") == ["AAPL"]
    assert _run("QL.suggest('S',ex)") == ["SPGI", "SPY"]
    assert _run("['','ZZ','<b>','_m'].map(t=>QL.suggest(t,ex))") == [[], [], [], []]


def test_counter_metrics_never_fill_missing_with_zero():
    aapl = _run("QL.evaluate({ticker:'AAPL',price:'190',horizon:'1'},ex,cited)")
    pe, growth, _margin = aapl["metrics"]
    assert round(pe["value"], 1) == 39.3 and pe["layer"] == "ejemplo"
    assert growth["value"] == pytest.approx(10.0) and growth["layer"] == "A"
    btc = _run("QL.evaluate({ticker:'BTC',price:'45000',horizon:'1'},ex,cited)")
    assert all(m["value"] is None and m["layer"] == "sin-fuente" for m in btc["metrics"])
    assert (btc["passed"], btc["missing"], len(btc["filters"])) == (2, 2, 5)


def test_verdict_is_never_pasa_with_missing_or_example_data():
    for ticker, price in (("SPGI", "500"), ("AAPL", "190"), ("BTC", "45000")):
        r = _run(f"QL.evaluate({{ticker:'{ticker}',price:'{price}',horizon:'1'}},ex,cited)")
        assert r["verdict"] != "PASA"


# --- QL.evaluateLive: cualquier ticker, datos oficiales XBRL de la SEC (SPEC.md 14.8) ---

_FULL_FUNDAMENTALS = {
    "no_verificado": False,
    "figuras": {
        "revenue": {"concepto": "Revenues", "valores": [{"end": "2025-12-31", "value": 1000}, {"end": "2024-12-31", "value": 900}]},
        "net_income": {"concepto": "NetIncomeLoss", "valores": [{"end": "2025-12-31", "value": 150}, {"end": "2024-12-31", "value": 100}]},
        "operating_cash_flow": {"concepto": "NetCashProvidedByUsedInOperatingActivities", "valores": [{"end": "2025-12-31", "value": 180}]},
        "receivables": {"concepto": "AccountsReceivableNetCurrent", "valores": [{"end": "2025-12-31", "value": 120}, {"end": "2024-12-31", "value": 100}]},
        "debt": {"concepto": "Liabilities", "valores": [{"end": "2025-12-31", "value": 500}, {"end": "2024-12-31", "value": 480}]},
        "eps_diluted": {"concepto": "EarningsPerShareDiluted", "valores": [{"end": "2025-12-31", "value": 5}]},
    },
}


def _run_live(ticker: str, price: str, fundamentals: dict | None):
    fund_json = json.dumps(fundamentals)
    return _run(f"QL.evaluateLive({{ticker:'{ticker}',price:'{price}'}},{fund_json})")


def test_evaluate_live_works_with_real_xbrl_figures_never_invents_a_band():
    r = _run_live("XOM", "100", _FULL_FUNDAMENTALS)
    assert r["ok"] and r["verdict"] in ("PASA", "NO PASA", "INCOMPLETO")
    assert all(f["layer"] in ("xbrl", "sin-fuente") for f in r["filters"])
    names = " ".join(f["name"] for f in r["filters"])
    assert "banda" not in names.lower() and "horizonte" not in names.lower() and "vaivén" not in names.lower()
    assert "no se inventó una banda" in r["thesis"][2].lower()


def test_evaluate_live_pe_is_real_eps_not_an_invented_example():
    r = _run_live("XOM", "100", _FULL_FUNDAMENTALS)
    pe = r["metrics"][0]
    assert pe["label"] == "P/E" and pe["value"] == pytest.approx(20.0) and pe["layer"] == "xbrl"
    assert "ejemplo" not in pe["note"].lower()


def test_evaluate_live_missing_source_is_not_verified_and_never_zero():
    partial = {"no_verificado": False, "figuras": {
        "revenue": _FULL_FUNDAMENTALS["figuras"]["revenue"],
        "net_income": _FULL_FUNDAMENTALS["figuras"]["net_income"],
        "operating_cash_flow": None, "receivables": None, "debt": None, "eps_diluted": None,
    }}
    r = _run_live("V", "446.89", partial)
    assert r["ok"] and r["verdict"] == "INCOMPLETO" and r["missing"] == 3
    missing = [f for f in r["filters"] if f["layer"] == "sin-fuente"]
    assert len(missing) == 3
    assert all(f["value"] == f["source"] == f["date"] == "no verificado" and f["state"] == "NO VERIFICADO" for f in missing)
    pe = r["metrics"][0]
    assert pe["value"] is None and pe["layer"] == "sin-fuente"  # EPS no disponible: P/E no verificado, nunca 0


def test_evaluate_live_no_sec_data_is_not_found_but_distinct_message():
    r = _run_live("ZZZZ", "10", {"no_verificado": True, "figuras": {}})
    assert not r["ok"] and "sec" in r["error"].lower() and r["error"] != "Empresa de ejemplo no encontrada."


def test_evaluate_live_invalid_input_is_not_calculated():
    r = _run_live("", "10", _FULL_FUNDAMENTALS)
    assert r == {"ok": False, "error": "Revisa el ticker / precio."}
    r2 = _run_live("AAPL", "abc", _FULL_FUNDAMENTALS)
    assert r2 == {"ok": False, "error": "Revisa el ticker / precio."}


def test_evaluate_live_debt_from_liabilities_is_labeled_as_total_liabilities_not_debt():
    # _FULL_FUNDAMENTALS usa "Liabilities" (último recurso de edgar_source.js
    # cuando la empresa no reporta deuda financiera por separado): el nombre
    # del filtro debe decir "pasivos totales" y advertir que no es deuda
    # financiera, nunca presentarse como "deuda" sin más (QL-10).
    r = _run_live("XOM", "100", _FULL_FUNDAMENTALS)
    debt_filter = next(f for f in r["filters"] if "pasivos" in f["name"].lower() or "deuda" in f["name"].lower())
    assert "pasivos totales" in debt_filter["name"].lower()
    assert "no es deuda financiera" in debt_filter["name"].lower()
    assert "pasivos totales, no deuda financiera" in debt_filter["source"].lower()


def test_evaluate_live_debt_from_real_debt_concept_keeps_debt_label():
    fundamentals = json.loads(json.dumps(_FULL_FUNDAMENTALS))
    fundamentals["figuras"]["debt"] = {
        "concepto": "LongTermDebtNoncurrent",
        "valores": _FULL_FUNDAMENTALS["figuras"]["debt"]["valores"],
    }
    r = _run_live("XOM", "100", fundamentals)
    debt_filter = next(f for f in r["filters"] if "deuda" in f["name"].lower())
    assert debt_filter["name"] == "Deuda sube mucho más rápido que ingresos"
    assert "pasivos totales" not in debt_filter["name"].lower()
    assert "deuda financiera de largo plazo" in debt_filter["source"].lower()


def test_evaluate_live_never_combines_margin_from_misaligned_fiscal_periods():
    # net_income trae su dato más reciente de un periodo distinto al de
    # revenue (un concepto puede venir de un filing distinto al de otro):
    # nunca se calcula un margen mezclando dos años como si fueran el mismo (QL-11).
    fundamentals = json.loads(json.dumps(_FULL_FUNDAMENTALS))
    fundamentals["figuras"]["net_income"] = {
        "concepto": "NetIncomeLoss",
        "valores": [{"end": "2025-09-30", "value": 150}, {"end": "2024-09-30", "value": 100}],
    }
    r = _run_live("XOM", "100", fundamentals)
    margin_filter = next(f for f in r["filters"] if f["name"] == "Margen neto")
    assert margin_filter["state"] == "NO VERIFICADO" and margin_filter["value"] == "no verificado"


def test_evaluate_live_never_combines_growth_rates_from_misaligned_periods():
    fundamentals = json.loads(json.dumps(_FULL_FUNDAMENTALS))
    fundamentals["figuras"]["receivables"] = {
        "concepto": "AccountsReceivableNetCurrent",
        "valores": [{"end": "2025-06-30", "value": 120}, {"end": "2024-06-30", "value": 100}],
    }
    r = _run_live("XOM", "100", fundamentals)
    cxc_filter = next(f for f in r["filters"] if "cuentas por cobrar" in f["name"].lower())
    assert cxc_filter["state"] == "NO VERIFICADO" and cxc_filter["value"] == "no verificado"


def test_evaluate_live_never_combines_operating_cash_flow_from_misaligned_period():
    fundamentals = json.loads(json.dumps(_FULL_FUNDAMENTALS))
    fundamentals["figuras"]["operating_cash_flow"] = {
        "concepto": "NetCashProvidedByUsedInOperatingActivities",
        "valores": [{"end": "2025-10-31", "value": 180}],
    }
    r = _run_live("XOM", "100", fundamentals)
    flujo_filter = next(f for f in r["filters"] if "flujo de caja" in f["name"].lower())
    assert flujo_filter["state"] == "NO VERIFICADO" and flujo_filter["value"] == "no verificado"


def test_evaluate_live_never_combines_debt_growth_from_misaligned_periods():
    # Mismo caso que cuentas por cobrar (growthPeriodsAlign), pero para deuda
    # vs. ingresos — cubre la cuarta combinación de QL-11, no solo las otras tres.
    fundamentals = json.loads(json.dumps(_FULL_FUNDAMENTALS))
    fundamentals["figuras"]["debt"] = {
        "concepto": "LongTermDebtNoncurrent",
        "valores": [{"end": "2025-03-31", "value": 220}, {"end": "2024-03-31", "value": 180}],
    }
    r = _run_live("XOM", "100", fundamentals)
    deuda_filter = next(f for f in r["filters"] if "deuda" in f["name"].lower() and "ingresos" in f["name"].lower())
    assert deuda_filter["state"] == "NO VERIFICADO" and deuda_filter["value"] == "no verificado"


# --- P/E trailing vs P/E forward (el EPS forward es ESTIMACIÓN escrita por la persona) ---

def test_forward_pe_pass_and_implied_growth():
    r = _run("QL.forwardPE(100,'4','',' 5')")
    assert r["state"] == "PASA" and r["tag"] == "ESTIMACIÓN"
    assert r["trailingPE"] == 25 and r["forwardPE"] == 20
    assert r["growth"] == pytest.approx(25.0)  # 5 / 4 - 1
    assert "VERIFICADO" not in json.dumps(r["forwardSource"]).replace("no verificada", "")


def test_forward_pe_no_pass_when_eps_does_not_grow():
    r = _run("QL.forwardPE(100,'5','','4')")
    assert r["state"] == "NO PASA" and r["growth"] == pytest.approx(-20.0)
    assert any("Cuándo engaña" in w for w in r["warnings"])


@pytest.mark.parametrize("trailing,forward", [
    ("", "5"), ("4", ""), ("0", "5"), ("4", "0"), ("-3", "5"), ("4", "-1"), ("abc", "5"), ("4", "NaN"),
    ("4", "Infinity"), ("4", "1e9"), ("4", "9999999"), ("4", "<b>5</b>"),
])
def test_forward_pe_missing_or_not_positive_is_not_verified(trailing, forward):
    r = _run(f"QL.forwardPE(100,{json.dumps(trailing)},'',{json.dumps(forward)})")
    assert r["state"] == "NO VERIFICADO" and r["reasons"]
    assert r["growth"] is None and r["forwardPE"] is None and r["trailingPE"] is None


def test_forward_pe_uses_example_trailing_only_when_labelled():
    r = _run("QL.forwardPE(100,'',4,'5')")
    assert r["state"] == "PASA" and r["trailingSource"] == "EJEMPLO - NO VERIFICADO"
    assert any("EJEMPLO" in w for w in r["warnings"])
    r = _run("QL.forwardPE(100,'',null,'5')")
    assert r["state"] == "NO VERIFICADO"


def test_forward_pe_does_not_change_existing_evaluation():
    base = _run("QL.evaluate({ticker:'AAPL',price:'190',horizon:'1'},ex,cited)")
    withfw = _run("QL.evaluate({ticker:'AAPL',price:'190',horizon:'1',epsForward:'6'},ex,cited)")
    for key in ("filters", "metrics", "verdict", "passed", "missing"):
        assert base[key] == withfw[key]
    assert base["forward"]["state"] == "NO VERIFICADO" and withfw["forward"]["state"] == "PASA"
    assert withfw["forward"]["growth"] == pytest.approx((6 / 4.835 - 1) * 100)
