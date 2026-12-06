"""Simula la Raspberry desde cualquier computadora para probar la cadena completa
(IoT Hub -> Service Bus -> Function -> API -> app) sin el hardware.

Uso (desde Invernadero/Embebidos, con el mismo .env que la Raspberry):
    python3 -m venv .venv && source .venv/bin/activate
    pip install azure-iot-device python-dotenv
    python3 simular_rpi.py            # manda lecturas cada 30 s y responde comandos
    python3 simular_rpi.py --una-vez  # manda 1 lectura + 1 riego y termina
    python3 simular_rpi.py --foto planta.jpg  # sube la foto a POST /api/Fotos como la Raspberry
                                              # (necesita TELEMETRIA_API_URL y TELEMETRIA_API_KEY, no IoT Hub)
    python3 simular_rpi.py --foto-camara planta.jpg  # el comando tomar_foto "toma" esa foto y la sube

Después revisar: GET https://api-invernadero-kevin.azurewebsites.net/api/Lecturas?limite=10
IMPORTANTE: no correrlo al mismo tiempo que la Raspberry real (usan el mismo dispositivo).
"""

import argparse
import json
import os
import random
import time
from datetime import datetime, timezone

from dotenv import load_dotenv
from azure.iot.device import IoTHubDeviceClient, Message, MethodResponse

import ajustes  # mismas validaciones que la Raspberry (el simulador no guarda ajustes.json)

load_dotenv()
DISPOSITIVO = "rpi-invernadero-01"
estado = {"humedadSuelo": 42.0, "temperatura": 24.0, "humedadAire": 60.0, "luz": 800.0,
          "nivelDeposito": 75.0, "caudal": 0.0, "bomba": False, "riegoEnCurso": False, "ventilador": False,
          "lampara": False, "riegoAutomatico": True, "paroEmergencia": False, "simulado": True, "nivelCalibrado": True,
          "humedadMinima": 35.0, "humedadObjetivo": 60.0, "ventiladorEncenderC": 30.0, "ventiladorApagarC": 28.0,
          "lamparaEncenderLux": 2000.0, "lamparaApagarLux": 5000.0}
ML_POR_SEGUNDO = 1100 / 60  # bomba de ~1.1 L/min


def ahora_utc():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def enviar(cliente, carga):
    mensaje = Message(json.dumps(carga, ensure_ascii=False))
    mensaje.content_type = "application/json"
    mensaje.content_encoding = "utf-8"
    cliente.send_message(mensaje)
    print(">> enviado:", json.dumps(carga, ensure_ascii=False)[:160], "...")


def mensaje_lectura():
    estado["humedadSuelo"] = round(max(10, min(90, estado["humedadSuelo"] + random.uniform(-1.5, 1))), 1)
    estado["temperatura"] = round(estado["temperatura"] + random.uniform(-0.3, 0.3), 1)
    fecha = ahora_utc()
    valores = [("DHT22-01", "temperatura", estado["temperatura"], "°C"),
               ("DHT22-01", "humedad_aire", estado["humedadAire"], "%"),
               ("SUELO-01", "humedad_suelo", estado["humedadSuelo"], "%"),
               ("BH1750-01", "luz", estado["luz"], "lux"),
               ("NIVEL-01", "nivel_deposito", estado["nivelDeposito"], "%"),
               ("FLUJO-01", "caudal", estado["caudal"], "L/min"),
               ("FLOT-01", "flotador_vacio", 0, "bool")]
    return {"tipo": "lectura", "dispositivoId": DISPOSITIVO, "invernaderoId": 1,
            "lecturas": [{"sensorId": s, "tipo": t, "valor": v, "unidad": u, "fechaHora": fecha}
                         for s, t, v, u in valores]}


def mensaje_riego(origen="manual", segundos=8):
    riego = {"zona": "Zona A", "fechaHoraInicio": ahora_utc(), "duracionSegundos": max(1, round(segundos)),
             "origen": origen, "volumenMl": round(segundos * ML_POR_SEGUNDO, 1)}
    if origen == "automatico":
        riego.update({"humedadDetectada": estado["humedadSuelo"], "umbral": 35})
    return {"tipo": "riego", "dispositivoId": DISPOSITIVO, "invernaderoId": 1, "riego": riego}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--una-vez", action="store_true")
    parser.add_argument("--foto", metavar="RUTA", help="sube la foto a POST /api/Fotos (como la Raspberry) y termina")
    parser.add_argument("--foto-camara", metavar="RUTA",
                        help="foto que \"toma\" el comando tomar_foto (sin ella el simulador contesta que no hay cámara)")
    args = parser.parse_args()

    if args.foto:
        from comunicacion import subida_fotos  # el mismo código que usa la Raspberry
        if not subida_fotos.configurado():
            raise SystemExit("Faltan TELEMETRIA_API_URL y TELEMETRIA_API_KEY en el archivo .env")
        raise SystemExit(0 if subida_fotos.subir_foto(args.foto, ahora_utc()) else 1)

    cadena = os.getenv("IOTHUB_DEVICE_CONNECTION_STRING", "").strip()
    if not cadena or "<llave>" in cadena:
        raise SystemExit("Falta IOTHUB_DEVICE_CONNECTION_STRING en el archivo .env")
    cliente = IoTHubDeviceClient.create_from_connection_string(
        cadena, websockets=os.getenv("IOTHUB_WEBSOCKETS", "0") == "1")
    pendientes = []

    def al_comando(solicitud):
        print(f">> comando recibido: {solicitud.name} {solicitud.payload}")
        datos = solicitud.payload or {}
        status, respuesta = 200, {"ok": True}
        if solicitud.name == "regar" and estado["paroEmergencia"]:
            status, respuesta = 409, {"ok": False, "mensaje": "Detenido por paro de emergencia; un administrador debe reanudar"}
        elif solicitud.name == "regar":
            # Igual que la Raspberry: con volumenMl riega esos mL; sin él, un pulso de 10 s
            volumen = datos.get("volumenMl")
            if volumen is not None and not (isinstance(volumen, (int, float)) and 20 <= volumen <= 600):
                status, respuesta = 400, {"ok": False, "mensaje": "volumenMl debe estar entre 20 y 600 mL"}
            else:
                segundos = volumen / ML_POR_SEGUNDO if volumen else 10
                pendientes.append(mensaje_riego("manual", segundos))
                estado["humedadSuelo"] = min(90, estado["humedadSuelo"] + 12)
                respuesta["mensaje"] = (f"Riego manual de {volumen:.0f} mL (simulado)" if volumen
                                        else "Riego manual simulado (10 s)")
        elif solicitud.name == "detener_riego":
            respuesta["mensaje"] = "Riego detenido (simulado)"
        elif solicitud.name == "ventilador":
            estado["ventilador"] = bool(datos.get("encender"))
            respuesta["mensaje"] = f"Ventilador {'encendido' if estado['ventilador'] else 'apagado'}"
        elif solicitud.name == "lampara":
            estado["lampara"] = bool(datos.get("encender"))
            respuesta["mensaje"] = f"Lámpara {'encendida' if estado['lampara'] else 'apagada'}"
        elif solicitud.name == "modo_auto":
            estado["riegoAutomatico"] = bool(datos.get("activo", True))
            if estado["riegoAutomatico"]:
                estado["paroEmergencia"] = False
            respuesta["mensaje"] = "Modo automático actualizado"
        elif solicitud.name == "paro_emergencia":
            estado.update({"bomba": False, "ventilador": False, "lampara": False, "riegoAutomatico": False,
                           "paroEmergencia": True})
            respuesta["mensaje"] = "Paro de emergencia (simulado)"
        elif solicitud.name == "umbral":
            try:
                minima = float(datos.get("humedadMinima"))
                ajustes._validar_umbral(minima)
                objetivo = datos.get("humedadObjetivo")  # opcional: riego por especie
                if objetivo is not None:
                    objetivo = float(objetivo)
                    ajustes._validar_objetivo(minima, objetivo)
                estado["humedadMinima"] = minima
                estado["humedadObjetivo"] = (objetivo if objetivo is not None
                                             else max(60.0, minima + ajustes.MARGEN_OBJETIVO))
                respuesta["mensaje"] = f"Riego automático abajo de {estado['humedadMinima']:.0f} % (simulado)"
            except (TypeError, ValueError) as e:
                status, respuesta = 400, {"ok": False, "mensaje": f"Umbral inválido: {e}"}
        elif solicitud.name == "ventilador_umbral":
            try:
                on, off = ajustes.validar_ventilador(datos.get("encenderC"), datos.get("apagarC"))
                estado.update(ventiladorEncenderC=on, ventiladorApagarC=off)
                respuesta["mensaje"] = f"Ventilador automático: enciende a {on:g} °C y apaga a {off:g} °C (simulado)"
            except (TypeError, ValueError) as e:
                status, respuesta = 400, {"ok": False, "mensaje": f"Ajuste del ventilador inválido: {e}"}
        elif solicitud.name == "lampara_umbral":
            try:
                on, off = ajustes.validar_lampara(datos.get("encenderLux"), datos.get("apagarLux"))
                estado.update(lamparaEncenderLux=on, lamparaApagarLux=off)
                respuesta["mensaje"] = f"Lámpara automática: enciende abajo de {on:g} lx y apaga arriba de {off:g} lx (simulado)"
            except (TypeError, ValueError) as e:
                status, respuesta = 400, {"ok": False, "mensaje": f"Ajuste de la lámpara inválido: {e}"}
        elif solicitud.name == "tomar_foto":
            if not args.foto_camara:
                status, respuesta = 503, {"ok": False, "mensaje": "El simulador no tiene cámara (usa --foto-camara planta.jpg)"}
            else:
                from comunicacion import subida_fotos
                subida_fotos.subir_en_segundo_plano(args.foto_camara, ahora_utc())
                respuesta["mensaje"] = "Foto tomada (simulada); aparecerá en la app en unos segundos"
        elif solicitud.name == "estado":
            respuesta.update(estado, fechaHora=ahora_utc())
        else:
            status, respuesta = 404, {"ok": False, "mensaje": "Comando desconocido"}
        cliente.send_method_response(MethodResponse.create_from_method_request(solicitud, status, respuesta))

    cliente.on_method_request_received = al_comando
    cliente.connect()
    print(">> Conectado a IoT Hub como", DISPOSITIVO)
    try:
        if args.una_vez:
            enviar(cliente, mensaje_lectura())
            enviar(cliente, mensaje_riego("automatico", 12))
            return
        while True:
            enviar(cliente, mensaje_lectura())
            while pendientes:
                enviar(cliente, pendientes.pop(0))
            time.sleep(30)
    except KeyboardInterrupt:
        pass
    finally:
        cliente.shutdown()


if __name__ == "__main__":
    main()
