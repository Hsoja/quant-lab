"""Privacidad: ningún archivo versionado debe llevar datos personales.

Revisa cada archivo de texto que git versiona y falla si encuentra:
  - un correo que no sea el noreply de GitHub ni de un dominio example.*;
  - un correo de un proveedor personal (gmail, hotmail, outlook, icloud);
  - una ruta de la computadora de alguien (carpeta de usuarios de Windows, Linux o macOS,
    o carpetas de sincronización y de datos de aplicaciones).

Los nombres y apellidos NO se buscan aquí a propósito: no deben escribirse en ningún
archivo del repositorio, ni siquiera en una prueba. Los cubre el hook local de cada persona.
Esta prueba tampoco escribe ningún ejemplo literal: arma los textos de prueba por partes.
"""

import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Correo: parte local, arroba y dominio con terminación.
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})")
# user:clave@host dentro de una URL no es un correo (p. ej. pruebas de redirecciones).
URL_USERINFO = re.compile(r"://[^\s/@\"'<>]*@")
# Dominios permitidos: el noreply de GitHub y example.* (RFC 2606).
ALLOWED_DOMAIN = re.compile(
    r"^(users\.noreply\.github\.com|([A-Za-z0-9-]+\.)*example(\.[A-Za-z]+)+)$", re.IGNORECASE
)
PERSONAL_PROVIDER = re.compile(r"^(gmail|googlemail|hotmail|outlook|icloud)\.", re.IGNORECASE)
PATHS = re.compile(
    r"[A-Za-z]:[\\/]+Users"  # unidad de Windows + carpeta de usuarios
    r"|/home/[A-Za-z0-9_.-]"  # Linux
    r"|/Users/[A-Za-z0-9_.-]"  # macOS
    r"|One" r"Drive|App" r"Data",  # partidos para que este archivo no se marque a sí mismo
)


def _tracked_files():
    out = subprocess.run(
        ["git", "ls-files", "-z"], cwd=ROOT, check=True, capture_output=True
    ).stdout
    return [ROOT / p for p in out.decode("utf-8").split("\0") if p]


def _text(path):
    """Contenido como texto, o None si el archivo es binario (fuentes, imágenes)."""
    data = path.read_bytes()
    if b"\0" in data:
        return None
    return data.decode("utf-8", errors="replace")


def find_problems(text):
    """Devuelve una lista de (línea, motivo, fragmento) sin repetir el dato completo."""
    problems = []
    for n, line in enumerate(text.splitlines(), start=1):
        clean = URL_USERINFO.sub("://", line)
        for m in EMAIL.finditer(clean):
            domain = m.group(1)
            if PERSONAL_PROVIDER.match(domain):
                problems.append((n, "correo de proveedor personal", "@" + domain))
            elif not ALLOWED_DOMAIN.match(domain):
                problems.append((n, "correo que no es noreply de GitHub ni example.*", "@" + domain))
        for m in PATHS.finditer(line):
            problems.append((n, "ruta de una computadora personal", m.group(0)))
    return problems


def test_no_personal_data_in_tracked_files():
    found = []
    for path in _tracked_files():
        text = _text(path)
        if text is None:
            continue
        rel = path.relative_to(ROOT).as_posix()
        for n, why, snippet in find_problems(text):
            found.append(f"{rel}:{n}: {why} ({snippet})")
    assert not found, "Datos personales en archivos versionados:\n" + "\n".join(found)


# --- El detector mismo: se comprueba con textos armados por partes ---------------------

def test_detector_flags_personal_emails_and_paths():
    at = "@"
    bad = [
        "yo" + at + "gmail" + ".com",
        "yo" + at + "hotmail" + ".com",
        "yo" + at + "outlook" + ".com",
        "yo" + at + "icloud" + ".com",
        "yo" + at + "empresa" + ".mx",
        "C:" + "\\" + "Users" + "\\" + "alguien" + "\\x",
        "C:" + "/" + "Users" + "/alguien",
        "/" + "home" + "/alguien/proyecto",
        "/" + "Users" + "/alguien/proyecto",
        "Docs" + "/One" + "Drive/x",
        "App" + "Data" + "/Local",
    ]
    for text in bad:
        assert find_problems(text), f"el detector no vio: {text!r}"


def test_detector_allows_noreply_example_and_url_userinfo():
    at = "@"
    ok = [
        "168010747+Hsoja" + at + "users.noreply.github.com",
        "a" + at + "example.com",
        "a" + at + "mail.example.org",
        "https://user:clave" + at + "www.sec.gov/x",
        "ruta relativa ~/Downloads/archivo.htm",
    ]
    for text in ok:
        assert not find_problems(text), f"falso positivo: {text!r}"
