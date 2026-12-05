"""Sube las fotos de la cámara a la API (POST /api/Fotos) para que la app vea la última.

Usa solo la librería estándar (urllib). Necesita en el .env:
    TELEMETRIA_API_URL=https://api-invernadero-kevin.azurewebsites.net
    TELEMETRIA_API_KEY=<la misma API key que usa la Function>
Sin esas variables no sube nada (la foto se queda guardada en la Raspberry, como antes).

Si no hay internet la foto se queda con enviado = 0 y reintentar_pendientes la sube después.
"""
import threading
import urllib.error
import urllib.request
import uuid
from pathlib import Path

import config

TIMEOUT_S = 30
# Una foto recién tomada puede estar subiéndose en su propio hilo: el reintento solo toma las de más edad
EDAD_MIN_REINTENTO_S = 2 * TIMEOUT_S + 30
# Rechazos que no se arreglan reintentando (foto vacía, muy grande o que no es JPG/PNG)
RECHAZO_DEFINITIVO = (400, 413, 415, 422)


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
    return _subir(ruta, fecha_utc) == "ok"


# "ok", "sin_red" (no hubo conexión o la API está caída: se reintenta) o "rechazada" (no sirve reintentar)
def _subir(ruta, fecha_utc=None):
    if not configurado():
        return "sin_red"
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
        return "ok" if ok else "sin_red"
    except urllib.error.HTTPError as e:
        print(f"!! La API no guardó la foto {ruta} ({e.code})")
        return "rechazada" if e.code in RECHAZO_DEFINITIVO else "sin_red"
    except FileNotFoundError:
        print(f"!! La foto {ruta} ya no existe")
        return "rechazada"
    except (OSError, urllib.error.URLError) as e:
        print(f"!! No se pudo subir la foto {ruta}: {e}")
        return "sin_red"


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


_reintentando = threading.Lock()


# Sube, de la más vieja a la más nueva, las fotos que se quedaron sin subir (enviado = 0) por falta de
# internet. db es una BaseLocal de este hilo. Se detiene al primer error de red (se reintenta en la
# siguiente vuelta); una foto que la API rechaza o que ya no existe se marca para no reintentarla siempre.
# Devuelve cuántas se subieron.
def reintentar_pendientes(db, limite=20, edad_min_s=EDAD_MIN_REINTENTO_S):
    if not configurado() or not _reintentando.acquire(blocking=False):
        return 0
    try:
        subidas = 0
        for foto in db.fotos_pendientes(edad_min_s, limite):
            resultado = _subir(foto["ruta"], foto["fecha"])
            if resultado == "sin_red":
                break
            db.marcar_foto_subida(foto["ruta"])
            if resultado == "ok":
                subidas += 1
            else:
                print(f"!! La foto {foto['ruta']} no se pudo subir y no se reintentará")
        return subidas
    finally:
        _reintentando.release()


# Lo mismo en otro hilo (con su propia conexión a la base: sqlite no la comparte entre hilos)
def reintentar_en_segundo_plano(abrir_db):
    def trabajo():
        db = abrir_db()
        try:
            n = reintentar_pendientes(db)
            if n:
                print(f">> {n} fotos pendientes subidas a la nube")
        except Exception as e:
            print(f"!! No se pudieron reintentar las fotos pendientes: {e}")
        finally:
            db.cerrar()

    if configurado():
        threading.Thread(target=trabajo, daemon=True).start()
