"""Lector estricto de CSV: cada tope se prueba en el límite y justo por encima."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from models.dataset import MAX_BYTES, check_size, parse_bytes  # noqa: E402

SAMPLE = Path(__file__).resolve().parents[1] / "data" / "sample_data.csv"


def parse(text):
    return parse_bytes(text.encode("utf-8"))


def table(n_rows=3, n_cols=2, cell="1", name="c"):
    header = ",".join(f"{name}{i}" for i in range(n_cols))
    return header + "\n" + "".join(",".join([cell] * n_cols) + "\n" for _ in range(n_rows))


def test_sample_file_is_the_six_rows():
    data = parse_bytes(SAMPLE.read_bytes())
    assert data == {"names": ["x", "y"], "rows": [[1, 2], [2, 1], [8, 8], [9, 9], [10, 10], [16, 15]]}


def test_bom_crlf_and_missing_final_newline_are_accepted():
    expected = {"names": ["a", "b"], "rows": [[1, 2], [3, 4], [-5.5, 0]]}
    for text in ("a,b\n1,2\n3,4\n-5.5,0", "﻿a,b\r\n1,2\r\n3,4\r\n-5.5,0\r\n"):
        assert parse(text) == expected


@pytest.mark.parametrize("cell", ["12abc", "NaN", "nan", "Infinity", "-inf", "1e5", "+1", ".5", "5.", "007",
                                  "0x10", "", " 1", "1 ", "--1", "1.2.3", "١"])
def test_bad_numbers_are_rejected(cell):
    with pytest.raises(ValueError):
        parse(f"a,b\n1,{cell}\n1,1\n1,1\n")


@pytest.mark.parametrize("text", [
    "", "a,b\n", "a,a\n1,2\n1,2\n1,2\n", "a,A\n1,2\n1,2\n1,2\n",          # vacío y duplicados
    "1,2\n1,2\n1,2\n1,2\n", "a, b\n1,2\n1,2\n1,2\n", "a,\n1,2\n1,2\n1,2\n",  # sin encabezado válido
    "a,b\n\"1\",2\n1,2\n1,2\n", "a,b\n1,2\n1,2\n1,'2'\n",                  # comillas
    "a;b\n1;2\n1;2\n1;2\n", "a\tb\n1\t2\n1\t2\n1\t2\n",                    # separador
    "a,b\n1,5,2\n1,2\n1,2\n",                                              # coma decimal
    "a,b\r1,2\r1,2\r1,2\r", "a,b\n\n1,2\n1,2\n1,2\n", "a,b\n1,2\n1,2\n1,2\n\n",  # CR solo y líneas vacías
    "﻿﻿a,b\n1,2\n1,2\n1,2\n", "a,b\n1,﻿2\n1,2\n1,2\n", "a,b\n1,\x002\n1,2\n1,2\n",
    "<script>,b\n1,2\n1,2\n1,2\n", "a,b\n=1+1,2\n1,2\n1,2\n", "a,b\n<img>,2\n1,2\n1,2\n",
])
def test_malformed_or_hostile_files_are_rejected(text):
    with pytest.raises(ValueError):
        parse(text)


def test_non_utf8_is_rejected():
    with pytest.raises(ValueError, match="UTF-8"):
        parse_bytes(b"a,b\n\xff\xfe,2\n1,2\n1,2\n")


def test_proto_header_is_just_text():
    assert parse("__proto__,b\n1,2\n1,2\n1,2\n")["names"] == ["__proto__", "b"]


def test_error_messages_do_not_echo_the_file():
    with pytest.raises(ValueError) as error:
        parse("a,b\n1,SECRETO\n1,2\n1,2\n")
    assert "SECRETO" not in str(error.value) and "fila 1, columna 2" in str(error.value)


# --- Topes: en el límite pasa, justo fuera falla ---
def test_byte_limit():
    assert MAX_BYTES == 102400
    check_size(102400)
    with pytest.raises(ValueError, match="demasiado grande"):
        check_size(102401)
    with pytest.raises(ValueError, match="demasiado grande"):
        parse_bytes(b"a" * 102401)
    with pytest.raises(ValueError, match="Se necesitan"):  # en el límite ya no falla por tamaño
        parse_bytes(b"a" * 102400)


@pytest.mark.parametrize("rows,ok", [(2, False), (3, True), (500, True), (501, False)])
def test_row_limit(rows, ok):
    check(table(n_rows=rows), ok)


@pytest.mark.parametrize("cols,ok", [(1, False), (2, True), (8, True), (9, False)])
def test_column_limit(cols, ok):
    check(table(n_cols=cols), ok)


@pytest.mark.parametrize("length,ok", [(30, True), (31, False)])
def test_name_limit(length, ok):
    check("a" * length + ",b\n1,2\n1,2\n1,2\n", ok)


@pytest.mark.parametrize("cell,ok", [("0." + "1" * 18, True), ("0." + "1" * 19, False),
                                     ("1000000000", True), ("-1000000000", True),
                                     ("1000000001", False), ("-1000000001", False)])
def test_cell_limits(cell, ok):
    check(table(cell=cell), ok)


def check(text, ok):
    if ok:
        parse(text)
    else:
        with pytest.raises(ValueError):
            parse(text)
