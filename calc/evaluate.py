"""Evaluar por tipo de activo (manual, módulo 1). Reglas PASA / NO PASA.

Los datos los escribe la persona: nunca son VERIFICADO. Si falta un dato la regla
queda NO VERIFICADO (no se rellena con 0). Los umbrales son elecciones de este
proyecto, no normas, y no son consejo de compra o venta. Sin red ni archivos.
"""

from __future__ import annotations

import math

from calc.bonds import evaluate_bond
from calc.risk import max_drawdown, simple_returns, volatility

PASA, NO_PASA, NV, INFO = "PASA", "NO PASA", "NO VERIFICADO", "INFORMATIVO"
RATINGS = ("AAA", "AA+", "AA", "AA-", "A+", "A", "A-", "BBB+", "BBB", "BBB-",
           "BB+", "BB", "BB-", "B+", "B", "B-", "CCC+", "CCC", "CCC-", "CC", "C", "D")
INVESTMENT_GRADE = RATINGS[: RATINGS.index("BBB-") + 1]


def _num(data: dict, key: str) -> float | None:
    value = data.get(key)
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        return None
    return float(value)


def _row(rule: str, value: float | None, passes: bool | None) -> dict:
    return {"id": rule, "value": value, "state": NV if passes is None else PASA if passes else NO_PASA}


def _info(rule: str, value: float | None) -> dict:
    return {"id": rule, "value": value, "state": NV if value is None else INFO}


def _ratio(a: float | None, b: float | None, scale: float = 1.0) -> float | None:
    """a / b solo si b > 0."""
    return None if a is None or b is None or b <= 0 else a / b * scale


def _at_most(rule: str, value: float | None, limit: float | None) -> dict:
    return _row(rule, value, None if value is None or limit is None else value <= limit)


def _at_least(rule: str, value: float | None, limit: float) -> dict:
    return _row(rule, value, None if value is None else value >= limit)


def stock(d: dict) -> list[dict]:
    price, eps, fwd = _num(d, "price"), _num(d, "eps"), _num(d, "eps_forward")
    revenue, prior = _num(d, "revenue"), _num(d, "revenue_prior")
    debt, ebitda, income = _num(d, "debt"), _num(d, "ebitda"), _num(d, "net_income")
    ocf, capex = _num(d, "ocf"), _num(d, "capex")
    if price is not None and price <= 0:
        price = None
    growth = _ratio(revenue, prior, 100)
    growth = None if growth is None else growth - 100
    implied = None if eps is None or fwd is None or eps <= 0 or fwd <= 0 else (fwd / eps - 1) * 100
    leverage = _ratio(debt, ebitda)
    if debt is not None and ebitda is not None and ebitda <= 0:
        leverage_row = _row("deuda_ebitda", None, False)  # sin ganancia operativa no hay con qué pagar
    else:
        leverage_row = _at_most("deuda_ebitda", leverage, 3)
    fcf = None if ocf is None or capex is None else ocf - abs(capex)
    return [
        _at_most("pe_trailing", _ratio(price, eps), _num(d, "pe_median")),
        _info("pe_forward", _ratio(price, fwd)),
        _row("crecimiento_implicito", implied,
             None if implied is None or growth is None else implied - growth <= 20),
        leverage_row,
        _at_least("roe", _ratio(income, _num(d, "equity"), 100), 10),
        _at_least("margen", _ratio(income, revenue, 100), 10),
        _row("flujo_libre", fcf, None if fcf is None else fcf > 0),
        _row("crecimiento_ingresos", growth, None if growth is None else growth > 0),
    ]


def etf(d: dict) -> list[dict]:
    cost, top10, volume = _num(d, "expense_ratio"), _num(d, "top10"), _num(d, "daily_volume")
    return [
        _at_most("costo_anual", cost if cost is not None and 0 <= cost <= 100 else None, 0.5),
        _at_most("concentracion", top10 if top10 is not None and 0 <= top10 <= 100 else None, 50),
        _at_least("liquidez_etf", volume if volume is not None and volume >= 0 else None, 1_000_000),
    ]


def bond(d: dict) -> list[dict]:
    rating = str(d.get("rating") or "").strip().upper()
    horizon, reference = _num(d, "horizon"), _num(d, "reference_yield")
    args = [_num(d, k) for k in ("price", "face", "coupon", "years")]
    result = None
    if all(a is not None for a in args):
        freq = _num(d, "freq")
        result = evaluate_bond(args[0], args[1], args[2] / 100, args[3], int(freq or 2))
    ytm = None if result is None else result.ytm * 100
    duration = None if result is None else result.modificada
    return [
        _row("calidad", None, rating in INVESTMENT_GRADE if rating in RATINGS else None),
        _info("rendimiento", ytm),
        _info("diferencial_referencia", None if ytm is None or reference is None else ytm - reference),
        _at_most("riesgo_tasa", duration, horizon if horizon is not None and horizon > 0 else None),
    ]


def _series(d: dict) -> tuple[float | None, float | None]:
    """(volatilidad anual %, caída máxima %) de los precios pegados."""
    prices = d.get("prices") or []
    returns = simple_returns(prices)
    if returns is None:
        return None, None
    vol, drop = volatility(returns), max_drawdown(prices)
    return None if vol is None else vol * 100, None if drop is None else drop * 100


def crypto(d: dict) -> list[dict]:
    vol, drop = _series(d)
    position, volume = _num(d, "position"), _num(d, "daily_volume")
    share = None if position is None or position < 0 else _ratio(position, volume, 100)
    return [
        _at_most("volatilidad_cripto", vol, 80),
        _at_most("caida_cripto", drop, 50),
        _at_most("liquidez_cripto", share, 1),
    ]


def currency(d: dict) -> list[dict]:
    vol, drop = _series(d)
    a, b = _num(d, "rate_a"), _num(d, "rate_b")
    return [
        _info("diferencial_tasas", None if a is None or b is None else a - b),
        _at_most("volatilidad_divisa", vol, 15),
        _info("caida_divisa", drop),
    ]


def insurance(d: dict) -> list[dict]:
    premium, coverage = _num(d, "premium"), _num(d, "coverage")
    deductible, fund = _num(d, "deductible"), _num(d, "emergency_fund")
    read, mixed = d.get("exclusions_read"), d.get("has_investment")
    yes_no = ("si", "no")
    return [
        _info("costo_cobertura", None if premium is None or premium < 0 else _ratio(premium, coverage, 100)),
        _at_most("deducible", deductible if deductible is not None and deductible >= 0 else None, fund),
        _row("exclusiones", None, read == "si" if read in yes_no else None),
        _row("proteccion_separada", None, mixed == "no" if mixed in yes_no else None),
    ]


KINDS = {"accion": stock, "etf": etf, "bono": bond, "cripto": crypto, "divisa": currency, "seguro": insurance}


def evaluate(kind: str, data: dict) -> list[dict] | None:
    rules = KINDS.get(kind)
    return None if rules is None else rules(data)
