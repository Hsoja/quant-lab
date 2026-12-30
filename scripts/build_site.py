"""Parte la página de una sola hoja en páginas independientes (solo diseño).

Toda la lógica sale del mismo `build()` de build_page.py: mismo HTML, mismos id y
mismo script. Cada página enseña sus secciones y oculta las demás, de modo que el
script compartido sigue encontrando todos sus elementos. Uso: python scripts/build_site.py
"""

from __future__ import annotations

import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))

from build_page import build  # noqa: E402

SRC = ROOT / "report" / "redesign"
OUT = ROOT / "site"
REPO = "https://github.com/Hsoja/quant-lab"
PAGES = [  # archivo, nombre, secciones propias, línea del cuadro de Inicio
    ("index", "Inicio", ["buscar"], ""),
    ("evaluar", "Evaluar", ["prueba"], "Revisa si una empresa pasa las reglas y está bien fundamentada."),
    ("tipos", "Tipos", ["tipos"], "Conoce los diferentes tipos de activos y su uso."),
    ("monitor", "Monitor", ["reporte"], "Sigue indicadores y evolución en el tiempo."),
    ("monte-carlo", "Monte Carlo", ["simulacion"], "Simula escenarios y estima probabilidades."),
    ("cartera", "Cartera", ["cartera", "modulos"], "Visualiza la composición y el peso de tus activos."),
    ("riesgo", "Riesgo", ["riesgo"], "Mide la incertidumbre y el impacto de escenarios."),
    ("bonos", "Bonos", ["bonos"], "Entiende el funcionamiento y valoración de bonos."),
    ("diario", "Diario", ["diario"], "Registra tus análisis y sigue tu aprendizaje."),
    ("aprender", "Aprender", ["aprender", "como-funciona"], "Recursos y conceptos para mejorar cada día."),
]
CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self' data:; "
       "frame-src https://www.tradingview-widget.com; base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'")
# Único backend del sitio (SPEC.md 14.3/14.6/14.8): Monte Carlo lo llama en
# /price, Evaluar en /fundamentals (mismo origen, rutas distintas) — esas dos
# páginas son las únicas con connect-src, el resto sigue en default-src 'none'.
MC_WORKER_URL = "https://quant-lab-price-worker.katherinemauricio7.workers.dev"
CSP_WORKER = CSP.replace("font-src 'self' data:;", f"font-src 'self' data:; connect-src {MC_WORKER_URL};")
CSP_MONTE_CARLO = CSP_WORKER
CSP_EVALUAR = CSP_WORKER
PAGES_WITH_WORKER = ("monte-carlo", "evaluar")


ICONS = {
    "Análisis informativo": '<path d="M12 3l8 3v6c0 5-3.4 8-8 9-4.600-1-8-4-8-9V6z"/><path d="M8.500 12l2.500 2.500 4.500-5"/>',
    "Datos y escenarios": '<path d="M5 20v-6M12 20V9M19 20V4" stroke-width="3.500"/>',
    "Aprendizaje continuo": '<path d="M12 3c1 5.500 3.500 8 9 9-5.500 1-8 3.500-9 9-1-5.500-3.500-8-9-9 5.500-1 8-3.500 9-9z"/>',
    "Monte Carlo": '<path d="M3 19c4 0 5-14 9-14s5 14 9 14"/>',
    "Herramientas Financieras": '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 12.500l9 5 9-5M3 17l9 5 9-5"/>',
}


def cut(html: str, start: int, tag: str) -> tuple[int, int]:
    """Límites del elemento `tag` que empieza en `start`."""
    depth = 0
    for m in re.compile(rf"<(/?){tag}\b[^>]*>").finditer(html, start):
        depth += -1 if m.group(1) else 1
        if depth == 0:
            return start, m.end()
    raise ValueError(tag)


def take(html: str, pattern: str, tag: str) -> str:
    m = re.search(pattern, html)
    if not m:
        raise ValueError(f"no encontrado: {pattern}")
    a, b = cut(html, m.start(), tag)
    return html[a:b]


def brand() -> str:
    return '<a class="q-brand" href="index.html" aria-label="Quant Lab, ir a Inicio"><img src="logo.png" alt="" width="42" height="41"><span>Quant <b>Lab</b></span></a>'


def header(current: str) -> str:
    links = "".join(f'<a href="{f}.html"{" aria-current=\"page\"" if f == current else ""}>{n}</a>' for f, n, *_ in PAGES)
    return (f'<header class="q-top"><div class="q-bar">{brand()}<button type="button" class="q-burger" id="q-burger" '
            f'aria-expanded="false" aria-label="Abrir menú">☰</button><nav class="q-nav" aria-label="Apartados">{links}</nav>'
            '<a class="q-start" href="evaluar.html">Comenzar →</a></div></header>')


def footer() -> str:
    links = "".join(f'<a href="{f}.html">{n}</a>' for f, n, *_ in PAGES)
    return (f'<footer class="q-foot"><div>{brand()}<span>Análisis informativo, no asesoría financiera</span>'
            '<a href="privacidad.html">Privacidad</a><a href="terminos.html">Términos</a>'
            f'<a href="{REPO}" target="_blank" rel="noopener noreferrer">Código fuente ↗</a>'
            f'<nav aria-label="Todos los apartados">{links}</nav></div></footer>')


def head_of(title: str, csp: str = CSP) -> str:
    return ('<!DOCTYPE html>\n<html lang="es">\n<head>\n<meta charset="utf-8">\n'
            '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
            f'<meta http-equiv="Content-Security-Policy" content="{csp}">\n<meta name="referrer" content="no-referrer">\n'
            f'<title>{title} · Quant Lab</title>\n<link rel="icon" href="logo.png" type="image/png">\n'
            '<link rel="stylesheet" href="quant.css">\n</head>\n')


LEGAL = {
    "privacidad": ("Privacidad", """
<p><strong>Borrador, sin revisión legal.</strong></p>
<p>Quant Lab no tiene cuentas ni formularios de registro y no pide nombre, correo ni otros datos personales. No usa analítica ni cookies propias.</p>
<h2>Qué se guarda en tu navegador</h2>
<p>La cartera de ejemplo y tu nota del diario se guardan solo cuando tú lo pides, y se borran con los botones «Borrar». La empresa elegida y los controles de Monte Carlo se recuerdan solo mientras la pestaña está abierta, para que no se pierdan al cambiar de página.</p>
<h2>Terceros</h2>
<p>El alojamiento (Cloudflare o GitHub) registra datos técnicos de las visitas, como la dirección IP. La cinta de precios de TradingView se carga solo si la pides; desde ese momento TradingView recibe tu visita.</p>
<p>No escribas datos personales en el asistente, el diario ni los campos de texto.</p>"""),
    "terminos": ("Términos", """
<p><strong>Borrador, sin revisión legal.</strong></p>
<p>Quant Lab es una herramienta educativa de análisis informativo. No es asesoría financiera y no sugiere comprar ni vender.</p>
<h2>Datos verificados y simulados</h2>
<p><strong>VERIFICADO</strong>: la cifra lleva fuente, sección y frase exacta. <strong>NO VERIFICADO</strong>: no la tomes como dato real. <strong>SIMULADO</strong> y <strong>ESTIMACIÓN</strong>: salen de un modelo con supuestos; no son datos reales ni una predicción.</p>
<p>Los ejemplos son datos de ejemplo, sin garantías. Las decisiones son tuyas.</p>"""),
}


def main() -> None:
    original = build()
    tail = original.rindex("\n  <script>")  # no confundir con "<script>" dentro de un comentario
    script = original[tail + len("\n  <script>"):original.rindex("</script>")]
    style = "\n".join(re.findall(r"<style[^>]*>(.*?)</style>", original[:original.index("<body")], re.S))
    body = original[original.index("<body"):tail]
    body = body[body.index(">") + 1:]

    body = re.sub(r"<script>.*?</script\s*>", "", body, flags=re.S | re.I)  # ya va dentro de quant.js
    hero = take(body, r'<section class="hero"', "section")
    chart = take(hero, r'<figure class="hero-card"', "figure")
    agent = take(hero, r'<aside class="wrap agent-card', "aside")
    ticker = take(body, r'<div[^>]*class="ticker', "div")
    strip = take(body, r'<div class="strip"', "div")
    search = take(body, r'<section[^>]*id="buscar"', "section")
    old_footer = take(body, r"<footer>", "footer")
    body = body.replace(old_footer, "<!--FOOT-->").replace(hero, "<!--HERO-->").replace(search, "")
    body = body.replace(ticker, "").replace(strip, "")

    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()
    for f in SRC.iterdir():
        if f.name not in ("shell.js", "theme.css"):
            shutil.copy(f, OUT / f.name)
    (OUT / "quant.css").write_text(style + "\n" + (SRC / "theme.css").read_text(encoding="utf-8"), encoding="utf-8")
    (OUT / "lab-app.js").write_text(script + "\n" + (SRC / "shell.js").read_text(encoding="utf-8"), encoding="utf-8")
    def _headers_block(path: str, csp: str, override_csp: bool = False) -> str:
        # override_csp: Cloudflare Pages no reemplaza el CSP de "/*" con el de una
        # ruta más específica, manda las dos cabeceras y el navegador exige cumplir
        # ambas — así que una ruta con un CSP distinto al de "/*" (como /monte-carlo,
        # con su connect-src propio) debe anular primero la de "/*" con "!", el mismo
        # patrón que ya usa Access-Control-Allow-Origin, o su connect-src queda
        # bloqueado por el "default-src 'none'" sin connect-src de la regla global.
        unset = "  ! Content-Security-Policy\n" if override_csp else ""
        return (
            f"{path}\n{unset}  Content-Security-Policy: {csp}; frame-ancestors 'none'\n  X-Frame-Options: DENY\n"
            "  X-Content-Type-Options: nosniff\n  ! Access-Control-Allow-Origin\n  Strict-Transport-Security: max-age=31536000\n  Referrer-Policy: no-referrer\n"
            "  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()\n"
        )
    _mc_comment = (
        "# Únicas páginas que llaman al Worker (SPEC.md 14.3 Monte Carlo /price,\n"
        "# 14.8 Evaluar /fundamentals): el resto del sitio sigue en default-src 'none'\n"
        "# sin connect-src, igual que siempre. Cloudflare Pages redirige\n"
        "# /monte-carlo.html -> /monte-carlo y /evaluar.html -> /evaluar (sin extensión,\n"
        "# comportamiento propio de Pages); la regla de _headers solo aplica a la ruta\n"
        "# final, así que se repite para las dos de cada página para no perder la cabecera.\n"
    )
    (OUT / "_headers").write_text(
        _headers_block("/*", CSP) + "\n"
        + _mc_comment + "\n"
        + _headers_block("/monte-carlo", CSP_MONTE_CARLO, override_csp=True) + "\n"
        + _headers_block("/monte-carlo.html", CSP_MONTE_CARLO, override_csp=True) + "\n"
        + _headers_block("/evaluar", CSP_EVALUAR, override_csp=True) + "\n"
        + _headers_block("/evaluar.html", CSP_EVALUAR, override_csp=True),
        encoding="utf-8")

    for name, title, own, _ in PAGES:
        page = body
        # secciones: visibles las propias, ocultas las demás (siguen ahí para el script)
        def mark(m: re.Match) -> str:
            tag = m.group(0)
            sid = re.search(r'\bid="([^"]+)"', tag)
            key = sid.group(1) if sid else ""
            if not key and 'class="layer"' in tag:
                key = "como-funciona"
            return tag if key in own else tag[:-1] + " data-off>"
        main_start = page.index("<main")
        a, b = cut(page, main_start, "main")
        inner = page[a:b]
        tops, pos = [], 0
        pattern = re.compile(r"<section\b[^>]*>")
        while (m := pattern.search(inner, pos)):
            _, end = cut(inner, m.start(), "section")
            tops.append((m.start(), m.end()))
            pos = end
        for s, e in reversed(tops):
            inner = inner[:s] + mark(pattern.match(inner, s)) + inner[e:]
        inner = inner.replace("<main", '<main data-main', 1).replace('class="wrap', 'class="q-wrapmain wrap', 1)

        if name == "index":
            tiles = "".join(
                f'<a class="q-tile" href="{f}.html"><img src="ico-{f}.webp" alt="" width="118" height="90"><span><strong>{n}</strong>'
                f'<small>{d}</small><i>Explorar →</i></span><b aria-hidden="true">→</b></a>' for f, n, _, d in PAGES[1:])
            tags = "".join(f'<li><svg viewBox="0 0 24 24" aria-hidden="true">{p}</svg>{t}</li>' for t, p in ICONS.items())
            top = ('<div class="q-hero"><div class="q-hero-copy"><p class="q-badge-top">Herramientas para analizar con datos</p>'
                   '<h1>Finanzas cuantitativas, <em>probabilidad y mercados</em></h1>'
                   '<p class="q-sub">Evalúa, monitorea y aprende con herramientas cuantitativas. Sin suposiciones, con análisis claro y transparente.</p>'
                   f'{search}</div><img class="q-hero-art" src="hero.webp" alt="" width="900" height="492"></div>'
                   f'<ul class="q-tags">{tags}</ul><div class="q-intro"><span>Explora las herramientas</span>'
                   '<h2>Todo lo que necesitas para tomar mejores decisiones</h2>'
                   '<p>Accede a cada módulo y entiende los números detrás de tus decisiones.</p></div>'
                   f'<nav class="q-grid" aria-label="Herramientas">{tiles}</nav>')
            top += f"<div hidden>{chart}{agent}{ticker}{strip}</div>"
        else:
            top = f'<div class="q-pagehead"><span>Quant Lab</span><h1>{title}</h1></div>'
            visible = ticker + strip + f'<div class="wrap">{agent}</div>' if name == "monitor" else ""
            extra = f'<div class="wrap">{chart}</div>' if name == "monte-carlo" else ""
            hidden = search + ("" if name == "monitor" else ticker + strip + agent) + ("" if name == "monte-carlo" else chart)
            top += f"{visible}{extra}<div hidden>{hidden}</div>"
        page = page[:a] + inner + page[b:]
        page = page.replace("<!--HERO-->", top).replace("<!--FOOT-->", footer())
        html = (head_of(title, CSP_WORKER if name in PAGES_WITH_WORKER else CSP) + f'<body data-page="{name}">\n' + header(name) + page
                + '<script src="lab-app.js"></script>\n</body>\n</html>\n')
        (OUT / f"{name}.html").write_text(html, encoding="utf-8")

    for name, (title, text) in LEGAL.items():
        (OUT / f"{name}.html").write_text(
            head_of(title) + f'<body data-page="{name}">\n' + header(name)
            + f'<div class="q-pagehead"><span>Quant Lab</span><h1>{title}</h1></div><main class="q-legal">{text}</main>'
            + footer() + '<script src="shell-only.js"></script>\n</body>\n</html>\n', encoding="utf-8")
    # Privacidad y Términos: mismo menú y el mismo asistente
    bot = take(original, r'<div class="bot-fab"', "div") + take(original, r'<div class="bot-scrim"', "div") + take(original, r'<aside class="bot-drawer"', "aside")
    data = original[original.index('<div id="bot-data"'):]
    data = data[:data.index("</div>") + 6]
    for name in LEGAL:
        p = OUT / f"{name}.html"
        src = (OUT / "evaluar.html").read_text(encoding="utf-8")
        legal = p.read_text(encoding="utf-8")
        hidden = src[src.index('<body'):src.index('<script src="lab-app.js">')]
        # el asistente vive en el script compartido: se le da la misma página completa, oculta
        hidden = hidden[hidden.index("</header>") + 9:].replace("<footer", "<div").replace("</footer>", "</div>")
        for pat, tag in ((r'<div class="bot-fab"', "div"), (r'<div class="bot-scrim"', "div"), (r'<aside class="bot-drawer"', "aside"),
                         (r'<div id="bot-data"', "div")):
            hidden = hidden.replace(take(hidden, pat, tag), "")
        hidden = re.sub(r"<script[^>]*>.*?</script\s*>", "", hidden, flags=re.S | re.I)
        legal = legal.replace('<script src="shell-only.js"></script>', f'<div hidden>{hidden}</div>{bot}{data}<script src="lab-app.js"></script>')
        p.write_text(legal, encoding="utf-8")
    lost = header("404") + '<div class="q-pagehead"><span>Quant Lab</span><h1>Página no encontrada</h1></div><main class="q-legal"><p><a href="index.html">Volver a Inicio</a></p></main>' + footer()
    lost = re.sub(r'(href|src)="(?!https://)', r'\1="/', lost)  # la 404 se sirve en cualquier ruta
    (OUT / "404.html").write_text(head_of("No encontrada").replace('href="logo.png"', 'href="/logo.png"').replace('href="quant.css"', 'href="/quant.css"')
                                  + '<body data-page="404">\n' + lost + "\n</body>\n</html>\n", encoding="utf-8")
    print(f"site/: {len(list(OUT.glob('*.html')))} páginas")


if __name__ == "__main__":
    main()
