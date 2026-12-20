"""F4-1: un tag parcial no puede pasar por el total de capital de trabajo."""

import pytest

from tests.wc_sample import M, VALUES, extract


@pytest.mark.parametrize("tag", [
    "IncreaseDecreaseInOperatingAssets",
    "IncreaseDecreaseInOperatingLiabilities",
    "IncreaseDecreaseInOtherOperatingCapitalNet",
])
def test_f4_1_partial_tag_is_not_used_as_total(tag, monkeypatch):
    monkeypatch.setitem(VALUES, tag, 50 * M)
    html = ('<html><body><p>Changes <ix:nonFraction name="us-gaap:' + tag
            + '" contextRef="FY" scale="6">50</ix:nonFraction></p></body></html>')
    assert extract(html)["working_capital_change"].value is None
