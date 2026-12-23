"""Reglas por tipo de activo: casos conocidos, casos que deben fallar y paridad con JavaScript."""

import json
import subprocess
from pathlib import Path

import pytest

from calc import evaluate

ROOT = Path(__file__).resolve().parents[1]
PRICES = [100 + (i % 7) * 0.5 + i * 0.1 for i in range(60)]
CRASH = [100 - i * 1.5 for i in range(45)]

STOCK = {"price": 100, "eps": 5, "eps_forward": 6, "pe_median": 22, "revenue": 550, "revenue_prior": 500, "net_income": 55,
         "equity": 400, "debt": 600, "ebitda": 200, "ocf": 90, "capex": 30}
CASES = [
    ("accion", STOCK), ("accion", {}), ("accion", {**STOCK, "eps": -1, "ebitda": 0, "equity": -5, "revenue_prior": 0}),
    ("accion", {**STOCK, "eps_forward": 9, "capex": -30, "price": 0}),
    ("etf", {"expense_ratio": 0.09, "top10": 70, "daily_volume": 5e6}), ("etf", {"expense_ratio": -1, "top10": 101}),
    ("bono", {"rating": "a", "price": 950, "face": 1000, "coupon": 5, "years": 10, "horizon": 3, "reference_yield": 4}),
    ("bono", {"rating": "BB+", "price": 950, "face": 1000, "coupon": 5, "years": 10.3, "freq": 2}), ("bono", {"rating": "zz"}),
    ("cripto", {"prices": PRICES, "daily_volume": 500000, "position": 1000}), ("cripto", {"prices": CRASH, "position": 10, "daily_volume": 0}),
    ("divisa", {"prices": PRICES, "rate_a": 5, "rate_b": 3}), ("divisa", {"prices": [1, 2]}),
    ("seguro", {"premium": 600, "coverage": 100000, "deductible": 500, "emergency_fund": 1000, "exclusions_read": "si", "has_investment": "no"}),
    ("seguro", {"deductible": 5000, "emergency_fund": 100, "exclusions_read": "no", "has_investment": "si"}), ("seguro", {}),
]


def _node(expression: str):
    program = f"const QE=require({json.dumps(str(ROOT / 'report/web/eval.js'))});console.log(JSON.stringify({expression}));"
    out = subprocess.run(["node", "-"], input=program, capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def _states(kind, data):
    return {r["id"]: r["state"] for r in evaluate.evaluate(kind, data)}


@pytest.mark.parametrize("kind,data", CASES)
def test_javascript_matches_python(kind, data):
    got = _node(f"QE.evaluate({json.dumps(kind)},{json.dumps(data)})")
    expected = evaluate.evaluate(kind, data)
    assert [(r["id"], r["state"]) for r in got] == [(r["id"], r["state"]) for r in expected]
    for a, b in zip(got, expected):
        assert a["value"] == (None if b["value"] is None else pytest.approx(b["value"], rel=1e-8))


def test_stock_known_values():
    rows = {r["id"]: r for r in evaluate.evaluate("accion", STOCK)}
    assert rows["pe_trailing"]["value"] == 20 and rows["deuda_ebitda"]["value"] == 3 and rows["flujo_libre"]["value"] == 60
    assert rows["roe"]["value"] == pytest.approx(13.75) and rows["crecimiento_ingresos"]["value"] == pytest.approx(10)
    assert {r["state"] for r in rows.values()} == {evaluate.PASA, evaluate.INFO}


def test_missing_data_is_never_filled_with_zero():
    for kind in evaluate.KINDS:
        assert all(r["state"] == evaluate.NV and r["value"] is None for r in evaluate.evaluate(kind, {})), kind
    assert evaluate.evaluate("opciones", {}) is None


def test_cases_that_must_fail():
    bad = _states("accion", {**STOCK, "eps_forward": 9, "ebitda": -10, "ocf": 10, "revenue_prior": 600})
    for rule in ("crecimiento_implicito", "deuda_ebitda", "flujo_libre", "crecimiento_ingresos"):
        assert bad[rule] == evaluate.NO_PASA, rule
    assert _states("bono", {"rating": "BB+"})["calidad"] == evaluate.NO_PASA
    assert _states("cripto", {"prices": CRASH})["caida_cripto"] == evaluate.NO_PASA
    assert _states("seguro", {"has_investment": "si"})["proteccion_separada"] == evaluate.NO_PASA
    assert "pe_trailing" not in _states("cripto", {}) and "pe_trailing" not in _states("divisa", {})


@pytest.mark.parametrize("text", ["<img>", "1,5", "NaN", "Infinity", "1e9", "' OR 1=1"])
def test_bad_text_is_rejected(text):
    assert _node(f"QE.parse([['price','n']],{{price:{json.dumps(text)}}}).ok") is False


def test_parse_keeps_blank_fields_out():
    assert _node("QE.parse([['price','n'],['eps','n']],{price:' ',eps:'-2.5'})") == {"ok": True, "data": {"eps": -2.5}}
    assert _node("QE.parse([['prices','s']],{prices:'1 2 3'}).ok") is False


def test_ui_builds_and_evaluates_every_kind_with_text_only():
    program = r"""
const QR=require(%s);global.QR=QR;const QE=require(%s);global.QE=QE;
class N{constructor(t){this.tag=t;this.children=[];this.textContent='';this.className='';this.value='';this.hidden=false;this.attrs={};this.l={};this.id='';}
 appendChild(c){this.children.push(c);return c}get firstChild(){return this.children[0]||null}
 removeChild(c){this.children.splice(this.children.indexOf(c),1)}setAttribute(k,v){this.attrs[k]=v}
 addEventListener(e,f){this.l[e]=f}
 set innerHTML(v){throw new Error('innerHTML')}}
const fixed={};['kind-select','kind-fields','kind-note','kind-error','kind-result','kind-run','kind-source'].forEach(i=>fixed[i]=new N('x'));
fixed['kind-select'].value='accion';
function find(n,id){if(n.id===id)return n;for(const c of n.children){const r=find(c,id);if(r)return r}return null}
global.document={getElementById:i=>fixed[i]||find(fixed['kind-fields'],i),createElement:t=>new N(t)};
require(%s);
const out={};
for(const k of ['accion','etf','bono','cripto','divisa','seguro']){
 fixed['kind-select'].value=k;fixed['kind-select'].l.change();fixed['kind-run'].l.click();
 const all=[];(function w(n){all.push(n.textContent);n.children.forEach(w)})(fixed['kind-result']);
 out[k]={rows:all.filter(t=>t==='NO VERIFICADO').length,bad:/undefined|NaN/.test(all.join('|'))};
}
fixed['kind-select'].value='accion';fixed['kind-select'].l.change();find(fixed['kind-fields'],'kind-price').value='abc';fixed['kind-run'].l.click();
out.error=fixed['kind-error'].textContent;
console.log(JSON.stringify(out));
""" % tuple(json.dumps(str(ROOT / "report/web" / name)) for name in ("risk.js", "eval.js", "eval_ui.js"))
    result = subprocess.run(["node", "-"], input=program, capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert result.returncode == 0, result.stderr
    out = json.loads(result.stdout)
    assert [out[k]["rows"] for k in ("accion", "etf", "bono", "cripto", "divisa", "seguro")] == [8, 3, 4, 3, 3, 4]
    assert not any(out[k]["bad"] for k in ("accion", "etf", "bono", "cripto", "divisa", "seguro"))
    assert out["error"].startswith("Precio por acción")
