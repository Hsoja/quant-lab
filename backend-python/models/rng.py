"""Generador con semilla mulberry32, idéntico al de frontend/js/trees.js.

No es criptográfico: solo sirve para sortear muestras repetibles.
"""
MASK = 0xFFFFFFFF


def check_seed(seed):
    if type(seed) is not int or not 0 <= seed <= MASK:
        raise ValueError("La semilla debe ser un entero entre 0 y 4294967295.")


def mulberry32(seed):
    """Devuelve una función que entrega números en [0, 1)."""
    check_seed(seed)
    state = seed

    def rand():
        nonlocal state
        state = (state + 0x6D2B79F5) & MASK
        t = ((state ^ (state >> 15)) * (state | 1)) & MASK
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & MASK)) & MASK
        return (t ^ (t >> 14)) / 4294967296

    return rand
