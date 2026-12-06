"""La Raspberry pide una identificación; la laptop captura y consulta al backend."""
import argparse
import hmac
import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE.parent / 'Codigos_raps'))
from reconocimiento import reconocer, ErrorReconocimiento
from camara_remota import validar_resultado
from configuracion import leer_env


class ErrorCamara(RuntimeError):
    pass


def capturar_fotos(indice=0, cv=None, reloj=time.monotonic):
    if cv is None:
        import cv2 as cv
    camara = cv.VideoCapture(indice)
    try:
        if not camara.isOpened():
            raise ErrorCamara('No se pudo abrir la cámara; revisa permisos, CAMERA_INDEX y otras aplicaciones.')
        camara.set(cv.CAP_PROP_FRAME_WIDTH, 640)
        camara.set(cv.CAP_PROP_FRAME_HEIGHT, 480)
        camara.set(cv.CAP_PROP_BUFFERSIZE, 1)
        # Leer continuamente durante este lote evita elegir fotogramas viejos del búfer.
        # No hay comparación de movimiento ni consultas Azure dentro de la captura.
        fotos = []
        inicio = None
        limite = reloj() + 8
        while len(fotos) < 4:
            ok, imagen = camara.read()
            ahora = reloj()
            if not ok or ahora > limite:
                raise ErrorCamara('La cámara no entregó imágenes nuevas a tiempo.')
            if inicio is None:
                inicio = ahora
            if ahora >= inicio + len(fotos) * .35:
                ok, jpeg = cv.imencode('.jpg', imagen, [cv.IMWRITE_JPEG_QUALITY, 85])
                if not ok:
                    raise ErrorCamara('No se pudo preparar una imagen de la cámara.')
                fotos.append(jpeg.tobytes())
        return fotos, reloj() - inicio
    finally:
        camara.release()


def mostrar_resultado(resultado):
    mascota = resultado['pet']
    if mascota:
        print(f"Mascota confirmada: {mascota} ({resultado['confidence']:.1%}, {resultado['matches']}/4).", flush=True)
    else:
        print('No se detecta ninguna mascota confirmada.', flush=True)


class Identificador:
    def __init__(self, config, capturar=capturar_fotos, consultar=reconocer):
        self.config = config
        self.capturar = capturar
        self.consultar = consultar
        self.ocupada = threading.Lock()

    def identificar(self):
        fotos, duracion = self.capturar(int(self.config.get('CAMERA_INDEX', '0')))
        print(f'4 imágenes capturadas en {duracion:.2f} s. Consultando Azure...', flush=True)
        try:
            respuesta = self.consultar(self.config['API_URL'], self.config['DEVICE_KEY'], self.config['DEVICE_ID'], fotos)
        except RuntimeError:
            raise
        except Exception:
            raise RuntimeError('No se pudo consultar el backend.') from None
        resultado = validar_resultado(respuesta)
        mostrar_resultado(resultado)
        return resultado


def crear_servidor(host, puerto, identificador):
    config = identificador.config
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass  # El servidor no registra headers, cuerpos ni claves.

        def responder(self, estado, datos):
            cuerpo = json.dumps(datos).encode()
            self.send_response(estado)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(cuerpo)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            try:
                self.wfile.write(cuerpo)
            except (BrokenPipeError, ConnectionResetError):
                pass  # Un cliente que se desconectó no debe generar un traceback.

        def do_GET(self):
            self.responder(405, {'error': 'La cámara se activa mediante una solicitud de la Raspberry.'})

        def do_POST(self):
            if self.path != '/reconocer':
                return self.responder(404, {'error': 'Ruta no encontrada.'})
            dado = self.headers.get('X-Camera-Token', '')
            esperado = config.get('CAMERA_TOKEN', '')
            if not esperado or not hmac.compare_digest(dado.encode(), esperado.encode()):
                return self.responder(401, {'error': 'Acceso a cámara no autorizado.'})
            try:
                largo = int(self.headers.get('Content-Length', '0'))
                if not 0 < largo <= 1024:
                    raise ValueError
                self.connection.settimeout(5)
                datos = json.loads(self.rfile.read(largo))
                if not isinstance(datos, dict) or datos.get('dispositivo') != config['DEVICE_ID']:
                    raise ValueError
            except (ValueError, OSError):
                return self.responder(400, {'error': 'Solicitud de dispositivo inválida.'})
            if not identificador.ocupada.acquire(blocking=False):
                return self.responder(409, {'error': 'Hay una identificación en curso.'})
            try:
                print('La Raspberry solicitó identificar. Activando cámara de laptop...', flush=True)
                self.responder(200, identificador.identificar())
            except ErrorCamara:
                print('No se pudo usar la cámara. Revisa permisos, CAMERA_INDEX y otras aplicaciones.', flush=True)
                self.responder(503, {'error': 'Cámara no disponible.'})
            except ErrorReconocimiento as error:
                # Son mensajes fijos de reconocimiento.py, nunca el cuerpo privado de Azure.
                print('Backend: ' + str(error), flush=True)
                self.responder(502, {'error': 'El backend rechazó la identificación.'})
            except RuntimeError:
                print('No se completó la identificación. Revisa cámara, internet y vinculación del dispositivo.', flush=True)
                self.responder(502, {'error': 'No se pudo capturar o consultar el backend.'})
            except Exception:
                print('Fallo de cámara o conexión. No se devuelve una identificación.', flush=True)
                self.responder(503, {'error': 'Cámara o conexión no disponible.'})
            finally:
                identificador.ocupada.release()
    return ThreadingHTTPServer((host, puerto), Handler)


def main():
    parser = argparse.ArgumentParser(description='Respaldo del alimentador con cámara de laptop')
    parser.add_argument('--probar-camara', action='store_true', help='toma cuatro fotos sin Azure ni motor')
    parser.add_argument('--probar', action='store_true', help='identifica una vez sin necesitar la Raspberry ni accionar motor')
    args = parser.parse_args()
    config = {**leer_env(BASE / '.env'), **os.environ}
    if args.probar_camara:
        try:
            fotos, duracion = capturar_fotos(int(config.get('CAMERA_INDEX', '0')))
            print(f'Cámara lista: {len(fotos)} fotos en {duracion:.2f} s; sin enviar a Azure ni guardar imágenes.')
            return 0
        except Exception:
            print('No se pudo probar la cámara. Revisa permisos, CAMERA_INDEX y que ninguna otra app la esté usando.')
            return 1
    if any(not config.get(k) for k in ('API_URL', 'DEVICE_ID', 'DEVICE_KEY', 'CAMERA_TOKEN')):
        print('Falta RespaldoLaptop/.env. Ejecuta primero preparar_respaldo.py; no pegues claves en el código.')
        return 1
    if not config['API_URL'].startswith('https://'):
        print('API_URL debe ser la URL HTTPS del backend Azure.')
        return 1
    identificador = Identificador(config)
    if args.probar:
        try:
            identificador.identificar()
            return 0
        except Exception:
            print('No se pudo identificar. Revisa cámara, internet, configuración y dispositivo vinculado en la app.')
            return 1
    try:
        servidor = crear_servidor(config.get('CAMERA_HOST', '0.0.0.0'), int(config.get('CAMERA_PORT', '8787')), identificador)
    except (OSError, ValueError):
        print('No se pudo iniciar el servidor. Revisa CAMERA_HOST, CAMERA_PORT y si ya está abierto en otra terminal.')
        return 1
    print('Respaldo listo. Esperando al infrarrojo de la Raspberry; la cámara aún está cerrada.', flush=True)
    print('La laptop no controla el motor. Ctrl+C para salir.', flush=True)
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        print('\nRespaldo detenido.')
    finally:
        servidor.server_close()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
