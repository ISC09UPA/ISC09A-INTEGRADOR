"""Pruebas de la base local con SQLite real (archivo temporal, sin mocks de la base).

    cd Invernadero/Embebidos
    python3 -m unittest discover -s tests -v
"""
import os
import sqlite3
import sys
import tempfile
import unittest
from unittest import mock

for nombre in ("dotenv", "gpiozero", "board", "busio", "adafruit_dht", "adafruit_ads1x15",
               "adafruit_ads1x15.ads1115", "adafruit_ads1x15.analog_in", "smbus2", "picamera2"):
    sys.modules.setdefault(nombre, mock.MagicMock())
if isinstance(sys.modules["dotenv"], mock.MagicMock):
    sys.modules["dotenv"].load_dotenv = lambda *a, **k: None

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import config  # noqa: E402
import main  # noqa: E402
from almacenamiento.db_local import BaseLocal  # noqa: E402
from comunicacion.iot_hub import mensaje_riego  # noqa: E402

# Tabla riegos como la creaba la versión anterior (sin 'volumen_entregado')
RIEGOS_VIEJA = """
CREATE TABLE riegos (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    inicio         TEXT    NOT NULL,
    fin            TEXT    NOT NULL,
    duracion_s     REAL    NOT NULL,
    agua_ml        REAL    NOT NULL,
    tipo           TEXT    NOT NULL CHECK (tipo IN ('automatico', 'manual')),
    motivo_fin     TEXT    NOT NULL
                   CHECK (motivo_fin IN ('humedad_objetivo', 'tiempo_maximo', 'sin_agua', 'detenido')),
    humedad_inicio INTEGER,
    humedad_fin    INTEGER,
    enviado        INTEGER NOT NULL DEFAULT 0 CHECK (enviado IN (0, 1))
);
CREATE INDEX idx_riegos_pendientes ON riegos (id) WHERE enviado = 0;
"""


class BaseTemporal(unittest.TestCase):
    def setUp(self):
        self._dir = tempfile.TemporaryDirectory()
        self.addCleanup(self._dir.cleanup)
        self.ruta = os.path.join(self._dir.name, "riego.db")

    def abrir(self):
        db = BaseLocal(self.ruta)
        self.addCleanup(db.cerrar)
        return db

    def sql(self, consulta, parametros=()):
        con = sqlite3.connect(self.ruta)
        try:
            with con:
                return con.execute(consulta, parametros).fetchall()
        finally:
            con.close()


class MigracionRiegosTest(BaseTemporal):
    def crear_base_vieja(self):
        con = sqlite3.connect(self.ruta)
        con.executescript(RIEGOS_VIEJA)
        with con:
            con.execute("INSERT INTO riegos (inicio, fin, duracion_s, agua_ml, tipo, motivo_fin, humedad_inicio,"
                        " humedad_fin, enviado) VALUES ('2026-12-01T10:00:00-06:00', '2026-12-01T10:01:00-06:00',"
                        " 60, 500, 'automatico', 'humedad_objetivo', 30, 61, 1)")
            con.execute("INSERT INTO riegos (inicio, fin, duracion_s, agua_ml, tipo, motivo_fin, humedad_inicio,"
                        " humedad_fin) VALUES ('2026-12-02T10:00:00-06:00', '2026-12-02T10:00:10-06:00',"
                        " 10, 180, 'manual', 'tiempo_maximo', 40, 42)")
        con.close()

    def test_la_base_vieja_rechazaba_volumen_entregado(self):
        self.crear_base_vieja()
        with self.assertRaises(sqlite3.IntegrityError):
            self.sql("INSERT INTO riegos (inicio, fin, duracion_s, agua_ml, tipo, motivo_fin)"
                     " VALUES ('a', 'b', 1, 1, 'manual', 'volumen_entregado')")

    def test_migra_la_base_vieja_conservando_filas_y_enviado(self):
        self.crear_base_vieja()
        db = self.abrir()
        db.guardar_riego("2026-12-03T10:00:00-06:00", 9.6, 181.2, True, "volumen_entregado", 40, 45)

        filas = self.sql("SELECT id, tipo, motivo_fin, agua_ml, humedad_inicio, enviado FROM riegos ORDER BY id")
        self.assertEqual(filas, [(1, "automatico", "humedad_objetivo", 500, 30, 1),
                                 (2, "manual", "tiempo_maximo", 180, 40, 0),
                                 (3, "manual", "volumen_entregado", 181.2, 40, 0)])
        self.assertEqual([f["id"] for f in db.pendientes("riegos")], [2, 3])
        indices = [f[0] for f in self.sql("SELECT name FROM sqlite_master WHERE type = 'index'")]
        self.assertIn("idx_riegos_pendientes", indices)
        self.assertNotIn("riegos_nueva", [f[0] for f in self.sql("SELECT name FROM sqlite_master")])

    def test_sigue_rechazando_motivos_desconocidos(self):
        self.crear_base_vieja()
        db = self.abrir()
        with self.assertRaises(sqlite3.IntegrityError):
            db.guardar_riego("2026-12-03T10:00:00-06:00", 1, 1, True, "otro", None, None)

    def test_abrir_de_nuevo_no_vuelve_a_migrar(self):
        self.crear_base_vieja()
        self.abrir().cerrar()
        with mock.patch("builtins.print") as imprimir:
            self.abrir()
        imprimir.assert_not_called()
        self.assertEqual(len(self.sql("SELECT * FROM riegos")), 2)


class RiegoPorVolumenTest(BaseTemporal):
    """El caso que tumbaba main.py: riego por volumen guardado en una base real."""

    def test_se_guarda_y_el_mensaje_para_la_api_es_valido(self):
        db = self.abrir()
        bomba = mock.MagicMock(encendida=False)
        bomba.encender.side_effect = lambda: setattr(bomba, "encendida", True)
        bomba.apagar.side_effect = lambda: setattr(bomba, "encendida", False)
        caudal = mock.MagicMock(pulsos=0)
        caudal.mililitros.side_effect = lambda p: p / config.PULSOS_POR_LITRO * 1000
        with mock.patch.object(main.ajustes, "cargar", lambda: None):
            control = main.ControlRiego(bomba, caudal, mock.MagicMock(), db)
        control.automatico = False

        control.solicitar_riego_manual(180)
        control.actualizar(40, False)
        self.assertTrue(bomba.encendida)
        caudal.pulsos = round(0.181 * config.PULSOS_POR_LITRO)
        control.actualizar(42, False)  # antes: sqlite3.IntegrityError
        self.assertFalse(bomba.encendida)

        fila = db.pendientes("riegos")[0]
        self.assertEqual((fila["tipo"], fila["motivo_fin"]), ("manual", "volumen_entregado"))
        riego = mensaje_riego(fila)["riego"]
        # Reglas de CrearRiegoDto: duración 1-86400, volumen 0-100000, origen manual
        self.assertEqual(riego["origen"], "manual")
        self.assertAlmostEqual(riego["volumenMl"], 181.0, delta=0.5)
        self.assertGreaterEqual(riego["duracionSegundos"], 1)
        self.assertTrue(riego["fechaHoraInicio"].endswith("Z"))
        self.assertNotIn("humedadDetectada", riego)


class LimpiezaTest(BaseTemporal):
    def foto(self, db, nombre, dias, enviada):
        ruta = os.path.join(self._dir.name, nombre)
        with open(ruta, "wb") as f:
            f.write(b"jpg")
        db.guardar_foto(ruta)
        self.sql("UPDATE fotos SET fecha = datetime('now', ?) || '-06:00', enviado = ? WHERE ruta = ?",
                 (f"-{dias} days", int(enviada), ruta))
        return ruta

    def test_borra_solo_lo_viejo_y_ya_enviado(self):
        db = self.abrir()
        vieja_subida = self.foto(db, "vieja_subida.jpg", 8, True)
        vieja_sin_subir = self.foto(db, "vieja_sin_subir.jpg", 8, False)
        nueva_subida = self.foto(db, "nueva_subida.jpg", 2, True)
        for _ in range(4):
            db.guardar_lectura(40, 25, 100, 80, False, 0, False, False)
            db.guardar_riego("2026-12-01T10:00:00-06:00", 10, 100, False, "tiempo_maximo", 30, 40)
        # Lecturas/riegos 1 y 2 viejos (enviado y no enviado); 3 y 4 recientes
        self.sql("UPDATE lecturas SET fecha = datetime('now', '-31 days') || '-06:00' WHERE id IN (1, 2)")
        self.sql("UPDATE riegos SET inicio = datetime('now', '-31 days') || '-06:00' WHERE id IN (1, 2)")
        self.sql("UPDATE riegos SET inicio = datetime('now') || '-06:00' WHERE id IN (3, 4)")
        db.marcar_enviados("lecturas", [1, 3])
        db.marcar_enviados("riegos", [1, 3])

        self.assertEqual(db.limpiar(7, 30), {"fotos": 1, "lecturas": 1, "riegos": 1})

        self.assertFalse(os.path.exists(vieja_subida))
        self.assertTrue(os.path.exists(vieja_sin_subir))
        self.assertTrue(os.path.exists(nueva_subida))
        self.assertEqual([f[0] for f in self.sql("SELECT ruta FROM fotos ORDER BY id")],
                         [vieja_sin_subir, nueva_subida])
        self.assertEqual([f[0] for f in self.sql("SELECT id FROM lecturas")], [2, 3, 4])
        self.assertEqual([f[0] for f in self.sql("SELECT id FROM riegos")], [2, 3, 4])

    def test_foto_que_ya_no_existe_igual_se_quita_de_la_base(self):
        db = self.abrir()
        ruta = self.foto(db, "borrada.jpg", 10, True)
        os.remove(ruta)
        self.assertEqual(db.limpiar(7, 30)["fotos"], 1)
        self.assertEqual(self.sql("SELECT COUNT(*) FROM fotos"), [(0,)])

    def test_marcar_foto_subida(self):
        db = self.abrir()
        ruta = self.foto(db, "a.jpg", 0, False)
        with mock.patch.object(main, "BaseLocal", lambda: BaseLocal(self.ruta)):
            main.marcar_foto_subida(ruta)
        self.assertEqual(self.sql("SELECT enviado FROM fotos"), [(1,)])


if __name__ == "__main__":
    unittest.main()
