# API del alimentador integrado

Las rutas de app usan `Authorization: Bearer <token del login>`. Nunca claves de Azure en el cliente. JSON de respuesta en `snake_case`.

| Acción | Ruta |
|---|---|
| Disponibilidad pública | `GET /health` o `GET /api/health` |
| Registro / login | `POST /api/auth/register`, `POST /api/auth/login` |
| Listar / registrar mascotas | `GET /api/pets`, `POST /api/pets` |
| Editar / eliminar mascota | `PUT /api/pets/{id}`, `DELETE /api/pets/{id}` |
| Estadísticas / historial por mascota | `GET /api/pets/{id}/stats`, `GET /api/pets/{id}/feedings` |
| Enviar orden manual | `POST /api/pets/{id}/feedings` (202 pendiente) |
| Dispositivo / ciclos / niveles | `GET /api/device`, `/api/device/cycles`, `/api/device/levels` |
| Pedir muestra sin servir comida | `POST /api/device/recognize` (202; comando IDENTIFICAR) |
| Consultar configuración presente | `GET /api/services` (no es prueba de conectividad) |
| Reconocer lote desde la app | `POST /api/detections`, multipart con cuatro campos `images` |
| Historial propio | `GET /api/detections` |
| Resultado propio | `GET /api/detections/{id}` |
| Imagen privada propia | `GET /api/detections/{id}/images/{0..3}` |
| Reporte por Email | `POST /api/detections/{id}/email` (202 aceptado, no acredita entrega) |
| Mapa de referencia | `GET /api/feeder/map` |

Imagen y mapa aceptan `?dataUri=true` para devolver `{ "data_uri": "data:image/...;base64,..." }` a la app, tras comprobar su sesión.

Dispositivo: `POST /api/iot/recognitions` recibe multipart `deviceId` y cuatro campos `images`, con header `x-device-key`. Comprueba el ID configurado y busca al dueño vinculado. Sin vinculación responde 409; sin clave correcta, 401. Cada JPEG/PNG debe medir hasta 4 MB. El resultado incluye `id`, `pet` (perro, gato, conejo o null), `confidence` (0..1), `matches`, `total_images` y las predicciones ordenadas por foto. Confirma 3/4 con confianza promedio >=90%. Las razas se agrupan antes de comparar, conservando la mayor confianza de raza por foto, sin sumar probabilidades.

El evento de ciclo lleva `recognition_id` para asociar la imagen privada. Para pruebas HTTP de eventos se usa `POST /api/iot/events` con la misma autenticación de dispositivo; normalmente los eventos llegan por Service Bus.

Ejemplo de orden en `feed-commands`:

```json
{"dispositivo":"alimentador-01","comando":"IDENTIFICAR","mascota_id":null,"comando_id":"identificador-unico"}
```

`ALIMENTAR` solicita un ciclo manual; `IDENTIFICAR` solo captura. No se reutiliza el anterior JSON `grams/deviceId`. Las órdenes caducan en 120 segundos y el dispositivo recuerda los IDs procesados. Los gramos del historial provienen de la báscula, no del tiempo supuesto de apertura.

Errores: 400 datos inválidos; 401 sin autenticación; 404 detección ajena o inexistente; 409 dispositivo sin vincular; 410 antigua ruta de órdenes; 429 límite de consultas; 502 fallo de Azure; 503 configuración/base de datos no disponible; 504 espera agotada. No se exponen las claves en errores.
