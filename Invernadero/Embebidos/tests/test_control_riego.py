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

    def test_si_falla_guardar_el_riego_no_se_repite(self):
        self.db.guardar_riego.side_effect = RuntimeError("base dañada")
        self.control.solicitar_riego_manual(50)
        self.avanzar(0)
        self.caudal.pasar_ml(60)
        with self.assertRaises(RuntimeError):
            self.avanzar(1)
        self.assertFalse(self.bomba.encendida)

        self.avanzar(1)
        self.assertFalse(self.bomba.encendida, "el riego manual no debe volver a empezar")
        self.assertFalse(self.control.regando)

    # Lo que reporta "estado": riegoEnCurso sigue en true en la pausa entre pulsos
    def test_riego_en_curso_durante_la_pausa_entre_pulsos(self):
        self.control.automatico = True
        self.assertEqual({"bomba": False, "riegoEnCurso": False}, main.estado_riego(self.control, self.bomba))

        self.avanzar(0)  # seca: empieza el primer pulso
        self.assertEqual({"bomba": True, "riegoEnCurso": True}, main.estado_riego(self.control, self.bomba))

        self.avanzar(config.TIEMPO_MAX_BOMBA_S + 1)  # termina el pulso: pausa
        self.assertEqual({"bomba": False, "riegoEnCurso": True}, main.estado_riego(self.control, self.bomba))

        self.avanzar(config.ESPERA_ENTRE_PULSOS_S + 1, humedad=90)  # ya húmeda: termina la sesión
        self.assertEqual({"bomba": False, "riegoEnCurso": False}, main.estado_riego(self.control, self.bomba))


class ErrorEnVueltaTest(unittest.TestCase):
    def setUp(self):
        mock.patch.object(main.ajustes, "cargar", lambda: None).start()
        self.addCleanup(mock.patch.stopall)
        self.bomba = BombaFalsa()
        self.db = mock.MagicMock()
        self.control = main.ControlRiego(self.bomba, CaudalimetroFalso(), mock.MagicMock(), self.db)
        self.control.automatico = False

    def error(self, registro):
        with mock.patch("builtins.print"), mock.patch.object(main.traceback, "print_exception") as tb:
            main.atender_error_vuelta(ValueError("sensor raro"), self.control, self.bomba, registro)
        return tb

    def test_regando_apaga_la_bomba_y_guarda_el_riego_como_detenido(self):
        self.control.solicitar_riego_manual()
        self.control.actualizar(HUMEDAD_SECA, False)
        self.assertTrue(self.bomba.encendida)

        self.error({})

        self.assertFalse(self.bomba.encendida)
        self.assertFalse(self.control.regando)
        self.assertEqual("detenido", self.db.guardar_riego.call_args.args[4])

    def test_apaga_la_bomba_aunque_tampoco_se_pueda_guardar(self):
        self.db.guardar_riego.side_effect = RuntimeError("base dañada")
        self.control.solicitar_riego_manual()
        self.control.actualizar(HUMEDAD_SECA, False)

        self.error({})

        self.assertFalse(self.bomba.encendida)

    def test_sin_riego_no_toca_la_bomba_y_el_traceback_no_se_repite(self):
        registro = {}
        self.assertEqual(1, self.error(registro).call_count)
        self.assertEqual(0, self.error(registro).call_count, "mismo error: no se repite el traceback")
        self.db.guardar_riego.assert_not_called()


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
