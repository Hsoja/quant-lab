"""ΔWK derivado: el verificador exige todas las líneas."""

import dataclasses

from tests.wc_sample import M, document, extract, run
from verify.verifier import CALCULADO, NO_VERIFICADO, check_stored, seal, verify_all


def test_verified_total_gives_the_hand_computed_fcf():
    verified, fcf, _cagr = run(document())
    state, parts = seal("working_capital_change", verified)
    assert state == CALCULADO
    assert len(parts) == 7
    assert fcf.value == 5623 * M


def test_one_altered_line_drops_the_total_and_the_fcf():
    html = document()
    facts = extract(html)
    lines = list(facts["working_capital_lines"])
    lines[0] = dataclasses.replace(lines[0], value=lines[0].value + M)
    verified = verify_all({**facts, "working_capital_lines": lines}, html.encode("utf-8"))
    assert verified["working_capital_change"].value is None
    assert seal("working_capital_change", verified)[0] == NO_VERIFICADO


def test_removed_line_is_detected_against_the_document():
    html = document()
    facts = extract(html)
    lines = facts["working_capital_lines"][:-1]
    total = dataclasses.replace(facts["working_capital_change"], value=277 * M)  # 432 - 155
    verified = verify_all({**facts, "working_capital_lines": lines, "working_capital_change": total},
                          html.encode("utf-8"))
    assert verified["working_capital_change"].value is None


def test_stored_total_without_completeness_mark_is_rejected():
    verified, _fcf, _cagr = run(document())
    total = dataclasses.replace(verified["working_capital_change"], completo=False)
    assert check_stored({**verified, "working_capital_change": total})["working_capital_change"].value is None
