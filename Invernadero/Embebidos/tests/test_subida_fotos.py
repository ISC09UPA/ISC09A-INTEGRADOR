"""Pruebas de la subida de fotos con un servidor HTTP falso en la Mac (sin Raspberry ni Azure)."""
import os
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest import mock

for nombre in ("dotenv",):
    sys.modules.setdefault(nombre, mock.MagicMock())
sys.modules["dotenv"].load_dotenv = lambda *a, **k: None
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import config  # noqa: E402
from comunicacion import subida_fotos  # noqa: E402
from almacenamiento.db_local import BaseLocal  # noqa: E402

JPEG = b"\xff\xd8\xff\xe0" + b"foto-de-prueba"


class ApiFalsa(BaseHTTPRequestHandler):
    recibidas = []
    status = 201

    def do_POST(self):
        cuerpo = self.rfile.read(int(self.headers["Content-Length"]))
        ApiFalsa.recibidas.append({"ruta": self.path, "headers": dict(self.headers), "cuerpo": cuerpo})
        self.send_response(ApiFalsa.status)
        self.end_headers()

    def log_message(self, *args):  # sin ruido en la consola
        pass


class SubidaFotosTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.servidor = HTTPServer(("127.0.0.1", 0), ApiFalsa)
        threading.Thread(target=cls.servidor.serve_forever, daemon=True).start()
        cls.url = f"http://127.0.0.1:{cls.servidor.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.servidor.shutdown()

    def setUp(self):
        ApiFalsa.recibidas = []
        ApiFalsa.status = 201
        self.foto = tempfile.NamedTemporaryFile(suffix=".jpg", delete=False)
        self.foto.write(JPEG)
        self.foto.close()
        self.addCleanup(os.unlink, self.foto.name)
        for nombre, valor in (("TELEMETRIA_API_URL", self.url), ("TELEMETRIA_API_KEY", "llave-rpi"),
                              ("INVERNADERO_ID", 1)):
            parche = mock.patch.object(config, nombre, valor)
            parche.start()
            self.addCleanup(parche.stop)

    def test_sube_la_foto_con_la_api_key_y_el_invernadero(self):
        self.assertTrue(subida_fotos.subir_foto(self.foto.name))

        recibida = ApiFalsa.recibidas[0]
        self.assertEqual("/api/Fotos", recibida["ruta"])
        self.assertEqual("llave-rpi", recibida["headers"]["X-Api-Key"])
        self.assertIn("multipart/form-data; boundary=", recibida["headers"]["Content-Type"])
        self.assertIn(JPEG, recibida["cuerpo"])
        self.assertIn(b'name="invernaderoId"\r\n\r\n1\r\n', recibida["cuerpo"])
        self.assertIn(b'name="foto"; filename="', recibida["cuerpo"])

    def test_sin_url_o_llave_no_sube_nada(self):
        with mock.patch.object(config, "TELEMETRIA_API_KEY", ""):
            self.assertFalse(subida_fotos.subir_foto(self.foto.name))
        self.assertEqual([], ApiFalsa.recibidas)

    def test_si_la_api_falla_no_lanza(self):
        ApiFalsa.status = 500
        self.assertFalse(subida_fotos.subir_foto(self.foto.name))

    def test_sin_red_no_lanza(self):
        with mock.patch.object(config, "TELEMETRIA_API_URL", "http://127.0.0.1:1"):
            self.assertFalse(subida_fotos.subir_foto(self.foto.name))

    def test_archivo_que_no_existe_no_lanza(self):
        self.assertFalse(subida_fotos.subir_foto("/no/existe.jpg"))


class ReintentoFotosTest(SubidaFotosTest):
    """Fotos que no se subieron por falta de internet (enviado = 0): se suben solas al haber conexión."""

    def setUp(self):
        super().setUp()
        carpeta = tempfile.mkdtemp()
        self.db = BaseLocal(os.path.join(carpeta, "local.db"))
        self.addCleanup(self.db.cerrar)
        self.fotos = []
        for i in range(3):
            ruta = os.path.join(carpeta, f"foto{i}.jpg")
            with open(ruta, "wb") as f:
                f.write(JPEG)
            self.db.guardar_foto(ruta)
            self.fotos.append(ruta)

    def enviados(self):
        return [f["ruta"] for f in self.db.ultimas("fotos", 10) if f["enviado"]]

    def test_sube_las_pendientes_en_orden_con_su_fecha_y_las_marca(self):
        self.assertEqual(3, subida_fotos.reintentar_pendientes(self.db, edad_min_s=0))

        self.assertEqual(3, len(ApiFalsa.recibidas))
        self.assertIn(b"foto0.jpg", ApiFalsa.recibidas[0]["cuerpo"])
        self.assertIn(b'name="fechaHora"', ApiFalsa.recibidas[0]["cuerpo"])
        self.assertEqual(sorted(self.fotos), sorted(self.enviados()))

    def test_cada_foto_se_sube_una_sola_vez(self):
        subida_fotos.reintentar_pendientes(self.db, edad_min_s=0)
        subida_fotos.reintentar_pendientes(self.db, edad_min_s=0)

        self.assertEqual(3, len(ApiFalsa.recibidas))

    def test_sin_internet_no_marca_nada_y_se_detiene(self):
        with mock.patch.object(config, "TELEMETRIA_API_URL", "http://127.0.0.1:1"):
            self.assertEqual(0, subida_fotos.reintentar_pendientes(self.db, edad_min_s=0))
        self.assertEqual([], self.enviados())

    def test_api_caida_no_marca_nada(self):
        ApiFalsa.status = 503
        subida_fotos.reintentar_pendientes(self.db, edad_min_s=0)

        self.assertEqual(1, len(ApiFalsa.recibidas))  # se detiene a la primera
        self.assertEqual([], self.enviados())

    def test_foto_rechazada_o_borrada_no_se_reintenta_siempre(self):
        os.unlink(self.fotos[0])
        ApiFalsa.status = 400
        subida_fotos.reintentar_pendientes(self.db, edad_min_s=0)

        self.assertEqual(sorted(self.fotos), sorted(self.enviados()))

    def test_no_toma_las_recien_tomadas(self):
        # la recién tomada puede estar subiéndose en su propio hilo
        self.assertEqual(0, subida_fotos.reintentar_pendientes(self.db))
        self.assertEqual([], ApiFalsa.recibidas)


class MultipartTest(unittest.TestCase):
    def test_formato(self):
        cuerpo, tipo = subida_fotos.armar_multipart({"invernaderoId": 3}, "a.jpg", b"DATOS")
        limite = tipo.split("boundary=")[1]

        self.assertTrue(cuerpo.startswith(f"--{limite}\r\n".encode()))
        self.assertTrue(cuerpo.endswith(f"--{limite}--\r\n".encode()))
        self.assertIn(b"Content-Type: image/jpeg\r\n\r\nDATOS\r\n", cuerpo)


if __name__ == "__main__":
    unittest.main()
