"""Paridad: report/web/risk.js (QR) debe dar los mismos números que calc/ (Python) con las mismas series."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from calc import bonds, copula, garch, har, portfolio, risk

ROOT = Path(__file__).resolve().parent.parent
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node no está disponible")
RF = 0.02


def _node(expression: str):
    program = f"const QR=require({json.dumps(str(ROOT / 'report/web/risk.js'))});console.log(JSON.stringify({expression}));"
    out = subprocess.run(["node", "-"], input=program, capture_output=True, text=True, encoding="utf-8", timeout=120)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


@pytest.fixture(scope="module")
def js():
    return _node(
        "(()=>{const d=QR.exampleData();const n=Object.keys(d.series);"
        "const a=QR.simpleReturns(d.series[n[0]]),b=QR.simpleReturns(d.series[n[1]]);"
        f"const rv=QR.parkinson(d.highs,d.lows);"
        "return {data:d,assets:n.map(k=>{const r=QR.simpleReturns(d.series[k]);"
        f"return [QR.sharpe(r,{RF}),QR.sortino(r,{RF}),QR.maxDrawdown(d.series[k])]}}),"
        f"port:QR.compare(d.series,120,21,{RF}),har:QR.evaluateHar(rv),cop:QR.tailDependence(a,b)}}}})()"
    )


def _close(a, b, path=""):
    if isinstance(a, dict):
        assert set(a) == set(b), path
        for k in a:
            _close(a[k], b[k], f"{path}.{k}")
    elif isinstance(a, list):
        assert len(a) == len(b), path
        for i, (x, y) in enumerate(zip(a, b)):
            _close(x, y, f"{path}[{i}]")
    elif isinstance(a, float) or isinstance(b, float):
        assert a == pytest.approx(b, rel=1e-8, abs=1e-10), path
    else:
        assert a == b, path


def test_risk_metrics_match(js):
    for (name, prices), got in zip(js["data"]["series"].items(), js["assets"]):
        r = risk.simple_returns(prices)
        _close(got, [risk.sharpe(r, RF), risk.sortino(r, RF), risk.max_drawdown(prices)], name)


def test_portfolio_comparison_matches(js):
    _close(js["port"], portfolio.compare(js["data"]["series"], 120, 21, RF))


def test_har_matches(js):
    d = js["data"]
    _close(js["har"], har.evaluate_har(har.parkinson(d["highs"], d["lows"])))


def test_copula_matches(js):
    names = list(js["data"]["series"])
    a, b = (risk.simple_returns(js["data"]["series"][k]) for k in names[:2])
    _close(js["cop"], copula.tail_dependence(a, b))


def test_t_distribution_matches():
    got = _node("[QR.tCdf(2,1),QR.tCdf(-0.7,5),QR.tPpf(0.975,10),QR.tPpf(0.05,3)]")
    _close(got, [copula.t_cdf(2, 1), copula.t_cdf(-0.7, 5), copula.t_ppf(0.975, 10), copula.t_ppf(0.05, 3)])


@pytest.mark.parametrize("text", [
    "", "A", "A: 1 2 3", "A: " + " ".join(["NaN"] * 40), "A: " + " ".join(["-1"] * 40), "A: " + " ".join(["1e9"] * 40),
    "A: " + " ".join(["0"] * 40), "<b>: " + " ".join(["5"] * 40), "A: " + " ".join(["5"] * 2000),
    "x" * 70000, "\n".join("S%d: %s" % (i, " ".join(["5"] * 40)) for i in range(6)),
    "A: " + " ".join(["5"] * 40) + "\nA: " + " ".join(["5"] * 40),
])
def test_hostile_series_text_is_rejected(text):
    assert _node(f"QR.parseSeries({json.dumps(text)}).ok") is False


def test_bad_rate_and_band_are_rejected_and_flat_series_gives_null():
    assert _node("QR.parseRate('abc').ok") is False and _node("QR.parseRate('99').ok") is False
    assert _node("QR.parseBand('MAX: 1 2').ok") is False
    flat = "A: " + " ".join(["5"] * 200) + "\nB: " + " ".join(["6"] * 200)
    r = _node(f"QR.analyze({json.dumps(flat)},'','')")
    assert r["ok"] and r["portfolio"] is None and r["assets"][0]["sharpe"] is None


def test_example_analysis_runs_end_to_end():
    r = _node("(()=>{const t=QR.exampleText();return QR.analyze(t.series,t.band,'2')})()")
    assert r["ok"] and r["portfolio"] and r["har"] and r["copula"]


def test_risk_ui_renders_with_text_only_in_a_fake_dom():
    """Humo de la interfaz: sin DOM real, comprueba que se pinta con textContent y sin HTML."""
    program = r"""
const QR=require(%s);global.QR=QR;
class N{constructor(t){this.tag=t;this.children=[];this.textContent='';this.className='';this.value='';this.hidden=false;this.attrs={};this.l={};
 this.classList={remove:()=>{},add:()=>{}};}
 appendChild(c){this.children.push(c);return c}get firstChild(){return this.children[0]||null}
 removeChild(c){this.children.splice(this.children.indexOf(c),1)}setAttribute(k,v){this.attrs[k]=v}
 addEventListener(e,f){this.l[e]=f}get offsetWidth(){return 1}
 set innerHTML(v){throw new Error('innerHTML')}}
const ids={};['risk-run','risk-example','risk-series','risk-band','risk-rate','risk-error','risk-result','bond-run','bond-price','bond-face','bond-coupon','bond-years','bond-freq','bond-error','bond-result'].forEach(i=>ids[i]=new N('x'));
global.document={getElementById:i=>ids[i],createElement:t=>new N(t),createElementNS:(_s,t)=>new N(t)};
require(%s);
ids['risk-example'].l.click();
const all=[];(function w(n){all.push(n);n.children.forEach(w)})(ids['risk-result']);
const text=all.map(n=>n.textContent).join('|');
console.log(JSON.stringify({err:ids['risk-error'].hidden,n:all.length,sim:/SIMULACIÓN/.test(text),est:/ESTIMACIÓN/.test(text),engana:/Cuándo engaña/.test(text),nan:/NaN|undefined/.test(text)}));
ids['risk-series'].value='A: 1 2 3';ids['risk-run'].l.click();
console.log(JSON.stringify({err:ids['risk-error'].hidden,msg:ids['risk-error'].textContent}));
""" % (json.dumps(str(ROOT / "report/web/risk.js")), json.dumps(str(ROOT / "report/web/risk_ui.js")))
    out = subprocess.run(["node", "-"], input=program, capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert out.returncode == 0, out.stderr
    first, second = (json.loads(x) for x in out.stdout.strip().splitlines())
    assert first == {"err": True, "n": first["n"], "sim": True, "est": True, "engana": True, "nan": False} and first["n"] > 30
    assert second["err"] is False and "más de 30" in second["msg"]


def test_garch_matches(js):
    d = js["data"]
    name = next(iter(d["series"]))
    returns = risk.simple_returns(d["series"][name])
    rv = har.parkinson(d["highs"], d["lows"])[1:]
    got = _node("(()=>{const d=QR.exampleData();const k=Object.keys(d.series)[0];"
                "return QR.compareWithHar(QR.parkinson(d.highs,d.lows).slice(1),QR.simpleReturns(d.series[k]))})()")
    _close(got, garch.compare_with_har(rv, returns))


@pytest.mark.parametrize("args", [(950, 1000, 0.05, 10, 2), (1000, 1000, 0.05, 10, 2), (800, 1000, 0.0, 5, 1),
                                  (1100, 1000, 0.08, 2.5, 4)])
def test_bond_matches(args):
    r = bonds.evaluate_bond(*args)
    _close(_node("QR.evaluateBond(%s)" % ",".join(map(str, args))),
           {"ytm": r.ytm, "macaulay": r.macaulay, "modificada": r.modificada,
            "cambio_si_tasa_sube_1": r.cambio_si_tasa_sube_1})


@pytest.mark.parametrize("args", ["'0','1000','5','10','2'", "'950','1000','5','10.3','2'", "'-1','1000','5','10','2'",
                                  "'<img>','1000','5','10','2'", "'','1000','5','10','2'", "'950','1000','NaN','10','2'",
                                  "'950','1000','5','10','3'", "'950','1000','101','10','2'"])
def test_bad_bond_text_is_rejected(args):
    assert _node(f"QR.analyzeBond({args}).ok") is False


def test_diversification_alert_matches_and_fires_only_for_dependent_pairs():
    import random

    rng = random.Random(3)
    base = [rng.gauss(0, 0.01) for _ in range(300)]
    rets = {"A": base, "B": [x + rng.gauss(0, 0.002) for x in base], "C": [rng.gauss(0, 0.01) for _ in range(300)]}
    expected = copula.diversification_alert(rets)
    _close(_node(f"QR.diversificationAlert({json.dumps(rets)})"), expected)
    assert [p["alerta"] for p in expected["pares"]] == [True, False, False] and expected["alerta"]
    assert copula.diversification_alert({"A": base}) is None
    assert copula.diversification_alert({"A": base, "B": base[:50]}) is None
    assert _node("QR.diversificationAlert({A:[0.1],B:[0.1]})") is None


def test_diversification_alert_fires_on_observed_crashes_the_model_misses():
    import random

    rng = random.Random(11)
    a = [rng.gauss(0, 0.01) for _ in range(400)]
    b = [rng.gauss(0, 0.01) for _ in range(400)]
    for i in sorted(range(400), key=a.__getitem__)[:7]:  # 7 de los 20 peores días coinciden
        b[i] = -0.05 - rng.random() / 100
    rets = {"A": a, "B": b}
    expected = copula.diversification_alert(rets)
    pair = expected["pares"][0]
    assert pair["lambda_l_t"] < copula.ALERT_LAMBDA <= pair["caen_juntos"]
    assert pair["alerta"] and pair["motivo"] == "datos" and expected["alerta"]
    _close(_node(f"QR.diversificationAlert({json.dumps(rets)})"), expected)


def test_cluster_tree_matches_python():
    corr = [[1, 0.1, 0.9, 0.2], [0.1, 1, 0.15, 0.8], [0.9, 0.15, 1, 0.1], [0.2, 0.8, 0.1, 1]]
    order, merges = portfolio.cluster_tree(corr)
    got = _node(f"QR.clusterTree({json.dumps(corr)})")
    assert got["orden"] == order == portfolio.cluster_order(corr)
    _close(got["uniones"], merges)
    assert [sorted(m["a"] + m["b"]) for m in merges] == [[0, 2], [1, 3], [0, 1, 2, 3]]


def test_analyze_gives_chart_data():
    out = _node("(function(){var t=QR.exampleText();var r=QR.analyze(t.series,t.band,'2');"
                "return {n:r.cluster.nombres.length,o:r.cluster.orden.length,u:r.scatter.u.length,"
                "p:r.har.predicho.length,q:r.har.real.length};})()")
    assert out["n"] == out["o"] == 3 and out["u"] == 400 and out["p"] == out["q"] > 50


def test_volatility_var_cvar_and_beta_match():
    import random

    rng = random.Random(5)
    m = [rng.gauss(0, 0.01) for _ in range(250)]
    a = [1.5 * x + rng.gauss(0, 0.004) for x in m]
    a_js, m_js = json.dumps(a), json.dumps(m)
    _close(_node(f"QR.volatility({a_js})"), risk.volatility(a))
    _close(_node(f"QR.varCvar({a_js})"), risk.var_cvar(a))
    _close(_node(f"QR.beta({a_js},{m_js})"), risk.beta(a, m))
    assert 1.3 < risk.beta(a, m) < 1.7


def test_var_and_beta_known_values_and_rejected_input():
    returns = [0.01] * 95 + [-0.06, -0.05, -0.04, -0.03, -0.03]
    got = risk.var_cvar(returns)
    assert got["var"] == pytest.approx(0.03) and got["cvar"] == pytest.approx(0.042)
    assert risk.var_cvar(returns[:99]) is None
    assert risk.beta([0.01] * 40, [0.0] * 40) is None
    assert risk.volatility([float("nan")] * 40) is None
    assert _node("[QR.varCvar([0.1]),QR.beta([1],[1]),QR.volatility([])]") == [None, None, None]


def test_har_message_admits_when_the_two_errors_disagree():
    source = (ROOT / "report/web/risk_ui.js").read_text(encoding="utf-8")
    body = source[source.index("function harVerdict"):source.index("function harChart")]
    program = body + """
const h = (win, hm, nm) => harVerdict({le_gana_al_ingenuo: win, har: {mae: hm}, ingenuo: {mae: nm}});
console.log(JSON.stringify([h(true, 1, 2), h(true, 2, 1), h(false, 2, 1)]));
"""
    out = subprocess.run(["node", "-"], input=program, capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert out.returncode == 0, out.stderr
    both, mixed, neither = json.loads(out.stdout)
    assert "coinciden" in both and "mixto" not in both
    assert mixed.startswith("Resultado mixto") and "NO le ganó a" not in mixed and "NO le ganó en MAE" in mixed
    assert "NO le ganó" in neither and "coinciden" in neither
