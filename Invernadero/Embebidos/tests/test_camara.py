"""Pruebas de la webcam (OpenCV) con una cámara falsa, del horario de fotos y del comando tomar_foto."""
import os
import sys
import tempfile
import unittest
from datetime import datetime
from unittest import mock

for nombre in ("dotenv", "gpiozero", "board", "busio", "adafruit_dht", "adafruit_ads1x15",
               "adafruit_ads1x15.ads1115", "adafruit_ads1x15.analog_in", "smbus2"):
    sys.modules.setdefault(nombre, mock.MagicMock())
if isinstance(sys.modules["dotenv"], mock.MagicMock):
    sys.modules["dotenv"].load_dotenv = lambda *a, **k: None

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import config  # noqa: E402
import main  # noqa: E402
from almacenamiento.db_local import BaseLocal  # noqa: E402
from sensores import camara as modulo_camara  # noqa: E402
from sensores.camara import Camara, CamaraNoDisponible  # noqa: E402


class CapturaFalsa:
    """Lo que devuelve cv2.VideoCapture: cuenta lecturas y si se liberó."""

    def __init__(self, abre=True, cuadro="CUADRO"):
        self.abre, self.cuadro = abre, cuadro
        self.lecturas, self.liberada, self.propiedades = 0, False, {}

    def isOpened(self):
        return self.abre

    def set(self, prop, valor):
        self.propiedades[prop] = valor

    def read(self):
        self.lecturas += 1
        return (self.cuadro is not None, self.cuadro)

    def release(self):
        self.liberada = True


class CamaraTest(unittest.TestCase):
    def setUp(self):
        self.carpeta = tempfile.mkdtemp()
        self.capturas = []
        self.guardadas = []
        parche = mock.patch.object(Camara, "_guardar", staticmethod(
            lambda ruta, cuadro: self.guardadas.append((ruta, cuadro)) or True))
        parche.start()
        self.addCleanup(parche.stop)

    def camara(self, **captura):
        def abrir(indice):
            self.indice = indice
            c = CapturaFalsa(**captura)
            self.capturas.append(c)
            return c
        return Camara(self.carpeta, indice=2, resolucion=(1280, 720), abrir=abrir)

    def test_descarta_5_cuadros_guarda_el_siguiente_y_libera(self):
        ruta = self.camara().tomar_foto()

        captura = self.capturas[0]
        self.assertEqual(2, self.indice)
        self.assertEqual(config.CUADROS_DESCARTADOS + 1, captura.lecturas)
        self.assertEqual(5, config.CUADROS_DESCARTADOS)
        self.assertEqual({3: 1280, 4: 720}, captura.propiedades)
        self.assertTrue(captura.liberada)
        self.assertEqual([(ruta, "CUADRO")], self.guardadas)
        self.assertTrue(str(ruta).startswith(self.carpeta) and str(ruta).endswith(".jpg"))

    def test_abre_y_libera_la_camara_en_cada_foto(self):
        cam = self.camara()
        cam.tomar_foto()
        cam.tomar_foto()
        self.assertEqual(2, len(self.capturas))
        self.assertTrue(all(c.liberada for c in self.capturas))

    def test_si_no_abre_mensaje_claro_y_la_libera(self):
        with self.assertRaises(CamaraNoDisponible) as e:
            self.camara(abre=False).tomar_foto()
        self.assertIn("/dev/video2", str(e.exception))
        self.assertIn("ls /dev/video*", str(e.exception))
        self.assertTrue(self.capturas[0].liberada)
        self.assertEqual([], self.guardadas)

    def test_sin_cuadro_mensaje_claro_y_la_libera(self):
        with self.assertRaises(CamaraNoDisponible) as e:
            self.camara(cuadro=None).tomar_foto()
        self.assertIn("no entregó imagen", str(e.exception))
        self.assertTrue(self.capturas[0].liberada)

    def test_configuracion_por_defecto(self):
        self.assertEqual(0, config.CAMARA_INDICE)
        self.assertEqual((1280, 720), config.FOTO_RESOLUCION)
        self.assertEqual(7200, config.INTERVALO_FOTO_S)
        self.assertEqual((8, 20), (config.FOTO_HORA_INICIO, config.FOTO_HORA_FIN))


class AlternativaPicameraTest(unittest.TestCase):
    def test_con_opencv_usa_la_webcam(self):
        with mock.patch.object(modulo_camara, "cv2", mock.MagicMock()):
            self.assertIsInstance(modulo_camara.crear_camara(), Camara)

    def test_sin_opencv_usa_picamera2(self):
        picamera2 = mock.MagicMock()
        with mock.patch.object(modulo_camara, "cv2", None), mock.patch.dict(sys.modules, {"picamera2": picamera2}):
            self.assertIsInstance(modulo_camara.crear_camara(), modulo_camara.CamaraPi)
        picamera2.Picamera2.return_value.start.assert_called_once()

    def test_sin_ninguna_avisa_como_instalar_opencv(self):
        with mock.patch.object(modulo_camara, "cv2", None), mock.patch.dict(sys.modules, {"picamera2": None}):
            with self.assertRaises(CamaraNoDisponible) as e:
                modulo_camara.crear_camara()
        self.assertIn("sudo apt install python3-opencv", str(e.exception))


class HorarioFotosTest(unittest.TestCase):
    def test_solo_de_8_a_20(self):
        dia = lambda h, m=0: datetime(2026, 12, 5, h, m)  # noqa: E731
        self.assertFalse(main.es_hora_de_foto(dia(7, 59)))
        self.assertTrue(main.es_hora_de_foto(dia(8)))
        self.assertTrue(main.es_hora_de_foto(dia(19, 59)))
        self.assertFalse(main.es_hora_de_foto(dia(20)))
        self.assertFalse(main.es_hora_de_foto(dia(2)))


class ComandoTomarFotoTest(unittest.TestCase):
    def setUp(self):
        carpeta = tempfile.mkdtemp()
        self.ruta_db = os.path.join(carpeta, "local.db")
        self.foto = os.path.join(carpeta, "20261205_120000.jpg")
        for parche in (mock.patch.object(main, "BaseLocal", lambda: BaseLocal(self.ruta_db)),
                       mock.patch.object(main.subida_fotos, "subir_en_segundo_plano"),
                       mock.patch.object(main.subida_fotos, "configurado", return_value=True)):
            parche.start()
            self.addCleanup(parche.stop)

    def test_toma_registra_y_sube(self):
        camara = mock.Mock()
        camara.tomar_foto.return_value = self.foto

        status, respuesta = main.comando_tomar_foto(camara)

        self.assertEqual(200, status)
        self.assertTrue(respuesta["ok"])
        main.subida_fotos.subir_en_segundo_plano.assert_called_once_with(
            self.foto, al_subir=main.marcar_foto_subida)
        db = BaseLocal(self.ruta_db)
        self.addCleanup(db.cerrar)
        self.assertEqual([self.foto], [f["ruta"] for f in db.ultimas("fotos", 5)])

    def test_si_la_camara_falla_no_truena(self):
        camara = mock.Mock()
        camara.tomar_foto.side_effect = CamaraNoDisponible("No se pudo abrir la webcam /dev/video0")

        status, respuesta = main.comando_tomar_foto(camara)

        self.assertEqual(503, status)
        self.assertFalse(respuesta["ok"])
        self.assertIn("/dev/video0", respuesta["mensaje"])
        main.subida_fotos.subir_en_segundo_plano.assert_not_called()

    def test_sin_camara(self):
        status, respuesta = main.comando_tomar_foto(None)
        self.assertEqual(503, status)
        self.assertIn("no tiene cámara", respuesta["mensaje"])


if __name__ == "__main__":
    unittest.main()
