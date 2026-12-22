"""Bonos: rendimiento al vencimiento y duración (manual, módulo 1).

CALCULADO a partir de datos que escribe el usuario; no están verificados.
Cupón fijo, sin opciones (call/put), precio limpio en fecha de cupón.
"""

from __future__ import annotations

import math
from dataclasses import dataclass


@dataclass(frozen=True)
class BondResult:
    ytm: float  # anual, con la frecuencia del cupón
    macaulay: float  # años
    modificada: float  # años
    cambio_si_tasa_sube_1: float  # aproximación lineal (-modificada * 1 %)


def _flows(face: float, coupon_rate: float, years: float, freq: int) -> list[float] | None:
    periods = years * freq
    if abs(periods - round(periods)) > 1e-9 or round(periods) < 1:
        return None
    coupon = face * coupon_rate / freq
    flows = [coupon] * int(round(periods))
    flows[-1] += face
    return flows


def _price(flows: list[float], rate: float) -> float:
    return sum(f / (1 + rate) ** t for t, f in enumerate(flows, start=1))


def evaluate_bond(price: float, face: float, coupon_rate: float, years: float,
                  freq: int = 2) -> BondResult | None:
    """None si falta un dato o está fuera de rango; nunca se supone un valor."""
    values = (price, face, coupon_rate, years)
    if any(not isinstance(v, (int, float)) or not math.isfinite(v) for v in values):
        return None
    if not (0 < price <= 1e9 and 0 < face <= 1e9 and 0 <= coupon_rate <= 1
            and 0 < years <= 100 and freq in (1, 2, 4, 12)):
        return None
    flows = _flows(face, coupon_rate, years, freq)
    if flows is None:
        return None
    # Tasa por periodo entre -50 % y 100 %: el precio baja al subir la tasa.
    low, high = -0.5, 1.0
    if not _price(flows, high) <= price <= _price(flows, low):
        return None
    for _ in range(100):
        mid = (low + high) / 2
        low, high = (mid, high) if _price(flows, mid) > price else (low, mid)
    rate = (low + high) / 2
    macaulay = sum(t * f / (1 + rate) ** t for t, f in enumerate(flows, start=1)) / _price(flows, rate) / freq
    modified = macaulay / (1 + rate)
    return BondResult(rate * freq, macaulay, modified, -modified * 0.01)
