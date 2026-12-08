"""Cámara del invernadero: webcam USB con OpenCV (cv2.VideoCapture).

La cámara se abre solo para cada foto y se libera al terminar (no se queda ocupada). Si OpenCV no está instalado
se usa el módulo de cámara de la Raspberry (picamera2) como alternativa.

Instalar OpenCV en la Pi:  sudo apt install python3-opencv
Ver el índice de la webcam: ls /dev/video*   (/dev/video0 → CAMARA_INDICE = 0)
"""
import threading
from datetime import datetime
from pathlib import Path

import config

try:
    import cv2
except ImportError:  # sin OpenCV: se intenta picamera2
    cv2 = None


class CamaraNoDisponible(Exception):
    """No se pudo abrir la cámara o no dio imagen. El riego sigue; solo no hay foto."""


def _nombre_foto(carpeta):
    return Path(carpeta) / f"{datetime.now():%Y%m%d_%H%M%S}.jpg"


class Camara:
    """Webcam USB con OpenCV. abrir se puede cambiar en las pruebas (por defecto cv2.VideoCapture)."""

    def __init__(self, carpeta=config.CARPETA_FOTOS, indice=config.CAMARA_INDICE,
                 resolucion=config.FOTO_RESOLUCION, abrir=None):
        if abrir is None and cv2 is None:
            raise CamaraNoDisponible("OpenCV no está instalado (sudo apt install python3-opencv)")
        self._carpeta = Path(carpeta)
        self._carpeta.mkdir(parents=True, exist_ok=True)
        self._indice = indice
        self._resolucion = resolucion
        self._abrir = abrir or cv2.VideoCapture
        self._candado = threading.Lock()  # la foto automática y el comando tomar_foto no abren la cámara a la vez

    # Abre la webcam, descarta los primeros cuadros (sale oscura al arrancar), guarda uno y la libera
    def tomar_foto(self):
        with self._candado:
            captura = self._abrir(self._indice)
            try:
                if not captura.isOpened():
                    raise CamaraNoDisponible(
                        f"No se pudo abrir la webcam /dev/video{self._indice} (CAMARA_INDICE = {self._indice}). "
                        "Revisa que esté conectada y el índice con: ls /dev/video*")
                ancho, alto = self._resolucion
                captura.set(_PROP_ANCHO, ancho)
                captura.set(_PROP_ALTO, alto)
                for _ in range(config.CUADROS_DESCARTADOS):
                    captura.read()
                ok, cuadro = captura.read()
                if not ok or cuadro is None:
                    raise CamaraNoDisponible(f"La webcam /dev/video{self._indice} no entregó imagen")
                ruta = _nombre_foto(self._carpeta)
                if not self._guardar(ruta, cuadro):
                    raise CamaraNoDisponible(f"No se pudo guardar la foto en {ruta}")
                return ruta
            finally:
                captura.release()

    @staticmethod
    def _guardar(ruta, cuadro):
        return cv2.imwrite(str(ruta), cuadro)

    # Nada que apagar: la cámara se libera después de cada foto
    def cerrar(self):
        pass


# Propiedades de OpenCV para la resolución (los mismos números que cv2.CAP_PROP_FRAME_WIDTH/HEIGHT)
_PROP_ANCHO = 3
_PROP_ALTO = 4


class CamaraPi:
    """Alternativa sin OpenCV: módulo de cámara de la Raspberry (conector CSI) con picamera2."""

    def __init__(self, carpeta=config.CARPETA_FOTOS):
        from picamera2 import Picamera2

        self._carpeta = Path(carpeta)
        self._carpeta.mkdir(parents=True, exist_ok=True)
        self._candado = threading.Lock()
        self._camara = Picamera2()
        self._camara.configure(
            self._camara.create_still_configuration(main={"size": config.FOTO_RESOLUCION}))
        self._camara.start()

    def tomar_foto(self):
        with self._candado:
            ruta = _nombre_foto(self._carpeta)
            self._camara.capture_file(str(ruta))
            return ruta

    def cerrar(self):
        self._camara.stop()
        self._camara.close()


# La cámara que se puede usar: webcam con OpenCV; sin OpenCV, picamera2. Lanza CamaraNoDisponible si no hay ninguna.
def crear_camara():
    if cv2 is not None:
        return Camara()
    try:
        return CamaraPi()
    except ImportError:
        raise CamaraNoDisponible(
            "No está instalado OpenCV (webcam USB): sudo apt install python3-opencv") from None
    except Exception as e:
        raise CamaraNoDisponible(f"OpenCV no está instalado y picamera2 no pudo abrir la cámara: {e}") from e
