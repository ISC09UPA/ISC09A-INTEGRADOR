import argparse
import json
import os
import re
import threading
import time
import uuid
from datetime import datetime, timedelta
from pathlib import Path


import cv2
from adafruit_extended_bus import ExtendedI2C
from adafruit_pn532.adafruit_pn532 import MIFARE_CMD_AUTH_A
from adafruit_pn532.i2c import PN532_I2C
from azure.servicebus import ServiceBusClient, ServiceBusMessage
from gpiozero import LED, Buzzer, PWMOutputDevice
from luma.core.interface.serial import i2c as luma_i2c
from luma.core.render import canvas
from luma.oled.device import sh1106, ssd1306
from PIL import ImageFont
from RPLCD.i2c import CharLCD
from smbus2 import SMBus, i2c_msg

try:
    from libcamera import Transform
    from picamera2 import Picamera2
except ImportError:
    Picamera2 = Transform = None

# ---------------- Pines (numeración GPIO/BCM) ----------------
PIN_LED_VERDE = 14      # pin físico 8
PIN_LED_AMARILLO = 15   # pin físico 10
PIN_LED_ROJO = 18       # pin físico 12
PIN_BUZZER = 25         # pin físico 22 (señal +), GND en pin 20
TIPO_BUZZER = "pasivo"  
FRECUENCIA_BUZZER = 2500  # Hz del tono para el buzzer pasivo

# ---------------- Buses I2C por software (ver /boot/firmware/config.txt) ----------------
BUS_NFC = 3        # SDA = GPIO23 (pin 16), SCL = GPIO24 (pin 18)
BUS_PANTALLA = 4   # SDA = GPIO21 (pin 40), SCL = GPIO20 (pin 38)
DIRECCION_NFC = 0x24

# ---------------- Pantalla ----------------
TIPO_PANTALLA = "oled"      # "lcd" (16x2 con módulo I2C) u "oled" (128x64)
DIRECCION_PANTALLA = 0x3C   # LCD: 0x27 o 0x3F | OLED: 0x3C  (compruébala con i2cdetect -y 4)
CHIP_OLED = "ssd1306"       # "ssd1306" (OLED de 0.96") o "sh1106" (muchas OLED de 1.3")


# ---------------- Cámara ----------------
TIPO_CAMARA = "csi"            # "csi" (Raspberry Pi Camera por cable plano) o "usb" (webcam)
GIRAR_CAMARA_180 = False       # True si la cámara quedó montada de cabeza
INDICE_CAMARA = 0              # solo webcam USB: 0 = /dev/video0
MODO_SENSOR_CSI = (1296, 972)  # modo del sensor OV5647; el de 640x480 falla en algunas cámaras
ESPERA_FOTO = 5                # segundos máximos esperando una foto de la cámara
TAMANO_MAXIMO_FOTO = 200 * 1024   # se comprime hasta este tamaño (la API acepta hasta 4 MB)

# ---------------- Azure Service Bus ----------------
VARIABLE_SERVICE_BUS = "IOT_SERVICEBUS"  
ARCHIVO_SERVICE_BUS = Path(__file__).resolve().parent / "azure_service_bus.json"
COLA_AUTH_SOLICITUDES = "iot-auth-solicitudes"
COLA_AUTH_RESPUESTAS = "iot-auth-respuestas"
COLA_VENTA_ESCANEOS = "iot-venta-escaneos"
COLA_ESCANEOS_RESPUESTAS = "iot-escaneos-respuestas"
ESPERA_RESPUESTA_ACCESO = 15   # segundos máximos esperando la respuesta de acceso
ESPERA_RESPUESTA_PIEZA = 5     # segundos máximos esperando la respuesta de un escaneo
VIDA_MENSAJE = timedelta(minutes=1)   # la API descarta mensajes de más de 60 s
REINTENTOS_ENVIO = 3           # intentos de envío si falla la red

# ---------------- Etiquetas ----------------
INTENTOS_LECTURA_TEXTO = 3     # si la etiqueta se mueve a mitad de la lectura
MAXIMO_PAGINAS_NTAG = 128      # páginas que se leen como máximo en etiquetas NTAG
LLAVES_MIFARE = (              # llaves que se prueban en tarjetas MIFARE Classic
    bytes.fromhex("D3F7D3F7D3F7"),   # llave estándar de los sectores NDEF
    bytes.fromhex("FFFFFFFFFFFF"),   # llave de fábrica
)
ESPERA_BUS_NFC = 3             # segundos máximos para que el PN532 conteste al despertarlo

# ---------------- Tiempos (segundos) ----------------
TIEMPO_ENTRE_LECTURAS = 0.5   # sin ver la etiqueta antes de volver a contarla
TIEMPO_AVISO = 3              # que se muestra un aviso antes de volver a reposo
TIEMPO_LED_ACCESO = 2         # que se queda encendido el LED verde o rojo tras un acceso
TIEMPO_LED_SIN_SESION = 1     # LED rojo cuando llega una pieza sin nadie con sesión
DURACION_SESION = 60          # sin actividad antes de cerrar la sesión (cada lectura la renueva)
CARACTERES_POR_LINEA = 21     # OLED 128x64 con la fuente por defecto


def registrar_evento(tipo, **datos):
    evento = {"evento": tipo, "fecha": datetime.now().isoformat(timespec="seconds"), **datos}
    print(json.dumps(evento, ensure_ascii=False), flush=True)


def cargar_config_service_bus():
    """Devuelve {"cadena_conexion": ...} o None si no está configurada."""
    cadena = os.environ.get(VARIABLE_SERVICE_BUS, "").strip()
    if not cadena:
        try:
            with open(ARCHIVO_SERVICE_BUS, encoding="utf-8") as archivo:
                cadena = json.load(archivo).get("cadena_conexion", "").strip()
        except (FileNotFoundError, json.JSONDecodeError, AttributeError):
            cadena = ""
    if not cadena or "PEGA_AQUI" in cadena:
        return None
    return {"cadena_conexion": cadena}


def normalizar_hex(texto):
    """Mayúsculas y sin ':', '-' ni espacios, igual que la API."""
    return re.sub(r"[\s:\-]", "", texto).upper()


def es_hex_valido(texto):
    return re.fullmatch(r"[0-9A-F]{1,32}", texto) is not None


class ClienteIoT:
    def __init__(self, cadena_conexion):
        self.cadena_conexion = cadena_conexion
        self.cliente = None
        self.emisores = {}
        self.receptores = {}
        self.vencidas = set()

    def _cliente(self):
        if self.cliente is None:
            self.cliente = ServiceBusClient.from_connection_string(self.cadena_conexion)
        return self.cliente

    def _emisor(self, cola):
        if cola not in self.emisores:
            self.emisores[cola] = self._cliente().get_queue_sender(queue_name=cola)
        return self.emisores[cola]

    def _receptor(self, cola):
        if cola not in self.receptores:
            self.receptores[cola] = self._cliente().get_queue_receiver(queue_name=cola)
        return self.receptores[cola]

    def cerrar(self):
        for conexion in [*self.emisores.values(), *self.receptores.values(), self.cliente]:
            try:
                if conexion:
                    conexion.close()
            except Exception:
                pass
        self.emisores = {}
        self.receptores = {}
        self.cliente = None

    def conectar(self):
        """Abre las conexiones al arrancar para que la primera lectura no espere."""
        for cola in (COLA_AUTH_SOLICITUDES, COLA_VENTA_ESCANEOS):
            self._emisor(cola)._open_with_retry()
        for cola in (COLA_AUTH_RESPUESTAS, COLA_ESCANEOS_RESPUESTAS):
            self._receptor(cola)._open_with_retry()

    def _enviar(self, cola, mensaje):
        # Si falla la red se reintenta con espera creciente (0.5 s, 1 s...) y una conexión
        # nueva; si ningún intento sale, el error sube y la pieza no cuenta como enviada.
        for intento in range(1, REINTENTOS_ENVIO + 1):
            try:
                self._emisor(cola).send_messages(mensaje, timeout=10)
                return
            except Exception:
                self.cerrar()
                if intento == REINTENTOS_ENVIO:
                    raise
                time.sleep(0.5 * intento)

    def _esperar_respuesta(self, cola, correlacion, espera):
        receptor = self._receptor(cola)
        fin = time.monotonic() + espera
        while (restante := fin - time.monotonic()) > 0:
            for mensaje in receptor.receive_messages(max_message_count=10,
                                                     max_wait_time=max(0.5, min(restante, 2))):
                if mensaje.correlation_id == correlacion:
                    receptor.complete_message(mensaje)
                    return json.loads(b"".join(mensaje.body))
                if mensaje.correlation_id in self.vencidas:
                    receptor.complete_message(mensaje)
                    self.vencidas.discard(mensaje.correlation_id)
                else:
                    receptor.abandon_message(mensaje)
                    time.sleep(0.2)  # da tiempo a que el otro dispositivo la tome
        self.vencidas.add(correlacion)
        return None

    def _solicitar(self, cola_envio, cola_respuesta, mensaje, espera):
        try:
            self._receptor(cola_respuesta)  # se abre ANTES de enviar
            self._enviar(cola_envio, mensaje)
            return self._esperar_respuesta(cola_respuesta, mensaje.correlation_id, espera)
        except Exception:
            self.cerrar()
            raise

    def solicitar_acceso(self, uid, foto_jpg, espera=ESPERA_RESPUESTA_ACCESO):
        #Manda foto + UID de la tarjeta; devuelve la respuesta (dict) o None si no llegó.
        mensaje = ServiceBusMessage(foto_jpg, content_type="image/jpeg",
                                    correlation_id=uuid.uuid4().hex,
                                    application_properties={"nfc": uid},
                                    time_to_live=VIDA_MENSAJE)
        return self._solicitar(COLA_AUTH_SOLICITUDES, COLA_AUTH_RESPUESTAS, mensaje, espera)

    def enviar_etiqueta(self, uid, texto, usuario_id, espera=ESPERA_RESPUESTA_PIEZA):
        #Manda una pieza o paquete; devuelve la respuesta (venta, recepción o consulta) o None.
        contenido = {"id": uid, "familia": texto, "usuarioId": usuario_id}
        mensaje = ServiceBusMessage(json.dumps(contenido, ensure_ascii=False),
                                    content_type="application/json",
                                    correlation_id=uuid.uuid4().hex,
                                    time_to_live=VIDA_MENSAJE)
        return self._solicitar(COLA_VENTA_ESCANEOS, COLA_ESCANEOS_RESPUESTAS, mensaje, espera)


class BusNfcTrabado(RuntimeError):
    pass


def despertar_pn532_con_limite():
    # Si el PN532 se queda trabado sostiene la línea SCL en 0 V y la lectura nunca regresa.
    # Se despierta en otro hilo para poder avisar en lugar de congelar el programa.
    resultado = {}
    hilo = threading.Thread(target=lambda: resultado.update(ok=despertar_pn532()), daemon=True)
    hilo.start()
    hilo.join(ESPERA_BUS_NFC)
    if hilo.is_alive():
        raise BusNfcTrabado(
            "el bus I2C del NFC está trabado (SCL en 0 V): desconecta los 4 cables del "
            "PN532, vuelve a conectarlos y reinicia el programa")
    return resultado.get("ok", False)


def despertar_pn532(intentos=10):
    with SMBus(BUS_NFC) as bus:
        for _ in range(intentos):
            try:
                bus.i2c_rdwr(i2c_msg.read(DIRECCION_NFC, 1))
                return True
            except OSError:
                time.sleep(0.1)
    return False


def iniciar_nfc(intentos=5):
    if not Path(f"/dev/i2c-{BUS_NFC}").exists():
        raise RuntimeError(
            f"no existe el bus /dev/i2c-{BUS_NFC}: falta la linea "
            f"dtoverlay=i2c-gpio,bus={BUS_NFC},i2c_gpio_sda=23,i2c_gpio_scl=24 "
            "en /boot/firmware/config.txt (y reiniciar)"
        )

    ultimo_error = None
    for _ in range(intentos):
        try:
            despertar_pn532_con_limite()
            lector = PN532_I2C(ExtendedI2C(BUS_NFC), debug=False)
            _, version, revision, _ = lector.firmware_version
            lector.SAM_configuration()
            return lector, f"{version}.{revision}"
        except BusNfcTrabado:
            raise  # reintentar no sirve: hay que desconectar el módulo
        except Exception as error:
            ultimo_error = error
            time.sleep(0.5)
    raise RuntimeError(f"{type(ultimo_error).__name__}: {ultimo_error}")


def leer_uid(lector, timeout=0.1):
    try:
        uid = lector.read_passive_target(timeout=timeout)
    except Exception:
        return None  # lectura incompleta ocasional del bus: se ignora y se vuelve a leer
    return bytes(uid).hex().upper() if uid else None


def extraer_texto_ndef(datos):
    i = 0
    while i < len(datos):
        tipo_tlv = datos[i]
        if tipo_tlv == 0x00:          # relleno
            i += 1
            continue
        if tipo_tlv == 0xFE:          # fin de los datos
            return None
        if datos[i + 1] == 0xFF:      # largo de 3 bytes
            largo, inicio = (datos[i + 2] << 8) | datos[i + 3], i + 4
        else:
            largo, inicio = datos[i + 1], i + 2
        valor = datos[inicio:inicio + largo]
        if len(valor) < largo:
            raise IndexError("faltan datos del TLV")
        if tipo_tlv != 0x03:
            i = inicio + largo
            continue

        respaldo = None   # contenido de otro tipo de registro, por si no hay de texto
        j = 0
        while j < len(valor):
            encabezado = valor[j]
            registro_corto = encabezado & 0x10
            tiene_id = encabezado & 0x08
            largo_tipo = valor[j + 1]
            j += 2
            if registro_corto:
                largo_contenido = valor[j]
                j += 1
            else:
                largo_contenido = int.from_bytes(valor[j:j + 4], "big")
                j += 4
            largo_id = valor[j] if tiene_id else 0
            j += 1 if tiene_id else 0
            tipo_registro = bytes(valor[j:j + largo_tipo])
            j += largo_tipo + largo_id
            contenido = bytes(valor[j:j + largo_contenido])
            j += largo_contenido
            if (encabezado & 0x07) == 0x01 and tipo_registro == b"T" and contenido:
                estado = contenido[0]
                largo_idioma = estado & 0x3F
                codificacion = "utf-16" if estado & 0x80 else "utf-8"
                return contenido[1 + largo_idioma:].decode(codificacion, errors="replace").strip()
            if respaldo is None and contenido:
                # Registro URI ("U"): el primer byte es el prefijo (http://...), se quita.
                datos_registro = contenido[1:] if tipo_registro == b"U" else contenido
                respaldo = datos_registro.decode("utf-8", errors="replace").strip() or None
            if encabezado & 0x40:     # último registro del mensaje
                break
        return respaldo
    raise IndexError("no apareció el final de los datos")


def leer_texto_ntag(lector):
    datos = bytearray()
    for pagina in range(4, 4 + MAXIMO_PAGINAS_NTAG, 4):
        bloque = lector.mifare_classic_read_block(pagina)
        if bloque is None:
            raise RuntimeError(f"no se pudo leer la página {pagina}")
        datos += bloque
        if not any(datos):
            return None   # etiqueta sin formato NDEF (memoria en ceros)
        try:
            return extraer_texto_ndef(datos)
        except IndexError:
            continue
    return None


def leer_texto_mifare_classic(lector, uid_bytes):
    datos = bytearray()
    sector_autenticado = None
    for bloque in range(4, 64):
        if bloque % 4 == 3:
            continue
        sector = bloque // 4
        if sector != sector_autenticado:
            for llave in LLAVES_MIFARE:
                if lector.mifare_classic_authenticate_block(uid_bytes, bloque, MIFARE_CMD_AUTH_A, llave):
                    sector_autenticado = sector
                    break
                # Una autenticación fallida deja la tarjeta dormida: se vuelve a seleccionar.
                lector.read_passive_target(timeout=0.2)
            else:
                if sector == 1:
                    return None
                raise RuntimeError(f"no se pudo abrir el sector {sector}")
        contenido = lector.mifare_classic_read_block(bloque)
        if contenido is None:
            raise RuntimeError(f"no se pudo leer el bloque {bloque}")
        datos += contenido
        if not any(datos):
            return None   # memoria en ceros: no hay mensaje NDEF
        try:
            return extraer_texto_ndef(datos)
        except IndexError:
            continue
    return None


def leer_texto_etiqueta(lector, uid):
    """Devuelve el texto grabado en la etiqueta (la familia del producto) o None si no tiene."""
    ultimo_error = None
    for _ in range(INTENTOS_LECTURA_TEXTO):
        try:
            if len(uid) == 8:
                return leer_texto_mifare_classic(lector, bytes.fromhex(uid))
            return leer_texto_ntag(lector)
        except Exception as error:
            ultimo_error = error
            lector.read_passive_target(timeout=0.2)  # se vuelve a seleccionar la etiqueta
    raise RuntimeError(f"{type(ultimo_error).__name__}: {ultimo_error}")


class BuzzerPasivo:
    def __init__(self, pin, frecuencia=FRECUENCIA_BUZZER):
        self.salida = PWMOutputDevice(pin, frequency=frecuencia, initial_value=0)
        self.cancelar = threading.Event()
        self.hilo = None

    def beep(self, on_time=0.1, off_time=0.1, n=1, background=True):
        self.off()
        self.cancelar.clear()
        if background:
            self.hilo = threading.Thread(target=self._sonar, args=(on_time, off_time, n), daemon=True)
            self.hilo.start()
        else:
            self._sonar(on_time, off_time, n)

    def _sonar(self, on_time, off_time, n):
        for numero in range(n):
            self.salida.value = 0.5
            if self.cancelar.wait(on_time):
                break
            self.salida.value = 0
            if numero < n - 1 and self.cancelar.wait(off_time):
                break
        self.salida.value = 0

    def off(self):
        self.cancelar.set()
        if self.hilo and self.hilo.is_alive() and self.hilo is not threading.current_thread():
            self.hilo.join(timeout=1)
        self.salida.value = 0

    def close(self):
        self.off()
        self.salida.close()


def crear_buzzer():
    return BuzzerPasivo(PIN_BUZZER) if TIPO_BUZZER == "pasivo" else Buzzer(PIN_BUZZER)


class Camara:
    def __init__(self, tipo=TIPO_CAMARA, indice=INDICE_CAMARA):
        self.tipo = tipo
        if tipo == "csi":
            if Picamera2 is None:
                raise RuntimeError("falta picamera2: sudo apt install -y python3-picamera2")
            if not Picamera2.global_camera_info():
                raise RuntimeError("no se detectó la cámara CSI (revisa el cable plano y "
                                   "rpicam-hello --list-cameras)")
            self.picam2 = Picamera2()
            giro = Transform(hflip=1, vflip=1) if GIRAR_CAMARA_180 else Transform()
            config = self.picam2.create_still_configuration(
                main={"size": (640, 480), "format": "RGB888"}, raw={"size": MODO_SENSOR_CSI},
                transform=giro)
            self.picam2.configure(config)
            self.picam2.start()
            time.sleep(1.5)  # deja que la cámara ajuste exposición y balance de blancos
        else:
            self.captura = cv2.VideoCapture(indice, cv2.CAP_V4L2)
            if not self.captura.isOpened():
                raise RuntimeError(f"no se encontró la cámara /dev/video{indice}")
            self.captura.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
            self.captura.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)

    def tomar_foto_jpg(self):
        if self.tipo == "csi":
            trabajo = self.picam2.capture_array("main", wait=False)
            try:
                imagen = trabajo.get_result(timeout=ESPERA_FOTO)
            except TimeoutError:
                raise RuntimeError(f"la cámara no entregó imagen en {ESPERA_FOTO} s "
                                   "(revisa el cable plano y reinicia la Raspberry)") from None
        else:
            for _ in range(5):
                self.captura.grab()
            exito, imagen = self.captura.read()
            if not exito:
                raise RuntimeError("la cámara no devolvió imagen")
        # Se baja la calidad hasta que la foto quede debajo del límite del backend.
        for calidad in (90, 80, 70, 60, 50, 40):
            exito, jpg = cv2.imencode(".jpg", imagen, [cv2.IMWRITE_JPEG_QUALITY, calidad])
            if not exito:
                raise RuntimeError("no se pudo convertir la foto a JPG")
            if len(jpg) < TAMANO_MAXIMO_FOTO:
                return jpg.tobytes()
        raise RuntimeError("la foto no cabe en 200 KB")

    def cerrar(self):
        try:
            if self.tipo == "csi":
                self.picam2.stop()
                self.picam2.close()
            else:
                self.captura.release()
        except Exception:
            pass


class Pantalla:
    # Si la pantalla no responde, el sistema sigue funcionando y los mensajes
    # solo se ven en la consola.

    def __init__(self, tipo, bus, direccion):
        self.tipo = tipo
        self.disp = None
        try:
            if tipo == "lcd":
                self.disp = CharLCD("PCF8574", direccion, port=bus, cols=16, rows=2)
                self.disp.clear()
            elif tipo == "oled":
                conexion = luma_i2c(bus=SMBus(bus), address=direccion)
                modelo_oled = sh1106 if CHIP_OLED == "sh1106" else ssd1306
                self.disp = modelo_oled(conexion)
                self.fuente = ImageFont.load_default()
            else:
                raise ValueError(f"tipo de pantalla desconocido: {tipo}")
        except Exception as error:
            print(f"[pantalla] no disponible ({error}); los mensajes se mostrarán en consola")
            self.disp = None

    def mostrar(self, linea_superior, linea_inferior=""):
        print(f"[pantalla] {linea_superior} | {linea_inferior}", flush=True)
        if self.disp is None:
            return
        # Hasta 3 intentos: un error aislado del bus no debe dejar la pantalla sin actualizar.
        for intento in range(3):
            es_ultimo_intento = intento == 2
            if self._dibujar(linea_superior, linea_inferior, es_ultimo_intento):
                return
            time.sleep(0.05)

    def _dibujar(self, linea_superior, linea_inferior, avisar_si_falla):
        try:
            if self.tipo == "lcd":
                self.disp.clear()
                self.disp.write_string(linea_superior[:16])
                self.disp.cursor_pos = (1, 0)
                self.disp.write_string(linea_inferior[:16])
            else:
                with canvas(self.disp) as dibujo:
                    dibujo.text((0, 10), linea_superior, fill="white", font=self.fuente)
                    dibujo.text((0, 34), linea_inferior, fill="white", font=self.fuente)
            return True
        except Exception as error:
            if avisar_si_falla:
                print(f"[pantalla] error al escribir: {error}")
            return False

    def apagar(self):
        if self.disp is None:
            return
        try:
            if self.tipo == "lcd":
                self.disp.close(clear=True)
            else:
                self.disp.clear()
        except Exception:
            pass


def dividir_en_lineas(texto, ancho=CARACTERES_POR_LINEA):
    """Parte un texto en 2 líneas para la pantalla, cortando entre palabras si se puede."""
    texto = " ".join(str(texto or "").split())
    # "Confianza insuficiente (49 %, se requiere 60 %)" no cabe en 2 líneas de 21.
    confianza = re.fullmatch(r"Confianza insuficiente \((\d+) ?%, se requiere (\d+) ?%\)", texto)
    if confianza:
        return "Confianza baja", f"{confianza[1]}% (minimo {confianza[2]}%)"
    if len(texto) <= ancho:
        return texto, ""
    palabras = texto.split(" ")
    linea_1 = ""
    while palabras and len(f"{linea_1} {palabras[0]}".strip()) <= ancho:
        linea_1 = f"{linea_1} {palabras.pop(0)}".strip()
    if not linea_1:   # una sola palabra más larga que la línea
        return texto[:ancho], texto[ancho:ancho * 2]
    return linea_1, " ".join(palabras)[:ancho]


def numero(valor):
    """4.0 -> "4", 2.5 -> "2.5", None -> "?"."""
    return "?" if valor is None else f"{valor:g}"


class Almacen:
    def __init__(self):
        self.led_verde = LED(PIN_LED_VERDE)
        self.led_amarillo = LED(PIN_LED_AMARILLO)
        self.led_rojo = LED(PIN_LED_ROJO)
        self.leds_por_nivel = {"verde": self.led_verde, "amarillo": self.led_amarillo,
                               "rojo": self.led_rojo}
        self.buzzer = crear_buzzer()
        self.pantalla = Pantalla(TIPO_PANTALLA, BUS_PANTALLA, DIRECCION_PANTALLA)

        self.lector_nfc = None
        self.camara = None
        self.iot = None
        self.ultima_etiqueta = None
        self.momento_ultima_lectura = 0.0
        # {"uid", "usuario_id", "nombre", "expira"} mientras hay un usuario autenticado
        self.sesion = None

    def iniciar(self):
        self.pantalla.mostrar("Iniciando...")
        try:
            self.lector_nfc, version_firmware = iniciar_nfc()
        except BusNfcTrabado as error:
            self.detener_por_error(str(error), "NFC trabado", "Desconecte lector")
        except Exception as error:
            self.detener_por_error(f"PN532 no detectado en el bus I2C {BUS_NFC}: {error}. "
                                   "Ejecuta diagnostico_nfc.py para ver la causa")

        try:
            self.camara = Camara()
        except Exception as error:
            registrar_evento("aviso", mensaje=f"Cámara no disponible: {error}")

        config = cargar_config_service_bus()
        if config:
            self.iot = ClienteIoT(config["cadena_conexion"])
            self.pantalla.mostrar("Conectando...")
            try:
                self.iot.conectar()
            except Exception as error:
                # Sin internet al arrancar se sigue igual: se reintenta en el primer uso.
                self.iot.cerrar()
                registrar_evento("aviso", mensaje=f"Service Bus no conectó al arrancar: "
                                                  f"{type(error).__name__}: {error}")
        else:
            registrar_evento("aviso", mensaje=f"Falta la variable de entorno {VARIABLE_SERVICE_BUS} "
                                              f"(o {ARCHIVO_SERVICE_BUS.name})")

        registrar_evento("info", mensaje="Sistema listo", firmware=version_firmware)
        self.buzzer.beep(on_time=0.08, off_time=0.08, n=2)
        self.mostrar_reposo()

    def detener_por_error(self, mensaje, linea_superior="Error lector NFC",
                          linea_inferior="Revisar conexion"):
        # LED rojo parpadeando = lector no encontrado. El programa se queda aquí hasta Ctrl+C.
        registrar_evento("error", mensaje=mensaje)
        self.pantalla.mostrar(linea_superior, linea_inferior)
        self.apagar_leds()
        self.led_rojo.blink(on_time=0.2, off_time=0.2)
        while True:
            time.sleep(1)

    def ciclo_principal(self):
        while True:
            if self.sesion and time.monotonic() > self.sesion["expira"]:
                self.cerrar_sesion("Sesion expirada")

            uid = leer_uid(self.lector_nfc)
            if uid is None:
                continue

            ahora = time.monotonic()
            misma_etiqueta = uid == self.ultima_etiqueta
            if misma_etiqueta and ahora - self.momento_ultima_lectura < TIEMPO_ENTRE_LECTURAS:
                self.momento_ultima_lectura = ahora
                continue
            self.ultima_etiqueta = uid

            self.procesar_etiqueta(uid)

            # Se toma el tiempo después de procesar: los avisos en pantalla tardan unos
            # segundos y la etiqueta puede seguir encima del lector.
            self.momento_ultima_lectura = time.monotonic()

    def procesar_etiqueta(self, uid):
        try:
            texto = leer_texto_etiqueta(self.lector_nfc, uid)
        except RuntimeError as error:
            self.buzzer.beep(on_time=0.8, off_time=0, n=1)
            registrar_evento("error", mensaje=f"No se leyó el texto de la etiqueta: {error}", uid=uid)
            self.mostrar_aviso("Lectura incompleta", "Pase de nuevo")
            return
        if not texto:
            self.procesar_tarjeta(uid)
        elif self.sesion is None:
            # Sin usuario autenticado solo se aceptan tarjetas.
            registrar_evento("etiqueta_sin_sesion", uid=uid, texto=texto)
            self.buzzer.beep(on_time=0.8, off_time=0, n=1)
            self.encender_un_momento(self.led_rojo, TIEMPO_LED_SIN_SESION)
            self.mostrar_aviso("Pase su credencial")
        else:
            self.sesion["expira"] = time.monotonic() + DURACION_SESION
            self.procesar_pieza_o_paquete(uid, texto)

    # ---------------- Piezas y paquetes: venta, recepción o consulta ----------------

    def procesar_pieza_o_paquete(self, uid, texto):
        texto_normalizado = normalizar_hex(texto)
        if es_hex_valido(texto_normalizado):
            texto = texto_normalizado
        # Si no es hexadecimal se manda tal cual: la API lo rechaza con su motivo y así
        # queda registrado en su bitácora.

        if self.iot is None:
            self.avisar_error("Sin Service Bus", f"Falta {VARIABLE_SERVICE_BUS}", uid=uid)
            return

        self.apagar_leds()
        self.pantalla.mostrar("Consultando...", uid[-CARACTERES_POR_LINEA:])
        try:
            respuesta = self.iot.enviar_etiqueta(uid, texto, self.sesion["usuario_id"])
        except Exception as error:
            registrar_evento("error", mensaje=f"Etiqueta no enviada: {type(error).__name__}: {error}",
                             uid=uid, texto=texto)
            self.sin_respuesta("Error de red", "Pase de nuevo")
            return
        if respuesta is None:
            registrar_evento("sin_respuesta", cola=COLA_ESCANEOS_RESPUESTAS, uid=uid, texto=texto)
            self.sin_respuesta("Sin respuesta", "Revisa la red")
            return

        registrar_evento("escaneo", uid=uid, texto=texto, usuario=self.sesion["nombre"], **respuesta)
        modo = respuesta.get("modo")
        nivel = respuesta.get("nivel")
        motivo = respuesta.get("motivo") or ""
        producto = respuesta.get("producto") or ""
        referencia = producto.split(" · ")[0]

        self.mostrar_nivel(nivel)
        if modo == "consulta" and respuesta.get("aceptado"):
            self.buzzer.beep(on_time=0.08, off_time=0, n=1)
            minimo = respuesta.get("minimo")
            texto_minimo = f" (min {numero(minimo)})" if minimo else ""
            self.mostrar_aviso(referencia or producto,
                               f"Stock: {numero(respuesta.get('existencia'))}{texto_minimo}")
        elif respuesta.get("aceptado"):
            self.buzzer.beep(on_time=0.08, off_time=0.08, n=2)
            titulo = "Paquete leido" if modo == "recepcion" else "Agregada a venta"
            self.mostrar_aviso(titulo, referencia)
        elif nivel == "amarillo":
            # Duplicada: es una alerta, no un error.
            self.buzzer.beep(on_time=0.05, off_time=0.05, n=2)
            self.mostrar_aviso(motivo, referencia)
        elif referencia:
            self.buzzer.beep(on_time=0.8, off_time=0, n=1)
            self.mostrar_aviso(motivo, referencia)
        else:
            # Código no registrado, usuario sin almacén...: el motivo ocupa las 2 líneas.
            self.buzzer.beep(on_time=0.8, off_time=0, n=1)
            self.mostrar_aviso(*dividir_en_lineas(motivo))

    def sin_respuesta(self, linea_superior, linea_inferior):
        self.buzzer.beep(on_time=0.8, off_time=0, n=1)
        self.apagar_leds()
        self.led_amarillo.blink(on_time=0.2, off_time=0.2)
        self.mostrar_aviso(linea_superior, linea_inferior)
        self.led_amarillo.off()

    # ---------------- Tarjetas: acceso con rostro y sesión ----------------

    def procesar_tarjeta(self, uid):
        if self.sesion and uid == self.sesion["uid"]:
            self.cerrar_sesion("Sesion cerrada")
            return
        if self.camara is None:
            self.negar_acceso(uid, "Sin camara")
            return
        if self.iot is None:
            self.negar_acceso(uid, "Sin Service Bus")
            return

        self.apagar_leds()
        self.pantalla.mostrar("Mire a la camara")
        time.sleep(1)  # tiempo para que la persona se acomode frente a la cámara
        try:
            foto = self.camara.tomar_foto_jpg()
        except RuntimeError as error:
            registrar_evento("error", mensaje=str(error))
            self.negar_acceso(uid, "Falla camara")
            return

        # La verificación puede tardar hasta 15 s; mientras tanto no se leen otras etiquetas.
        self.pantalla.mostrar("Verificando...")
        try:
            respuesta = self.iot.solicitar_acceso(uid, foto)
        except Exception as error:
            registrar_evento("error", mensaje=f"Service Bus: {type(error).__name__}: {error}")
            self.negar_acceso(uid, "Sin conexion")
            return
        if respuesta is None:
            self.negar_acceso(uid, "Sin respuesta")
            return

        confianza = respuesta.get("confianza")
        if respuesta.get("permitido") is not True:
            self.negar_acceso(uid, respuesta.get("motivo") or "No autorizado", confianza)
            return

        nombre = respuesta.get("nombre") or "usuario"
        anterior = self.sesion["nombre"] if self.sesion else None
        self.sesion = {"uid": uid, "usuario_id": respuesta.get("usuarioId"), "nombre": nombre,
                       "expira": time.monotonic() + DURACION_SESION}
        registrar_evento("inicio_sesion", usuario=nombre, usuario_id=respuesta.get("usuarioId"),
                         uid=uid, confianza=confianza, reemplaza_a=anterior)
        self.buzzer.beep(on_time=0.08, off_time=0.08, n=2)
        self.pantalla.mostrar("Acceso concedido", f"Hola {nombre}"[:CARACTERES_POR_LINEA])
        self.encender_un_momento(self.led_verde, TIEMPO_LED_ACCESO)
        self.esperar_y_volver_a_reposo(TIEMPO_AVISO - TIEMPO_LED_ACCESO)

    def negar_acceso(self, uid, motivo, confianza=None):
        registrar_evento("acceso_negado", uid=uid, motivo=motivo, confianza=confianza)
        self.buzzer.beep(on_time=0.8, off_time=0, n=1)
        linea_1, linea_2 = dividir_en_lineas(motivo)
        if linea_2:
            self.pantalla.mostrar(linea_1, linea_2)
        else:
            self.pantalla.mostrar("Acceso denegado", linea_1)
        self.encender_un_momento(self.led_rojo, TIEMPO_LED_ACCESO)
        self.esperar_y_volver_a_reposo(TIEMPO_AVISO - TIEMPO_LED_ACCESO)

    def cerrar_sesion(self, motivo):
        registrar_evento("cierre_sesion", usuario=self.sesion["nombre"], motivo=motivo)
        self.sesion = None
        self.apagar_leds()
        self.buzzer.beep(on_time=0.08, off_time=0, n=1)
        self.mostrar_aviso(motivo)

    # ---------------- Pantalla, LEDs y avisos ----------------

    def avisar_error(self, linea_superior, linea_inferior, **datos):
        registrar_evento("error", mensaje=f"{linea_superior}: {linea_inferior}", **datos)
        self.buzzer.beep(on_time=0.8, off_time=0, n=1)
        self.mostrar_aviso(linea_superior, linea_inferior)

    def mostrar_nivel(self, nivel):
        self.apagar_leds()
        if nivel in self.leds_por_nivel:
            self.leds_por_nivel[nivel].on()

    def encender_un_momento(self, led, segundos):
        self.apagar_leds()
        led.on()
        time.sleep(segundos)
        led.off()

    def apagar_leds(self):
        for led in self.leds_por_nivel.values():
            led.off()

    def mostrar_reposo(self):
        if self.sesion:
            self.pantalla.mostrar(f"Hola {self.sesion['nombre']}"[:CARACTERES_POR_LINEA],
                                  "Pase pieza o paquete")
        else:
            self.pantalla.mostrar("Pase su credencial")

    def esperar_y_volver_a_reposo(self, segundos):
        time.sleep(max(0, segundos))
        self.mostrar_reposo()

    def mostrar_aviso(self, linea_superior, linea_inferior=""):
        self.pantalla.mostrar(str(linea_superior)[:CARACTERES_POR_LINEA],
                              str(linea_inferior)[:CARACTERES_POR_LINEA])
        self.esperar_y_volver_a_reposo(TIEMPO_AVISO)

    def apagar_todo(self):
        for dispositivo in (*self.leds_por_nivel.values(), self.buzzer):
            dispositivo.off()
        self.pantalla.apagar()
        if self.camara:
            self.camara.cerrar()
        if self.iot:
            self.iot.cerrar()


def main():
    parser = argparse.ArgumentParser(
        description="Embebido del almacén: acceso con tarjeta + rostro y lectura de piezas/paquetes")
    parser.parse_args()

    almacen = Almacen()
    try:
        almacen.iniciar()
        almacen.ciclo_principal()
    except KeyboardInterrupt:
        print("\nPrograma detenido.")
    finally:
        almacen.apagar_todo()


if __name__ == "__main__":
    main()
