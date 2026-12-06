"""Cliente de la cámara de respaldo. No importa GPIO ni abre una cámara."""
import json
import math
import uuid
from urllib.parse import urlsplit


def validar_resultado(datos):
    if not isinstance(datos, dict):
        raise RuntimeError('La laptop devolvió una respuesta inválida.')
    try:
        identificador = str(uuid.UUID(datos['id']))
        confianza = datos['confidence']
        coincidencias = datos['matches']
        total = datos['total_images']
        mascota = datos['pet']
        if (type(confianza) not in (int, float) or not math.isfinite(confianza)
                or not 0 <= confianza <= 1 or type(coincidencias) is not int
                or not 0 <= coincidencias <= 4 or type(total) is not int or total != 4
                or mascota not in (None, 'perro', 'gato', 'conejo')):
            raise ValueError
        if mascota is not None and (coincidencias < 3 or confianza < .90):
            raise ValueError
    except (KeyError, ValueError, TypeError, AttributeError):
        raise RuntimeError('La laptop no devolvió una confirmación válida del backend.') from None
    return dict(id=identificador, pet=mascota, confidence=confianza,
                matches=coincidencias, total_images=total)


def reconocer_con_laptop(url, clave, dispositivo, enviar=None):
    import requests
    origen = urlsplit(url)
    if (origen.scheme not in ('http', 'https') or not origen.hostname
            or origen.username or origen.password or origen.query or origen.fragment
            or origen.path not in ('', '/') or not clave):
        raise RuntimeError('Configura CAMERA_LAPTOP_URL y CAMERA_TOKEN en el archivo de respaldo.')
    try:
        with requests.Session() as sesion:
            # La solicitud de cámara permanece en la red local, aunque haya un proxy del sistema.
            sesion.trust_env = False
            with (enviar or sesion.post)(url.rstrip('/') + '/reconocer',
                    json={'dispositivo': dispositivo}, headers={'X-Camera-Token': clave},
                    timeout=(3, 180), stream=True, allow_redirects=False) as response:
                if response.status_code != 200:
                    mensajes = {401: 'La laptop rechazó CAMERA_TOKEN; revisa los dos archivos privados.',
                        400: 'Revisa DEVICE_ID: debe ser el mismo en laptop y Raspberry.',
                        409: 'La cámara de la laptop está ocupada con otra identificación.',
                        503: 'La cámara de la laptop no está disponible.',
                        502: 'La laptop no pudo consultar Azure. Revisa su terminal y la vinculación en la app.'}
                    raise RuntimeError(mensajes.get(response.status_code, 'La laptop no pudo completar la identificación.'))
                contenido = bytearray()
                for bloque in response.iter_content(16384):
                    contenido.extend(bloque)
                    if len(contenido) > 65536:
                        raise RuntimeError('La respuesta de la laptop es demasiado grande.')
                return validar_resultado(json.loads(contenido))
    except (requests.RequestException, OSError):
        raise RuntimeError('No se pudo contactar la laptop. Revisa servidor, IP, red y firewall.') from None
    except (ValueError, UnicodeError):
        raise RuntimeError('La laptop devolvió una respuesta inválida.') from None
