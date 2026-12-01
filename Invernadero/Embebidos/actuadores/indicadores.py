from gpiozero import LED

import config


# LED que no existe en la placa (pin None): acepta las mismas órdenes y no hace nada
class _SinLed:
    value = False

    def on(self):
        pass

    def off(self):
        pass


# LEDs de estado del sistema
class Indicadores:
    # Verde: funcionando, rojo: error, azul: regando, agua (D8): no hay agua
    def __init__(self):
        self.funcionando = LED(config.PIN_LED_VERDE)
        self.error = LED(config.PIN_LED_ROJO)
        self.regando = LED(config.PIN_LED_AZUL)
        self.sin_agua = LED(config.PIN_LED_AGUA) if config.PIN_LED_AGUA is not None else _SinLed()

    # Apaga todos los LEDs
    def apagar_todo(self):
        for salida in (self.funcionando, self.error, self.regando, self.sin_agua):
            salida.off()
