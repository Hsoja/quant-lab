"""Documento sintético con la forma del estado de flujo de efectivo de un 10-K.

Cifras de SPGI, ejercicio 2025, en millones de USD. Cuentas a mano:
    activos  = 600 + (-32) + 155            =  723
    pasivos  = -55 + 327 + (-81) + 100      =  291
    ΔWK      = 723 - 291                    =  432
    CFO      = 4820 + 1263 - 432            = 5651
    EBITDA   = 6478 + 1179                  = 7657
    FCF      = 7657 - 1407 - 195 - 432      = 5623
"""

from calc.fcf import compute_fcf, compute_revenue_cagr
from extract.facts import extract_core_facts
from ingest.edgar import FilingRef, sha256_hex
from verify.verifier import verify_all

M = 1_000_000
REPORT_DATE = "2025-12-31"
FILING = FilingRef(cik="0000000001", accession_number="0000000001-26-000001",
                   filing_date="2026-02-11", report_date=REPORT_DATE, primary_document="x.htm")

# (tag, texto del hecho, sign XBRL, ¿se imprime entre paréntesis?)
ADJUSTMENTS = [
    ("Depreciation", "110", None, False),
    ("AmortizationOfIntangibleAssets", "1,069", None, False),
    ("ProvisionForDoubtfulAccounts", "39", None, False),
    ("DeferredIncomeTaxExpenseBenefit", "242", "-", True),
    ("ShareBasedCompensation", "236", None, False),
    ("GainLossOnSaleOfBusiness", "273", None, True),
    ("OtherNoncashIncomeExpense", "324", None, False),
]
CHANGES = [
    ("IncreaseDecreaseInAccountsReceivable", "600", None, True),
    ("IncreaseDecreaseInOtherCurrentAssets", "32", "-", False),
    ("IncreaseDecreaseInAccountsPayableAndAccruedLiabilities", "55", "-", True),
    ("IncreaseDecreaseInContractWithCustomerLiability", "327", None, False),
    ("IncreaseDecreaseInOtherCurrentLiabilities", "81", "-", True),
    ("IncreaseDecreaseInAccruedIncomeTaxesPayable", "100", None, False),
    ("IncreaseDecreaseInOtherNoncurrentAssetsAndLiabilitiesNet", "155", None, True),
]

VALUES = {
    "OperatingIncomeLoss": 6478 * M,
    "DepreciationDepletionAndAmortization": 1179 * M,
    "IncomeTaxExpenseBenefit": 1407 * M,
    "PaymentsToAcquirePropertyPlantAndEquipment": 195 * M,
}


def _fact(tag, text, sign=None, context="FY"):
    extra = f' sign="{sign}"' if sign else ""
    return (f'<ix:nonFraction name="us-gaap:{tag}" contextRef="{context}" unitRef="USD" '
            f'scale="6"{extra}>{text}</ix:nonFraction>')


def _row(label, tag, text, sign=None, paren=False):
    cell = _fact(tag, text, sign)
    return f"<tr><td>{label}</td><td>{'(' + cell + ')' if paren else cell}</td></tr>"


def document(changes=CHANGES, cfo="5,651"):
    rows = [_row("Operating income", "OperatingIncomeLoss", "6,478"),
            _row("Depreciation and amortization", "DepreciationDepletionAndAmortization", "1,179"),
            _row("Income tax expense", "IncomeTaxExpenseBenefit", "1,407"),
            _row("Capital expenditures", "PaymentsToAcquirePropertyPlantAndEquipment", "195")]
    cash = ([_row("Net income", "ProfitLoss", "4,820")]
            + [_row(tag, tag, text, sign, paren) for tag, text, sign, paren in ADJUSTMENTS]
            + ["<tr><td>Changes in operating assets and liabilities:</td></tr>"]
            + [_row(tag, tag, text, sign, paren) for tag, text, sign, paren in changes]
            + [_row("Cash provided by operating activities",
                    "NetCashProvidedByUsedInOperatingActivities", cfo)])
    return (
        '<html><body><xbrli:context id="FY"><xbrli:period><xbrli:startDate>2025-01-01</xbrli:startDate>'
        f"<xbrli:endDate>{REPORT_DATE}</xbrli:endDate></xbrli:period></xbrli:context>"
        "<p>Consolidated Statements of Income (in millions)</p>"
        f"<table>{''.join(rows)}</table>"
        "<p>Consolidated Statements of Cash Flows (in millions)</p>"
        f"<table>{''.join(cash)}</table></body></html>"
    )


def extract(html):
    return extract_core_facts(
        cik=FILING.cik, filing=FILING, html_text=html, doc_hash=sha256_hex(html.encode("utf-8")),
        fy_value=lambda _cik, concept, _filing: VALUES.get(concept),
        periods_for_filing=lambda *_args: [],
    )


def run(html):
    verified = verify_all(extract(html), html.encode("utf-8"))
    return verified, compute_fcf(verified), compute_revenue_cagr(verified["revenue_series"])
