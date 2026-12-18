"""Descargas externas solo a destinos en lista blanca.

Se valida también cada redirección: `urlopen` las sigue por sí solo y repite
las cabeceras, así que validar únicamente la primera URL dejaría que el
servidor elija a dónde va la solicitud (y a quién le llega el User-Agent).
"""

from __future__ import annotations

import urllib.request
from urllib.parse import urlsplit


class UrlNotAllowed(Exception):
    """La URL (inicial o de una redirección) no está permitida."""


def check_url(url: str, allowed_hosts: frozenset[str]) -> None:
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError as exc:
        raise UrlNotAllowed("URL mal formada") from exc
    # Los mensajes no repiten la URL completa: podría traer credenciales.
    if parts.scheme != "https":
        raise UrlNotAllowed(f"Esquema de URL no permitido (solo https): {parts.scheme!r}")
    if "@" in parts.netloc:
        raise UrlNotAllowed("URL con credenciales no permitida")
    if parts.hostname not in allowed_hosts or port not in (None, 443):
        raise UrlNotAllowed(f"Dominio no permitido: {parts.hostname!r}")


class _CheckedRedirects(urllib.request.HTTPRedirectHandler):
    def __init__(self, allowed_hosts: frozenset[str]) -> None:
        self._allowed_hosts = allowed_hosts

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_url(newurl, self._allowed_hosts)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def build_opener(
    allowed_hosts: frozenset[str], *extra: urllib.request.BaseHandler
) -> urllib.request.OpenerDirector:
    return urllib.request.build_opener(_CheckedRedirects(allowed_hosts), *extra)
