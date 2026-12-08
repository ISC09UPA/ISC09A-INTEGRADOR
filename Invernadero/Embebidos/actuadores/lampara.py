import config


# Lámpara conectada al relé 3; si PIN_RELE_LAMPARA es None no hace nada
class Lampara:
    # Configura el pin del relé, empieza apagada
    def __init__(self):
        self._rele = None
        if config.PIN_RELE_LAMPARA is not None:
            from gpiozero import OutputDevice
            self._rele = OutputDevice(config.PIN_RELE_LAMPARA,
                                      active_high=not config.RELES_ACTIVOS_EN_BAJO,
                                      initial_value=False)

    # True si la lámpara está encendida
    @property
    def encendida(self):
        return self._rele is not None and self._rele.is_active

    # Automático por luz: prende abajo de LUZ_LAMPARA_ON y apaga arriba de LUZ_LAMPARA_OFF.
    # Sin lectura de luz (no hay BH1750 o falló) se queda apagada.
    def actualizar(self, luz):
        if luz is None:
            self.apagar()
        elif not self.encendida and luz <= config.LUZ_LAMPARA_ON:
            self.encender()
        elif self.encendida and luz >= config.LUZ_LAMPARA_OFF:
            self.apagar()

    # Enciende la lámpara
    def encender(self):
        if self._rele is not None:
            self._rele.on()

    # Apaga la lámpara
    def apagar(self):
        if self._rele is not None:
            self._rele.off()
