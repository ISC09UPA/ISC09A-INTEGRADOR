"""Aviso de sensor de nivel sin calibrar: python3 -m unittest discover -s tests"""
import os
import sys
import unittest
from unittest import mock

for nombre in ("dotenv", "board", "busio", "adafruit_ads1x15", "adafruit_ads1x15.ads1115",
               "adafruit_ads1x15.analog_in"):
    sys.modules.setdefault(nombre, mock.MagicMock())
if isinstance(sys.modules["dotenv"], mock.MagicMock):
    sys.modules["dotenv"].load_dotenv = lambda *a, **k: None

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import config  # noqa: E402
from sensores.nivel_agua import nivel_calibrado  # noqa: E402


class NivelCalibradoTest(unittest.TestCase):
    def con(self, vacio, lleno, canal=1):
        with mock.patch.multiple(config, NIVEL_V_VACIO=vacio, NIVEL_V_LLENO=lleno, ADS1115_CANAL_NIVEL=canal):
            return nivel_calibrado()

    def test_valores_de_ejemplo_no_estan_calibrados(self):
        self.assertFalse(self.con(*config.NIVEL_V_EJEMPLO))

    def test_valores_medidos_si(self):
        self.assertTrue(self.con(0.42, 2.1))
        self.assertTrue(self.con(0.0, 2.1))

    def test_sin_sensor_analogico_no_hay_que_calibrar(self):
        self.assertTrue(self.con(*config.NIVEL_V_EJEMPLO, canal=None))


if __name__ == "__main__":
    unittest.main()
