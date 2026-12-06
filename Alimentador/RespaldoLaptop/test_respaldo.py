import ast
from contextlib import redirect_stdout
import io
import json
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from urllib.request import Request, urlopen

BASE = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE))
sys.path.insert(0, str(BASE.parent / 'Codigos_raps'))
from camara_laptop import capturar_fotos, Identificador, crear_servidor, ErrorCamara
from reconocimiento import ErrorReconocimiento
from camara_remota import reconocer_con_laptop, validar_resultado
from configuracion import guardar_env, leer_env
from preparar_respaldo import preparar

RESULTADO = {'id': 'a0b38ce1-f9ab-430a-b78c-28ac0c6e2a53', 'pet': 'perro',
             'confidence': .96, 'matches': 4, 'total_images': 4}
CONFIG = {'API_URL': 'https://example.invalid', 'DEVICE_ID': 'alimentador-01',
          'DEVICE_KEY': 'clave-backend-solo-prueba', 'CAMERA_TOKEN': 'clave-camara-solo-prueba'}


class PruebasCamara(unittest.TestCase):
    def test_captura_cuatro_imagenes_frescas_y_libera_camara(self):
        tiempo = [0.0]
        class Captura:
            numero = 0
            liberada = False
            def isOpened(self): return True
            def set(self, *args): pass
            def read(self):
                tiempo[0] += .05
                self.numero += 1
                return True, self.numero
            def release(self): self.liberada = True
        cap = Captura()
        class JPEG:
            def __init__(self, frame): self.frame = frame
            def tobytes(self): return bytes([self.frame])
        class CV:
            CAP_PROP_FRAME_WIDTH=1; CAP_PROP_FRAME_HEIGHT=2; CAP_PROP_BUFFERSIZE=3; IMWRITE_JPEG_QUALITY=4
            def VideoCapture(self, indice): return cap
            def imencode(self, tipo, frame, parametros): return True, JPEG(frame)
        fotos, duracion = capturar_fotos(cv=CV(), reloj=lambda: tiempo[0])
        self.assertEqual(len(set(fotos)), 4)
        self.assertGreater(fotos[-1][0] - fotos[0][0], 10)
        self.assertGreaterEqual(duracion, 1.05)
        self.assertLess(duracion, 1.15)
        self.assertTrue(cap.liberada)

    def test_error_de_camara_no_deja_el_dispositivo_abierto(self):
        class Captura:
            liberada = False
            def isOpened(self): return False
            def release(self): self.liberada = True
        cap = Captura()
        class CV:
            def VideoCapture(self, indice): return cap
        with self.assertRaises(RuntimeError): capturar_fotos(cv=CV())
        self.assertTrue(cap.liberada)


class PruebasRed(unittest.TestCase):
    def setUp(self):
        self.llamadas = []
        self.resultado = dict(RESULTADO)
        def capturar(indice):
            self.llamadas.append(('camara', indice))
            return [b'foto-1', b'foto-2', b'foto-3', b'foto-4'], 1.05
        def consultar(url, clave, dispositivo, fotos):
            self.llamadas.append(('backend', url, clave, dispositivo, fotos))
            return self.resultado
        self.servicio = Identificador(dict(CONFIG), capturar, consultar)
        self.servidor = crear_servidor('127.0.0.1', 0, self.servicio)
        self.hilo = threading.Thread(target=self.servidor.serve_forever, kwargs={'poll_interval': .01}, daemon=True)
        self.hilo.start()
        self.url = 'http://127.0.0.1:' + str(self.servidor.server_address[1])

    def tearDown(self):
        self.servidor.shutdown(); self.servidor.server_close(); self.hilo.join(2)

    def test_recorrido_http_laptop_backend_y_respuesta_raspberry(self):
        # No usa GPIO, cámara real, credenciales reales ni llamadas externas.
        salida = io.StringIO()
        with redirect_stdout(salida):
            r = reconocer_con_laptop(self.url, CONFIG['CAMERA_TOKEN'], CONFIG['DEVICE_ID'])
        self.assertEqual(r, RESULTADO)
        self.assertEqual([x[0] for x in self.llamadas], ['camara', 'backend'])
        self.assertEqual(len(self.llamadas[1][-1]), 4)
        self.assertIn('Mascota confirmada: perro', salida.getvalue())
        self.assertNotIn(CONFIG['DEVICE_KEY'], salida.getvalue())
        self.assertNotIn(CONFIG['CAMERA_TOKEN'], salida.getvalue())

    def test_clave_incorrecta_no_abre_camara(self):
        with self.assertRaisesRegex(RuntimeError, 'CAMERA_TOKEN'):
            reconocer_con_laptop(self.url, 'incorrecta', CONFIG['DEVICE_ID'])
        self.assertEqual(self.llamadas, [])

    def test_dispositivo_incorrecto_no_abre_camara(self):
        with self.assertRaisesRegex(RuntimeError, 'DEVICE_ID'):
            reconocer_con_laptop(self.url, CONFIG['CAMERA_TOKEN'], 'otro')
        self.assertEqual(self.llamadas, [])

    def test_ocupada_no_captura_otro_lote(self):
        with self.servicio.ocupada:
            with self.assertRaisesRegex(RuntimeError, 'ocupada'):
                reconocer_con_laptop(self.url, CONFIG['CAMERA_TOKEN'], CONFIG['DEVICE_ID'])
        self.assertEqual(self.llamadas, [])

    def test_confianza_baja_no_se_devuelve_como_confirmada(self):
        self.resultado['confidence'] = .89
        with redirect_stdout(io.StringIO()):
            with self.assertRaises(RuntimeError):
                reconocer_con_laptop(self.url, CONFIG['CAMERA_TOKEN'], CONFIG['DEVICE_ID'])

    def test_sin_camara_no_consulta_azure(self):
        def no_disponible(indice): raise ErrorCamara('Cámara no disponible.')
        self.servicio.capturar = no_disponible
        with redirect_stdout(io.StringIO()):
            with self.assertRaisesRegex(RuntimeError, 'no está disponible'):
                reconocer_con_laptop(self.url, CONFIG['CAMERA_TOKEN'], CONFIG['DEVICE_ID'])
        self.assertEqual(self.llamadas, [])

    def test_error_autenticacion_backend_sin_secretos(self):
        def rechazo(*args): raise ErrorReconocimiento('El backend rechazó la clave del dispositivo.')
        self.servicio.consultar = rechazo
        salida = io.StringIO()
        with redirect_stdout(salida):
            with self.assertRaises(RuntimeError):
                reconocer_con_laptop(self.url, CONFIG['CAMERA_TOKEN'], CONFIG['DEVICE_ID'])
        self.assertIn('rechazó la clave del dispositivo', salida.getvalue())
        self.assertNotIn(CONFIG['DEVICE_KEY'], salida.getvalue())
        self.assertNotIn(CONFIG['CAMERA_TOKEN'], salida.getvalue())

    def test_no_existe_foto_publica_por_get(self):
        from urllib.error import HTTPError
        with self.assertRaises(HTTPError) as e: urlopen(self.url + '/reconocer', timeout=2)
        self.assertEqual(e.exception.code, 405)
        e.exception.close()
        self.assertEqual(self.llamadas, [])


class PruebasConfiguracionYSeguridad(unittest.TestCase):
    def test_respaldo_separado_y_motor_deshabilitado(self):
        with tempfile.TemporaryDirectory() as carpeta:
            root = Path(carpeta); (root/'Codigos_raps').mkdir(); (root/'RespaldoLaptop').mkdir()
            original = root/'Codigos_raps/.env'
            datos = {**CONFIG, 'SERVICEBUS_CONNECTION_STRING': 'solo-eventos-prueba',
                     'SERVICEBUS_COMMANDS_CONNECTION_STRING': 'solo-comandos-prueba', 'ENABLE_DISPENSER': 'true'}
            guardar_env(original, datos); antes = original.read_bytes()
            laptop, raspberry = preparar('192.168.1.50', original, root/'RespaldoLaptop')
            self.assertEqual(original.read_bytes(), antes)
            a=leer_env(laptop); b=leer_env(raspberry)
            self.assertEqual(b['ENABLE_DISPENSER'], 'false')
            self.assertEqual(b['CAMERA_SOURCE'], 'LAPTOP')
            self.assertEqual(a['CAMERA_TOKEN'], b['CAMERA_TOKEN'])
            self.assertNotIn('SERVICEBUS_CONNECTION_STRING', a)
            with self.assertRaises(ValueError): preparar('192.168.1.60', original, root/'RespaldoLaptop')
            self.assertEqual(a, leer_env(laptop))

    def test_rechaza_confirmaciones_invalidas(self):
        for cambios in ({'matches': 2}, {'confidence': float('nan')}, {'total_images': 3},
                        {'pet': 'pug'}, {'id': 'invalido'}, {'confidence': True}):
            with self.subTest(cambios=cambios), self.assertRaises(RuntimeError):
                validar_resultado({**RESULTADO, **cambios})
        self.assertEqual(validar_resultado({**RESULTADO, 'pet': None, 'matches': 2})['pet'], None)

    def test_fallo_red_no_revela_credenciales(self):
        from requests.exceptions import ConnectionError
        def fallar(*args, **kwargs): raise ConnectionError('no-mostrar-clave')
        with self.assertRaises(RuntimeError) as e:
            reconocer_con_laptop('http://192.168.1.50:8787', 'no-mostrar-clave', 'uno', enviar=fallar)
        self.assertNotIn('no-mostrar-clave', str(e.exception))

    def test_env_seleccionado_se_carga_antes_de_configurar_sin_iniciar_hardware(self):
        import os
        import runpy
        from types import SimpleNamespace
        from unittest.mock import patch
        def no_hardware(*args, **kwargs): raise AssertionError('No debe iniciar hardware al cargar configuración')
        gpio = SimpleNamespace(AngularServo=no_hardware, DistanceSensor=no_hardware, DigitalInputDevice=no_hardware)
        archivo = BASE.parent/'Codigos_raps/alimentador_inteligente.py'
        with tempfile.TemporaryDirectory() as carpeta:
            env = Path(carpeta)/'.env.prueba'
            guardar_env(env, {'CAMERA_SOURCE':'LAPTOP','API_URL':'https://example.invalid',
                            'CAMERA_LAPTOP_URL':'http://192.168.1.50:8787','CAMERA_TOKEN':'solo-prueba'})
            with patch.dict(os.environ, {}, clear=True), patch.dict(sys.modules, {'gpiozero':gpio}), \
                    patch.object(sys, 'argv', [str(archivo),'--env',str(env)]):
                modulo=runpy.run_path(str(archivo),run_name='prueba_configuracion')
            self.assertEqual(modulo['FUENTE_CAMARA'],'LAPTOP')
            self.assertEqual(modulo['CAMARA_LAPTOP_URL'],'http://192.168.1.50:8787')
            self.assertEqual(modulo['API_URL'],'https://example.invalid')
            self.assertIsNone(modulo['camara'])

    def test_raspberry_usa_laptop_y_solo_identificar_no_dispensa(self):
        archivo=BASE.parent/'Codigos_raps/alimentador_inteligente.py'
        funcion=next(x for x in ast.parse(archivo.read_text()).body if isinstance(x,ast.FunctionDef) and x.name=='identificar_con_camara')
        llamadas=[]
        def prohibido(*args): raise AssertionError('No se debe capturar en la Raspberry')
        contexto={'FUENTE_CAMARA':'LAPTOP','CAMARA_LAPTOP_URL':'http://laptop:8787', 'CAMARA_TOKEN':'solo-prueba',
            'DEVICE_ID':'alimentador-01','CLASES':{'perro':'PERRO','gato':'GATO','conejo':'CONEJO'},
            'reconocer_con_laptop':lambda *args:dict(RESULTADO), 'capturar_cuatro':prohibido,
            'procesar_especie':lambda *args: llamadas.append(('procesar',args)),
            'reportar_en_hilo':lambda *args: llamadas.append(('reportar',args)),
            'estado_lock':threading.Lock(), 'esperando_identificacion':True,
            'time':__import__('time')}
        exec(compile(ast.Module(body=[funcion],type_ignores=[]),str(archivo),'exec'),contexto)
        with redirect_stdout(io.StringIO()): contexto['identificar_con_camara'](solo_identificar=True)
        self.assertEqual(llamadas,[])
        self.assertFalse(contexto['esperando_identificacion'])
        contexto['esperando_identificacion']=True
        with redirect_stdout(io.StringIO()): contexto['identificar_con_camara']()
        self.assertEqual(llamadas,[('procesar',('PERRO',.96,'camara'))])
        llamadas.clear()
        def fallo(*args): raise RuntimeError('Laptop no disponible.')
        contexto['reconocer_con_laptop']=fallo;contexto['esperando_identificacion']=True
        with redirect_stdout(io.StringIO()): contexto['identificar_con_camara']()
        self.assertEqual(llamadas,[])
        self.assertFalse(contexto['esperando_identificacion'])


if __name__ == '__main__': unittest.main()
