"""Variación de capital de trabajo sumando líneas (SPEC.md 4.4, paso 2).

Solo aritmética y posiciones sobre el documento ya leído. El total se da por
bueno únicamente si se cumplen las dos comprobaciones de completitud:

1. Bloque entero: cada hecho entre el encabezado de "changes in operating assets
   and liabilities" y el flujo de efectivo operativo tiene un tag conocido.
2. Conciliación: utilidad neta + ajustes + bloque = flujo operativo, con el signo
   IMPRESO (paréntesis = salida de efectivo), que además debe coincidir con el
   signo que implica el tag (activo o pasivo).

Si algo falla no hay total: nunca se aproxima ni se rellena.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass

from . import ixbrl

ASSET, LIABILITY = "activo", "pasivo"

# tag us-gaap -> (lado, etiqueta humana). Un valor XBRL positivo de un activo
# consume efectivo; el de un pasivo lo genera.
LINES = {
    "IncreaseDecreaseInAccountsReceivable": (ASSET, "Cuentas por cobrar"),
    "IncreaseDecreaseInInventories": (ASSET, "Inventarios"),
    "IncreaseDecreaseInOtherCurrentAssets": (ASSET, "Gastos anticipados y otros activos corrientes"),
    "IncreaseDecreaseInOtherNoncurrentAssetsAndLiabilitiesNet": (ASSET, "Otros activos y pasivos (neto)"),
    "IncreaseDecreaseInAccountsPayable": (LIABILITY, "Cuentas por pagar"),
    "IncreaseDecreaseInAccruedLiabilities": (LIABILITY, "Gastos acumulados por pagar"),
    "IncreaseDecreaseInAccountsPayableAndAccruedLiabilities": (LIABILITY, "Cuentas por pagar y gastos acumulados"),
    "IncreaseDecreaseInContractWithCustomerLiability": (LIABILITY, "Ingresos diferidos"),
    "IncreaseDecreaseInOtherCurrentLiabilities": (LIABILITY, "Otros pasivos corrientes"),
    "IncreaseDecreaseInAccruedIncomeTaxesPayable": (LIABILITY, "Impuestos sobre la renta por pagar o anticipados"),
}

_CFO = "us-gaap:NetCashProvidedByUsedInOperatingActivities"
_NET_INCOME = ("us-gaap:ProfitLoss", "us-gaap:NetIncomeLoss")
_HEADING_RE = re.compile(r"changes in (?:operating )?(?:assets and liabilities|working capital)", re.IGNORECASE)
_TOLERANCE = 1.0  # dólares


@dataclass(frozen=True)
class Block:
    lines: tuple[tuple[str, ixbrl.IxFact, float], ...]  # (tag, hecho, valor XBRL)
    total: float | None
    motivo: str  # por qué no hay total


def contribution(tag: str, value: float) -> float:
    """Aporte de una línea a ΔWK (positivo = consume efectivo)."""
    return value if LINES[tag][0] == ASSET else -value


def analyze(full_text: str, facts: list[ixbrl.IxFact], report_date: str) -> Block:
    def fail(motivo: str) -> Block:
        return Block(lines=(), total=None, motivo=motivo)

    def in_cash_flow(fact: ixbrl.IxFact) -> bool:
        return "cash flows" in ixbrl.find_section(full_text, fact.text_end).lower()

    current = [
        f for f in facts
        if f.tag == "ix:nonfraction" and not f.dimensional and f.period_end == report_date
    ]
    cfo = next((f for f in current if f.name == _CFO and in_cash_flow(f)), None)
    if cfo is None:
        return fail("no se encontró el flujo de efectivo operativo en su estado")
    starts = [f for f in current if f.name in _NET_INCOME and f.text_end <= cfo.text_start and in_cash_flow(f)]
    if not starts:
        return fail("no se encontró la utilidad neta que abre el estado de flujo de efectivo")
    start = starts[-1]
    headings = list(_HEADING_RE.finditer(full_text, start.text_end, cfo.text_start))
    if len(headings) != 1:
        return fail("no hay un único encabezado de cambios en activos y pasivos operativos")
    heading = headings[0].start()

    reconciled = ixbrl.to_number(start.raw_text, start.sign, start.scale)
    target = ixbrl.to_number(cfo.raw_text, cfo.sign, cfo.scale)
    if reconciled is None or target is None:
        return fail("la utilidad neta o el flujo operativo no se pueden leer")
    lines = []
    for fact in current:
        if not start.text_end <= fact.text_start < cfo.text_start:
            continue
        value = ixbrl.to_number(fact.raw_text, fact.sign, fact.scale)
        if value is None:
            return fail(f"{fact.name} no se puede leer")
        printed = -abs(value) if full_text[: fact.text_start].rstrip().endswith("(") else abs(value)
        reconciled += printed
        if fact.text_start < heading:
            continue
        prefix, _, tag = fact.name.partition(":")
        if prefix != "us-gaap" or tag not in LINES:
            return fail(f"hay una línea con un tag no reconocido ({fact.name})")
        if not math.isclose(printed, -contribution(tag, value), abs_tol=_TOLERANCE):
            return fail(f"el signo impreso de {tag} no coincide con el de su tag")
        lines.append((tag, fact, value))
    if not lines:
        return fail("el bloque no tiene líneas")
    if not math.isclose(reconciled, target, abs_tol=_TOLERANCE):
        return fail("las líneas no cuadran con el flujo de efectivo operativo")
    return Block(lines=tuple(lines), total=sum(contribution(t, v) for t, _f, v in lines), motivo="")
