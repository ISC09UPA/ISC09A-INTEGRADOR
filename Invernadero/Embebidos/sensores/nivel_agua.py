import time

import config
from sensores import adc

# Cada cuánto se reintenta conectar el ADS1115 si no responde
REINTENTO_S = 10


# False si hay sensor analógico y NIVEL_V_VACIO/NIVEL_V_LLENO siguen con los valores de ejemplo
def nivel_calibrado():
    if config.ADS1115_CANAL_NIVEL is None:
        return True  # sin sensor analógico no hay nada que calibrar
    return (config.NIVEL_V_VACIO, config.NIVEL_V_LLENO) != config.NIVEL_V_EJEMPLO


# Nivel de agua del depósito
class SensorNivel:
    # Flotador (si PIN_NIVEL_AGUA no es None) y sensor analógico (si ADS1115_CANAL_NIVEL no es None)
    def __init__(self):
        self._flotador = None
        if config.PIN_NIVEL_AGUA is not None:
            from gpiozero import Button
            self._flotador = Button(config.PIN_NIVEL_AGUA, pull_up=True)
        self._canal = None
        self._ultimo_intento = 0.0
        if config.ADS1115_CANAL_NIVEL is not None:
            self._conectar()
            if self._canal is None:
                print(f"!! Nivel (ADS1115) no responde: se reintenta cada {REINTENTO_S} s")
        if self._flotador is None and config.ADS1115_CANAL_NIVEL is None:
            print("!! No hay sensor de nivel configurado: la bomba no va a encender")

    # Intenta abrir el canal del ADS1115
    def _conectar(self):
        self._ultimo_intento = time.monotonic()
        try:
            self._canal = adc.canal(config.ADS1115_CANAL_NIVEL)
        except Exception:  # ValueError si no hay chip en 0x48, OSError si I2C está apagado
            self._canal = None

    # True si hay flotador y está cerrado (sin agua); None si no hay flotador
    @property
    def flotador_vacio(self):
        if self._flotador is None:
            return None
        return self._flotador.is_pressed  # cerrado = sin agua

    # Voltaje del sensor analógico (None si no hay o falla); sirve para calibrar
    def voltaje(self):
        if config.ADS1115_CANAL_NIVEL is None:
            return None
        if self._canal is None:
            if time.monotonic() - self._ultimo_intento < REINTENTO_S:
                return None
            self._conectar()
            if self._canal is None:
                return None
            print(">> Nivel (ADS1115) conectado")
        try:
            return self._canal.voltage
        except OSError:
            return None

    # Nivel en % (None si no hay sensor analógico o no responde)
    def porcentaje(self):
        voltaje = self.voltaje()
        if voltaje is None:
            return None
        return adc.a_porcentaje(voltaje, config.NIVEL_V_VACIO, config.NIVEL_V_LLENO)

    # True si no hay agua. Si ningún sensor da lectura se toma como sin agua,
    # para que la bomba no trabaje en seco.
    def sin_agua(self, nivel):
        if self.flotador_vacio:
            return True
        if nivel is not None:
            return nivel < config.NIVEL_MINIMO
        return self._flotador is None
