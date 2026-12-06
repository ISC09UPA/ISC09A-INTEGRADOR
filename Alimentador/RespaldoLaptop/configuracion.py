"""Archivos privados del respaldo; nunca imprime sus valores."""
import json
from pathlib import Path


def leer_env(ruta):
    valores = {}
    if not Path(ruta).is_file():
        return valores
    for linea in Path(ruta).read_text(encoding='utf-8').splitlines():
        linea = linea.strip()
        if linea and not linea.startswith('#') and '=' in linea:
            clave, valor = linea.split('=', 1)
            valores[clave.strip()] = valor.strip().strip('"').strip("'")
    return valores


def guardar_env(ruta, valores):
    # x impide reemplazar un archivo privado que ya haya preparado otra persona.
    with Path(ruta).open('x', encoding='utf-8') as archivo:
        Path(ruta).chmod(0o600)
        for clave, valor in valores.items():
            archivo.write(clave + '=' + json.dumps(str(valor), ensure_ascii=False) + '\n')
