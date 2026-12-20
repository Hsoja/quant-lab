"""Convierte el HTML con iXBRL en línea de un 10-K en texto plano, registrando
en el mismo paso en qué posición de ese texto plano cae cada hecho
(`ix:nonFraction` / `ix:nonNumeric`) con sus atributos XBRL.

Por qué así: la "frase_exacta" de cada cita (ver SPEC.md sección 5) tiene que
ser una porción CONTIGUA y LITERAL de un texto reproducible a partir del
documento guardado. Si tomáramos el HTML crudo, la etiqueta de una cifra
("Utilidad operativa") y su valor casi siempre están en celdas de tabla
distintas, separadas por markup — no forman una frase contigua en el HTML
crudo. Por eso definimos "el documento" para efectos de cita como el texto
plano que resulta de este parser, aplicado siempre de la misma forma
(determinista) tanto al extraer como al verificar. verify/ vuelve a correr
este mismo parser sobre el HTML guardado y confirma que la frase exista ahí.

Limitación conocida (documentada, no oculta): no se interpreta CSS
(`display:none`), así que texto oculto del documento (p. ej. bloques de
metadatos de Document and Entity Information) puede colarse en el texto
plano. Tampoco se resuelven hechos anidados (un ix:nonFraction dentro de
otro). Para los estados financieros estándar de un 10-K esto no es un
problema; queda anotado para una fase futura.
"""

from __future__ import annotations

import math
import re
from bisect import bisect_left
from dataclasses import dataclass
from functools import lru_cache
from html.parser import HTMLParser

_SKIP_TAGS = {"script", "style"}
_FACT_TAGS = {"ix:nonfraction", "ix:nonnumeric"}
_BOUNDARY_TAGS = {
    "td", "tr", "th", "p", "div", "br", "li", "table",
    "h1", "h2", "h3", "h4", "h5", "h6",
}
_WS_RE = re.compile(r"\s+")
_SCALE_RE = re.compile(r"\s*[+-]?[0-9]{1,3}\s*")
MAX_SCALE = 12  # billones: ningún estado financiero usa más
# Dígitos (con o sin comas de miles) y decimal opcional; paréntesis = negativo.
_NUM = r"(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?"
_NUMBER_RE = re.compile(rf"(?P<plain>{_NUM})|\(\s*(?P<negative>{_NUM})\s*\)")


def _parse_scale(raw: str | None) -> int | None:
    """El atributo `scale`: 0 si falta, None si no es un entero razonable."""
    if not raw:
        return 0
    if _SCALE_RE.fullmatch(raw) is None or abs(int(raw)) > MAX_SCALE:
        return None
    return int(raw)


@dataclass(frozen=True)
class IxFact:
    tag: str  # "ix:nonfraction" | "ix:nonnumeric"
    name: str  # ej. "us-gaap:OperatingIncomeLoss" (prefijo tal cual lo declaró el documento)
    context_ref: str
    sign: str | None
    scale: int | None  # None: atributo inválido, el hecho es ilegible
    decimals: str | None
    text_start: int  # offset en el texto plano devuelto por parse_ixbrl
    text_end: int
    raw_text: str  # texto literal entre esos offsets (número tal como se imprime)
    period_start: str | None = None  # del <xbrli:context> al que apunta
    period_end: str | None = None
    dimensional: bool = False  # True: es de un segmento, no el total consolidado

    @property
    def local_name(self) -> str:
        return self.name.split(":")[-1]


class _IxbrlToText(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._parts: list[str] = []
        self._length = 0
        self._skip_depth = 0
        self._open_facts: list[dict] = []
        self._raw_facts: list[dict] = []
        self._contexts: dict[str, dict] = {}
        self._context: dict | None = None
        self._date_field: str | None = None

    def _append(self, text: str) -> None:
        if not text:
            return
        collapsed = _WS_RE.sub(" ", text)
        if not collapsed:
            return
        if self._parts and self._parts[-1][-1:] not in (" ", "") and collapsed[0] != " ":
            collapsed = " " + collapsed
        self._parts.append(collapsed)
        self._length += len(collapsed)

    def handle_starttag(self, tag: str, attrs) -> None:
        if tag in _SKIP_TAGS:
            self._skip_depth += 1
            return
        local = tag.split(":")[-1]
        if local == "context":
            self._context = self._contexts.setdefault(dict(attrs).get("id", ""), {})
        elif self._context is not None and local in ("startdate", "enddate", "instant"):
            self._date_field = local
        elif self._context is not None and local in ("segment", "scenario"):
            self._context["dimensional"] = True
        if tag in _BOUNDARY_TAGS:
            self._append(" ")
        if tag in _FACT_TAGS and self._skip_depth == 0:
            attrs_d = dict(attrs)
            self._open_facts.append(
                {
                    "tag": tag,
                    "name": attrs_d.get("name", ""),
                    "context_ref": attrs_d.get("contextref", ""),
                    "sign": attrs_d.get("sign"),
                    "scale": _parse_scale(attrs_d.get("scale")),
                    "decimals": attrs_d.get("decimals"),
                    "start": self._length,
                }
            )

    def handle_startendtag(self, tag: str, attrs) -> None:
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_endtag(self, tag: str) -> None:
        if tag in _SKIP_TAGS:
            self._skip_depth = max(0, self._skip_depth - 1)
            return
        local = tag.split(":")[-1]
        if local == "context":
            self._context = None
        if local in ("startdate", "enddate", "instant"):
            self._date_field = None
        if tag in _FACT_TAGS and self._open_facts and self._open_facts[-1]["tag"] == tag:
            opened = self._open_facts.pop()
            opened["end"] = self._length
            self._raw_facts.append(opened)
        if tag in _BOUNDARY_TAGS:
            self._append(" ")

    def handle_data(self, data: str) -> None:
        if self._context is not None and self._date_field:
            self._context[self._date_field] = data.strip()
        if self._skip_depth == 0:
            self._append(data)

    def finalize(self) -> tuple[str, list[IxFact]]:
        text = "".join(self._parts)
        facts = [
            IxFact(
                tag=f["tag"],
                name=f["name"],
                context_ref=f["context_ref"],
                sign=f["sign"],
                scale=f["scale"],
                decimals=f["decimals"],
                text_start=f["start"],
                text_end=f["end"],
                raw_text=text[f["start"] : f["end"]],
                period_start=context.get("startdate"),
                period_end=context.get("enddate") or context.get("instant"),
                dimensional=context.get("dimensional", False),
            )
            for f in self._raw_facts
            for context in [self._contexts.get(f["context_ref"], {})]
        ]
        return text, facts


# Títulos que delimitan una sección: un estado financiero (seguido de sus
# unidades o periodo, para no confundirlo con una mención en el texto) o el
# encabezado numerado de una nota.
_STATEMENT_RE = re.compile(
    r"(?:consolidated )?(?:statements? of (?:income|operations|earnings|cash flows)|balance sheets?)"
    r"(?=\s{0,40}\(?[^.]{0,120}?(?:in (?:millions|thousands|billions)|years? ended))",
    re.IGNORECASE,
)
_NOTE_RE = re.compile(r"(?<!\S)\d{1,2}\. [A-Z][A-Za-z,'&\- ]{2,80}?(?=\s{2,}|$)")


# Un título muy lejano ya no se da por la sección de la cifra.
MAX_SECTION_DISTANCE = 8000
# Una nota puede ser larga; se acepta más lejos solo si la nota siguiente
# aparece después de la cifra (prueba de que la cifra está dentro de esta).
MAX_NOTE_DISTANCE = 40000


@lru_cache(maxsize=2)  # un 10-K pesa varios MB: los títulos se buscan una vez
def _headings(text: str) -> tuple[tuple[int, str], ...]:
    return tuple(sorted(
        (match.start(), match.group(0).strip())
        for pattern in (_STATEMENT_RE, _NOTE_RE)
        for match in pattern.finditer(text)
    ))


def find_section(text: str, end: int) -> str:
    """Título literal más cercano antes de `end`, o "" si no hay ninguno."""
    headings = _headings(text)
    index = bisect_left(headings, (end, "")) - 1
    if index < 0:
        return ""
    start, title = headings[index]
    if end - start <= MAX_SECTION_DISTANCE:
        return title
    number = title.split(".")[0]
    if number.isdigit() and end - start <= MAX_NOTE_DISTANCE:
        following = f"{int(number) + 1}. "
        if any(t.startswith(following) for _start, t in headings[index + 1 :]):
            return title
    return ""


def parse_ixbrl(html_text: str) -> tuple[str, list[IxFact]]:
    """Devuelve (texto_plano, hechos) a partir del HTML con iXBRL en línea."""
    parser = _IxbrlToText()
    parser.feed(html_text)
    parser.close()
    return parser.finalize()


def to_number(raw_text: str, sign: str | None, scale: int | None) -> float | None:
    """Convierte el texto literal de un hecho iXBRL a número.

    Devuelve None si el texto o la escala no se pueden interpretar (no se
    inventa un valor; quien llama debe tratarlo como "no verificado").
    """
    if scale is None:
        return None
    cleaned = raw_text.strip()
    if cleaned in ("-", "—", "–"):
        return 0.0
    match = _NUMBER_RE.fullmatch(cleaned)
    if match is None:
        return None
    value = float((match["plain"] or match["negative"]).replace(",", ""))
    if match["negative"]:
        value = -value
    if scale:
        value *= 10**scale
    if sign == "-":
        value = -value
    return value if math.isfinite(value) else None
