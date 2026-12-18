import email.message
import io
import urllib.request
from urllib.response import addinfourl

import pytest

from ingest import edgar, price
from ingest.safe_url import UrlNotAllowed, build_opener, check_url

HOSTS = frozenset({"www.sec.gov"})


@pytest.mark.parametrize(
    "url",
    [
        "http://www.sec.gov/x",
        "file:///etc/passwd",
        "https://example.com/x",
        "https://www.sec.gov.example.com/x",
        "https://user:pass@www.sec.gov/x",
        "https://www.sec.gov@example.com/x",
        "https://www.sec.gov:8443/x",
        "https://www.sec.gov:abc/x",
    ],
)
def test_check_url_rejects(url):
    with pytest.raises(UrlNotAllowed):
        check_url(url, HOSTS)


def test_check_url_accepts_allowed_https():
    check_url("https://www.sec.gov/Archives/x", HOSTS)


class _FakeHTTPS(urllib.request.HTTPSHandler):
    """Responde 302 una vez y luego 200, sin tocar la red."""

    def __init__(self, location: str) -> None:
        super().__init__()
        self.location = location
        self.requested: list[str] = []

    def https_open(self, req):
        self.requested.append(req.full_url)
        headers = email.message.Message()
        code = 200
        if len(self.requested) == 1:
            headers["Location"] = self.location
            code = 302
        response = addinfourl(io.BytesIO(b"ok"), headers, req.full_url, code)
        response.msg = "x"
        return response


@pytest.mark.parametrize("location", ["https://example.com/robo", "http://www.sec.gov/x"])
def test_redirect_outside_allowlist_is_never_requested(location):
    fake = _FakeHTTPS(location)
    with pytest.raises(UrlNotAllowed):
        build_opener(HOSTS, fake).open("https://www.sec.gov/a", timeout=1)
    assert fake.requested == ["https://www.sec.gov/a"]


def test_redirect_inside_allowlist_is_followed():
    fake = _FakeHTTPS("/b")
    with build_opener(HOSTS, fake).open("https://www.sec.gov/a", timeout=1) as response:
        assert response.read() == b"ok"
    assert fake.requested == ["https://www.sec.gov/a", "https://www.sec.gov/b"]


def test_price_and_edgar_report_blocked_redirect_as_their_own_error(monkeypatch):
    def blocked(request, timeout):
        raise UrlNotAllowed("Dominio no permitido")

    for module in (price, edgar):
        monkeypatch.setattr(module._opener, "open", blocked)
        monkeypatch.setattr(module._rate_limiter, "wait", lambda: None)
    monkeypatch.setenv("EDGAR_CONTACT", "test@example.org")
    with pytest.raises(price.PriceAccessError):
        price.fetch_price_chart("SPGI")
    with pytest.raises(edgar.EdgarAccessError):
        edgar._get("https://www.sec.gov/x")
