import json
import os

import config

# Ajustes que la app cambia en caliente (pestaña Reglas y riego adaptativo) y que deben
# sobrevivir a un reinicio. Se guardan junto al programa en ajustes.json (no se sube a git).
RUTA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ajustes.json")

UMBRAL_MIN = 5
UMBRAL_MAX = 90
MARGEN_OBJETIVO = 10  # si la app no manda objetivo, queda al menos 10 puntos arriba del mínimo
MARGEN_MIN = 5        # diferencia mínima entre humedad mínima y objetivo
_OBJETIVO_BASE = config.HUMEDAD_OBJETIVO  # el de config.py

# nombre en la app -> (variable de config.py, mínimo, máximo)
PARAMETROS = {
    "humedadMinima": ("HUMEDAD_MINIMA", UMBRAL_MIN, UMBRAL_MAX),
    "humedadObjetivo": ("HUMEDAD_OBJETIVO", 10, 95),
    "temperaturaVentiladorOn": ("TEMP_VENT_ON", 15, 45),
    "temperaturaVentiladorOff": ("TEMP_VENT_OFF", 10, 44),
    "nivelMinimo": ("NIVEL_MINIMO", 0, 50),
}


# Valores que está usando la Raspberry ahora
def actuales():
    return {nombre: getattr(config, variable) for nombre, (variable, _, _) in PARAMETROS.items()}


# Revisa los cambios sin aplicar nada; devuelve los valores finales o lanza ValueError
def validar(cambios):
    desconocidos = set(cambios) - set(PARAMETROS)
    if desconocidos:
        raise ValueError(f"ajustes desconocidos: {', '.join(sorted(desconocidos))}")

    finales = actuales()
    for nombre, valor in cambios.items():
        _, minimo, maximo = PARAMETROS[nombre]
        if isinstance(valor, bool) or not isinstance(valor, (int, float)):
            raise ValueError(f"{nombre} debe ser un número")
        if not minimo <= valor <= maximo:
            raise ValueError(f"{nombre} debe estar entre {minimo} y {maximo}")
        finales[nombre] = round(float(valor), 1)

    # Si solo cambia el mínimo, el objetivo se ajusta como antes (riego adaptativo)
    if "humedadMinima" in cambios and "humedadObjetivo" not in cambios:
        finales["humedadObjetivo"] = max(_OBJETIVO_BASE, finales["humedadMinima"] + MARGEN_OBJETIVO)
    if finales["humedadObjetivo"] < finales["humedadMinima"] + MARGEN_MIN:
        raise ValueError(f"la humedad objetivo debe ser al menos {MARGEN_MIN} puntos mayor que la mínima")
    if finales["temperaturaVentiladorOff"] > finales["temperaturaVentiladorOn"] - 1:
        raise ValueError("el ventilador debe apagarse al menos 1 °C abajo de la temperatura a la que se enciende")
    return finales


# Aplica y guarda los cambios (todos o ninguno); devuelve los valores finales
def cambiar(cambios):
    finales = validar(cambios)
    for nombre, valor in finales.items():
        setattr(config, PARAMETROS[nombre][0], valor)
    _guardar(finales)
    return finales


# Aplica a config lo guardado (si hay)
def cargar():
    try:
        with open(RUTA, encoding="utf-8") as archivo:
            datos = json.load(archivo)
    except (OSError, ValueError):
        return
    try:
        # Archivos viejos solo traen humedadMinima: se toma como "cambió el mínimo"
        cambiar({k: v for k, v in datos.items() if k in PARAMETROS})
    except ValueError as e:
        print(f"!! ajustes.json inválido, se usan los valores de config.py: {e}")
        return
    print(f">> Ajustes guardados: riega abajo de {config.HUMEDAD_MINIMA:.0f} % hasta "
          f"{config.HUMEDAD_OBJETIVO:.0f} %, ventilador {config.TEMP_VENT_ON:.0f}/{config.TEMP_VENT_OFF:.0f} °C")


# Comando "umbral" (riego adaptativo): cambia la humedad mínima; devuelve (minima, objetivo)
def cambiar_umbral(valor):
    valor = float(valor)
    if not UMBRAL_MIN <= valor <= UMBRAL_MAX:
        raise ValueError(f"la humedad mínima debe estar entre {UMBRAL_MIN} y {UMBRAL_MAX} %")
    finales = cambiar({"humedadMinima": valor})
    return finales["humedadMinima"], finales["humedadObjetivo"]


def _guardar(valores):
    temporal = RUTA + ".tmp"
    with open(temporal, "w", encoding="utf-8") as archivo:
        json.dump(valores, archivo)
    os.replace(temporal, RUTA)  # escritura atómica: no queda a medias si se va la luz
