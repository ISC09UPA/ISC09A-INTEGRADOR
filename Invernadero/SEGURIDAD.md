# Seguridad · Invernadero Inteligente (RiegoSmart IA)

Resumen de cómo está protegido el sistema y qué hacer al entregarlo. Nunca hay secretos en este repo:
solo **nombres** de app settings.

## 1. Roles y permisos

Se aplican en la API con políticas (`API/Seguridad/Politicas.cs`) y `EjecutorComandos`; la app solo oculta
o desactiva botones. Por defecto todo pide sesión con uno de los tres roles (`FallbackPolicy`).

| Rol | Puede |
|---|---|
| `visitante` (lo crea el registro público) | Ver lecturas, riegos, alertas, predicción, diagnósticos e historial; identificar plantas con foto; ver viveros; comando `estado`; marcar sus alertas como leídas; cambiar su contraseña. |
| `operador` | Lo de visitante + `regar`, `detener_riego`, `ventilador`, `lampara`, `paro_emergencia`, `tomar_foto` (botón y voz) y registrar mediciones. |
| `admin` | Todo + `umbral`, `modo_auto` (incluido reanudar después de un paro), `ventilador_umbral`, `lampara_umbral`, gestión de usuarios, bitácora de comandos y `/api/Salud`. |

Reglas extra:
- Cualquier comando nuevo es solo de admin hasta que se agregue a una lista.
- Excepción de `umbral` para el operador: puede mandar **exactamente** el riego sugerido para la especie que
  detectó la cámara (`humedadMinima` y `humedadObjetivo` iguales a `GET /api/Comandos/riego-sugerido`). La API lo
  revisa con los diagnósticos guardados, no confía en la app; cualquier otro valor sigue siendo `403` y queda en la
  bitácora como `sin_permiso`. El visitante nunca.
- Después de un paro de emergencia, un no-admin no puede regar, ventilar ni prender la lámpara hasta que un admin reanude.
- Máximo `Comandos__MaxRiegosManualesPorHora` (6) riegos manuales por hora, botón y voz juntos.
- Máximo `Riego__MaxManualesPorDia` (2) riegos manuales por día de México (America/Mexico_City), todos los roles,
  botón y voz juntos. La API lo revisa antes de mandar el comando a la Raspberry; el riego automático no cuenta.
- Máximo una `tomar_foto` por minuto entre todos los usuarios (botón y voz): la webcam es una sola.
- Nadie puede cambiar su propio rol.
- La sesión se revisa en cada petición (caché de 1 min): usuario borrado, desactivado, con otro rol o con otra contraseña → 401.

## 2. Endpoints públicos (sin sesión) y por qué

La prueba `EndpointsPublicosTests` falla si aparece uno nuevo que no esté en esta lista.

| Endpoint | Por qué es público | Protección |
|---|---|---|
| `POST /api/Auth/login`, `registro`, `verificar`, `reenviar-codigo` | Entrar y crear cuenta | Límite por IP (`RateLimit__AuthPorMinuto`); códigos con hash, 5 intentos, 15 min |
| `POST /api/Auth/olvide-contrasena`, `restablecer-contrasena` | Recuperar la contraseña | Igual que la verificación; responde lo mismo exista o no el correo |
| `POST /api/Dispositivos/push-token/baja` | Apagar el push cuando la sesión ya venció | Solo apaga ese token; límite por IP |
| `GET /api/{Comandos,speech,Alertas,Predicciones,Viveros}/estado` | Solo dicen si el servicio está configurado (true/false) | Sin datos |
| `POST /api/Lecturas`, `POST /api/Riegos` | Los manda la Function de ingesta | `X-Api-Key` (`TelemetriaApi__ApiKey`) |
| `POST /api/Fotos` | La Raspberry sube la foto de la cámara | `X-Api-Key` (`TelemetriaApi__ApiKey`); JPG/PNG de hasta 2 MB (se revisan los bytes, no la extensión) |
| `GET /salud` | Health check de App Service | Solo ok / degradado / error |
| `GET /api/Viveros/teselas/...` | Lo pide el mapa (WebView) | Token corto propio de 10 min, que no sirve en ningún otro endpoint |

Además:
- Límite por usuario en lo que gasta cuota de Azure (`RateLimit__AzurePorMinuto`, 20/min por endpoint) y en las teselas (`RateLimit__TeselasPorMinuto`).
- HTTPS obligatorio ("HTTPS Only" en App Service, TLS 1.2), HSTS, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` y CSP.
- Swagger/OpenAPI solo en desarrollo.
- Cuerpo máximo de 1 MB, salvo voz (15 MB), diagnóstico con foto del teléfono (4 MB) y foto de la Raspberry (2 MB).
- Fotos (cámara de la Raspberry y teléfono) en Azure Blob Storage, contenedor privado `fotos` (sin acceso
  público, TLS 1.2, sin llaves de cuenta). La API entra con su identidad administrada (rol "Storage Blob Data
  Contributor"); en la base solo queda el nombre del archivo. La app las ve con la sesión
  (`GET /api/Diagnosticos/{id}/imagen`, `GET /api/Fotos/{id}/imagen`): nunca hay URLs públicas ni SAS.
  Se borran a los `Fotos__DiasRetencion` (30) días; el diagnóstico se conserva sin foto.
- Contraseñas de 8 a 128 caracteres, sin las 1000 más usadas.
- Sin conexión ([SIN-CONEXION.md](SIN-CONEXION.md)): la app guarda en el teléfono (SQLite) solo consultas de
  lectura de la lista permitida, nunca la lista de usuarios, la bitácora ni ningún token (las imágenes reciben
  `Authorization` al mostrarse, no se guarda en los datos). Máximo 7 días. Se borran al cerrar sesión o con un 401.
  Las órdenes a la Raspberry nunca se encolan.
- `Idempotency-Key` en `POST /api/Mediciones` y `POST /api/Diagnosticos` (cola sin conexión): la misma llave del
  mismo usuario devuelve la respuesta guardada sin repetir la operación. Llaves de 8 a 64 caracteres
  `[A-Za-z0-9-]`, por usuario y por ruta (otra ruta → 422). Se borran a los 7 días (tabla `SolicitudesIdempotentes`).
- Correos (alertas y códigos): salen como "RiegoSmart IA" (nombre visible del remitente en el dominio de ACS), con
  texto plano y HTML (lo que escribe un usuario va escapado; el asunto nunca lleva saltos de línea), alertas en BCC y
  un pie que dice por qué llegan y cómo apagar las alertas (Opciones → Mi perfil → «Recibir alertas por correo»).
- Los logs no guardan tokens, códigos (salvo el modo de desarrollo sin ACS), contraseñas, llaves ni correos completos.

## 3. Dónde vive cada secreto (solo nombres)

**App Service `api-invernadero-kevin`**

| Secreto | Para qué |
|---|---|
| Cadena de conexión `Invernadero` | Azure SQL |
| `Auth__JwtKey` | Firma de sesiones; de ella se deriva la llave de las teselas |
| `Auth__AdminPassword` | Admin inicial |
| `TelemetriaApi__ApiKey` | La Function guarda lecturas y riegos |
| `IoTHub__Key` | Comandos a la Raspberry |
| `AzureMl__Key` (+ `AzureMl__ScoringUri`) | Predicción con el endpoint de Azure ML. **Opcional**: sin ellos la API usa el mismo modelo en ONNX. `ML/azure/desplegar-endpoint.sh --api` los pone sin mostrar la llave |
| `CustomVision__PredictionKey` (+ endpoint y proyectos) | Identificar plantas |
| `AzureSpeech__Key` (+ región) | Voz |
| `AzureMaps__Key` | Viveros y teselas |
| `AcsEmail__ConnectionString` (+ `AcsEmail__Remitente`, o `AcsEmail__Dominio` con un dominio propio) | Correos |

`Seguridad__ApiKey` existe en App Service pero ningún código lo usa: se puede borrar.

**Function App `func-invernadero-kevin`**
- `TelemetriaApi__ApiKey`: la misma llave que en la API.
- Service Bus y Storage entran por identidad administrada (`ServiceBusConnection__fullyQualifiedNamespace`, `AzureWebJobsStorage__accountName`), sin llaves.

**Fotos (Blob Storage)**: sin secretos. App settings de la API: `Fotos__BlobUrl`
(`https://<cuenta>.blob.core.windows.net`), `Fotos__Contenedor` (`fotos`), `Fotos__DiasRetencion` (30) y, solo con
identidad asignada por el usuario, `Fotos__ClientId`.

**Raspberry**
- `.env` → `IOTHUB_DEVICE_CONNECTION_STRING`. Nunca se sube a git (`.gitignore`).

**GitHub Actions (secrets del repo)**
- `AZURE_WEBAPP_PUBLISH_PROFILE_INVERNADERO` y `AZURE_FUNCTIONAPP_PUBLISH_PROFILE_INVERNADERO`.

**En el repo, a propósito**
- `Frontend/mobile/google-services.json` (configuración de Firebase para push). Su API key es pública por diseño, pero conviene restringirla al paquete Android en Google Cloud.

## 4. Llaves que hay que regenerar al entregar

Regenerar cada una y pegar el valor nuevo en el mismo app setting (o en el `.env`):

1. `Auth__JwtKey`: cierra todas las sesiones y los tokens de teselas.
2. `Auth__AdminPassword`: cambiar también la contraseña del admin desde la app.
3. `TelemetriaApi__ApiKey`: en la API **y** en la Function, a la vez.
4. `IoTHub__Key`: política `service` del IoT Hub.
5. La llave del dispositivo `rpi-invernadero-01`: actualizar el `.env` de la Raspberry.
6. `AzureMl__Key`, o borrar el endpoint con `ML/azure/borrar-endpoint.sh --api` (la predicción sigue con el modelo local).
7. `CustomVision__PredictionKey`.
8. `AzureSpeech__Key`.
9. `AzureMaps__Key`.
10. `AcsEmail__ConnectionString`: llave del recurso ACS.
11. Perfiles de publicación de App Service y Function App: descargar nuevos y actualizar los secrets de GitHub.
12. Contraseña del servidor Azure SQL, si se usó autenticación SQL además de Entra.

## 5. Revisiones automáticas

- **CI:** `invernadero-secretos.yml` (gitleaks sobre los commits nuevos) y las pruebas de backend y app.
- **Deploy:** los de la API y la Function corren `dotnet test` antes de publicar.
- **A mano antes de entregar:**
  - `dotnet list package --vulnerable --include-transitive`
  - `npm audit --omit=dev`
  - `pip-audit -r Embebidos/requirements.txt` y `pip-audit -r ML/requirements.txt`

  Estado al cerrar el Bloque 10: NuGet y ML sin vulnerabilidades; Embebidos con versiones mínimas corregidas. En npm quedan moderadas de herramientas de prueba y build (jest, glob, minimatch), que solo se corrigen cambiando de versión mayor Expo o Jest.
