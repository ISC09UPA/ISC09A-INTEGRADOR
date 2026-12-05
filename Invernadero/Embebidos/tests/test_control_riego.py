"""Pruebas del control de riego sin hardware (se corren en la Mac o en la Raspberry).

    cd Invernadero/Embebidos
    python3 -m unittest discover -s tests -v
"""
import os
import sys
import types
import unittest
from unittest import mock

# Las librerías de hardware no existen fuera de la Raspberry: se reemplazan por módulos vacíos
for nombre in ("dotenv", "gpiozero", "board", "busio", "adafruit_dht", "adafruit_ads1x15",
               "adafruit_ads1x15.ads1115", "adafruit_ads1x15.analog_in", "smbus2", "picamera2"):
    sys.modules.setdefault(nombre, mock.MagicMock())
sys.modules["dotenv"].load_dotenv = lambda *a, **k: None

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import config  # noqa: E402
import main  # noqa: E402


class BombaFalsa:
    def __init__(self):
        self.encendida = False

    def encender(self):
        self.encendida = True

    def apagar(self):
        self.encendida = False


class CaudalimetroFalso:
    """Cuenta pulsos a mano: la prueba decide cuánta agua "pasó"."""

    def __init__(self):
        self.pulsos = 0

    def mililitros(self, pulsos):
        return pulsos / config.PULSOS_POR_LITRO * 1000

    def pasar_ml(self, ml):
        self.pulsos += round(ml / 1000 * config.PULSOS_POR_LITRO)


class RelojFalso:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


HUMEDAD_SECA = 20  # abajo de HUMEDAD_MINIMA, arriba de nada que corte por humedad


class ControlRiegoTest(unittest.TestCase):
    def setUp(self):
        self.reloj = RelojFalso()
        parche = mock.patch.object(main.time, "monotonic", self.reloj)
        parche.start()
        self.addCleanup(parche.stop)
        mock.patch.object(main.ajustes, "cargar", lambda: None).start()
        self.addCleanup(mock.patch.stopall)

        self.bomba = BombaFalsa()
        self.caudal = CaudalimetroFalso()
        self.db = mock.MagicMock()
        self.control = main.ControlRiego(self.bomba, self.caudal, mock.MagicMock(), self.db)
        self.control.automatico = False  # solo riego manual en estas pruebas

    def avanzar(self, segundos, humedad=HUMEDAD_SECA, sin_agua=False):
        self.reloj.t += segundos
        self.control.actualizar(humedad, sin_agua)

    def motivo_guardado(self):
        return self.db.guardar_riego.call_args.args[4]

    def agua_guardada(self):
        return self.db.guardar_riego.call_args.args[2]

    def test_por_volumen_apaga_la_bomba_al_entregar_los_ml(self):
        self.control.solicitar_riego_manual(180)
        self.avanzar(0)
        self.assertTrue(self.bomba.encendida)

        self.caudal.pasar_ml(100)
        self.avanzar(5)
        self.assertTrue(self.bomba.encendida, "todavía faltan mL")

        self.caudal.pasar_ml(85)
        self.avanzar(5)
        self.assertFalse(self.bomba.encendida)
        self.assertEqual("volumen_entregado", self.motivo_guardado())
        self.assertAlmostEqual(185, self.agua_guardada(), delta=1)

    def test_por_volumen_no_se_corta_a_los_10_s_del_pulso_normal(self):
        self.control.solicitar_riego_manual(500)
        self.avanzar(0)
        self.caudal.pasar_ml(150)
        self.avanzar(config.TIEMPO_MAX_BOMBA_S + 1)

        self.assertTrue(self.bomba.encendida)

    def test_por_volumen_con_caudalimetro_descompuesto_se_corta_por_tiempo(self):
        self.control.solicitar_riego_manual(180)
        self.avanzar(0)
        # El caudalímetro no cuenta nada: la bomba no puede quedarse prendida para siempre
        self.avanzar(config.TIEMPO_MAX_RIEGO_MANUAL_S)

        self.assertFalse(self.bomba.encendida)
        self.assertEqual("tiempo_maximo", self.motivo_guardado())

    def test_sin_volumen_es_un_pulso_normal(self):
        self.control.solicitar_riego_manual()
        self.avanzar(0)
        self.caudal.pasar_ml(1000)  # aunque pase mucha agua, sin objetivo no corta por volumen
        self.avanzar(config.TIEMPO_MAX_BOMBA_S - 1)
        self.assertTrue(self.bomba.encendida)

        self.avanzar(1)
        self.assertFalse(self.bomba.encendida)
        self.assertEqual("tiempo_maximo", self.motivo_guardado())

    def test_sin_agua_corta_aunque_falten_ml(self):
        self.control.solicitar_riego_manual(300)
        self.avanzar(0)
        self.avanzar(2, sin_agua=True)

        self.assertFalse(self.bomba.encendida)
        self.assertEqual("sin_agua", self.motivo_guardado())

    def test_el_objetivo_no_se_queda_para_el_siguiente_riego(self):
        self.control.solicitar_riego_manual(50)
        self.avanzar(0)
        self.caudal.pasar_ml(60)
        self.avanzar(1)
        self.assertFalse(self.bomba.encendida)

        self.control.solicitar_riego_manual()  # siguiente: sin volumen
        self.avanzar(0)
        self.caudal.pasar_ml(60)
        self.avanzar(1)
        self.assertTrue(self.bomba.encendida, "un pulso normal no se corta por el volumen anterior")


class ValidarVolumenTest(unittest.TestCase):
    def test_sin_volumen_es_valido(self):
        self.assertEqual((None, None), main.validar_volumen_riego(None))

    def test_dentro_del_rango(self):
        self.assertEqual((180.0, None), main.validar_volumen_riego(180))
        self.assertEqual((float(config.RIEGO_MANUAL_ML_MAX), None),
                         main.validar_volumen_riego(config.RIEGO_MANUAL_ML_MAX))

    def test_fuera_del_rango_o_no_numerico(self):
        for valor in (config.RIEGO_MANUAL_ML_MIN - 1, config.RIEGO_MANUAL_ML_MAX + 1, -5, "180", True):
            volumen, error = main.validar_volumen_riego(valor)
            self.assertIsNone(volumen, valor)
            self.assertIsNotNone(error, valor)


if __name__ == "__main__":
    unittest.main()
