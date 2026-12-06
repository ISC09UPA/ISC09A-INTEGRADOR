"""Captura y consulta al backend. No importa GPIO ni activa motores."""
import time
from contextlib import closing
import sqlite3

class ErrorReconocimiento(RuntimeError):
    """Error HTTP del backend con mensaje fijo que se puede mostrar sin secretos."""
    pass


CLASES = {"perro": "PERRO", "gato": "GATO", "conejo": "CONEJO"}

def capturar_cuatro(capturar, intervalo=0.35, reloj=time.monotonic, esperar=time.sleep):
    fotos = []
    inicio = reloj()
    for i in range(4):
        esperar(max(0, inicio + i * intervalo - reloj()))
        fotos.append(capturar())
    return fotos

def reconocer(api_url, clave, dispositivo, fotos, enviar=None):
    if enviar is None:
        import requests
        enviar = requests.post
    respuesta = enviar(api_url.rstrip("/") + "/api/iot/recognitions",
        headers={"x-device-key": clave}, data={"deviceId": dispositivo},
        files=[("images", (f"{i}.jpg", foto, "image/jpeg")) for i, foto in enumerate(fotos)], timeout=150)
    if not respuesta.ok:
        mensajes = {401: "El backend rechazó la clave del dispositivo.", 409: "Vincula el alimentador desde la app.",
                    429: "Hay una identificación en curso. Intenta después.", 503: "Falta configurar un servicio del backend."}
        raise ErrorReconocimiento(mensajes.get(respuesta.status_code, "No se pudo identificar la mascota en el backend."))
    resultado = respuesta.json()
    # El servidor confirma 3/4 con promedio >=90%; si no, pet viene vacío.
    if resultado.get("pet") not in CLASES:
        resultado["pet"] = None
    return resultado

def reservar_comando(ruta, comando_id):
    # Guardar antes de ejecutar: una reentrega no mueve otra vez el servo.
    # Si hay un apagón después de reservar, se revisa el resultado; no se reintenta automáticamente.
    with closing(sqlite3.connect(ruta)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS comandos (id TEXT PRIMARY KEY)")
        return db.execute("INSERT OR IGNORE INTO comandos VALUES (?)", (comando_id,)).rowcount == 1
