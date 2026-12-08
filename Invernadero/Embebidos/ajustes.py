import json
import os

import config

# Ajustes que la app cambia en caliente y que deben sobrevivir a un reinicio: humedad mínima (riego adaptativo),
# temperaturas del ventilador, lux de la lámpara, modo automático y paro de emergencia.
# Se guardan junto al programa en ajustes.json (no se sube a git).
# Los rangos son los mismos que valida la API (Application/DTOs/ComandoDtos.cs).
RUTA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ajustes.json")

UMBRAL_MIN = 5
UMBRAL_MAX = 90
MARGEN_OBJETIVO = 10  # el objetivo siempre queda al menos 10 puntos arriba del mínimo
OBJETIVO_MAX = 90     # humedad objetivo (dejar de regar) máxima que se acepta desde la app
_OBJETIVO_BASE = config.HUMEDAD_OBJETIVO  # el de config.py

# Ventilador (°C): enciende en "encender" y apaga en "apagar", al menos 1 °C abajo (histéresis)
VENT_ENCENDER_MIN, VENT_ENCENDER_MAX = 15.0, 45.0
VENT_APAGAR_MIN, VENT_APAGAR_MAX = 10.0, 44.0
VENT_MARGEN = 1.0

# Lámpara (lux): enciende con poca luz ("encender") y apaga con suficiente ("apagar"), al menos 50 lux arriba
LUZ_ENCENDER_MIN, LUZ_ENCENDER_MAX = 0.0, 20000.0
LUZ_APAGAR_MIN, LUZ_APAGAR_MAX = 10.0, 50000.0
LUZ_MARGEN = 50.0


def _leer():
    try:
        with open(RUTA, encoding="utf-8") as archivo:
            datos = json.load(archivo)
        return datos if isinstance(datos, dict) else {}
    except (OSError, ValueError):
        return {}


def _guardar(cambios, quitar=()):
    datos = _leer()
    datos.update(cambios)
    for clave in quitar:
        datos.pop(clave, None)
    temporal = RUTA + ".tmp"
    with open(temporal, "w", encoding="utf-8") as archivo:
        json.dump(datos, archivo)
    os.replace(temporal, RUTA)  # escritura atómica: no queda a medias si se va la luz


# Aplica a config lo guardado (si hay); un valor guardado inválido se ignora y queda el de config.py
def cargar():
    datos = _leer()
    if "humedadMinima" in datos:
        try:
            minima = float(datos["humedadMinima"])
            _validar_umbral(minima)
            # El objetivo guardado (riego por especie) manda; sin él, el de siempre
            objetivo = datos.get("humedadObjetivo")
            if objetivo is not None:
                objetivo = float(objetivo)
                _validar_objetivo(minima, objetivo)
            _aplicar_umbral(minima, objetivo)
            print(f">> Umbral guardado: riega abajo de {config.HUMEDAD_MINIMA:.0f} % "
                  f"hasta {config.HUMEDAD_OBJETIVO:.0f} %")
        except (TypeError, ValueError) as e:
            print(f"!! Umbral guardado inválido ({e}); se usa el de config.py")
    if "ventiladorEncenderC" in datos and "ventiladorApagarC" in datos:
        try:
            on, off = validar_ventilador(datos["ventiladorEncenderC"], datos["ventiladorApagarC"])
            config.TEMP_VENT_ON, config.TEMP_VENT_OFF = on, off
            print(f">> Ventilador guardado: enciende a {on:g} °C y apaga a {off:g} °C")
        except (TypeError, ValueError) as e:
            print(f"!! Ajuste del ventilador inválido ({e}); se usa el de config.py")
    if "lamparaEncenderLux" in datos and "lamparaApagarLux" in datos:
        try:
            on, off = validar_lampara(datos["lamparaEncenderLux"], datos["lamparaApagarLux"])
            config.LUZ_LAMPARA_ON, config.LUZ_LAMPARA_OFF = on, off
            print(f">> Lámpara guardada: enciende abajo de {on:g} lx y apaga arriba de {off:g} lx")
        except (TypeError, ValueError) as e:
            print(f"!! Ajuste de la lámpara inválido ({e}); se usa el de config.py")


def _validar_umbral(valor):
    if not UMBRAL_MIN <= valor <= UMBRAL_MAX:
        raise ValueError(f"la humedad mínima debe estar entre {UMBRAL_MIN} y {UMBRAL_MAX} %")


def _validar_objetivo(minima, objetivo):
    if objetivo > OBJETIVO_MAX:
        raise ValueError(f"la humedad objetivo debe ser como máximo {OBJETIVO_MAX} %")
    if objetivo < minima + MARGEN_OBJETIVO:
        raise ValueError(f"la humedad objetivo debe estar al menos {MARGEN_OBJETIVO} puntos arriba de la mínima")


# Cambia la humedad mínima (y el objetivo, si viene) y la guarda; devuelve (minima, objetivo).
# Sin objetivo queda como antes: max(HUMEDAD_OBJETIVO de config.py, mínima + 10), y se olvida el objetivo guardado.
def cambiar_umbral(valor, objetivo=None):
    valor = float(valor)
    _validar_umbral(valor)
    if objetivo is not None:
        objetivo = float(objetivo)
        _validar_objetivo(valor, objetivo)
    _aplicar_umbral(valor, objetivo)
    if objetivo is None:
        _guardar({"humedadMinima": config.HUMEDAD_MINIMA}, quitar=("humedadObjetivo",))
    else:
        _guardar({"humedadMinima": config.HUMEDAD_MINIMA, "humedadObjetivo": config.HUMEDAD_OBJETIVO})
    return config.HUMEDAD_MINIMA, config.HUMEDAD_OBJETIVO


# Con objetivo (riego por especie, p. ej. Burrito 15 % → 30 %) se usa ese; antes quedaba en max(60, mínima + 10)
# y con un umbral de 15 seguía regando hasta 60 %.
def _aplicar_umbral(valor, objetivo=None):
    config.HUMEDAD_MINIMA = round(valor, 1)
    if objetivo is None:
        config.HUMEDAD_OBJETIVO = max(_OBJETIVO_BASE, config.HUMEDAD_MINIMA + MARGEN_OBJETIVO)
    else:
        config.HUMEDAD_OBJETIVO = round(objetivo, 1)


def validar_ventilador(encender, apagar):
    encender, apagar = float(encender), float(apagar)
    if not VENT_ENCENDER_MIN <= encender <= VENT_ENCENDER_MAX:
        raise ValueError(f"el ventilador debe encender entre {VENT_ENCENDER_MIN:g} y {VENT_ENCENDER_MAX:g} °C")
    if not VENT_APAGAR_MIN <= apagar <= VENT_APAGAR_MAX:
        raise ValueError(f"el ventilador debe apagar entre {VENT_APAGAR_MIN:g} y {VENT_APAGAR_MAX:g} °C")
    if apagar > encender - VENT_MARGEN:
        raise ValueError(f"la temperatura de apagado debe ser al menos {VENT_MARGEN:g} °C menor que la de encendido")
    return round(encender, 1), round(apagar, 1)


# Cambia las temperaturas del ventilador y las guarda; devuelve (encender, apagar)
def cambiar_ventilador(encender, apagar):
    encender, apagar = validar_ventilador(encender, apagar)
    config.TEMP_VENT_ON, config.TEMP_VENT_OFF = encender, apagar
    _guardar({"ventiladorEncenderC": encender, "ventiladorApagarC": apagar})
    return encender, apagar


def validar_lampara(encender, apagar):
    encender, apagar = float(encender), float(apagar)
    if not LUZ_ENCENDER_MIN <= encender <= LUZ_ENCENDER_MAX:
        raise ValueError(f"la lámpara debe encender entre {LUZ_ENCENDER_MIN:g} y {LUZ_ENCENDER_MAX:g} lux")
    if not LUZ_APAGAR_MIN <= apagar <= LUZ_APAGAR_MAX:
        raise ValueError(f"la lámpara debe apagar entre {LUZ_APAGAR_MIN:g} y {LUZ_APAGAR_MAX:g} lux")
    if apagar < encender + LUZ_MARGEN:
        raise ValueError(f"la luz de apagado debe ser al menos {LUZ_MARGEN:g} lux mayor que la de encendido")
    return round(encender), round(apagar)


# Cambia los lux de la lámpara y los guarda; devuelve (encender, apagar)
def cambiar_lampara(encender, apagar):
    encender, apagar = validar_lampara(encender, apagar)
    config.LUZ_LAMPARA_ON, config.LUZ_LAMPARA_OFF = encender, apagar
    _guardar({"lamparaEncenderLux": encender, "lamparaApagarLux": apagar})
    return encender, apagar


# Modo guardado: (riego automático, paro de emergencia). Sin archivo o con valores raros: (True, False).
# Si hay paro, el riego automático siempre queda apagado.
def modo():
    datos = _leer()
    automatico, paro = datos.get("riegoAutomatico", True), datos.get("paroEmergencia", False)
    if not isinstance(automatico, bool) or not isinstance(paro, bool):
        print("!! Modo guardado inválido; se arranca en automático y sin paro")
        return True, False
    return automatico and not paro, paro


# Guarda el modo para que sobreviva a un reinicio
def guardar_modo(automatico, paro):
    _guardar({"riegoAutomatico": bool(automatico), "paroEmergencia": bool(paro)})


# Lo que se reporta en el comando "estado"
def resumen():
    return {
        "humedadMinima": config.HUMEDAD_MINIMA,
        "humedadObjetivo": config.HUMEDAD_OBJETIVO,
        "ventiladorEncenderC": config.TEMP_VENT_ON,
        "ventiladorApagarC": config.TEMP_VENT_OFF,
        "lamparaEncenderLux": config.LUZ_LAMPARA_ON,
        "lamparaApagarLux": config.LUZ_LAMPARA_OFF,
    }
