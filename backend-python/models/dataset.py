"""Lectura estricta de un CSV numérico. Mismas reglas que frontend/js/playground.js.

Cualquier fallo rechaza el archivo entero. Los mensajes no repiten el contenido del archivo.
"""
import re

MAX_BYTES = 102400
MIN_ROWS, MAX_ROWS = 3, 500
MIN_COLS, MAX_COLS = 2, 8
MAX_NAME = 30
MAX_CELL = 20
MAX_ABS = 1e9

LETTERS = "A-Za-zÁÉÍÓÚÜÑáéíóúüñ"
NAME = re.compile(rf"[{LETTERS}0-9 _-]+")
LETTER = re.compile(rf"[{LETTERS}]")
# [0-9] y fullmatch: ni dígitos de otros alfabetos ni un salto de línea final.
NUMBER = re.compile(r"-?(0|[1-9][0-9]*)(\.[0-9]+)?")
CONTROL = re.compile("[\u0000-\u0008\u000b-\u001f\u007f-\u009f]")


def check_size(n_bytes):
    if n_bytes > MAX_BYTES:
        raise ValueError(f"Archivo demasiado grande: máximo {MAX_BYTES} bytes.")


def _check_names(names):
    if not MIN_COLS <= len(names) <= MAX_COLS:
        raise ValueError(f"Se necesitan de {MIN_COLS} a {MAX_COLS} columnas.")
    for i, name in enumerate(names, 1):
        if len(name) > MAX_NAME or name != name.strip(" ") or not NAME.fullmatch(name) or not LETTER.search(name):
            raise ValueError(f"Encabezado inválido en la columna {i}: de 1 a {MAX_NAME} letras, números, "
                             "espacio, _ o -, con al menos una letra.")
    if len({name.lower() for name in names}) != len(names):
        raise ValueError("Hay encabezados repetidos.")


def _number(cell, line, column):
    where = f"fila {line}, columna {column}"
    if cell == "":
        raise ValueError(f"Celda vacía en la {where}.")
    if len(cell) > MAX_CELL or not NUMBER.fullmatch(cell):
        raise ValueError(f"Número inválido en la {where} (usa punto decimal, por ejemplo -12.5).")
    value = float(cell)
    if abs(value) > MAX_ABS:
        raise ValueError(f"Valor fuera de rango en la {where} (entre -1e9 y 1e9).")
    return value


def parse_bytes(data):
    """Devuelve {"names": [...], "rows": [[...]]} o lanza ValueError."""
    check_size(len(data))
    try:
        text = bytes(data).decode("utf-8")
    except UnicodeDecodeError:
        raise ValueError("El archivo no es texto UTF-8 válido.") from None
    if text.startswith("﻿"):  # un solo BOM al inicio
        text = text[1:]
    if "﻿" in text:
        raise ValueError("Hay un carácter BOM dentro del archivo.")
    if '"' in text or "'" in text:
        raise ValueError("No se admiten comillas.")
    if ";" in text or "\t" in text:
        raise ValueError("El separador debe ser la coma, con punto decimal (no ; ni tabulador).")
    text = text.replace("\r\n", "\n")
    if CONTROL.search(text):
        raise ValueError("Hay caracteres de control o finales de línea no admitidos.")
    if text.endswith("\n"):
        text = text[:-1]
    lines = text.split("\n")
    if "" in lines:
        raise ValueError("El archivo está vacío o tiene líneas vacías.")
    names = lines[0].split(",")
    _check_names(names)
    if not MIN_ROWS <= len(lines) - 1 <= MAX_ROWS:
        raise ValueError(f"Se necesitan de {MIN_ROWS} a {MAX_ROWS} filas de datos.")
    rows = []
    for number, line in enumerate(lines[1:], 1):
        cells = line.split(",")
        if len(cells) != len(names):
            raise ValueError(f"La fila {number} tiene {len(cells)} celdas y se esperaban {len(names)}. "
                             "Revisa que no uses coma decimal.")
        rows.append([_number(cell, number, i) for i, cell in enumerate(cells, 1)])
    return {"names": names, "rows": rows}
