"""ΔWK derivado (SPEC.md 4.4, paso 2): extracción y completitud."""

import pytest

from tests.wc_sample import CHANGES, M, document, extract


def test_sums_every_line_of_the_block_with_hand_computed_total():
    facts = extract(document())
    total = facts["working_capital_change"]
    assert total.derivado
    assert total.value == 432 * M
    assert len(facts["working_capital_lines"]) == 7
    assert all(line.citation is not None for line in facts["working_capital_lines"])


@pytest.mark.parametrize("html", [
    document(changes=CHANGES[:-1]),  # falta una línea: no cuadra con el flujo operativo
    document(changes=CHANGES[:-1] + [("IncreaseDecreaseInSomethingElse", "155", None, True)]),  # tag desconocido
    document(cfo="5,652"),  # la suma no cuadra
    document(changes=CHANGES[1:] + [("IncreaseDecreaseInAccountsReceivable", "600", "-", True)]),  # signos opuestos
])
def test_incomplete_or_inconsistent_block_is_not_verified(html):
    total = extract(html)["working_capital_change"]
    assert total.value is None
    assert "no verificado" in total.nota.lower()
