import sqlite3
from datetime import datetime
from pathlib import Path

import config

# Cómo puede terminar un riego. Si se agrega uno, la base existente se migra sola al abrirla.
MOTIVOS_FIN = ("humedad_objetivo", "tiempo_maximo", "sin_agua", "detenido", "volumen_entregado")

# Tabla riegos aparte: se usa también para reconstruirla al migrar ({nombre} = riegos o riegos_nueva)
TABLA_RIEGOS = """
CREATE TABLE IF NOT EXISTS {nombre} (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    inicio         TEXT    NOT NULL,
    fin            TEXT    NOT NULL,
    duracion_s     REAL    NOT NULL,
    agua_ml        REAL    NOT NULL,
    tipo           TEXT    NOT NULL CHECK (tipo IN ('automatico', 'manual')),
    motivo_fin     TEXT    NOT NULL CHECK (motivo_fin IN (%s)),
    humedad_inicio INTEGER,
    humedad_fin    INTEGER,
    enviado        INTEGER NOT NULL DEFAULT 0 CHECK (enviado IN (0, 1))
);
""" % ", ".join(f"'{m}'" for m in MOTIVOS_FIN)
COLUMNAS_RIEGOS = ("id, inicio, fin, duracion_s, agua_ml, tipo, motivo_fin, humedad_inicio, humedad_fin, enviado")

# Tablas de la base: lecturas, riegos y fotos
ESQUEMA = TABLA_RIEGOS.format(nombre="riegos") + """
CREATE TABLE IF NOT EXISTS lecturas (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    fecha          TEXT    NOT NULL,          -- ISO 8601 con zona horaria
    humedad        INTEGER,                   -- %; NULL si falló el sensor
    temperatura    REAL,                      -- °C; NULL si falló el DHT11
    humedad_aire   REAL,                      -- %; NULL si falló el DHT11
    luz            REAL,                      -- lux; NULL si falló el BH1750
    nivel          INTEGER,                   -- %; NULL si solo hay flotador
    flotador_vacio INTEGER NOT NULL CHECK (flotador_vacio IN (0, 1)),
    caudal_lmin    REAL    NOT NULL,
    bomba          INTEGER NOT NULL CHECK (bomba IN (0, 1)),
    ventilador     INTEGER NOT NULL CHECK (ventilador IN (0, 1)),
    lampara        INTEGER CHECK (lampara IN (0, 1)),  -- NULL en filas de antes de la lámpara
    enviado        INTEGER NOT NULL DEFAULT 0 CHECK (enviado IN (0, 1))
);

CREATE TABLE IF NOT EXISTS fotos (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    fecha          TEXT    NOT NULL,
    ruta           TEXT    NOT NULL,
    enviado        INTEGER NOT NULL DEFAULT 0 CHECK (enviado IN (0, 1))
);

CREATE INDEX IF NOT EXISTS idx_lecturas_pendientes ON lecturas (id) WHERE enviado = 0;
CREATE INDEX IF NOT EXISTS idx_riegos_pendientes   ON riegos (id)   WHERE enviado = 0;
CREATE INDEX IF NOT EXISTS idx_fotos_pendientes    ON fotos (id)    WHERE enviado = 0;
"""

# Tablas permitidas
TABLAS = ("lecturas", "riegos", "fotos")


# Fecha y hora actual en texto
def fecha_actual():
    return datetime.now().astimezone().isoformat(timespec="seconds")


# Base de datos local
class BaseLocal:
    # Abre la base y crea las tablas si no existen
    def __init__(self, ruta=config.RUTA_DB_LOCAL):
        self._conexion = sqlite3.connect(ruta)
        self._conexion.row_factory = sqlite3.Row
        self._conexion.execute("PRAGMA journal_mode=WAL")  # aguanta mejor un corte de luz
        self._conexion.executescript(ESQUEMA)
        # Bases creadas antes de guardar la humedad del aire: se agrega la columna
        columnas = [c["name"] for c in self._conexion.execute("PRAGMA table_info(lecturas)")]
        if "humedad_aire" not in columnas:
            with self._conexion:
                self._conexion.execute("ALTER TABLE lecturas ADD COLUMN humedad_aire REAL")
        # Bases creadas antes de controlar la lámpara
        if "lampara" not in columnas:
            with self._conexion:
                self._conexion.execute(
                    "ALTER TABLE lecturas ADD COLUMN lampara INTEGER CHECK (lampara IN (0, 1))")
        self._migrar_motivos_riego()

    # Bases creadas antes de un motivo_fin nuevo (p. ej. "volumen_entregado"): SQLite no deja cambiar
    # un CHECK, así que se reconstruye la tabla riegos con las mismas filas (incluido "enviado").
    def _migrar_motivos_riego(self):
        sql = self._conexion.execute(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'riegos'").fetchone()["sql"]
        if all(f"'{motivo}'" in sql for motivo in MOTIVOS_FIN):
            return
        try:
            self._conexion.execute("BEGIN")
            self._conexion.execute("DROP TABLE IF EXISTS riegos_nueva")
            self._conexion.execute(TABLA_RIEGOS.format(nombre="riegos_nueva"))
            self._conexion.execute(f"INSERT INTO riegos_nueva ({COLUMNAS_RIEGOS})"
                                   f" SELECT {COLUMNAS_RIEGOS} FROM riegos")
            self._conexion.execute("DROP TABLE riegos")
            self._conexion.execute("ALTER TABLE riegos_nueva RENAME TO riegos")
            self._conexion.execute(
                "CREATE INDEX IF NOT EXISTS idx_riegos_pendientes ON riegos (id) WHERE enviado = 0")
            self._conexion.commit()
        except Exception:
            self._conexion.rollback()
            raise
        print(">> Base local: tabla riegos actualizada con los motivos nuevos")

    # Guarda una lectura de sensores
    def guardar_lectura(self, humedad, temperatura, luz, nivel, flotador_vacio, caudal_lmin,
                        bomba, ventilador, humedad_aire=None, lampara=None):
        with self._conexion:
            self._conexion.execute(
                "INSERT INTO lecturas (fecha, humedad, temperatura, humedad_aire, luz, nivel,"
                " flotador_vacio, caudal_lmin, bomba, ventilador, lampara)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (fecha_actual(), humedad, temperatura, humedad_aire, luz, nivel,
                 int(flotador_vacio), caudal_lmin, int(bomba), int(ventilador),
                 None if lampara is None else int(lampara)))

    # Guarda un riego terminado
    def guardar_riego(self, inicio, duracion_s, agua_ml, manual, motivo_fin,
                      humedad_inicio, humedad_fin):
        with self._conexion:
            self._conexion.execute(
                "INSERT INTO riegos (inicio, fin, duracion_s, agua_ml, tipo, motivo_fin,"
                " humedad_inicio, humedad_fin) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (inicio, fecha_actual(), round(duracion_s, 1), round(agua_ml, 1),
                 "manual" if manual else "automatico", motivo_fin, humedad_inicio, humedad_fin))

    # Guarda la ruta de una foto
    def guardar_foto(self, ruta):
        with self._conexion:
            self._conexion.execute("INSERT INTO fotos (fecha, ruta) VALUES (?, ?)",
                                   (fecha_actual(), str(ruta)))

    # Fotos que no se han subido (de la más vieja a la más nueva), con al menos edad_min_s segundos
    def fotos_pendientes(self, edad_min_s=0, limite=20):
        filas = self._conexion.execute(
            "SELECT id, fecha, ruta FROM fotos WHERE enviado = 0"
            " AND julianday(fecha) <= julianday('now', ?) ORDER BY id LIMIT ?",
            (f"-{int(edad_min_s)} seconds", limite))
        return [dict(fila) for fila in filas]

    # Marca una foto como subida a la nube (ya se puede borrar de la Raspberry al limpiar)
    def marcar_foto_subida(self, ruta):
        with self._conexion:
            self._conexion.execute("UPDATE fotos SET enviado = 1 WHERE ruta = ?", (str(ruta),))

    # Borra lo viejo que ya está en la nube: fotos (archivo y fila) de más de dias_fotos y
    # lecturas/riegos de más de dias_datos. Lo que no se ha enviado no se borra nunca.
    # Devuelve {"fotos": n, "lecturas": n, "riegos": n}.
    def limpiar(self, dias_fotos, dias_datos):
        fotos = self._conexion.execute(
            "SELECT id, ruta FROM fotos WHERE enviado = 1 AND julianday(fecha) < julianday('now', ?)",
            (f"-{dias_fotos} days",)).fetchall()
        borradas = []
        for foto in fotos:
            try:
                Path(foto["ruta"]).unlink()
            except FileNotFoundError:
                pass  # ya no estaba: igual se quita la fila
            except OSError as e:
                print(f"!! No se pudo borrar la foto {foto['ruta']}: {e}")
                continue
            borradas.append((foto["id"],))
        limite = (f"-{dias_datos} days",)
        with self._conexion:
            self._conexion.executemany("DELETE FROM fotos WHERE id = ?", borradas)
            lecturas = self._conexion.execute(
                "DELETE FROM lecturas WHERE enviado = 1 AND julianday(fecha) < julianday('now', ?)",
                limite).rowcount
            riegos = self._conexion.execute(
                "DELETE FROM riegos WHERE enviado = 1 AND julianday(inicio) < julianday('now', ?)",
                limite).rowcount
        return {"fotos": len(borradas), "lecturas": lecturas, "riegos": riegos}

    # Devuelve las filas que faltan por enviar a la nube
    def pendientes(self, tabla, limite=100):
        _validar(tabla)
        filas = self._conexion.execute(
            f"SELECT * FROM {tabla} WHERE enviado = 0 ORDER BY id LIMIT ?", (limite,))
        return [dict(fila) for fila in filas]

    # Marca filas como ya enviadas
    def marcar_enviados(self, tabla, ids):
        _validar(tabla)
        with self._conexion:
            self._conexion.executemany(f"UPDATE {tabla} SET enviado = 1 WHERE id = ?",
                                       [(id_,) for id_ in ids])

    # Devuelve las últimas filas guardadas
    def ultimas(self, tabla, cantidad=10):
        _validar(tabla)
        filas = self._conexion.execute(f"SELECT * FROM {tabla} ORDER BY id DESC LIMIT ?",
                                       (cantidad,))
        return [dict(fila) for fila in filas]

    # Cierra la base de datos
    def cerrar(self):
        self._conexion.close()


# Revisa que el nombre de tabla sea válido
def _validar(tabla):
    if tabla not in TABLAS:  # el nombre va dentro del SQL, así que solo se aceptan las conocidas
        raise ValueError(f"tabla desconocida: {tabla}")
