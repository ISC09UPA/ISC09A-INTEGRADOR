# Prueba final · Invernadero Inteligente

Rama: `feature/SCRUM-integracion-final` (sale de `Invernadero-Develop-V1` + ML + diagnóstico).
Al fusionarla, los workflows despliegan la API y la Function solos.

```
App ──POST /api/Comandos──▶ API ──método directo──▶ IoT Hub ──▶ Raspberry
Raspberry ──MQTT──▶ IoT Hub ──ruta──▶ Service Bus ──▶ Function ──▶ API ──▶ Azure SQL ──▶ App
App ──POST /api/Predicciones──▶ API ──▶ Azure ML (invernadero-prediccion)
App ──POST /api/Diagnosticos──▶ API ──▶ Custom Vision
```

## 0. Ya verificado (23 nov)

- Nube completa: un mensaje enviado como `rpi-invernadero-01` llegó IoT Hub → Service Bus → Function
  → API → Azure SQL en < 1 min (lectura `E2E-PRUEBA-01` id 5 y riego zona `E2E-PRUEBA` id 1).
  Ruta `ruta-telemetria` activa; API key de la Function = API. Los 6 dead-letter de la cola son
  pruebas viejas del 28-oct sin campo `tipo`.
- Azure ML: deployment `azul` (Standard_DS2_v2) en `invernadero-prediccion` con 100% del tráfico;
  responde con historial de 10 días (próximo riego, agua 24 h, crecimiento 7 días, umbral).

## 1. Configuración que falta (una sola vez, la hace Kevin en el portal)

Las llaves **no** van al repo ni al chat. App Service `api-invernadero-kevin` → Variables de entorno:

| App setting | De dónde sale |
|---|---|
| `IoTHub__Key` | IoT Hub `iothub-invernadero-kevin` → Directivas de acceso compartido → `service` → Clave principal |
| `AzureMl__ScoringUri` | `https://invernadero-prediccion.canadacentral.inference.ml.azure.com/score` |
| `AzureMl__Key` | misma pantalla → Clave principal |
| `CustomVision__PredictionEndpoint`, `CustomVision__PredictionKey` | recurso `CVInvernadero-Prediction` → Claves y punto de conexión |
| `CustomVision__Especies__ProjectId` / `__PublishedName`, `CustomVision__Estado__ProjectId` / `__PublishedName` | customvision.ai → cada proyecto → Configuración / Iteración publicada |

Comprobar después: `GET /api/Comandos/estado` y `GET /api/Predicciones/estado` deben decir `"configurado": true`.

## 2. Martes: prueba completa sin la Raspberry (simulador)

1. En `Invernadero/Embebidos`, copiar `.env.example` a `.env` y pegar la cadena de conexión del dispositivo
   (IoT Hub → Dispositivos → `rpi-invernadero-01` → Cadena de conexión principal).
2. `python3 -m venv .venv && source .venv/bin/activate && pip install azure-iot-device python-dotenv`
3. `python3 simular_rpi.py --una-vez` → manda 1 lectura y 1 riego.
4. Esperar ~1 min y abrir `https://api-invernadero-kevin.azurewebsites.net/api/Lecturas?limite=10`.
   Deben salir sensores `DHT22-01`, `SUELO-01`… con la hora de hace un momento.
   - Si no aparecen: IoT Hub → Enrutamiento de mensajes → `ruta-telemetria` habilitada;
     Service Bus → cola `telemetria-ingesta` (¿mensajes activos o en dead-letter?);
     Function `func-invernadero-kevin` → Invocaciones / Log stream.
5. `python3 simular_rpi.py` (se queda corriendo) y desde la app: Regar ahora, ventilador, modo auto,
   paro. En la terminal debe salir `>> comando recibido: ...` y en la app el mensaje de la Raspberry.
6. Cortar el simulador (Ctrl+C) y volver a pulsar un botón: la app debe decir
   "La Raspberry no está conectada a IoT Hub en este momento".

## 3. Miércoles: con la Raspberry

1. `git pull`, luego en `Invernadero/Embebidos`: `pip install -r requirements.txt`.
2. Copiar el mismo `.env` (si la red de la escuela bloquea el 8883: `IOTHUB_WEBSOCKETS=1`).
3. `python3 verificar.py` (sensores y relés) y luego `python3 main.py`.
   Debe salir `>> Conectado a Azure IoT Hub` y cada 30 s `>> Nube: N lecturas enviadas`.
4. Calibrar en `config.py`: `HUMEDAD_V_SECO` (sensor al aire), `HUMEDAD_V_MOJADO` (en agua),
   `HUMEDAD_MINIMA`/`HUMEDAD_OBJETIVO` para la planta.
5. Pruebas de aceptación:
   - [ ] Lecturas reales visibles en la app (inicio) en menos de 2 min.
   - [ ] Riego automático: secar el sensor → riega → el riego aparece en `/api/Riegos` con `volumenMl`.
   - [ ] Riego manual desde la app → LED azul y bomba encienden; el riego llega como `manual`.
   - [ ] Ventilador encender/apagar/automático desde la app.
   - [ ] Paro de emergencia apaga bomba y ventilador y pausa el riego automático.
   - [ ] Sin internet (desconectar Wi-Fi 2 min): el riego sigue; al reconectar se mandan las
         lecturas guardadas con su hora original.
   - [ ] Diagnóstico: foto desde la app → especie, estado y recomendación.
   - [ ] Predicción: `POST /api/Predicciones` (ejemplo en `InvernaderoInteligente.API.http`).
         Con pocas horas de datos reales responde 422 "Datos insuficientes" (el modelo usa ventanas
         de 24 h y 7 días); para la demo se puede invocar el endpoint de Azure ML con
         `Invernadero/ML/azure/ejemplo-peticion.json`.

## 4. Después de la entrega

Borrar el endpoint de Azure ML (cobra por hora mientras exista):
`az ml online-endpoint delete --name invernadero-prediccion --yes`
