import json
import os

import config

# Ajustes que la app cambia en caliente (riego adaptativo) y que deben sobrevivir a un reinicio.
# Se guardan junto al programa en ajustes.json (no se sube a git).
RUTA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ajustes.json")

UMBRAL_MIN = 5
UMBRAL_MAX = 90
MARGEN_OBJETIVO = 10  # el objetivo siempre queda al menos 10 puntos arriba del mínimo
_OBJETIVO_BASE = config.HUMEDAD_OBJETIVO  # el de config.py


# Aplica a config lo guardado (si hay)
def cargar():
    try:
        with open(RUTA, encoding="utf-8") as archivo:
            datos = json.load(archivo)
    except (OSError, ValueError):
        return
    if "humedadMinima" in datos:
        _aplicar_umbral(float(datos["humedadMinima"]))
        print(f">> Umbral guardado: riega abajo de {config.HUMEDAD_MINIMA:.0f} % "
              f"hasta {config.HUMEDAD_OBJETIVO:.0f} %")


# Cambia la humedad mínima y la guarda; devuelve (minima, objetivo)
def cambiar_umbral(valor):
    valor = float(valor)
    if not UMBRAL_MIN <= valor <= UMBRAL_MAX:
        raise ValueError(f"la humedad mínima debe estar entre {UMBRAL_MIN} y {UMBRAL_MAX} %")
    _aplicar_umbral(valor)
    temporal = RUTA + ".tmp"
    with open(temporal, "w", encoding="utf-8") as archivo:
        json.dump({"humedadMinima": config.HUMEDAD_MINIMA}, archivo)
    os.replace(temporal, RUTA)  # escritura atómica: no queda a medias si se va la luz
    return config.HUMEDAD_MINIMA, config.HUMEDAD_OBJETIVO


def _aplicar_umbral(valor):
    config.HUMEDAD_MINIMA = round(valor, 1)
    config.HUMEDAD_OBJETIVO = max(_OBJETIVO_BASE, config.HUMEDAD_MINIMA + MARGEN_OBJETIVO)
