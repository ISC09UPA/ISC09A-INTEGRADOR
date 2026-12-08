"""Pruebas HTTP contra el backend real (todos los endpoints de la API).

Solo usa la biblioteca estándar: corre en la PC o en la Raspberry.
Sin API_BASE_URL todas las pruebas se omiten.

Variables de entorno:
  API_BASE_URL       p. ej. http://192.168.137.1:5106   (obligatoria)
  ADMIN_EMAIL        usuario administrador (por defecto: lockeradmin)
  ADMIN_PASSWORD     contraseña del administrador (habilita pruebas de admin)
  FACE_PHOTO         ruta a una foto JPG/PNG de un usuario con rostro registrado
                     (habilita pruebas con token facial)
  PRUEBAS_ESCRITURA  =1 para pruebas que CREAN datos (usuario, locker, renta).
                     Modifican la base compartida: úsalo en una base de pruebas.
  E2E_RASPBERRY      =1 para el flujo completo que ENVÍA "Abrir" a la Raspberry.
                     ¡Activa el relé y la cerradura física! Requiere FACE_PHOTO,
                     PRUEBAS_ESCRITURA=1 y ADMIN_PASSWORD.
  E2E_ESPERA_SEG     segundos a esperar la confirmación de la Raspberry (60).
  PI_SIMULADA        =1 cuando API_BASE_URL es el host local de pruebas
                     (backend/pruebas/LockerSmart.HostPruebas): habilita el flujo
                     completo con la Raspberry simulada, sin login facial.
  JWT_KEY_PRUEBAS    clave JWT del host local; permite emitir un token facial de
                     prueba (solo funciona contra ese host, nunca en producción).

Ejecutar desde la carpeta raspberry:
  python -m unittest discover -s pruebas -p "test_api*.py" -v
"""
import base64
import hashlib
import hmac
import json
import os
import sys
import time
import unittest
import urllib.error
import urllib.request
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from backend_simulado import _parse_datetime as fecha

BASE = os.getenv("API_BASE_URL", "").rstrip("/")
ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "lockeradmin")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "")
FACE_PHOTO = os.getenv("FACE_PHOTO", "")
ESCRITURA = os.getenv("PRUEBAS_ESCRITURA") == "1"
E2E = os.getenv("E2E_RASPBERRY") == "1"
PI_SIMULADA = os.getenv("PI_SIMULADA") == "1"
JWT_KEY_PRUEBAS = os.getenv("JWT_KEY_PRUEBAS", "")
E2E_ESPERA = float(os.getenv("E2E_ESPERA_SEG", "60"))
TOKEN_FALSO = ("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9."
               "eyJzdWIiOiIxIiwiZXhwIjo0MTAyNDQ0ODAwfQ.firma-invalida")
ESTADOS_FINALES = {"Ejecutado", "Rechazado", "Expirado", "ErrorEnvio"}


class Resp:
    def __init__(self, status, body, headers):
        self.status, self.raw, self.headers = status, body, headers

    @property
    def json(self):
        return json.loads(self.raw.decode("utf-8")) if self.raw else None

    def __repr__(self):
        return f"<{self.status} {self.raw[:300]!r}>"


def http(method, path, token=None, body=None, raw=None, content_type=None, timeout=30):
    headers = {"Accept": "application/json"}
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    elif raw is not None:
        data = raw
        headers["Content-Type"] = content_type or "application/json"
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(BASE + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return Resp(r.status, r.read(), dict(r.headers))
    except urllib.error.HTTPError as e:
        return Resp(e.code, e.read(), dict(e.headers))


def multipart(campos, archivos):
    """campos: {nombre: valor}; archivos: {nombre: (archivo, bytes, mime)}."""
    limite = "----lockersmart" + uuid.uuid4().hex
    partes = []
    for k, v in campos.items():
        partes.append(f'--{limite}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    for k, (nombre, contenido, mime) in archivos.items():
        partes.append((f'--{limite}\r\nContent-Disposition: form-data; name="{k}"; '
                       f'filename="{nombre}"\r\nContent-Type: {mime}\r\n\r\n').encode()
                      + contenido + b"\r\n")
    partes.append(f"--{limite}--\r\n".encode())
    return b"".join(partes), "multipart/form-data; boundary=" + limite


_cache = {}


def setUpModule():
    if not BASE:
        return
    try:
        urllib.request.urlopen(BASE + "/api/lockers", timeout=5)
    except urllib.error.HTTPError:
        return  # el servidor responde (401 esperado)
    except (urllib.error.URLError, OSError) as exc:
        raise RuntimeError(f"No hay backend escuchando en {BASE}: {exc}") from exc


def token_admin():
    if "admin" not in _cache:
        r = http("POST", "/api/auth/login", body={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
        _cache["admin"] = r.json["token"] if r.status == 200 else None
    return _cache["admin"]


def usuario_prueba():
    """Registra (una vez por corrida) un usuario normal sin foto."""
    if "user" not in _cache:
        email = f"prueba.{uuid.uuid4().hex[:10]}@lockersmart.test"
        clave = "Prueba#" + uuid.uuid4().hex[:10]
        r = http("POST", "/api/auth/registro",
                 body={"nombre": "Usuario Prueba API", "email": email, "password": clave})
        if r.status != 200:
            raise AssertionError(f"No se pudo registrar usuario de prueba: {r}")
        _cache["user"] = {"email": email, "password": clave,
                          "token": r.json["token"], "id": r.json["usuario"]["id"]}
    return _cache["user"]


def token_facial():
    if "face" not in _cache:
        with open(FACE_PHOTO, "rb") as f:
            foto = f.read()
        mime = "image/png" if FACE_PHOTO.lower().endswith(".png") else "image/jpeg"
        data, ct = multipart({}, {"Foto": (os.path.basename(FACE_PHOTO), foto, mime)})
        r = http("POST", "/api/auth/login-rostro", raw=data, content_type=ct, timeout=60)
        if r.status != 200:
            raise AssertionError(f"Login facial falló: {r}")
        _cache["face"] = r.json
    return _cache["face"]


def _b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def token_facial_de_prueba(token_normal):
    """Re-firma el token normal agregando face_verified=true (sustituye el login facial)."""
    cab, cuerpo, _ = token_normal.split(".")
    datos = json.loads(base64.urlsafe_b64decode(cuerpo + "=" * (-len(cuerpo) % 4)))
    datos["face_verified"] = "true"
    datos["exp"] = int(time.time()) + 600
    firmado = cab + "." + _b64(json.dumps(datos, separators=(",", ":")).encode())
    firma = hmac.new(JWT_KEY_PRUEBAS.encode(), firmado.encode(), hashlib.sha256).digest()
    return firmado + "." + _b64(firma)


requiere_api = unittest.skipUnless(BASE, "Define API_BASE_URL")
requiere_admin = unittest.skipUnless(BASE and ADMIN_PASSWORD, "Define ADMIN_PASSWORD")
requiere_escritura = unittest.skipUnless(BASE and ESCRITURA, "Define PRUEBAS_ESCRITURA=1")
requiere_rostro = unittest.skipUnless(BASE and FACE_PHOTO, "Define FACE_PHOTO")


# ------------------------------------------------------------------ salud
@requiere_api
class T01SaludTests(unittest.TestCase):
    def test_api_responde(self):
        r = http("GET", "/api/lockers")
        self.assertEqual(r.status, 401, r)

    def test_ruta_inexistente_404(self):
        self.assertEqual(http("GET", "/api/no-existe").status, 404)

    def test_openapi_solo_en_development(self):
        r = http("GET", "/openapi/v1.json")
        self.assertIn(r.status, (200, 404), r)
        if r.status == 200:
            rutas = r.json.get("paths", {})
            for ruta in ("/api/auth/login", "/api/lockers", "/api/rentas",
                         "/api/dispositivos/rentas/{rentaId}/abrir"):
                self.assertTrue(any(p.rstrip("/") == ruta.rstrip("/") for p in rutas), ruta)


# ------------------------------------------------------------------ auth
@requiere_api
class T02AuthSinDatosTests(unittest.TestCase):
    def test_login_credenciales_invalidas_401(self):
        r = http("POST", "/api/auth/login",
                 body={"email": "nadie@lockersmart.test", "password": "incorrecta123"})
        self.assertEqual(r.status, 401, r)

    def test_login_campos_vacios_401(self):
        self.assertEqual(http("POST", "/api/auth/login", body={"email": "", "password": ""}).status, 401)

    def test_login_sin_cuerpo_400(self):
        self.assertEqual(http("POST", "/api/auth/login", raw=b"", content_type="application/json").status, 400)

    def test_registro_json_invalido_400(self):
        r = http("POST", "/api/auth/registro", raw=b"{no es json", content_type="application/json")
        self.assertEqual(r.status, 400, r)
        self.assertIn("error", r.json)

    def test_registro_datos_invalidos_400(self):
        casos = [
            {"nombre": "", "email": "a@b.c", "password": "12345678"},
            {"nombre": "X", "email": "sin-arroba", "password": "12345678"},
            {"nombre": "X", "email": "a@b.c", "password": "corta"},
            {},
        ]
        for c in casos:
            with self.subTest(c=c):
                r = http("POST", "/api/auth/registro", body=c)
                self.assertEqual(r.status, 400, r)
                self.assertIn("error", r.json)

    def test_registro_null_400(self):
        self.assertEqual(http("POST", "/api/auth/registro", raw=b"null").status, 400)

    def test_me_sin_token_401(self):
        self.assertEqual(http("GET", "/api/auth/me").status, 401)

    def test_me_token_invalido_401(self):
        self.assertEqual(http("GET", "/api/auth/me", token=TOKEN_FALSO).status, 401)

    def test_foto_url_sin_token_401(self):
        self.assertEqual(http("GET", "/api/auth/me/foto-url").status, 401)

    def test_login_rostro_sin_foto_400(self):
        data, ct = multipart({"otro": "x"}, {})
        r = http("POST", "/api/auth/login-rostro", raw=data, content_type=ct)
        self.assertEqual(r.status, 400, r)

    def test_login_rostro_archivo_no_imagen_401(self):
        data, ct = multipart({}, {"Foto": ("x.jpg", b"no es una imagen", "image/jpeg")})
        r = http("POST", "/api/auth/login-rostro", raw=data, content_type=ct, timeout=60)
        self.assertEqual(r.status, 401, r)
        self.assertIn("error", r.json)


@requiere_escritura
class T03AuthRegistroTests(unittest.TestCase):
    def test_registro_login_y_me(self):
        u = usuario_prueba()
        r = http("POST", "/api/auth/login", body={"email": u["email"].upper(), "password": u["password"]})
        self.assertEqual(r.status, 200, r)
        self.assertEqual(r.json["usuario"]["rol"], "Usuario")
        self.assertFalse(r.json["usuario"]["tieneRostro"])
        me = http("GET", "/api/auth/me", token=r.json["token"])
        self.assertEqual(me.status, 200, me)
        self.assertEqual(me.json["email"], u["email"])

    def test_registro_correo_duplicado_400(self):
        u = usuario_prueba()
        r = http("POST", "/api/auth/registro",
                 body={"nombre": "Dup", "email": u["email"], "password": "OtraClave123"})
        self.assertEqual(r.status, 400, r)

    def test_login_password_incorrecta_401(self):
        u = usuario_prueba()
        r = http("POST", "/api/auth/login", body={"email": u["email"], "password": "Incorrecta999"})
        self.assertEqual(r.status, 401)

    def test_registro_multipart_sin_foto(self):
        email = f"prueba.mp.{uuid.uuid4().hex[:8]}@lockersmart.test"
        data, ct = multipart({"Nombre": "Multipart", "Email": email, "Password": "Multipart123"}, {})
        r = http("POST", "/api/auth/registro", raw=data, content_type=ct)
        self.assertEqual(r.status, 200, r)
        self.assertTrue(r.json["token"])

    def test_registro_foto_invalida_400(self):
        email = f"prueba.foto.{uuid.uuid4().hex[:8]}@lockersmart.test"
        data, ct = multipart({"Nombre": "Foto", "Email": email, "Password": "Fotografia1"},
                             {"Foto": ("x.jpg", b"no-es-imagen", "image/jpeg")})
        r = http("POST", "/api/auth/registro", raw=data, content_type=ct, timeout=60)
        self.assertEqual(r.status, 400, r)

    def test_foto_url_sin_foto_404(self):
        r = http("GET", "/api/auth/me/foto-url", token=usuario_prueba()["token"])
        self.assertEqual(r.status, 404, r)


# ------------------------------------------------------------------ lockers
@requiere_admin
class T04LockersTests(unittest.TestCase):
    def test_listar_lockers(self):
        r = http("GET", "/api/lockers", token=token_admin())
        self.assertEqual(r.status, 200, r)
        self.assertIsInstance(r.json, list)
        for l in r.json:
            self.assertIn(l["estado"], ("Disponible", "Ocupado", "Mantenimiento"))
            for campo in ("id", "codigo", "pesoMaximoKg", "pesoActualKg", "puertaCerrada"):
                self.assertIn(campo, l)
        codigos = [l["codigo"] for l in r.json]
        self.assertEqual(codigos, sorted(codigos))

    def test_filtro_disponibles(self):
        r = http("GET", "/api/lockers?disponibles=true", token=token_admin())
        self.assertEqual(r.status, 200)
        self.assertTrue(all(l["estado"] == "Disponible" for l in r.json))

    def test_obtener_y_404(self):
        lista = http("GET", "/api/lockers", token=token_admin()).json
        if lista:
            r = http("GET", f"/api/lockers/{lista[0]['id']}", token=token_admin())
            self.assertEqual(r.status, 200)
            self.assertEqual(r.json["codigo"], lista[0]["codigo"])
        self.assertEqual(http("GET", "/api/lockers/999999", token=token_admin()).status, 404)

    def test_estado_invalido_400(self):
        lista = http("GET", "/api/lockers", token=token_admin()).json
        if not lista:
            self.skipTest("No hay lockers")
        lid = lista[0]["id"]
        for kw in ({"path": f"/api/lockers/{lid}/estado?estado=Volando"},
                   {"path": f"/api/lockers/{lid}/estado", "body": {"estado": "Volando"}},
                   {"path": f"/api/lockers/{lid}/estado", "body": {"estado": 99}},
                   {"path": f"/api/lockers/{lid}/estado", "body": {}},
                   {"path": f"/api/lockers/{lid}/estado", "raw": b"{malo"}):
            with self.subTest(kw=kw):
                r = http("PUT", token=token_admin(), **kw)
                self.assertEqual(r.status, 400, r)
        # El estado no debe cambiar tras peticiones inválidas.
        despues = http("GET", f"/api/lockers/{lid}", token=token_admin()).json
        self.assertEqual(despues["estado"], lista[0]["estado"])

    def test_estado_locker_inexistente_404(self):
        r = http("PUT", "/api/lockers/999999/estado?estado=Disponible", token=token_admin())
        self.assertEqual(r.status, 404)

    def test_sin_token_401(self):
        self.assertEqual(http("GET", "/api/lockers/1").status, 401)
        self.assertEqual(http("POST", "/api/lockers", body={"codigo": "X"}).status, 401)
        self.assertEqual(http("PUT", "/api/lockers/1/estado?estado=Disponible").status, 401)


@requiere_escritura
class T05LockersEscrituraTests(unittest.TestCase):
    def test_usuario_normal_no_administra(self):
        tok = usuario_prueba()["token"]
        self.assertEqual(http("GET", "/api/lockers", token=tok).status, 200)
        self.assertEqual(http("POST", "/api/lockers", token=tok,
                              body={"codigo": "NO-1", "pesoMaximoKg": 5}).status, 403)
        self.assertEqual(http("PUT", "/api/lockers/1/estado?estado=Mantenimiento", token=tok).status, 403)

    @unittest.skipUnless(ADMIN_PASSWORD, "Define ADMIN_PASSWORD")
    def test_admin_crea_locker_y_cambia_estado(self):
        codigo = "T-" + uuid.uuid4().hex[:6].upper()
        # Se crea en Mantenimiento para que ninguna renta real lo tome.
        r = http("POST", "/api/lockers", token=token_admin(),
                 body={"codigo": codigo, "estado": "Mantenimiento", "pesoMaximoKg": 1})
        self.assertEqual(r.status, 201, r)
        lid = r.json["id"]
        self.assertTrue(r.headers.get("Location", "").endswith(f"/api/lockers/{lid}"))
        self.assertEqual(r.json["estado"], "Mantenimiento")
        for variante, esperado in ((f"?estado=ocupado", "Ocupado"),
                                   ({"estado": 2}, "Mantenimiento"),
                                   ({"estado": "Ocupado"}, "Ocupado"),
                                   (f"?estado=2", "Mantenimiento")):
            with self.subTest(variante=variante):
                if isinstance(variante, str):
                    p = http("PUT", f"/api/lockers/{lid}/estado{variante}", token=token_admin())
                else:
                    p = http("PUT", f"/api/lockers/{lid}/estado", token=token_admin(), body=variante)
                self.assertEqual(p.status, 204, p)
                self.assertEqual(http("GET", f"/api/lockers/{lid}", token=token_admin()).json["estado"], esperado)


# ------------------------------------------------------------------ rentas
@requiere_api
class T06RentasSinDatosTests(unittest.TestCase):
    def test_sin_token_401(self):
        for m, p in (("POST", "/api/rentas"), ("GET", "/api/rentas/mis-rentas"),
                     ("GET", "/api/rentas/activas"), ("POST", "/api/rentas/actualizar-vencidas"),
                     ("GET", "/api/rentas/1")):
            with self.subTest(p=p):
                self.assertEqual(http(m, p, body={} if m == "POST" else None).status, 401)


@requiere_escritura
class T07RentasTests(unittest.TestCase):
    def test_validaciones_400(self):
        tok = usuario_prueba()["token"]
        for c in ({"pesoDeclaradoKg": 0, "duracionHoras": 1},
                  {"pesoDeclaradoKg": 1, "duracionHoras": 0},
                  {"pesoDeclaradoKg": -2, "duracionHoras": 1}):
            with self.subTest(c=c):
                self.assertEqual(http("POST", "/api/rentas", token=tok, body=c).status, 400)

    def test_peso_excesivo_409(self):
        r = http("POST", "/api/rentas", token=usuario_prueba()["token"],
                 body={"pesoDeclaradoKg": 100000, "duracionHoras": 1})
        self.assertEqual(r.status, 409, r)

    def test_mis_rentas_lista(self):
        r = http("GET", "/api/rentas/mis-rentas", token=usuario_prueba()["token"])
        self.assertEqual(r.status, 200)
        self.assertIsInstance(r.json, list)

    def test_renta_inexistente_404(self):
        self.assertEqual(http("GET", "/api/rentas/99999999", token=usuario_prueba()["token"]).status, 404)

    def test_usuario_no_ve_activas_ni_actualiza(self):
        tok = usuario_prueba()["token"]
        self.assertEqual(http("GET", "/api/rentas/activas", token=tok).status, 403)
        self.assertEqual(http("POST", "/api/rentas/actualizar-vencidas", token=tok).status, 403)

    @unittest.skipUnless(ADMIN_PASSWORD, "Define ADMIN_PASSWORD")
    def test_crear_renta_ocupa_locker_y_permisos(self):
        """Ocupa un locker disponible de la base; al final el admin lo regresa a Disponible."""
        u = usuario_prueba()
        disp = http("GET", "/api/lockers?disponibles=true", token=u["token"]).json
        if not disp:
            self.skipTest("No hay lockers disponibles")
        r = http("POST", "/api/rentas", token=u["token"], body={"pesoDeclaradoKg": 0.5, "duracionHoras": 1})
        self.assertEqual(r.status, 201, r)
        renta = r.json
        try:
            self.assertEqual(renta["estado"], "Activa")
            self.assertEqual(renta["usuarioId"], u["id"])
            self.assertTrue(r.headers.get("Location", "").endswith(f"/api/rentas/{renta['id']}"))
            locker = http("GET", f"/api/lockers/{renta['lockerId']}", token=u["token"]).json
            self.assertEqual(locker["estado"], "Ocupado")
            self.assertGreaterEqual(locker["pesoMaximoKg"], 0.5)
            self.assertEqual(http("GET", f"/api/rentas/{renta['id']}", token=u["token"]).status, 200)
            mis = http("GET", "/api/rentas/mis-rentas", token=u["token"]).json
            self.assertIn(renta["id"], [x["id"] for x in mis])
            # Otro usuario no puede verla; el admin sí.
            otro = http("POST", "/api/auth/registro", body={
                "nombre": "Otro", "email": f"otro.{uuid.uuid4().hex[:8]}@lockersmart.test",
                "password": "OtroUsuario1"}).json["token"]
            self.assertEqual(http("GET", f"/api/rentas/{renta['id']}", token=otro).status, 403)
            self.assertEqual(http("GET", f"/api/rentas/{renta['id']}", token=token_admin()).status, 200)
            act = http("GET", "/api/rentas/activas", token=token_admin())
            self.assertEqual(act.status, 200)
            self.assertIn(renta["id"], [x["id"] for x in act.json])
            fins = [fecha(x["fin"]) for x in act.json]
            self.assertEqual(fins, sorted(fins))
            v = http("POST", "/api/rentas/actualizar-vencidas", token=token_admin())
            self.assertEqual(v.status, 200)
            self.assertIn("actualizadas", v.json)
            # Historial de comandos de la renta (vacío) y permisos.
            c = http("GET", f"/api/dispositivos/rentas/{renta['id']}/comandos", token=u["token"])
            self.assertEqual(c.status, 200)
            self.assertEqual(c.json, [])
            self.assertEqual(http("GET", f"/api/dispositivos/rentas/{renta['id']}/comandos",
                                  token=otro).status, 403)
            # Apertura con token de contraseña: prohibida.
            a = http("POST", f"/api/dispositivos/rentas/{renta['id']}/abrir", token=u["token"])
            self.assertEqual(a.status, 403, a)
        finally:
            http("PUT", f"/api/lockers/{renta['lockerId']}/estado?estado=Disponible", token=token_admin())


# ------------------------------------------------------------------ dispositivos
@requiere_api
class T08DispositivosSinDatosTests(unittest.TestCase):
    def test_sin_token_401(self):
        for m, p in (("POST", "/api/dispositivos/rentas/1/abrir"),
                     ("GET", "/api/dispositivos/rentas/1/comandos"),
                     ("GET", "/api/dispositivos/comandos/abc"),
                     ("GET", "/api/dispositivos/comandos"),
                     ("GET", "/api/dispositivos/eventos")):
            with self.subTest(p=p):
                self.assertEqual(http(m, p).status, 401)

    def test_token_falso_401(self):
        self.assertEqual(http("GET", "/api/dispositivos/comandos", token=TOKEN_FALSO).status, 401)


@requiere_escritura
class T09DispositivosUsuarioTests(unittest.TestCase):
    def test_usuario_no_ve_historial_global(self):
        tok = usuario_prueba()["token"]
        self.assertEqual(http("GET", "/api/dispositivos/comandos", token=tok).status, 403)
        self.assertEqual(http("GET", "/api/dispositivos/eventos", token=tok).status, 403)

    def test_comando_inexistente_404(self):
        r = http("GET", "/api/dispositivos/comandos/no-existe", token=usuario_prueba()["token"])
        self.assertEqual(r.status, 404)

    def test_abrir_sin_rostro_403(self):
        r = http("POST", "/api/dispositivos/rentas/1/abrir", token=usuario_prueba()["token"])
        self.assertEqual(r.status, 403)

    def test_comandos_de_renta_inexistente_404(self):
        r = http("GET", "/api/dispositivos/rentas/99999999/comandos", token=usuario_prueba()["token"])
        self.assertEqual(r.status, 404)


@requiere_admin
class T10DispositivosAdminTests(unittest.TestCase):
    def test_historial_comandos(self):
        r = http("GET", "/api/dispositivos/comandos?cantidad=5", token=token_admin())
        self.assertEqual(r.status, 200, r)
        self.assertLessEqual(len(r.json), 5)
        estados = {"Pendiente", "Enviado", "Ejecutado", "Rechazado", "Expirado", "ErrorEnvio"}
        for c in r.json:
            self.assertIn(c["estado"], estados)
        creados = [fecha(c["creadoUtc"]) for c in r.json]
        self.assertEqual(creados, sorted(creados, reverse=True))

    def test_historial_eventos(self):
        r = http("GET", "/api/dispositivos/eventos?cantidad=5", token=token_admin())
        self.assertEqual(r.status, 200, r)
        self.assertLessEqual(len(r.json), 5)
        for e in r.json:
            self.assertTrue(e["eventId"])
            json.loads(e["payloadJson"])  # payload guardado debe ser JSON válido

    def test_cantidad_se_limita(self):
        for q, maximo in (("0", 1), ("-5", 1), ("1000", 200)):
            with self.subTest(q=q):
                r = http("GET", f"/api/dispositivos/comandos?cantidad={q}", token=token_admin())
                self.assertEqual(r.status, 200)
                self.assertLessEqual(len(r.json), maximo)

    def test_admin_consulta_comando_ajeno(self):
        cmds = http("GET", "/api/dispositivos/comandos?cantidad=1", token=token_admin()).json
        if not cmds:
            self.skipTest("Sin comandos registrados")
        r = http("GET", f"/api/dispositivos/comandos/{cmds[0]['commandId']}", token=token_admin())
        self.assertEqual(r.status, 200)

    def test_abrir_con_token_admin_de_contrasena_403(self):
        self.assertEqual(http("POST", "/api/dispositivos/rentas/1/abrir", token=token_admin()).status, 403)


@requiere_rostro
class T11RostroTests(unittest.TestCase):
    def test_login_facial(self):
        r = token_facial()
        self.assertTrue(r["token"])
        self.assertTrue(r["usuario"]["tieneRostro"])
        me = http("GET", "/api/auth/me", token=r["token"])
        self.assertEqual(me.status, 200)

    def test_foto_url_sas(self):
        r = http("GET", "/api/auth/me/foto-url", token=token_facial()["token"])
        self.assertIn(r.status, (200, 404), r)
        if r.status == 200:
            self.assertTrue(r.json["url"].startswith("https://"))
            self.assertEqual(r.json["expiraEnMinutos"], 5)

    def test_abrir_renta_inexistente_404(self):
        r = http("POST", "/api/dispositivos/rentas/99999999/abrir", token=token_facial()["token"])
        self.assertEqual(r.status, 404, r)


# ------------------------------------------------------------------ E2E con la Raspberry
@unittest.skipUnless(BASE and E2E and FACE_PHOTO and ESCRITURA and ADMIN_PASSWORD,
                     "Define E2E_RASPBERRY=1, FACE_PHOTO, PRUEBAS_ESCRITURA=1 y ADMIN_PASSWORD")
class T12FlujoCompletoRaspberryTests(unittest.TestCase):
    """Renta -> apertura facial -> Raspberry -> confirmación. ACTIVA LA CERRADURA."""

    def test_flujo_apertura(self):
        face = token_facial()
        tok = face["token"]
        r = http("POST", "/api/rentas", token=tok, body={"pesoDeclaradoKg": 0.5, "duracionHoras": 1})
        self.assertEqual(r.status, 201, r)
        renta = r.json
        locker = http("GET", f"/api/lockers/{renta['lockerId']}", token=tok).json
        print(f"\n  renta={renta['id']} locker={locker['codigo']} (debe coincidir con LOCKER_CODE de la Pi)")
        try:
            a = http("POST", f"/api/dispositivos/rentas/{renta['id']}/abrir", token=tok)
            self.assertEqual(a.status, 202, a)
            cid = a.json["commandId"]
            self.assertEqual(a.json["status"], "Enviado")
            self.assertTrue(a.headers.get("Location", "").endswith(f"/api/dispositivos/comandos/{cid}"))
            # Una segunda solicitud mientras está pendiente reutiliza el comando.
            b = http("POST", f"/api/dispositivos/rentas/{renta['id']}/abrir", token=tok)
            if b.status == 202:
                self.assertEqual(b.json["commandId"], cid)
            estado, fin = None, time.monotonic() + E2E_ESPERA
            while time.monotonic() < fin:
                c = http("GET", f"/api/dispositivos/comandos/{cid}", token=tok)
                self.assertEqual(c.status, 200, c)
                estado = c.json["estado"]
                if estado in ESTADOS_FINALES:
                    break
                time.sleep(2)
            print(f"  comando {cid}: {estado} - {c.json.get('respuestaDispositivo')}")
            self.assertIn(estado, ESTADOS_FINALES, "La Raspberry no confirmó a tiempo")
            self.assertEqual(estado, "Ejecutado", c.json.get("respuestaDispositivo"))
            hist = http("GET", f"/api/dispositivos/rentas/{renta['id']}/comandos", token=tok).json
            self.assertEqual(hist[0]["commandId"], cid)
            ev = http("GET", "/api/dispositivos/eventos?cantidad=20", token=token_admin()).json
            self.assertTrue(any(json.loads(e["payloadJson"]).get("commandId") == cid for e in ev))
            l2 = http("GET", f"/api/lockers/{renta['lockerId']}", token=tok).json
            self.assertFalse(l2["puertaCerrada"])
        finally:
            print("  Cierra la puerta vacía para que la Raspberry publique DevolucionConfirmada.")


# ------------------------------------------------------------------ host local + Pi simulada
@unittest.skipUnless(BASE and PI_SIMULADA and JWT_KEY_PRUEBAS and ADMIN_PASSWORD and ESCRITURA,
                     "Solo contra el host local: PI_SIMULADA=1, JWT_KEY_PRUEBAS, ADMIN_PASSWORD, PRUEBAS_ESCRITURA=1")
class T13CicloCompletoPiSimuladaTests(unittest.TestCase):
    """Renta -> apertura -> device_agent.py -> ComandoEjecutado -> devolución -> locker libre."""

    def esperar_comando(self, tok, cid, segundos=20):
        fin = time.monotonic() + segundos
        while time.monotonic() < fin:
            c = http("GET", f"/api/dispositivos/comandos/{cid}", token=tok).json
            if c["estado"] in ESTADOS_FINALES:
                return c
            time.sleep(0.5)
        return c

    def test_00_ciclo_de_renta_completo(self):
        email = f"ciclo.{uuid.uuid4().hex[:8]}@lockersmart.test"
        reg = http("POST", "/api/auth/registro", body={"nombre": "Ciclo", "email": email, "password": "CicloCompleto1"})
        self.assertEqual(reg.status, 200, reg)
        tok = reg.json["token"]
        r = http("POST", "/api/rentas", token=tok, body={"pesoDeclaradoKg": 2, "duracionHoras": 1})
        self.assertEqual(r.status, 201, r)
        renta = r.json
        locker = http("GET", f"/api/lockers/{renta['lockerId']}", token=tok).json
        self.assertEqual(locker["codigo"], "L-01", "La Pi simulada atiende L-01")
        self.assertEqual(locker["estado"], "Ocupado")

        facial = token_facial_de_prueba(tok)
        a = http("POST", f"/api/dispositivos/rentas/{renta['id']}/abrir", token=facial)
        self.assertEqual(a.status, 202, a)
        cmd = self.esperar_comando(tok, a.json["commandId"])
        self.assertEqual(cmd["estado"], "Ejecutado", cmd)
        self.assertEqual(cmd["respuestaDispositivo"], "Apertura confirmada por el sensor de puerta")
        self.assertFalse(http("GET", f"/api/lockers/{renta['lockerId']}", token=tok).json["puertaCerrada"])

        # Con la puerta abierta se acepta otro comando: el sensor puede no ser confiable y
        # la Pi decide en el momento (DeviceEndpoints ya no bloquea por PuertaCerrada).
        otra = http("POST", f"/api/dispositivos/rentas/{renta['id']}/abrir", token=facial)
        self.assertEqual(otra.status, 202, otra)
        self.assertIn(self.esperar_comando(tok, otra.json["commandId"])["estado"], ESTADOS_FINALES)

        d = http("POST", "/__pi/devolver")
        self.assertEqual(d.status, 200, d)
        self.assertIn("DevolucionConfirmada", [x["evento"]["tipo"] for x in d.json])
        self.assertTrue(all(x["resultado"] == "completado" for x in d.json), d.json)

        fin = http("GET", f"/api/rentas/{renta['id']}", token=tok).json
        self.assertEqual(fin["estado"], "Finalizada")
        self.assertIsNotNone(fin["pesoFinalKg"])
        l = http("GET", f"/api/lockers/{renta['lockerId']}", token=tok).json
        self.assertEqual((l["estado"], l["puertaCerrada"]), ("Disponible", True))
        ev = http("GET", "/api/dispositivos/eventos?cantidad=10", token=token_admin()).json
        self.assertTrue({"ComandoEjecutado", "DevolucionConfirmada"} <= {e["tipo"] for e in ev})

    def test_01_comando_a_locker_sin_pi_queda_enviado(self):
        """L-02 no tiene Raspberry (la simulada es L-01): el rechazo va a dead-letter."""
        toks = []
        for i in range(2):  # ocupa L-01 y luego L-02 (orden por peso y código)
            reg = http("POST", "/api/auth/registro", body={
                "nombre": f"Sin Pi {i}", "email": f"sinpi{i}.{uuid.uuid4().hex[:6]}@lockersmart.test",
                "password": "SinRaspberry1"}).json
            r = http("POST", "/api/rentas", token=reg["token"], body={"pesoDeclaradoKg": 1, "duracionHoras": 1})
            self.assertEqual(r.status, 201, r)
            toks.append((reg["token"], r.json))
        tok, renta = toks[1]
        codigo = http("GET", f"/api/lockers/{renta['lockerId']}", token=tok).json["codigo"]
        self.assertNotEqual(codigo, "L-01")
        a = http("POST", f"/api/dispositivos/rentas/{renta['id']}/abrir", token=token_facial_de_prueba(tok))
        self.assertEqual(a.status, 202)
        time.sleep(4)
        c = http("GET", f"/api/dispositivos/comandos/{a.json['commandId']}", token=tok).json
        self.assertEqual(c["estado"], "Enviado")
        res = http("GET", "/__pi/resultados").json
        self.assertTrue(any(x["resultado"].startswith("dead-letter") for x in res))
        # Limpieza: liberar lockers para otras pruebas.
        for t, rr in toks:
            http("PUT", f"/api/lockers/{rr['lockerId']}/estado?estado=Disponible", token=token_admin())

    def test_02_presencia_y_falla(self):
        o = http("POST", "/__pi/ocupar").json
        self.assertTrue(all(x["resultado"] == "completado" for x in o), o)
        f = http("POST", "/__pi/falla").json
        self.assertIn("Falla", [x["evento"]["tipo"] for x in f])
        l01 = next(l for l in http("GET", "/api/lockers", token=token_admin()).json if l["codigo"] == "L-01")
        self.assertEqual(l01["estado"], "Mantenimiento")
        # Restaurar para la prueba de la app.
        http("PUT", f"/api/lockers/{l01['id']}/estado?estado=Disponible", token=token_admin())


if __name__ == "__main__":
    unittest.main()
