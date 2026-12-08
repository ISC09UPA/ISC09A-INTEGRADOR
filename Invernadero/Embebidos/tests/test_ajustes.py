"""Pruebas de ajustes.py (sin hardware): python3 -m unittest discover -s tests"""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import ajustes  # noqa: E402
import config  # noqa: E402


class AjustesTests(unittest.TestCase):
    def setUp(self):
        self._dir = tempfile.TemporaryDirectory()
        self._ruta_original = ajustes.RUTA
        ajustes.RUTA = os.path.join(self._dir.name, "ajustes.json")
        self._config = (config.HUMEDAD_MINIMA, config.HUMEDAD_OBJETIVO, config.TEMP_VENT_ON, config.TEMP_VENT_OFF,
                        config.LUZ_LAMPARA_ON, config.LUZ_LAMPARA_OFF)

    def tearDown(self):
        ajustes.RUTA = self._ruta_original
        (config.HUMEDAD_MINIMA, config.HUMEDAD_OBJETIVO, config.TEMP_VENT_ON, config.TEMP_VENT_OFF,
         config.LUZ_LAMPARA_ON, config.LUZ_LAMPARA_OFF) = self._config
        self._dir.cleanup()

    def guardado(self):
        with open(ajustes.RUTA, encoding="utf-8") as f:
            return json.load(f)

    def test_ventilador_valido_se_aplica_y_se_guarda(self):
        self.assertEqual(ajustes.cambiar_ventilador(32, 29.5), (32.0, 29.5))
        self.assertEqual((config.TEMP_VENT_ON, config.TEMP_VENT_OFF), (32.0, 29.5))
        self.assertEqual(self.guardado(), {"ventiladorEncenderC": 32.0, "ventiladorApagarC": 29.5})

    def test_ventilador_fuera_de_rango_o_sin_histeresis(self):
        for on, off in [(50, 30), (30, 5), (30, 29.5), (28, 30), (None, 20), ("x", 20)]:
            with self.subTest(on=on, off=off):
                with self.assertRaises((ValueError, TypeError)):
                    ajustes.cambiar_ventilador(on, off)
        self.assertFalse(os.path.exists(ajustes.RUTA))

    def test_lampara_valida_y_rangos(self):
        self.assertEqual(ajustes.cambiar_lampara(100, 300), (100, 300))
        self.assertEqual((config.LUZ_LAMPARA_ON, config.LUZ_LAMPARA_OFF), (100, 300))
        for on, off in [(-1, 300), (25000, 30000), (100, 120), (100, 60000), (500, 100)]:
            with self.subTest(on=on, off=off):
                with self.assertRaises(ValueError):
                    ajustes.cambiar_lampara(on, off)

    def test_los_ajustes_se_juntan_en_el_mismo_archivo_y_sobreviven_al_reinicio(self):
        ajustes.cambiar_umbral(40)
        ajustes.cambiar_ventilador(31, 29)
        ajustes.cambiar_lampara(80, 250)
        self.assertEqual(self.guardado(), {"humedadMinima": 40.0, "ventiladorEncenderC": 31.0, "ventiladorApagarC": 29.0,
                                           "lamparaEncenderLux": 80, "lamparaApagarLux": 250})
        # "Reinicio": se regresan los valores de config.py y se cargan del archivo
        config.TEMP_VENT_ON, config.TEMP_VENT_OFF, config.LUZ_LAMPARA_ON = 30.0, 28.0, 2000.0
        ajustes.cargar()
        self.assertEqual(ajustes.resumen()["ventiladorEncenderC"], 31.0)
        self.assertEqual(ajustes.resumen()["lamparaEncenderLux"], 80)
        self.assertEqual(ajustes.resumen()["humedadMinima"], 40.0)

    def test_archivo_con_valores_invalidos_se_ignora(self):
        with open(ajustes.RUTA, "w", encoding="utf-8") as f:
            json.dump({"ventiladorEncenderC": 99, "ventiladorApagarC": 10, "lamparaEncenderLux": "x",
                       "lamparaApagarLux": 1}, f)
        antes = (config.TEMP_VENT_ON, config.LUZ_LAMPARA_ON)
        ajustes.cargar()
        self.assertEqual((config.TEMP_VENT_ON, config.LUZ_LAMPARA_ON), antes)

    def test_umbral_sin_objetivo_queda_como_antes(self):
        self.assertEqual(ajustes.cambiar_umbral(40), (40.0, max(config.HUMEDAD_OBJETIVO, 50.0)))
        self.assertEqual(ajustes.cambiar_umbral(55), (55.0, 65.0))  # mínima + 10
        self.assertNotIn("humedadObjetivo", self.guardado())

    def test_umbral_con_objetivo_de_especie_se_usa_y_se_guarda(self):
        # Burrito (Sedum morganianum): riega abajo de 15 % y para en 30 % (antes seguía hasta 60 %)
        self.assertEqual(ajustes.cambiar_umbral(15, 30), (15.0, 30.0))
        self.assertEqual((config.HUMEDAD_MINIMA, config.HUMEDAD_OBJETIVO), (15.0, 30.0))
        self.assertEqual(self.guardado(), {"humedadMinima": 15.0, "humedadObjetivo": 30.0})

    def test_el_objetivo_guardado_manda_al_reiniciar(self):
        ajustes.cambiar_umbral(15, 30)
        config.HUMEDAD_MINIMA, config.HUMEDAD_OBJETIVO = 35, 60  # "reinicio": los de config.py
        ajustes.cargar()
        self.assertEqual((config.HUMEDAD_MINIMA, config.HUMEDAD_OBJETIVO), (15.0, 30.0))

    def test_un_umbral_sin_objetivo_olvida_el_de_especie(self):
        ajustes.cambiar_umbral(15, 30)
        ajustes.cambiar_umbral(40)
        self.assertEqual(self.guardado(), {"humedadMinima": 40.0})
        config.HUMEDAD_MINIMA, config.HUMEDAD_OBJETIVO = 35, 60
        ajustes.cargar()
        self.assertEqual(config.HUMEDAD_MINIMA, 40.0)
        self.assertGreaterEqual(config.HUMEDAD_OBJETIVO, 50.0)

    def test_objetivo_invalido_no_cambia_nada(self):
        for minima, objetivo in [(15, 20), (15, 24.9), (50, 95), (15, "x")]:
            with self.subTest(minima=minima, objetivo=objetivo):
                with self.assertRaises((ValueError, TypeError)):
                    ajustes.cambiar_umbral(minima, objetivo)
        self.assertFalse(os.path.exists(ajustes.RUTA))
        self.assertEqual(ajustes.cambiar_umbral(15, 25), (15.0, 25.0))  # justo 10 puntos arriba

    def test_objetivo_guardado_invalido_se_ignora(self):
        with open(ajustes.RUTA, "w", encoding="utf-8") as f:
            json.dump({"humedadMinima": 15, "humedadObjetivo": 18}, f)
        antes = (config.HUMEDAD_MINIMA, config.HUMEDAD_OBJETIVO)
        ajustes.cargar()
        self.assertEqual((config.HUMEDAD_MINIMA, config.HUMEDAD_OBJETIVO), antes)

    def test_espera_entre_riegos_de_6_horas_para_suculentas(self):
        self.assertEqual(config.ESPERA_ENTRE_RIEGOS_S, 6 * 3600)

    def test_modo_por_defecto_automatico_y_sin_paro(self):
        self.assertEqual(ajustes.modo(), (True, False))

    def test_paro_y_modo_sobreviven_al_reinicio_sin_borrar_otros_ajustes(self):
        ajustes.cambiar_umbral(40)
        ajustes.guardar_modo(False, True)
        self.assertEqual(ajustes.modo(), (False, True))
        self.assertEqual(self.guardado()["humedadMinima"], 40.0)

        ajustes.guardar_modo(True, False)  # un admin reanuda
        self.assertEqual(ajustes.modo(), (True, False))

        ajustes.guardar_modo(False, False)  # riego automático pausado, sin paro
        self.assertEqual(ajustes.modo(), (False, False))

    def test_con_paro_nunca_arranca_en_automatico(self):
        with open(ajustes.RUTA, "w", encoding="utf-8") as f:
            json.dump({"riegoAutomatico": True, "paroEmergencia": True}, f)
        self.assertEqual(ajustes.modo(), (False, True))

    def test_modo_guardado_invalido_se_ignora(self):
        with open(ajustes.RUTA, "w", encoding="utf-8") as f:
            json.dump({"riegoAutomatico": "no", "paroEmergencia": 1}, f)
        self.assertEqual(ajustes.modo(), (True, False))

    def test_resumen_trae_todo_lo_que_muestra_la_app(self):
        self.assertEqual(set(ajustes.resumen()), {"humedadMinima", "humedadObjetivo", "ventiladorEncenderC",
                                                  "ventiladorApagarC", "lamparaEncenderLux", "lamparaApagarLux"})


if __name__ == "__main__":
    unittest.main()
