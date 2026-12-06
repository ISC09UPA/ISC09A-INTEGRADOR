#!/usr/bin/env python3
"""
Alimentador: Raspberry Pi con sensor IR y cámara propia o de laptop de respaldo.

El sensor inicia cuatro capturas separadas por 0.35 s. No se reinicia el lote
si se mueve el celular o el animal. El backend consulta Custom Vision y devuelve
perro, gato o conejo cuando coinciden al menos tres fotos con promedio >=90%.
La Raspberry reporta los ciclos por Service Bus. Las fotos y las claves de
Custom Vision, Blob, Maps y Email permanecen en el backend.

ENABLE_DISPENSER=false permite probar sin accionar el motor. Solo habilitarlo
después de revisar conexiones y calibrar sensores. La captura pedida por la app
con IDENTIFICAR nunca sirve comida.

Pines BCM del montaje de Ricardo: servo 18; HX711 DT 5 / SCK 6;
HC-SR04 TRIG 23 / ECHO 24 (ECHO requiere divisor a 3.3 V).
El pin del sensor IR se configura con IR_PIN según el cableado real.
TOF sigue disponible con PRESENCE_SENSOR=TOF para no perder esa alternativa.
"""

from __future__ import annotations

import argparse
import io
import json
import os
import signal
import statistics
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

from gpiozero import AngularServo, DistanceSensor, DigitalInputDevice
from reconocimiento import CLASES, capturar_cuatro, reconocer, reservar_comando
from camara_remota import reconocer_con_laptop

# ------------------------------------------------------------ Variables de .env
def cargar_env(ruta: Path) -> None:
    if not ruta.exists():
        return
    for linea in ruta.read_text(encoding="utf-8").splitlines():
        linea = linea.strip()
        if not linea or linea.startswith("#") or "=" not in linea:
            continue
        clave, valor = linea.split("=", 1)
        os.environ.setdefault(clave.strip(), valor.strip().strip('"').strip("'"))


BASE = Path(__file__).resolve().parent
# Elegir el respaldo no modifica ni reemplaza el .env original.
lector_env = argparse.ArgumentParser(add_help=False)
lector_env.add_argument("--env", default=".env")
archivo_env, _ = lector_env.parse_known_args()
cargar_env(BASE / archivo_env.env)

# ---------------------------------------------------------------- Pines (BCM)
PIN_TRIG = 23
PIN_ECHO = 24
PIN_HX_DT = 5
PIN_HX_SCK = 6
PIN_SERVO = 18

# ------------------------------------------------------------------ Parametros
# Presencia del animal (TOF200C / VL53L0X por I2C: SDA = GPIO2, SCL = GPIO3)
TOF_PRESENCIA_MM = 400         # a esta distancia o menos hay algo frente al plato (medir en el montaje)
TOF_HISTERESIS_MM = 100        # debe alejarse TOF_PRESENCIA_MM + esto para poder detectar otra llegada
TOF_MUESTRAS_CONFIRMAR = 3     # lecturas seguidas "cerca" para confirmar presencia (filtra falsos)
TOF_PERIODO_S = 0.1            # cada cuanto se lee el TOF

APERTURA_S = 1.0               # tiempo con la compuerta abierta (diagrama: 1 segundo)
ANGULO_ABIERTO = 90
ANGULO_CERRADO = 0

# Deposito (HC-SR04 mirando hacia el alimento desde la tapa)
DIST_VACIO_CM = 20.0           # distancia al fondo con el deposito vacio (medir)
DIST_LLENO_CM = 4.0            # distancia al alimento con el deposito lleno (medir)
# Logica difusa: la variable linguistica "nivel de comida" (0-100 %, calculado con la distancia
# del HC-SR04) tiene 4 terminos. Cada uno es un trapecio (a, b, c, d): pertenencia 0 hasta a,
# sube a 1 en b, vale 1 hasta c y baja a 0 en d. Los terminos se traslapan: un 40 % es a la
# vez "algo BAJO" y "algo MEDIO". Ajustar los limites con el alimento real.
CONJUNTOS_DIFUSOS = {
    "VACIO": (0.0, 0.0, 8.0, 22.0),
    "BAJO": (8.0, 22.0, 32.0, 48.0),
    "MEDIO": (32.0, 48.0, 62.0, 78.0),
    "LLENO": (62.0, 78.0, 100.0, 100.0),
}
MARGEN_DIFUSO = 0.15           # el termino nuevo debe superar al actual por este margen para cambiar
# Los niveles de NIVELES_ALERTA avisan a Azure; los de NIVELES_QUE_BLOQUEAN, ademas, impiden dispensar.
NIVELES_ALERTA = ("BAJO", "VACIO")
NIVELES_QUE_BLOQUEAN = ("VACIO",)
PERIODO_NIVEL_S = 10.0         # cada cuanto se revisa el nivel del deposito
NIVEL_CONFIRMACIONES = 2       # revisiones seguidas con el nivel nuevo antes de avisar

# Plato (celda de carga + HX711)
PESO_PLATO_MIN_G = 30.0        # por debajo de esto el plato esta "bajo" y se puede dispensar
MUESTRAS_PESO = 5
ESPERA_ASENTAR_S = 1.0         # espera antes de pesar el plato despues de dispensar
CALIB_ARCHIVO = BASE / "calibracion_peso.json"

# Identificacion
ESPERA_ENTRE_CICLOS_S = 10.0   # ignora presencia justo despues de un ciclo
ESPECIES = ("PERRO", "GATO", "CONEJO")

# Azure (se leen de .env)
DEVICE_ID = os.environ.get("DEVICE_ID", "alimentador-01")
SB_CONN = os.environ.get("SERVICEBUS_CONNECTION_STRING", "")
SB_COLA = os.environ.get("SERVICEBUS_QUEUE", "eventos-alimentador")
SB_COLA_COMANDOS = os.environ.get("SERVICEBUS_COMMANDS_QUEUE", "feed-commands")
SB_COMANDOS_CONN = os.environ.get("SERVICEBUS_COMMANDS_CONNECTION_STRING", "")
API_URL = os.environ.get("API_URL", "").rstrip("/")
DEVICE_KEY = os.environ.get("DEVICE_KEY", "")
FUENTE_CAMARA = os.environ.get("CAMERA_SOURCE", "RASPBERRY").upper()
CAMARA_LAPTOP_URL = os.environ.get("CAMERA_LAPTOP_URL", "")
CAMARA_TOKEN = os.environ.get("CAMERA_TOKEN", "")
TIPO_PRESENCIA = os.environ.get("PRESENCE_SENSOR", "IR").upper()
PIN_IR = int(os.environ.get("IR_PIN", "17"))
HABILITAR_DISPENSADOR = os.environ.get("ENABLE_DISPENSER", "false").lower() == "true"
recognition_id = None
COMANDOS_ARCHIVO = BASE / "comandos_procesados.sqlite3"
PENDIENTES_ARCHIVO = BASE / "eventos_pendientes.jsonl"

# ------------------------------------------------------------------- Hardware
compuerta = None
tof = None
ir = None
distancia = None
hx = None
camara = None


class HX711:
    """Lectura del HX711 (canal A, ganancia 128) por GPIO con lgpio."""

    def __init__(self, pin_dt: int, pin_sck: int) -> None:
        import lgpio

        self._lg = lgpio
        self._h = lgpio.gpiochip_open(0)
        self._dt = pin_dt
        self._sck = pin_sck
        lgpio.gpio_claim_input(self._h, pin_dt)
        lgpio.gpio_claim_output(self._h, pin_sck, 0)
        self._lock = threading.Lock()
        self.offset = 0.0
        self.factor = 1.0          # cuentas por gramo
        self.calibrado = False
        self.cargar_calibracion()

    def _esperar_listo(self, timeout: float = 1.0) -> bool:
        t0 = time.monotonic()
        while self._lg.gpio_read(self._h, self._dt):
            if time.monotonic() - t0 > timeout:
                return False
            time.sleep(0.001)
        return True

    def _leer_crudo(self) -> int:
        if not self._esperar_listo():
            raise TimeoutError("HX711 no responde (revisa DT, SCK y alimentacion)")
        valor = 0
        for _ in range(24):
            self._lg.gpio_write(self._h, self._sck, 1)
            bit = self._lg.gpio_read(self._h, self._dt)
            self._lg.gpio_write(self._h, self._sck, 0)
            valor = (valor << 1) | bit
        # Pulso 25: deja el siguiente muestreo en canal A, ganancia 128
        self._lg.gpio_write(self._h, self._sck, 1)
        self._lg.gpio_write(self._h, self._sck, 0)
        if valor & 0x800000:
            valor -= 1 << 24
        return valor

    def leer(self, muestras: int = 5) -> float:
        """Mediana de varias lecturas para descartar valores raros."""
        with self._lock:
            lecturas = []
            for _ in range(muestras):
                try:
                    lecturas.append(self._leer_crudo())
                except TimeoutError:
                    pass
        if not lecturas:
            raise TimeoutError("HX711 no responde (revisa DT, SCK y alimentacion)")
        return statistics.median(lecturas)

    def gramos(self, muestras: int = 5) -> float:
        return (self.leer(muestras) - self.offset) / self.factor

    def tara(self, muestras: int = 15) -> None:
        self.offset = self.leer(muestras)

    def guardar_calibracion(self) -> None:
        CALIB_ARCHIVO.write_text(
            json.dumps({"offset": self.offset, "factor": self.factor}), encoding="utf-8"
        )
        self.calibrado = self.factor != 0

    def cargar_calibracion(self) -> None:
        if not CALIB_ARCHIVO.exists():
            return
        try:
            datos = json.loads(CALIB_ARCHIVO.read_text(encoding="utf-8"))
            self.offset = float(datos["offset"])
            self.factor = float(datos["factor"])
            self.calibrado = self.factor != 0
        except (ValueError, KeyError):
            print("AVISO: calibracion_peso.json invalido. Ejecuta --calibrar.")

    def cerrar(self) -> None:
        self._lg.gpiochip_close(self._h)


class Camara:
    """Camara de la Raspberry (CSI) con picamera2."""

    def __init__(self) -> None:
        from picamera2 import Picamera2

        self.cam = Picamera2()
        self.cam.configure(self.cam.create_still_configuration(main={"size": (640, 480)}))
        try:
            from libcamera import controls
            self.cam.set_controls({"AfMode": controls.AfModeEnum.Continuous})
        except (ImportError, RuntimeError):
            pass
        self.cam.start()
        time.sleep(1.5)            # deja que ajuste exposicion y balance de blancos

    def capturar_jpeg(self) -> bytes:
        buffer = io.BytesIO()
        self.cam.capture_file(buffer, format="jpeg")
        return buffer.getvalue()

    def cerrar(self) -> None:
        self.cam.stop()
        self.cam.close()


def iniciar_hardware() -> None:
    global compuerta, tof, ir, distancia, hx, camara

    # Pulsos de 0.5 ms a 2.5 ms cubren el rango tipico de un SG90 / MG90S.
    if HABILITAR_DISPENSADOR:
        compuerta = AngularServo(
            PIN_SERVO,
            initial_angle=ANGULO_CERRADO,
            min_angle=0,
            max_angle=180,
            min_pulse_width=0.0005,
            max_pulse_width=0.0025,
        )
    try:
        if TIPO_PRESENCIA != "TOF":
            raise ImportError("Se usa sensor IR")
        import adafruit_vl53l0x
        import board
        import busio

        tof = adafruit_vl53l0x.VL53L0X(busio.I2C(board.SCL, board.SDA))
    except Exception as error:
        tof = None
        if TIPO_PRESENCIA == "TOF":
            print("AVISO: sensor TOF no disponible. Usa PRESENCIA para probar.")
    if TIPO_PRESENCIA == "IR":
        # El pin debe coincidir con el cableado; por defecto se interpreta presencia en nivel bajo.
        ir = DigitalInputDevice(PIN_IR, pull_up=os.environ.get("IR_ACTIVE_LOW", "true").lower() == "true", bounce_time=0.1)
    distancia = DistanceSensor(echo=PIN_ECHO, trigger=PIN_TRIG, max_distance=0.8, queue_len=5)

    try:
        hx = HX711(PIN_HX_DT, PIN_HX_SCK)
        if not hx.calibrado:
            print("AVISO: celda de carga sin calibrar. Ejecuta: python3 alimentador_inteligente.py --calibrar")
    except Exception as error:
        hx = None
        print(f"AVISO: HX711 no disponible ({error}). El modo automatico no dispensara.")

    if FUENTE_CAMARA == "LAPTOP":
        # El sensor y el motor siguen en la Pi; no se abre Picamera2.
        camara = None
        print("Respaldo seleccionado: se solicitará la cámara de la laptop por la red local.")
    else:
        try:
            camara = Camara()
        except Exception:
            camara = None
            print("AVISO: cámara Raspberry no disponible. No se identificará automáticamente.")


# ------------------------------------------------------------------- Estado
deposito_bajo = False
plato_bajo = False
deposito_pct: float | None = None
nivel_deposito: str | None = None   # LLENO / MEDIO / BAJO / VACIO
grados_deposito: dict[str, float] = {}   # pertenencia a cada termino (0 a 1)
peso_plato_g: float | None = None
esperando_identificacion = False
ultima_especie = "NINGUNA"
ultimo_ciclo = float("-inf")
distancia_tof_mm: int | None = None         # ultima lectura del TOF
distancia_presencia_mm: int | None = None   # distancia del animal cuando se detecto su llegada

# Evita que dos ciclos de dispensado (comando + callback) muevan el servo a la vez
candado = threading.Lock()
# Protege la bandera esperando_identificacion (la tocan el callback, la camara y la consola)
estado_lock = threading.Lock()
pendientes_lock = threading.Lock()
salir = threading.Event()


# -------------------------------------------------------------------- Sensores
def leer_peso_g() -> float | None:
    if hx is None or not hx.calibrado:
        return None
    try:
        return hx.gramos(MUESTRAS_PESO)
    except Exception as error:
        print(f"AVISO: no se pudo leer el peso ({error})")
        return None


def pertenencia(x: float, a: float, b: float, c: float, d: float) -> float:
    """Funcion de pertenencia trapezoidal: grado (0 a 1) en que x pertenece al conjunto."""
    if x < a or x > d:
        return 0.0
    if b <= x <= c:
        return 1.0
    if x < b:
        return (x - a) / (b - a)
    return (d - x) / (d - c)


def fuzzificar(pct: float) -> dict[str, float]:
    """Fuzzificacion: porcentaje -> grado de pertenencia a cada termino (VACIO, BAJO, MEDIO, LLENO)."""
    return {nombre: pertenencia(pct, *limites) for nombre, limites in CONJUNTOS_DIFUSOS.items()}


def clasificar_nivel(pct: float, actual: str | None) -> str:
    """Defuzzificacion por maxima pertenencia: el termino con mayor grado es el nivel.

    Para que un valor que ronda el cruce de dos terminos (ej. 40 %) no cambie de nivel en
    cada lectura, solo se cambia si el termino nuevo supera al actual por MARGEN_DIFUSO.
    """
    grados = fuzzificar(pct)
    nuevo = max(grados, key=grados.get)
    if actual in grados and nuevo != actual and grados[nuevo] - grados[actual] <= MARGEN_DIFUSO:
        return actual
    return nuevo


def leer_porcentaje_deposito() -> float:
    """Porcentaje de llenado a partir de la distancia del HC-SR04 (0 % vacio, 100 % lleno)."""
    distancia_cm = distancia.distance * 100
    rango = DIST_VACIO_CM - DIST_LLENO_CM
    return max(0.0, min(100.0, (DIST_VACIO_CM - distancia_cm) / rango * 100))


def actualizar_deposito() -> None:
    """Lee el deposito (HC-SR04) y actualiza porcentaje, nivel y bandera de bloqueo."""
    global deposito_bajo, deposito_pct, nivel_deposito, grados_deposito

    deposito_pct = leer_porcentaje_deposito()
    grados_deposito = fuzzificar(deposito_pct)
    nivel_deposito = clasificar_nivel(deposito_pct, nivel_deposito)
    deposito_bajo = nivel_deposito in NIVELES_QUE_BLOQUEAN


def actualizar_niveles() -> None:
    """Lee deposito (HC-SR04) y plato (HX711). Llamar con la compuerta cerrada."""
    global plato_bajo, peso_plato_g

    actualizar_deposito()

    peso_plato_g = leer_peso_g()
    plato_bajo = peso_plato_g is not None and peso_plato_g < PESO_PLATO_MIN_G


# ------------------------------------------------------------------ Azure
_blob_servicio = None






def _enviar_service_bus(cuerpo: str) -> None:
    from azure.servicebus import ServiceBusClient, ServiceBusMessage

    with ServiceBusClient.from_connection_string(SB_CONN) as cliente:
        with cliente.get_queue_sender(queue_name=SB_COLA) as emisor:
            emisor.send_messages(ServiceBusMessage(cuerpo, content_type="application/json"))


def reenviar_pendientes() -> None:
    """Reintenta los eventos que no se pudieron enviar (sin internet, etc.)."""
    if not SB_CONN:
        return
    with pendientes_lock:
        if not PENDIENTES_ARCHIVO.exists():
            return
        lineas = [l for l in PENDIENTES_ARCHIVO.read_text(encoding="utf-8").splitlines() if l]
        restantes = []
        for i, linea in enumerate(lineas):
            try:
                _enviar_service_bus(linea)
            except Exception:
                restantes = lineas[i:]
                break
        if restantes:
            PENDIENTES_ARCHIVO.write_text("\n".join(restantes) + "\n", encoding="utf-8")
        else:
            PENDIENTES_ARCHIVO.unlink()


def enviar_evento(evento: dict) -> None:
    cuerpo = json.dumps(evento, ensure_ascii=False)
    if not SB_CONN:
        print(f"[evento local] {cuerpo}")
        return
    try:
        _enviar_service_bus(cuerpo)
        print("Evento enviado a Service Bus.")
        reenviar_pendientes()
    except Exception as error:
        print("AVISO: no se pudo enviar a Service Bus. Revisa conexión y permisos; se guarda para reintentar.")
        with pendientes_lock:
            with PENDIENTES_ARCHIVO.open("a", encoding="utf-8") as archivo:
                archivo.write(cuerpo + "\n")


def reportar(resultado: str, manual: bool, especie: str | None,
             confianza: float | None, jpeg: bytes | None, extra: dict | None = None) -> None:
    """Sube la foto y manda el evento del ciclo. Corre en un hilo, fuera del candado.

    `extra` agrega campos al evento (ej. mascota_id y comando_id cuando la orden vino de la app).
    """
    try:
        peso_antes = peso_plato_g
        peso_despues = None
        if resultado == "DISPENSADO":
            time.sleep(ESPERA_ASENTAR_S)
            peso_despues = leer_peso_g()
        ahora = datetime.now(timezone.utc)
        imagen_url = None
        # Las cuatro fotos ya están en Blob privado, guardadas por .NET.
        # recognition_id se fija al reportar para no mezclar ciclos.
        redondear = lambda v: None if v is None else round(v, 1)
        enviar_evento({
            "dispositivo": DEVICE_ID,
            "hora_utc": ahora.isoformat(timespec="seconds"),
            "evento": resultado,
            "modo": "manual" if manual else "automatico",
            "especie": especie,
            "confianza": None if confianza is None else round(confianza, 3),
            "deposito_pct": redondear(deposito_pct),
            "nivel_deposito": nivel_deposito,
            "peso_plato_antes_g": redondear(peso_antes),
            "peso_plato_despues_g": redondear(peso_despues),
            "distancia_presencia_mm": None if manual else redondear(distancia_presencia_mm),
            "imagen_url": imagen_url,
            **(extra or {}),
        })
    except Exception as error:
        print("AVISO: no se pudo reportar el ciclo. Revisa conexión y configuración.")


def reportar_en_hilo(*args) -> None:
    threading.Thread(target=reportar, args=args, daemon=True).start()


# -------------------------------------------------------------------- Dispensar
def dispensar(manual: bool) -> str:
    """Diagrama dispensar(manual). Devuelve el resultado del ciclo."""
    if not HABILITAR_DISPENSADOR:
        print("Dispensador deshabilitado: prueba de reconocimiento sin mover el motor.")
        return "PRUEBA_SIN_DISPENSAR"
    with candado:
        actualizar_niveles()

        if deposito_bajo:
            print(f"ERROR: Deposito {nivel_deposito}. No se dispensa.")
            return "DEPOSITO_BAJO"
        if not manual:
            if peso_plato_g is None:
                print("ERROR: sin lectura del plato (celda sin calibrar o HX711 sin respuesta). No se dispensa.")
                return "SIN_LECTURA_PLATO"
            if not plato_bajo:
                print("El plato tiene alimento. No se dispensa.")
                return "PLATO_LLENO"

        print("Dispensacion manual" if manual else "Dispensacion automatica")
        compuerta.angle = ANGULO_ABIERTO
        try:
            time.sleep(APERTURA_S)
        finally:
            compuerta.angle = ANGULO_CERRADO
            time.sleep(0.4)
            compuerta.detach()       # deja de enviar PWM para evitar jitter
        print("Compuerta cerrada. Ciclo finalizado.")
        return "DISPENSADO"


# ------------------------------------------------------------ Identificacion
def procesar_especie(especie: str, confianza: float | None = None,
                     origen: str = "simulacion", jpeg: bytes | None = None) -> None:
    """Diagrama principal: llega la especie -> estaba esperando? -> guarda -> dispensar."""
    global esperando_identificacion, ultima_especie, ultimo_ciclo

    with estado_lock:
        if not esperando_identificacion:
            print("Primero debe detectarse presencia con el sensor (o escribe PRESENCIA).")
            return
        esperando_identificacion = False

    ultima_especie = especie
    detalle = "" if confianza is None else f" (confianza {confianza:.0%})"
    print(f"Identificacion ({origen}): {ultima_especie}{detalle}")
    resultado = dispensar(False)
    ultimo_ciclo = time.monotonic()
    reportar_en_hilo(resultado, False, especie, confianza, None, {"recognition_id": recognition_id})


def identificacion_automatica() -> bool:
    if FUENTE_CAMARA == "LAPTOP":
        return bool(CAMARA_LAPTOP_URL and CAMARA_TOKEN)
    return camara is not None and bool(API_URL and DEVICE_KEY)


def identificar_con_camara(solo_identificar: bool = False) -> None:
    """Captura el lote completo, aunque la imagen o el animal se muevan."""
    global esperando_identificacion, ultimo_ciclo, recognition_id
    try:
        if FUENTE_CAMARA == "LAPTOP":
            print("Solicitando cuatro fotos a la laptop; el movimiento no reinicia el lote.")
            resultado = reconocer_con_laptop(CAMARA_LAPTOP_URL, CAMARA_TOKEN, DEVICE_ID)
        else:
            inicio = time.monotonic()
            fotos = capturar_cuatro(camara.capturar_jpeg)
            print(f"4 imágenes capturadas en {time.monotonic() - inicio:.2f} s. Consultando al backend...")
            resultado = reconocer(API_URL, DEVICE_KEY, DEVICE_ID, fotos)
        recognition_id = resultado["id"]
        clase = resultado.get("pet")
        confianza = float(resultado.get("confidence", 0))
        if not clase:
            print("No se detecta ninguna mascota confirmada.")
            if not solo_identificar:
                reportar_en_hilo("SIN_IDENTIFICACION", False, None, confianza, None, {"recognition_id": recognition_id})
            return
        especie = CLASES[clase]
        print(f"Mascota confirmada: {clase.replace('_', ' ')} ({confianza:.1%}, {resultado['matches']}/4)")
        if not solo_identificar:
            procesar_especie(especie, confianza, "camara")
    except RuntimeError as error:
        # Solo el cliente del respaldo genera estos mensajes fijos, sin datos de conexión.
        if FUENTE_CAMARA == "LAPTOP":
            print(str(error))
        else:
            print("No se pudo completar el reconocimiento. Revisa cámara y backend.")
    except Exception:
        # Nunca imprimir excepciones de red: pueden contener datos privados.
        print("No se pudo completar el reconocimiento. Revisa cámara, conexión y configuración del backend.")
    finally:
        with estado_lock:
            esperando_identificacion = False
        ultimo_ciclo = time.monotonic()


# ---------------------------------------------------------------- Callbacks
def presencia_detectada() -> None:
    """Llegada de un posible animal (la dispara el TOF o el comando PRESENCIA).

    El TOF solo avisa que algo se acerco: Custom Vision confirma si es una mascota.
    """
    global esperando_identificacion, distancia_presencia_mm

    with estado_lock:
        if esperando_identificacion:
            return
        if time.monotonic() - ultimo_ciclo < ESPERA_ENTRE_CICLOS_S:
            print("Presencia ignorada: ciclo reciente.")
            return
        esperando_identificacion = True
        distancia_presencia_mm = distancia_tof_mm

    print("Presencia detectada. Solicitando identificacion de camara.")
    if identificacion_automatica():
        threading.Thread(target=identificar_con_camara, daemon=True).start()
    else:
        print("Simulacion: escribe PERRO, GATO o CONEJO.")


def vigilar_presencia() -> None:
    """Hilo: lee el TOF y avisa cuando llega algo nuevo frente al plato.

    Detecta solo la llegada (flanco), igual que antes con el IR: para detectar otra
    hay que alejarse mas de TOF_PRESENCIA_MM + TOF_HISTERESIS_MM.
    """
    global distancia_tof_mm

    cerca_seguidas = 0
    presente = False
    fallos = 0
    while not salir.is_set():
        if ir is not None:
            cerca = ir.is_active
            cerca_seguidas = cerca_seguidas + 1 if cerca else 0
            if not presente and cerca_seguidas >= TOF_MUESTRAS_CONFIRMAR:
                presente = True
                presencia_detectada()
            elif presente and not cerca:
                presente = False
            salir.wait(TOF_PERIODO_S)
            continue
        try:
            mm = tof.range
            fallos = 0
        except Exception as error:
            fallos += 1
            if fallos == 1 or fallos % 50 == 0:
                print(f"AVISO: el TOF no responde ({error}). Revisa SDA, SCL y alimentacion.")
            salir.wait(TOF_PERIODO_S)
            continue

        distancia_tof_mm = mm
        cerca_seguidas = cerca_seguidas + 1 if mm < TOF_PRESENCIA_MM else 0
        if not presente and cerca_seguidas >= TOF_MUESTRAS_CONFIRMAR:
            presente = True
            presencia_detectada()
        elif presente and mm > TOF_PRESENCIA_MM + TOF_HISTERESIS_MM:
            presente = False
        salir.wait(TOF_PERIODO_S)


def avisar_nivel(nivel: str, anterior: str | None) -> None:
    """Manda a Service Bus el cambio de nivel del deposito."""
    alerta = nivel in NIVELES_ALERTA
    print(f"Deposito: nivel {nivel}" + (" (ALERTA)" if alerta else ""))
    enviar_evento({
        "dispositivo": DEVICE_ID,
        "hora_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "evento": "NIVEL_DEPOSITO",
        "nivel": nivel,
        "nivel_anterior": anterior,
        "alerta": alerta,
        "deposito_pct": None if deposito_pct is None else round(deposito_pct, 1),
        "pertenencia": {n: round(g, 2) for n, g in grados_deposito.items() if g > 0},
    })


def vigilar_nivel_deposito() -> None:
    """Hilo: revisa el nivel del deposito y avisa a Azure cuando cambia.

    Avisa aunque nadie este comiendo (por ejemplo "BAJO" cuando se esta acabando), y solo
    cuando el nivel nuevo se mantiene NIVEL_CONFIRMACIONES revisiones seguidas.
    """
    ultimo = None            # ultimo nivel avisado
    candidato = None
    seguidas = 0
    sin_eco = False
    while not salir.is_set():
        if distancia.distance >= distancia.max_distance:
            # Sin eco: sensor desconectado o mal conectado. No se avisa "VACIO" por error.
            if not sin_eco:
                print("AVISO: el HC-SR04 no recibe eco (revisa TRIG, ECHO y el divisor de voltaje).")
                sin_eco = True
            salir.wait(PERIODO_NIVEL_S)
            continue
        sin_eco = False

        try:
            with candado:      # con la compuerta cerrada: la comida cayendo altera la lectura
                actualizar_deposito()
            nivel = nivel_deposito
        except Exception as error:
            print(f"AVISO: no se pudo leer el nivel del deposito ({error})")
        else:
            if nivel == ultimo:
                candidato, seguidas = None, 0
            elif nivel == candidato:
                seguidas += 1
            else:
                candidato, seguidas = nivel, 1
            if candidato is not None and seguidas >= NIVEL_CONFIRMACIONES:
                avisar_nivel(nivel, ultimo)
                ultimo = nivel
                candidato, seguidas = None, 0
        salir.wait(PERIODO_NIVEL_S)


# ------------------------------------------------- Comandos remotos (desde la app)
def ejecutar_comando_remoto(datos: dict) -> None:
    """Orden que llega por Service Bus: {"dispositivo", "comando", "mascota_id", "comando_id"}."""
    global esperando_identificacion
    if datos.get("dispositivo") != DEVICE_ID:
        print("Se ignoró un comando para otro dispositivo.")
        return
    comando = str(datos.get("comando", "")).strip().upper()
    comando_id = datos.get("comando_id")
    if comando not in ("ALIMENTAR", "IDENTIFICAR") or not isinstance(comando_id, str) or not comando_id:
        print("Comando remoto inválido.")
        return
    if not reservar_comando(COMANDOS_ARCHIVO, comando_id):
        print("Comando repetido: no se ejecuta de nuevo.")
        return
    if comando == "IDENTIFICAR":
        if not identificacion_automatica():
            print("Falta configurar cámara o backend.")
            return
        with estado_lock:
            if esperando_identificacion:
                print("Ya hay una identificación en curso.")
                return
            esperando_identificacion = True
        identificar_con_camara(solo_identificar=True)
        return
    resultado = dispensar(True)
    extra = {"mascota_id": datos.get("mascota_id"), "comando_id": comando_id}
    reportar_en_hilo(resultado, True, None, None, None, extra)


def escuchar_comandos() -> None:
    """Hilo: espera ordenes de la app en la cola de comandos de Service Bus.

    El mensaje se confirma antes de mover el servo: si algo falla a la mitad, la orden
    no se repite sola (es mejor no servir que servir dos veces).
    """
    from azure.servicebus import ServiceBusClient

    espera = 5
    while not salir.is_set():
        try:
            with ServiceBusClient.from_connection_string(SB_COMANDOS_CONN) as cliente:
                with cliente.get_queue_receiver(queue_name=SB_COLA_COMANDOS) as receptor:
                    espera = 5
                    while not salir.is_set():
                        for mensaje in receptor.receive_messages(max_message_count=1, max_wait_time=5):
                            try:
                                datos = json.loads(str(mensaje))
                                if not isinstance(datos, dict):
                                    raise ValueError("no es un objeto JSON")
                            except ValueError as error:
                                print(f"AVISO: comando con formato invalido ({error}), se descarta.")
                                receptor.dead_letter_message(mensaje, reason="formato invalido")
                                continue
                            receptor.complete_message(mensaje)
                            ejecutar_comando_remoto(datos)
        except Exception as error:
            print(f"AVISO: sin conexión con la cola de comandos. Revisa red y permisos; reintento en {espera} s.")
            salir.wait(espera)
            espera = min(espera * 2, 60)


# ------------------------------------------------------------------ Comandos
def mostrar_estado() -> None:
    with candado:
        actualizar_niveles()
    print("--- ESTADO ---")
    if deposito_pct is None:
        print("Deposito: sin lectura")
    else:
        print(f"Deposito: {nivel_deposito} ({deposito_pct:.0f} %)")
        activos = ", ".join(f"{n} {g:.2f}" for n, g in grados_deposito.items() if g > 0)
        print(f"  Pertenencia difusa: {activos}")
    if peso_plato_g is None:
        print("Plato: sin lectura (calibrar celda de carga)")
    else:
        print(f"Plato: {'BAJO' if plato_bajo else 'SUFICIENTE'} ({peso_plato_g:.1f} g)")
    if ir is not None:
        print(f"Presencia (IR): {'PRESENCIA' if ir.is_active else 'libre'} en GPIO{PIN_IR}")
    elif tof is None:
        print("Presencia: sin sensor (usa el comando PRESENCIA)")
    elif distancia_tof_mm is None:
        print("Presencia (TOF): sin lectura todavia")
    else:
        cerca = distancia_tof_mm < TOF_PRESENCIA_MM
        print(f"Presencia (TOF): {'PRESENCIA' if cerca else 'libre'} ({distancia_tof_mm} mm)")
    print("Ultima especie:", ultima_especie)
    print("Esperando identificacion:", "SI" if esperando_identificacion else "NO")
    print("Identificacion:", "camara + Custom Vision" if identificacion_automatica() else "simulada")


def hacer_tara() -> None:
    if hx is None:
        print("HX711 no disponible.")
        return
    print("Tara: el plato debe estar puesto y VACIO...")
    with candado:
        try:
            hx.tara()
            hx.guardar_calibracion()
            print("Tara guardada.")
        except Exception as error:
            print(f"ERROR en la tara: {error}")


def procesar_comando(comando: str) -> None:
    comando = comando.strip().upper()

    if comando == "ESTADO":
        mostrar_estado()
    elif comando == "ALIMENTAR":
        resultado = dispensar(True)
        reportar_en_hilo(resultado, True, None, None, None)
    elif comando == "TARA":
        hacer_tara()
    elif comando == "PRESENCIA":
        presencia_detectada()
    elif comando in ESPECIES:
        procesar_especie(comando, None, "simulacion", None)
    elif comando:
        print("Comando no reconocido. Usa ESTADO, ALIMENTAR, TARA, PRESENCIA, PERRO, GATO o CONEJO.")


# --------------------------------------------------------------- Calibracion
def calibrar() -> None:
    """Calibra la celda de carga: tara con el plato vacio y factor con un peso conocido."""
    celda = HX711(PIN_HX_DT, PIN_HX_SCK)
    try:
        input("1) Deja el plato puesto y VACIO sobre la celda. Enter para hacer la tara... ")
        celda.tara(15)
        referencia = float(input("2) Coloca un peso conocido en el plato. Escribe su valor en gramos: "))
        if referencia <= 0:
            print("El peso debe ser mayor que cero.")
            return
        input("   Espera a que se estabilice y pulsa Enter... ")
        crudo = celda.leer(15)
        celda.factor = (crudo - celda.offset) / referencia
        if celda.factor == 0:
            print("ERROR: la lectura no cambio. Revisa cables E+/E-/A+/A- de la celda.")
            return
        celda.guardar_calibracion()
        print(f"Calibracion guardada en {CALIB_ARCHIVO.name}.")
        print(f"Verificacion: el peso colocado se lee como {celda.gramos(15):.1f} g.")
        if celda.factor < 0:
            print("AVISO: el factor salio negativo; intercambia los cables A+ y A- del HX711.")
    finally:
        celda.cerrar()


# --------------------------------------------------------------------- Main
def main() -> None:
    parser = argparse.ArgumentParser(description="Alimentador inteligente de mascotas")
    parser.add_argument("--env", default=".env", help="archivo privado; respaldo: .env.los-temerarios")
    parser.add_argument("--calibrar", action="store_true", help="calibra la celda de carga y termina")
    args = parser.parse_args()
    if args.calibrar:
        calibrar()
        return

    if FUENTE_CAMARA not in ("RASPBERRY", "LAPTOP"):
        print("CAMERA_SOURCE debe ser RASPBERRY o LAPTOP. No se inició el hardware.")
        return
    if FUENTE_CAMARA == "LAPTOP" and not (CAMARA_LAPTOP_URL and CAMARA_TOKEN):
        print("Falta la configuración de cámara de respaldo. No se inició el hardware.")
        return
    iniciar_hardware()
    signal.signal(signal.SIGTERM, lambda *_: salir.set())

    if compuerta is not None:
        compuerta.angle = ANGULO_CERRADO
        time.sleep(0.4)
        compuerta.detach()

    if tof is not None or ir is not None:
        threading.Thread(target=vigilar_presencia, daemon=True).start()
    threading.Thread(target=vigilar_nivel_deposito, daemon=True).start()
    if SB_COMANDOS_CONN:
        threading.Thread(target=escuchar_comandos, daemon=True).start()
    reenviar_pendientes()

    print("Alimentador inteligente - proyecto integrador")
    if ir is not None:
        print(f"Presencia: IR en GPIO{PIN_IR}")
    elif tof is not None:
        print(f"Presencia: TOF activo (umbral {TOF_PRESENCIA_MM} mm)")
    else:
        print("Presencia: sin TOF, usa el comando PRESENCIA")
    print("Identificacion:", "camara + Custom Vision" if identificacion_automatica() else "simulada")
    print("Backend:", "configurado" if API_URL else "pendiente", "| Service Bus:", "si" if SB_CONN else "no")
    if SB_COMANDOS_CONN:
        print(f"Ordenes de la app: escuchando la cola '{SB_COLA_COMANDOS}'")

    try:
        if sys.stdin.isatty():
            print("Comandos: ESTADO, ALIMENTAR, TARA, PRESENCIA, PERRO, GATO, CONEJO (Ctrl+C para salir)")
            while not salir.is_set():
                procesar_comando(input())
        else:
            salir.wait()          # ejecucion como servicio (systemd), sin consola
    except (KeyboardInterrupt, EOFError):
        print("\nSaliendo...")
    finally:
        salir.set()
        if compuerta is not None:
            compuerta.angle = ANGULO_CERRADO
            time.sleep(0.4)
            compuerta.close()
        distancia.close()
        if hx is not None:
            hx.cerrar()
        if camara is not None:
            camara.cerrar()
        if ir is not None:
            ir.close()


if __name__ == "__main__":
    main()
