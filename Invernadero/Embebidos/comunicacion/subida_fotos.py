"""Sube las fotos de la cámara a la API (POST /api/Fotos) para que la app vea la última.

Usa solo la librería estándar (urllib). Necesita en el .env:
    TELEMETRIA_API_URL=https://api-invernadero-kevin.azurewebsites.net
    TELEMETRIA_API_KEY=<la misma API key que usa la Function>
Sin esas variables no sube nada (la foto se queda guardada en la Raspberry, como antes).
"""
import threading
import urllib.error
import urllib.request
import uuid
from pathlib import Path

import config

TIMEOUT_S = 30


def configurado():
    return bool(config.TELEMETRIA_API_URL and config.TELEMETRIA_API_KEY)


# Arma el cuerpo multipart/form-data con los campos de texto y la foto
def armar_multipart(campos, nombre_archivo, contenido, tipo="image/jpeg"):
    limite = uuid.uuid4().hex
    partes = []
    for nombre, valor in campos.items():
        partes.append(
            f'--{limite}\r\nContent-Disposition: form-data; name="{nombre}"\r\n\r\n{valor}\r\n'.encode())
    partes.append(
        (f'--{limite}\r\nContent-Disposition: form-data; name="foto"; filename="{nombre_archivo}"\r\n'
         f"Content-Type: {tipo}\r\n\r\n").encode() + contenido + b"\r\n")
    partes.append(f"--{limite}--\r\n".encode())
    return b"".join(partes), f"multipart/form-data; boundary={limite}"


# Sube una foto; devuelve True si la API la guardó. Nunca lanza: si falla, el riego sigue.
def subir_foto(ruta, fecha_utc=None):
    if not configurado():
        return False
    try:
        ruta = Path(ruta)
        campos = {"invernaderoId": config.INVERNADERO_ID}
        if fecha_utc:
            campos["fechaHora"] = fecha_utc
        cuerpo, tipo = armar_multipart(campos, ruta.name, ruta.read_bytes())
        solicitud = urllib.request.Request(
            config.TELEMETRIA_API_URL.rstrip("/") + "/api/Fotos", data=cuerpo, method="POST",
            headers={"Content-Type": tipo, "X-Api-Key": config.TELEMETRIA_API_KEY})
        with urllib.request.urlopen(solicitud, timeout=TIMEOUT_S) as respuesta:
            ok = 200 <= respuesta.status < 300
        print(f">> Foto subida a la nube: {ruta.name}" if ok else f"!! La API no guardó la foto ({respuesta.status})")
        return ok
    except (OSError, urllib.error.URLError) as e:
        print(f"!! No se pudo subir la foto {ruta}: {e}")
        return False


# Sube en otro hilo para no frenar el control de riego. al_subir(ruta) se llama (en ese hilo)
# si la API guardó la foto; sirve para marcarla como subida y poder borrarla después.
def subir_en_segundo_plano(ruta, fecha_utc=None, al_subir=None):
    if configurado():
        threading.Thread(target=_subir_y_avisar, args=(ruta, fecha_utc, al_subir), daemon=True).start()


def _subir_y_avisar(ruta, fecha_utc, al_subir):
    if subir_foto(ruta, fecha_utc) and al_subir:
        try:
            al_subir(ruta)
        except Exception as e:
            print(f"!! No se pudo marcar la foto {ruta} como subida: {e}")
