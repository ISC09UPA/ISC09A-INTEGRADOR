# Conexión con la app y la Raspberry

Base local: `http://127.0.0.1:5080`. La app en otro dispositivo necesita una dirección de red accesible del servidor y su configuración de escucha; `localhost` apunta a ese otro dispositivo. En Azure usar la URL HTTPS real del despliegue.

Todas las rutas salvo `/health` exigen el header **X-Api-Key** con la clave propia del backend. Las claves de Azure solo viven en el servidor. Para aplicaciones web, configurar el origen exacto en `Cors__Origins__0`; CORS no sustituye autenticación. La integración móvil nativa no necesita CORS.

| Método y ruta | Uso desde la app | Respuesta |
|---|---|---|
| GET `/health` | Disponibilidad del servidor | 200 `{ "status": "up" }` |
| GET `/api/services` | Diagnóstico de configuración | Booleanos de presencia; no comprueba Azure |
| POST `/api/detections` | Reconocer lote de cámara o cuatro imágenes locales | 201 con detección guardada |
| GET `/api/detections` | Historial | Hasta 50 detecciones, nuevas primero |
| GET `/api/detections/{id}` | Consultar resultado | 200 o 404 |
| GET `/api/detections/{id}/images/{index}` | Ver evidencia guardada | Imagen; índice 0–3 |
| POST `/api/feed-commands` | Botón de orden manual | 202: encolada, no ejecutada |
| GET `/api/feeder/map` | Ver ubicación del alimentador | PNG de Azure Maps |
| POST `/api/detections/{id}/email` | Botón de enviar reporte | 202: envío solicitado |
| GET `/openapi/v1.json` | Contrato generado | OpenAPI protegido por la misma clave |

## Enviar imágenes

`POST /api/detections` usa `multipart/form-data` con **cuatro campos llamados images**. Cada archivo debe ser JPEG o PNG y pesar como máximo 4 MB. El dispositivo mantiene la vista previa mientras una tarea de fondo envía el lote. No enviar fotogramas en un bucle permanente.

La Raspberry futura inicia el lote con el infrarrojo. Captura una imagen inmediatamente y tres más cada 0.35 s (ventana prevista de 1.05 s). Una vez iniciado, el movimiento no reinicia el conteo. Después espera a que termine la sesión y se retire el estímulo antes de permitir una nueva. El backend no impone tiempos de captura: eso depende de la cámara y del programa del dispositivo.

Ejemplo abreviado del resultado (los valores son ilustrativos):

```json
{
  "id": "6cfbbd64-9b14-4fa1-974b-bcc6b6f9b572",
  "pet": "gato",
  "confidence": 0.94,
  "matches": 3,
  "totalImages": 4,
  "predictions": [[{"tagName":"gato","probability":0.95}]],
  "images": ["images/ID/0", "images/ID/1", "images/ID/2", "images/ID/3"]
}
```

La respuesta real incluye cuatro listas de predicciones ordenadas por confianza y `createdAt` en UTC. La app multiplica `confidence` y `probability` por 100 para mostrar porcentajes. Si `pet` es `null`, mostrar “No se confirma ninguna mascota”. El promedio se calcula sobre las imágenes que votan por la clase ganadora. Las rutas de Blob en `images` son internas; mostrar evidencias usando la ruta de la API, no concatenándolas con una URL pública.

## Ordenar comida

Enviar JSON a `/api/feed-commands`:

```json
{"id":"6cfbbd64-9b14-4fa1-974b-bcc6b6f9b572","grams":25}
```

Crear un UUID nuevo por orden. Al reintentar la misma orden, conservar id y cantidad. La cola Standard descarta duplicados de `MessageId` durante un día. Fuera de esa ventana la deduplicación del dispositivo sigue siendo necesaria. No reutilizar un id para cambiar la cantidad.

La API devuelve el comando con `id`, `deviceId`, `grams`, `requestedAt` y estado `queued`. La cola recibe esos cuatro campos en JSON, con asunto `feed.requested` y caducidad de dos minutos. El equipo de Raspberry debe:

1. Usar la política **device-listen**, solo de escucha, de esa cola. Una cola corresponde a un alimentador en esta versión.
2. Consumir con bloqueo **PeekLock**, validar dispositivo, fecha y cantidad. Nunca ejecutar órdenes caducadas o para otro dispositivo.
3. Mantener registro persistente de ids procesados para evitar repetir alimentación ante reentregas. La detección de duplicados del productor no evita reentregas del consumidor.
4. Completar el mensaje solo después de comprobar la ejecución. Si hay incertidumbre entre mover el motor y registrar el resultado, detener el reintento automático y revisar el estado físico: una cola no puede garantizar por sí sola una alimentación exactamente una vez.
5. Acordar con el equipo el endpoint y los estados de confirmación física. Esta versión no informa `dispensed` ni controla actuadores.

## Mapa y correo

La app debe conservar las atribuciones presentes en la imagen del mapa. Las coordenadas son configuración del alimentador, no GPS del teléfono.

El correo solo se envía al destinatario configurado en el backend y resume una detección existente. La app debe mostrar “Envío solicitado”. No mostrar “Correo entregado” al recibir 202. El seguimiento de entrega se configura después con los eventos o el monitoreo de Communication Services.

## Errores

Formato común: `{ "error": "explicación" }`. ASP.NET también puede devolver Problem Details para JSON o parámetros mal formados.

- 400: cantidad de imágenes, archivo o porción inválidos.
- 401: clave de esta API ausente o incorrecta.
- 404: detección o imagen inexistente.
- 413: lote demasiado grande.
- 429: servidor ocupado; esperar antes de reintentar.
- 502: Azure rechazó la operación o falló la conexión. Leer el mensaje seguro.
- 503: falta configurar el servidor.
- 504: tiempo de espera agotado.

Si falla Azure o Blob, no confirmar ni ordenar comida. No reintentar a ciegas el envío de correo porque podría duplicarse. Si se pierde la respuesta de una orden de comida, conservar siempre el mismo UUID. Las imágenes pueden haber quedado parcialmente guardadas si falla Blob; el registro solo se crea después de subir las cuatro. Una falla entre registro e índice de historial puede dejar una detección accesible por id pero ausente del listado; requiere reconciliación al operar en producción.
