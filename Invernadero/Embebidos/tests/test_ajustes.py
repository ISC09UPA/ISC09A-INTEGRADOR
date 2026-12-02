"""Pruebas de los ajustes que la app cambia desde la pestaña Reglas (sin hardware)."""
import json
import os
import sys
import tempfile
import unittest
from unittest import mock

sys.modules.setdefault("dotenv", mock.MagicMock())
sys.modules["dotenv"].load_dotenv = lambda *a, **k: None
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import ajustes  # noqa: E402
import config  # noqa: E402

ORIGINALES = {v: getattr(config, v) for v, _, _ in ajustes.PARAMETROS.values()}


class AjustesTest(unittest.TestCase):
    def setUp(self):
        carpeta = tempfile.mkdtemp()
        self.ruta = os.path.join(carpeta, "ajustes.json")
        parche = mock.patch.object(ajustes, "RUTA", self.ruta)
        parche.start()
        self.addCleanup(parche.stop)
        # Cada prueba empieza con los valores de config.py
        for variable, valor in ORIGINALES.items():
            setattr(config, variable, valor)
        self.addCleanup(lambda: [setattr(config, v, x) for v, x in ORIGINALES.items()])

    def guardado(self):
        with open(self.ruta, encoding="utf-8") as archivo:
            return json.load(archivo)

    def test_cambia_varios_ajustes_y_los_guarda(self):
        finales = ajustes.cambiar({"temperaturaVentiladorOn": 32, "temperaturaVentiladorOff": 29, "nivelMinimo": 15})

        self.assertEqual(32, config.TEMP_VENT_ON)
        self.assertEqual(29, config.TEMP_VENT_OFF)
        self.assertEqual(15, config.NIVEL_MINIMO)
        self.assertEqual(finales, self.guardado())

    def test_si_uno_es_invalido_no_se_aplica_ninguno(self):
        with self.assertRaises(ValueError):
            ajustes.cambiar({"nivelMinimo": 20, "temperaturaVentiladorOn": 99})

        self.assertEqual(ORIGINALES["NIVEL_MINIMO"], config.NIVEL_MINIMO)
        self.assertFalse(os.path.exists(self.ruta))

    def test_el_ventilador_no_puede_apagarse_arriba_de_donde_se_enciende(self):
        with self.assertRaises(ValueError):
            ajustes.cambiar({"temperaturaVentiladorOn": 28, "temperaturaVentiladorOff": 30})

    def test_la_humedad_objetivo_debe_quedar_arriba_de_la_minima(self):
        with self.assertRaises(ValueError):
            ajustes.cambiar({"humedadMinima": 50, "humedadObjetivo": 52})

    def test_solo_humedad_minima_ajusta_el_objetivo_como_antes(self):
        minima, objetivo = ajustes.cambiar_umbral(55)

        self.assertEqual(55, minima)
        self.assertEqual(65, objetivo)  # mínimo + 10 (más que el 60 de config.py)

    def test_rechaza_nombres_desconocidos_y_valores_no_numericos(self):
        for cambios in ({"bomba": 1}, {"nivelMinimo": "15"}, {"nivelMinimo": True}):
            with self.assertRaises(ValueError, msg=cambios):
                ajustes.cambiar(cambios)

    def test_al_reiniciar_se_cargan_los_guardados(self):
        ajustes.cambiar({"temperaturaVentiladorOn": 33, "temperaturaVentiladorOff": 30})
        for variable, valor in ORIGINALES.items():  # "reinicio": vuelven los de config.py
            setattr(config, variable, valor)

        ajustes.cargar()

        self.assertEqual(33, config.TEMP_VENT_ON)
        self.assertEqual(30, config.TEMP_VENT_OFF)

    def test_un_ajustes_json_viejo_solo_con_umbral_sigue_funcionando(self):
        with open(self.ruta, "w", encoding="utf-8") as archivo:
            json.dump({"humedadMinima": 40}, archivo)

        ajustes.cargar()

        self.assertEqual(40, config.HUMEDAD_MINIMA)
        self.assertEqual(ORIGINALES["TEMP_VENT_ON"], config.TEMP_VENT_ON)

    def test_un_ajustes_json_danado_no_detiene_la_raspberry(self):
        with open(self.ruta, "w", encoding="utf-8") as archivo:
            json.dump({"nivelMinimo": 999}, archivo)

        ajustes.cargar()

        self.assertEqual(ORIGINALES["NIVEL_MINIMO"], config.NIVEL_MINIMO)


if __name__ == "__main__":
    unittest.main()
