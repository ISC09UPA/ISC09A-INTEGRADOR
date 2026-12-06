import os, time
from datetime import datetime
import cv2
import config

class Camara:
    def __init__(self, indice=0):
        os.makedirs(config.CARPETA_FOTOS, exist_ok=True)
        self._cam = cv2.VideoCapture(indice)
        if not self._cam.isOpened():
            raise RuntimeError("No se pudo abrir la webcam")
        self._cam.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
        self._cam.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
        time.sleep(1)

    def tomar_foto(self):
        for _ in range(5):
            self._cam.read()
        ok, frame = self._cam.read()
        if not ok:
            raise RuntimeError("La webcam no devolvió imagen")
        ruta = os.path.join(config.CARPETA_FOTOS, datetime.now().strftime("planta_%Y%m%d_%H%M%S.jpg"))
        cv2.imwrite(ruta, frame)
        return ruta

    def cerrar(self):
        self._cam.release()

