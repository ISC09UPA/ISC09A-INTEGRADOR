"""Conexión de la Raspberry con Azure IoT Hub (contrato de integración v1.3, sección 1).

- Manda a la nube lo que está en SQLite con enviado = 0 (lecturas y riegos) y lo marca como
  enviado solo cuando IoT Hub confirmó el mensaje. Si no hay internet, se queda guardado y se
  manda al reconectar, con la hora en que se midió.
- Recibe comandos de la app (métodos directos: regar, detener_riego, ventilador, lampara,
  modo_auto, paro_emergencia, estado, umbral) y los pasa a una función del programa principal.

Todo corre en un hilo aparte: si la red falla, el riego sigue funcionando igual.
La cadena de conexión va en el archivo .env (IOTHUB_DEVICE_CONNECTION_STRING), nunca en el código.
"""

import json
import os
import threading
from datetime import datetime, timezone

import config
from almacenamiento.db_local import BaseLocal

try:
    from azure.iot.device import IoTHubDeviceClient, Message, MethodResponse
except ImportError:  # sin la librería el sistema sigue en modo local
    IoTHubDeviceClient = None

MAX_LECTURAS_POR_MENSAJE = 200  # límite del contrato
FILAS_POR_LOTE = 25             # 25 filas x 8 sensores = 200 lecturas como máximo


# Convierte "2026-11-25T10:30:00-06:00" a "2026-11-25T16:30:00Z"
def a_utc(fecha_iso):
    fecha = datetime.fromisoformat(fecha_iso)
    if fecha.tzinfo is None:  # filas viejas sin zona: se asume la hora local de la Raspberry
        fecha = fecha.astimezone()
    return fecha.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# Una fila de la tabla lecturas -> lista de lecturas con el formato del contrato
def lecturas_de_fila(fila):
    fecha = a_utc(fila["fecha"])
    sensores = [
        ("DHT22-01", "temperatura", fila.get("temperatura"), "°C"),
        ("DHT22-01", "humedad_aire", fila.get("humedad_aire"), "%"),
        ("SUELO-01", "humedad_suelo", fila.get("humedad"), "%"),
        ("BH1750-01", "luz", fila.get("luz"), "lux"),
        ("NIVEL-01", "nivel_deposito", fila.get("nivel"), "%"),
        ("FLUJO-01", "caudal", fila.get("caudal_lmin"), "L/min"),
        ("FLOT-01", "flotador_vacio", fila.get("flotador_vacio"), "bool"),
        ("LAMPARA-01", "lampara", fila.get("lampara"), "bool"),  # 1 = encendida
    ]
    return [{"sensorId": sensor, "tipo": tipo, "valor": round(float(valor), 2),
             "unidad": unidad, "fechaHora": fecha}
            for sensor, tipo, valor, unidad in sensores if valor is not None]


# Varias filas -> un mensaje "lectura"
def mensaje_lecturas(filas):
    lecturas = [lectura for fila in filas for lectura in lecturas_de_fila(fila)]
    return {"tipo": "lectura", "dispositivoId": config.DISPOSITIVO_ID,
            "invernaderoId": config.INVERNADERO_ID,
            "lecturas": lecturas[:MAX_LECTURAS_POR_MENSAJE]}


# Una fila de la tabla riegos -> mensaje "riego"
def mensaje_riego(fila):
    automatico = fila["tipo"] == "automatico"
    riego = {
        "zona": config.ZONA_RIEGO,
        "fechaHoraInicio": a_utc(fila["inicio"]),
        "duracionSegundos": max(1, min(86400, int(round(fila["duracion_s"])))),
        "origen": fila["tipo"],
        "volumenMl": round(max(0.0, min(100000.0, float(fila["agua_ml"]))), 1),
    }
    if automatico:
        riego["humedadDetectada"] = fila.get("humedad_inicio")
        riego["umbral"] = config.HUMEDAD_MINIMA
    return {"tipo": "riego", "dispositivoId": config.DISPOSITIVO_ID,
            "invernaderoId": config.INVERNADERO_ID, "riego": riego}


# Hilo que mantiene la conexión con IoT Hub
class EnlaceNube:
    # al_comando(nombre, datos) -> (status, respuesta); la llama el SDK al llegar un comando
    def __init__(self, al_comando):
        self._al_comando = al_comando
        self._cadena = os.getenv("IOTHUB_DEVICE_CONNECTION_STRING", "").strip()
        self._websockets = os.getenv("IOTHUB_WEBSOCKETS", "0") == "1"
        self._parar = threading.Event()
        self._cliente = None
        self.conectado = False
        self.ultimo_error = None

    # True si hay librería y cadena de conexión
    @property
    def disponible(self):
        return IoTHubDeviceClient is not None and bool(self._cadena)

    # Arranca el hilo (si no hay configuración, avisa y no hace nada)
    def iniciar(self):
        if IoTHubDeviceClient is None:
            print("!! Nube desactivada: falta instalar azure-iot-device (pip install -r requirements.txt)")
            return
        if not self._cadena:
            print("!! Nube desactivada: falta IOTHUB_DEVICE_CONNECTION_STRING en el archivo .env")
            return
        threading.Thread(target=self._ciclo, name="nube", daemon=True).start()

    # Pide al hilo que termine
    def detener(self):
        self._parar.set()
        if self._cliente:
            try:
                self._cliente.shutdown()
            except Exception:
                pass

    # Ciclo del hilo: conecta, manda pendientes y espera
    def _ciclo(self):
        db = BaseLocal()  # conexión propia: sqlite no comparte conexiones entre hilos
        espera = 5
        while not self._parar.is_set():
            try:
                if not self.conectado:
                    self._conectar()
                    espera = 5
                self._enviar_pendientes(db)
                self._parar.wait(config.INTERVALO_ENVIO_S)
            except Exception as e:
                self.conectado = False
                self.ultimo_error = f"{type(e).__name__}: {e}"
                print(f"!! Nube: {self.ultimo_error}. Reintento en {espera} s (los datos se guardan)")
                self._parar.wait(espera)
                espera = min(espera * 2, 300)
        db.cerrar()

    # Abre la conexión MQTT y registra el manejador de comandos
    def _conectar(self):
        if self._cliente is None:
            self._cliente = IoTHubDeviceClient.create_from_connection_string(
                self._cadena, websockets=self._websockets)
            self._cliente.on_method_request_received = self._recibir_comando
        self._cliente.connect()
        self.conectado = True
        print(">> Conectado a Azure IoT Hub")

    # Manda lecturas (en lotes) y riegos pendientes
    def _enviar_pendientes(self, db):
        while not self._parar.is_set():
            filas = db.pendientes("lecturas", FILAS_POR_LOTE)
            if not filas:
                break
            mensaje = mensaje_lecturas(filas)
            if mensaje["lecturas"]:
                self._enviar(mensaje)
            db.marcar_enviados("lecturas", [f["id"] for f in filas])
            print(f">> Nube: {len(mensaje['lecturas'])} lecturas enviadas")

        for fila in db.pendientes("riegos", 20):
            self._enviar(mensaje_riego(fila))
            db.marcar_enviados("riegos", [fila["id"]])
            print(f">> Nube: riego {fila['tipo']} de {fila['duracion_s']} s enviado")

    # Envía un JSON a IoT Hub (bloquea hasta que IoT Hub lo confirma)
    def _enviar(self, carga):
        mensaje = Message(json.dumps(carga, ensure_ascii=False))
        mensaje.content_type = "application/json"
        mensaje.content_encoding = "utf-8"
        self._cliente.send_message(mensaje)

    # Llega un comando de la app (método directo)
    def _recibir_comando(self, solicitud):
        print(f">> Comando recibido: {solicitud.name} {solicitud.payload}")
        try:
            status, respuesta = self._al_comando(solicitud.name, solicitud.payload or {})
        except Exception as e:
            status, respuesta = 500, {"error": f"{type(e).__name__}: {e}"}
        try:
            self._cliente.send_method_response(
                MethodResponse.create_from_method_request(solicitud, status, respuesta))
        except Exception as e:
            print(f"!! No se pudo responder el comando: {e}")
