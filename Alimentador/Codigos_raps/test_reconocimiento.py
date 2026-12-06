import ast
import threading
import tempfile
import unittest
from pathlib import Path
from reconocimiento import capturar_cuatro, reconocer, reservar_comando, CLASES

class PruebasReconocimiento(unittest.TestCase):
    def test_cuatro_fotos_en_105_segundos_sin_reinicio(self):
        tiempo = [0.0]
        capturas = []
        def esperar(t): tiempo[0] += t
        def capturar():
            capturas.append(tiempo[0])
            # Cuatro contenidos diferentes simulan movimiento; no se descarta ninguno.
            return bytes([len(capturas)])
        fotos = capturar_cuatro(capturar, reloj=lambda: tiempo[0], esperar=esperar)
        self.assertEqual(len(set(fotos)), 4)
        self.assertAlmostEqual(capturas[-1] - capturas[0], 1.05)

    def test_envia_lote_y_no_claves_de_azure(self):
        class Respuesta:
            ok = True
            def json(self): return {'id':'prueba','pet':'perro','matches':3,'confidence':0.94}
        calls = []
        def enviar(url, **kw): calls.append((url,kw)); return Respuesta()
        r = reconocer('https://example.invalid', 'clave-solo-prueba', 'alimentador-01', [b'a']*4, enviar)
        self.assertEqual(r['pet'], 'perro')
        self.assertEqual(len(calls[0][1]['files']), 4)
        self.assertEqual(set(calls[0][1]['headers']), {'x-device-key'})

    def test_error_no_expone_respuesta_ni_clave(self):
        class Respuesta: ok = False; status_code = 401
        with self.assertRaisesRegex(RuntimeError, 'clave del dispositivo') as e:
            reconocer('https://example.invalid', 'no-mostrar', 'uno', [b'a']*4, lambda *a,**k: Respuesta())
        self.assertNotIn('no-mostrar', str(e.exception))

    def test_comando_solo_una_vez_incluso_tras_reabrir(self):
        with tempfile.TemporaryDirectory() as d:
            ruta = Path(d)/'comandos.sqlite3'
            self.assertTrue(reservar_comando(ruta, 'orden-1'))
            self.assertFalse(reservar_comando(ruta, 'orden-1'))
            self.assertTrue(reservar_comando(ruta, 'orden-2'))

    def test_tres_etiquetas(self):
        self.assertEqual(set(CLASES), {'perro','gato','conejo'})

    def test_identificar_remoto_no_acciona_motor(self):
        archivo = Path(__file__).with_name('alimentador_inteligente.py')
        funcion = next(n for n in ast.parse(archivo.read_text()).body
                       if isinstance(n, ast.FunctionDef) and n.name == 'ejecutar_comando_remoto')
        llamadas = []
        vistos = set()
        def reservar(_, clave):
            if clave in vistos: return False
            vistos.add(clave); return True
        contexto = {
            'DEVICE_ID': 'alimentador-01', 'COMANDOS_ARCHIVO': 'solo-prueba',
            'estado_lock': threading.Lock(), 'esperando_identificacion': False,
            'reservar_comando': reservar, 'identificacion_automatica': lambda: True,
            'identificar_con_camara': lambda **k: llamadas.append(('camara', k['solo_identificar'])),
            'dispensar': lambda *_: llamadas.append(('motor', True)),
        }
        exec(compile(ast.Module(body=[funcion], type_ignores=[]), str(archivo), 'exec'), contexto)
        orden = {'dispositivo':'alimentador-01', 'comando':'IDENTIFICAR', 'comando_id':'uno'}
        contexto['ejecutar_comando_remoto'](orden)
        contexto['ejecutar_comando_remoto'](orden)
        contexto['ejecutar_comando_remoto']({**orden, 'dispositivo':'otro', 'comando_id':'dos'})
        self.assertEqual(llamadas, [('camara', True)])

if __name__ == '__main__': unittest.main()
