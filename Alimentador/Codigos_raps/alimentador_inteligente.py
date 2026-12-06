#!/usr/bin/env python3
"""
Alimentador inteligente de mascotas - Proyecto integrador (Sistemas Embebidos)
Plataforma: Raspberry Pi 4 (Raspberry Pi OS) con Python 3.

Flujo (sigue los diagramas del proyecto):
  El sensor TOF detecta que algo se acerca al plato -> queda esperando identificacion
  -> la camara toma una foto y Custom Vision confirma si es una mascota y de que
  especie -> si estaba esperando, guarda la especie -> dispensar(manual=False):
      candado -> deposito bajo? (HC-SR04)  -> si: error, no dispensa
              -> modo auto y plato lleno? (HX711) -> si: no dispensa
              -> abre compuerta a 90 -> espera 1 s -> cierra a 0 -> suelta PWM -> fin
  Al terminar cada ciclo se sube la foto a Blob y se envia el evento a Service Bus.
  La app tambien puede pedir una comida: el backend deja {"comando": "ALIMENTAR"} en la cola
  de comandos de Service Bus, un hilo la escucha y llama a dispensar(manual=True).
  Aparte, un hilo vigila el nivel del deposito (HC-SR04: LLENO / MEDIO / BAJO / VACIO)
  y avisa a Service Bus cuando cambia, aunque no haya ciclos (alerta en BAJO y VACIO).

Conexiones (numeracion BCM; entre parentesis el pin fisico):
  TOF200C    SDA / SCL  -> GPIO2 (3) / GPIO3 (5), I2C | VCC a 3.3 V (pin 1), GND (pin 9)
  HC-SR04    TRIG       -> GPIO23 (16)   | VCC a 5 V (pin 2), GND (pin 14)
  HC-SR04    ECHO       -> GPIO24 (18)   | OBLIGATORIO divisor 1 kOhm / 2 kOhm (ECHO sale a 5 V)
  HX711      DT         -> GPIO5  (29)   | VCC a 3.3 V (pin 17), GND (pin 20)
  HX711      SCK        -> GPIO6  (31)
  Servo      senal      -> GPIO18 (12)   | V+ a fuente externa de 5 V, GND comun con la Pi (pin 6)
                                           + capacitor de 470-1000 uF entre V+ y GND del servo
  Camara Raspberry      -> puerto CSI

Instalacion (en la Pi):
  sudo apt install python3-gpiozero python3-lgpio python3-picamera2
  python3 -m venv --system-site-packages venv && source venv/bin/activate
  pip install -r requirements.txt
  pip install adafruit-circuitpython-vl53l0x   # sensor TOF (agregalo tambien a requirements.txt)
  sudo raspi-config        # Interface Options -> I2C -> Enable (y reiniciar)
  cp .env.example .env     # y llenar las claves de Azure (no subir .env a GitHub)

Uso:
  python3 alimentador_inteligente.py --calibrar   # una sola vez, calibra la celda de carga
  python3 alimentador_inteligente.py              # operacion normal

Sin claves de Azure o sin camara el programa sigue funcionando en modo simulacion:
escribe PERRO, GATO o CONEJO en la consola cuando el sensor TOF detecte presencia.
Sin el sensor TOF, el comando PRESENCIA simula la llegada de un animal.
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

from gpiozero import AngularServo, DistanceSensor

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
cargar_env(BASE / ".env")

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
UMBRAL_CONFIANZA = 0.70        # probabilidad minima de Custom Vision para aceptar la especie
ESPERA_ENTRE_CICLOS_S = 10.0   # ignora presencia justo despues de un ciclo
ESPECIES = ("PERRO", "GATO", "CONEJO")
ETIQUETAS_CV = {e.lower(): e for e in ESPECIES}   # nombre de la etiqueta en Custom Vision

# Azure (se leen de .env)
DEVICE_ID = os.environ.get("DEVICE_ID", "alimentador-01")
BLOB_CONN = os.environ.get("AZURE_STORAGE_CONNECTION_STRING", "")
BLOB_CONTENEDOR = os.environ.get("BLOB_CONTAINER", "capturas")
CV_ENDPOINT = os.environ.get("CV_ENDPOINT", "")
CV_KEY = os.environ.get("CV_PREDICTION_KEY", "")
CV_PROJECT_ID = os.environ.get("CV_PROJECT_ID", "")
CV_ITERATION = os.environ.get("CV_ITERATION_NAME", "")
SB_CONN = os.environ.get("SERVICEBUS_CONNECTION_STRING", "")
SB_COLA = os.environ.get("SERVICEBUS_QUEUE", "eventos-alimentador")
SB_COLA_COMANDOS = os.environ.get("SERVICEBUS_COMMANDS_QUEUE", "comandos-alimentador")
PENDIENTES_ARCHIVO = BASE / "eventos_pendientes.jsonl"

# ------------------------------------------------------------------- Hardware
compuerta = None
tof = None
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
        self.cam.start()
        time.sleep(1.5)            # deja que ajuste exposicion y balance de blancos

    def capturar_jpeg(self) -> bytes:
        # Camera Module 3: enfoca antes de disparar (el animal llega cerca y sin esto sale borroso)
        try:
            self.cam.autofocus_cycle()
        except Exception:
            pass                   # picamera2 antiguo o camara sin autoenfoque
        buffer = io.BytesIO()
        self.cam.capture_file(buffer, format="jpeg")
        return buffer.getvalue()

    def cerrar(self) -> None:
        self.cam.stop()
        self.cam.close()


def iniciar_hardware() -> None:
    global compuerta, tof, distancia, hx, camara

    # Pulsos de 0.5 ms a 2.5 ms cubren el rango tipico de un SG90 / MG90S.
    compuerta = AngularServo(
        PIN_SERVO,
        initial_angle=ANGULO_CERRADO,
        min_angle=0,
        max_angle=180,
        min_pulse_width=0.0005,
        max_pulse_width=0.0025,
    )
    try:
        import adafruit_vl53l0x
        import board
        import busio

        tof = adafruit_vl53l0x.VL53L0X(busio.I2C(board.SCL, board.SDA))
    except Exception as error:
        tof = None
        print(f"AVISO: sensor TOF no disponible ({error}). Usa el comando PRESENCIA para simular al animal.")
    distancia = DistanceSensor(echo=PIN_ECHO, trigger=PIN_TRIG, max_distance=0.8, queue_len=5)

    try:
        hx = HX711(PIN_HX_DT, PIN_HX_SCK)
        if not hx.calibrado:
            print("AVISO: celda de carga sin calibrar. Ejecuta: python3 alimentador_inteligente.py --calibrar")
    except Exception as error:
        hx = None
        print(f"AVISO: HX711 no disponible ({error}). El modo automatico no dispensara.")

    try:
        camara = Camara()
    except Exception as error:
        camara = None
        print(f"AVISO: camara no disponible ({error}). Se usara identificacion simulada.")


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


def subir_blob(datos: bytes, nombre: str) -> str | None:
    if not BLOB_CONN:
        return None
    global _blob_servicio
    try:
        from azure.storage.blob import BlobServiceClient, ContentSettings

        if _blob_servicio is None:
            _blob_servicio = BlobServiceClient.from_connection_string(BLOB_CONN)
        blob = _blob_servicio.get_blob_client(container=BLOB_CONTENEDOR, blob=nombre)
        blob.upload_blob(
            datos, overwrite=True, content_settings=ContentSettings(content_type="image/jpeg")
        )
        return blob.url
    except Exception as error:
        print(f"AVISO: no se pudo subir la foto a Blob ({error})")
        return None


def clasificar(datos: bytes) -> tuple[str, float]:
    """Envia la foto a Custom Vision y devuelve (etiqueta, probabilidad) de la mejor prediccion."""
    import requests

    url = (
        f"{CV_ENDPOINT.rstrip('/')}/customvision/v3.0/Prediction/{CV_PROJECT_ID}"
        f"/classify/iterations/{CV_ITERATION}/image"
    )
    respuesta = requests.post(
        url,
        headers={"Prediction-Key": CV_KEY, "Content-Type": "application/octet-stream"},
        data=datos,
        timeout=15,
    )
    respuesta.raise_for_status()
    mejor = max(respuesta.json()["predictions"], key=lambda p: p["probability"])
    return mejor["tagName"], float(mejor["probability"])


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
        print(f"AVISO: no se pudo enviar a Service Bus ({error}). Se guarda para reintentar.")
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
        if jpeg:
            nombre = f"{DEVICE_ID}/{ahora:%Y/%m/%d}/{ahora:%H%M%S}_{especie or 'sin-especie'}.jpg"
            imagen_url = subir_blob(jpeg, nombre)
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
        print(f"AVISO: fallo al reportar el ciclo ({error})")


def reportar_en_hilo(*args) -> None:
    threading.Thread(target=reportar, args=args, daemon=True).start()


# -------------------------------------------------------------------- Dispensar
def dispensar(manual: bool) -> str:
    """Diagrama dispensar(manual). Devuelve el resultado del ciclo."""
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
        time.sleep(APERTURA_S)
        compuerta.angle = ANGULO_CERRADO
        time.sleep(0.4)          # deja que el servo llegue a 0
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
            print("Primero debe detectarse presencia con el sensor TOF (o escribe PRESENCIA).")
            return
        esperando_identificacion = False

    ultima_especie = especie
    detalle = "" if confianza is None else f" (confianza {confianza:.0%})"
    print(f"Identificacion ({origen}): {ultima_especie}{detalle}")
    resultado = dispensar(False)
    ultimo_ciclo = time.monotonic()
    reportar_en_hilo(resultado, False, especie, confianza, jpeg)


def identificacion_automatica() -> bool:
    return camara is not None and all((CV_ENDPOINT, CV_KEY, CV_PROJECT_ID, CV_ITERATION))


def identificar_con_camara() -> None:
    """Foto -> Custom Vision -> especie. Corre en un hilo para no bloquear el sensor."""
    global esperando_identificacion, ultimo_ciclo

    def cancelar(resultado: str, jpeg: bytes | None = None, confianza: float | None = None) -> None:
        global esperando_identificacion, ultimo_ciclo
        with estado_lock:
            esperando_identificacion = False
        ultimo_ciclo = time.monotonic()
        reportar_en_hilo(resultado, False, None, confianza, jpeg)

    try:
        jpeg = camara.capturar_jpeg()
    except Exception as error:
        print(f"ERROR: no se pudo tomar la foto ({error})")
        cancelar("ERROR_CAMARA")
        return

    try:
        etiqueta, probabilidad = clasificar(jpeg)
    except Exception as error:
        print(f"ERROR: Custom Vision no respondio ({error})")
        cancelar("ERROR_IDENTIFICACION", jpeg)
        return

    especie = ETIQUETAS_CV.get(etiqueta.strip().lower())
    if especie is None or probabilidad < UMBRAL_CONFIANZA:
        print(f"No se identifico una mascota (etiqueta '{etiqueta}', {probabilidad:.0%}). No se dispensa.")
        cancelar("SIN_IDENTIFICACION", jpeg, probabilidad)
        return

    procesar_especie(especie, probabilidad, "camara", jpeg)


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
    if datos.get("dispositivo") not in (None, DEVICE_ID):
        print(f"Comando para otro dispositivo ({datos.get('dispositivo')}), se ignora.")
        return
    comando = str(datos.get("comando", "")).strip().upper()
    if comando != "ALIMENTAR":
        print(f"Comando remoto no reconocido: {comando or '(vacio)'}")
        return
    print("Orden remota desde la app: ALIMENTAR")
    resultado = dispensar(True)
    extra = {"mascota_id": datos.get("mascota_id"), "comando_id": datos.get("comando_id")}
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
            with ServiceBusClient.from_connection_string(SB_CONN) as cliente:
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
            print(f"AVISO: sin conexion con la cola de comandos ({error}). Reintento en {espera} s.")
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
    if tof is None:
        print("Presencia (TOF): sin sensor (usa el comando PRESENCIA)")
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
    parser.add_argument("--calibrar", action="store_true", help="calibra la celda de carga y termina")
    args = parser.parse_args()
    if args.calibrar:
        calibrar()
        return

    iniciar_hardware()
    signal.signal(signal.SIGTERM, lambda *_: salir.set())

    compuerta.angle = ANGULO_CERRADO
    time.sleep(0.4)
    compuerta.detach()

    if tof is not None:
        threading.Thread(target=vigilar_presencia, daemon=True).start()
    threading.Thread(target=vigilar_nivel_deposito, daemon=True).start()
    if SB_CONN:
        threading.Thread(target=escuchar_comandos, daemon=True).start()
    reenviar_pendientes()

    print("Alimentador inteligente - proyecto integrador")
    if tof is not None:
        print(f"Presencia: TOF activo (umbral {TOF_PRESENCIA_MM} mm)")
    else:
        print("Presencia: sin TOF, usa el comando PRESENCIA")
    print("Identificacion:", "camara + Custom Vision" if identificacion_automatica() else "simulada")
    print("Azure Blob:", "si" if BLOB_CONN else "no", "| Service Bus:", "si" if SB_CONN else "no")
    if SB_CONN:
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
        compuerta.close()
        distancia.close()
        if hx is not None:
            hx.cerrar()
        if camara is not None:
            camara.cerrar()


if __name__ == "__main__":
    main()
