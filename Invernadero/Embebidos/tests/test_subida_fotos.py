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


class MultipartTest(unittest.TestCase):
    def test_formato(self):
        cuerpo, tipo = subida_fotos.armar_multipart({"invernaderoId": 3}, "a.jpg", b"DATOS")
        limite = tipo.split("boundary=")[1]

        self.assertTrue(cuerpo.startswith(f"--{limite}\r\n".encode()))
        self.assertTrue(cuerpo.endswith(f"--{limite}--\r\n".encode()))
        self.assertIn(b"Content-Type: image/jpeg\r\n\r\nDATOS\r\n", cuerpo)


if __name__ == "__main__":
    unittest.main()
