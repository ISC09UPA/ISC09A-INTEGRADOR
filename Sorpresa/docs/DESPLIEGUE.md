# LockerSmart: despliegue completo

> **Guía detallada de Azure (portal + CLI, CI/CD, EAS, Raspberry): [AZURE_PASO_A_PASO.md](AZURE_PASO_A_PASO.md).**

Tres piezas: **backend** (.NET 10, Azure App Service + Azure SQL + Service Bus + Blob + Face),
**app** (Expo: Android/iOS/web) y **Raspberry Pi** (`device_agent.py` como servicio).

## 1. Backend (Azure App Service)

1. Publicar una compilación nueva (las compilaciones viejas quedaron en `_archivo/`; no las subas):
   ```powershell
   cd backend
   dotnet publish .\ProyectoInteligente.API -c Release -o .\publish
   ```
   Subir con `az webapp deploy --resource-group <rg> --name <app> --src-path <zip>` o desde Visual Studio / VS Code.
2. App Service → Configuración → Variables de entorno (usar `__` en lugar de `:`):

   | Variable | Valor |
   |---|---|
   | `ConnectionStrings__DefaultConnection` | cadena de Azure SQL |
   | `Jwt__Key` | clave aleatoria de 32+ bytes |
   | `Admin__Password` | contraseña fuerte del administrador |
   | `AzureServiceBus__ConnectionString` | SAS con *Send* en `locker-commands` y *Listen* en `locker-events` |
   | `AzureBlobStorage__ConnectionString` | cuenta de almacenamiento |
   | `AzureFace__Endpoint`, `AzureFace__Key` | recurso Face |
   | `Cors__AllowedOrigins__0` | URL de la app web, solo si se publica la versión web |
   | `DatabaseInitializer__Enabled` | `true` **solo en el primer arranque** (crea L-01..L-03 y el admin); luego `false` |

   `appsettings.Production.json` ya activa los workers de eventos de Service Bus, expiración de comandos (2 min) y expiración de rentas, y fija `Jwt:Issuer=LockerSmart` / `Jwt:Audience=LockerSmartUsers`. Sin el worker de eventos el backend nunca recibe las confirmaciones de la Raspberry.
3. Migraciones (una vez, contra la base real):
   ```powershell
   dotnet ef migrations list  --project .\ProyectoInteligente.Infrastructure --startup-project .\ProyectoInteligente.API
   dotnet ef database update --project .\ProyectoInteligente.Infrastructure --startup-project .\ProyectoInteligente.API
   ```
4. Comprobar: `GET https://<app>.azurewebsites.net/api/lockers` debe responder **401** (vivo y protegido).

## 2. Raspberry Pi

1. `~/Desktop/raspberry/.env`: poner `SERVICE_BUS_CONNECTION_STRING` (SAS con *Listen* en `locker-commands` y *Send* en `locker-events`), `SIMULATION_MODE=false` y `LOCKER_CODE` **igual** al código del locker en la base (`L-01`).
2. Cerrar `Locker.py` / `PruebaTODO.py` (comparten GPIO con el agente).
3. Instalar como servicio (crea `.venv`, instala dependencias, corre las pruebas y habilita el arranque automático):
   ```bash
   cd ~/Desktop/raspberry && bash deploy/instalar_agente.sh
   journalctl -u locker-agent -f
   ```

## 3. App (Expo)

1. Reemplazar `EXPO_PUBLIC_API_URL` en `Frontend/mobile/eas.json` por la URL https del App Service.
2. Android (APK para pruebas / AAB para tienda):
   ```bash
   cd Frontend/mobile
   npx eas-cli login
   npx eas-cli build -p android --profile preview      # APK instalable
   npx eas-cli build -p android --profile production   # AAB
   ```
3. Web (opcional): `EXPO_PUBLIC_MODO_VISTA=0 EXPO_PUBLIC_API_URL=https://<app>.azurewebsites.net npx expo export --platform web` y subir `dist/` a Azure Static Web Apps; agregar esa URL a `Cors__AllowedOrigins__0`.
4. El `.env` local tiene `EXPO_PUBLIC_MODO_VISTA=1` (datos de demostración). Para probar contra el backend real ponlo en `0`.

## 4. Pruebas de la app completa

Desde `raspberry/` (PC o Pi, solo biblioteca estándar):

| Comando | Qué valida |
|---|---|
| `python -m unittest discover -s pruebas` | agente, resiliencia, latido y contrato con el backend (las de endpoints se omiten sin `API_BASE_URL`) |
| `API_BASE_URL=https://<app>... python -m unittest discover -s pruebas -p "test_api*.py" -v` | todos los endpoints (50; se activan por variables, ver el encabezado del archivo) |
| añadir `ADMIN_PASSWORD=… PRUEBAS_ESCRITURA=1 FACE_PHOTO=foto.jpg E2E_RASPBERRY=1` | flujo real renta → apertura facial → Raspberry → `Ejecutado` (**acciona la cerradura**) |

Recorrido manual en la app instalada:
1. Registro con foto → login con contraseña → login facial.
2. Lista de lockers → nueva renta (peso y horas) → el locker pasa a *Ocupado*.
3. Abrir locker desde la renta → estado *Enviado* → *Ejecutado* en ≤ 5 s, se escucha la cerradura.
4. Dejar objeto y cerrar: *PresenciaDetectada*. Retirarlo y cerrar vacío: la renta pasa a *Finalizada* y el locker a *Disponible*.
5. Desconectar la Raspberry y pedir apertura: a los 2 min el comando debe quedar *Expirado* y permitir reintentar.
6. Como admin: rentas activas, historial de comandos y eventos.

## 5. Tiempo real, errores, modo sin conexión y latencia

**Backend**
- `GET /api/salud` (anónimo): estado, `servidorUtc`, base de datos y conexiones WebSocket.
- `wss://<api>/ws`: la app manda `{"tipo":"auth","token":"<jwt>"}` como primer mensaje (el token
  no va en la URL). El servidor empuja `comando`, `renta` y `locker`; responde `ping` con `pong`;
  cierra con **4401** si el token es inválido o vence. En Azure App Service activa
  **Configuración → Web sockets = On**.
- Errores siempre como `{ error, codigo, traceId, reintentable }` (503 Service Bus/BD, 504 tiempo agotado).
- Cada respuesta lleva `Server-Timing` y `X-Tiempo-Respuesta-Ms`; se registra advertencia arriba de
  `Latencia:ObjetivoMs` (2000). `Latencia:TiempoMaximoMs` (15000) corta peticiones colgadas con 504.
- `POST /api/rentas` acepta `Idempotency-Key`: un reintento con la misma clave no duplica la renta.
- Las fechas salen en UTC con `Z`.

**Raspberry** (`.env`): `RECEIVE_WAIT_SECONDS=1`, `COMMAND_MAX_AGE_SECONDS=120`,
`OUTBOX_FLUSH_SECONDS=10`, `RECONNECT_MAX_SECONDS=30`. El agente se reconecta solo a Service Bus,
sigue vigilando sensores sin red, reenvía eventos pendientes y manda a dead-letter los mensajes
que no son JSON. Un comando con más de 2 min de antigüedad se rechaza sin abrir.

**App**: guarda lockers, rentas y usuario para verlos sin conexión; una renta creada sin red queda
en cola y se envía sola al volver (con la misma Idempotency-Key). Abrir el locker **nunca** se
encola. WebSocket con reconexión automática; si no está disponible, la apertura consulta cada 2 s.

**Pruebas**
```bash
node --test backend/pruebas/tiempo_real.test.mjs          # WS, errores, latencia (host local)
python -m unittest discover -s pruebas                    # en raspberry/
node Frontend/mobile/pruebas/recorrido_celular.mjs <dir>  # incluye modo sin conexión
```

## 6. Funciones agregadas en esta versión

| Área | Backend | App | Raspberry |
|---|---|---|---|
| Rentas | `POST /api/rentas/{id}/cancelar`, `/extender {horas}`, `/finalizar {nota}` (admin); `costo` = tarifa × horas; paginación `?pagina&tamano` con cabecera `X-Total-Count` | detalle con costo, +1/+2/+4 h, cancelar y finalizar (admin) con confirmación; "Ver más" | — |
| Actividad | `GET /api/actividad` (rentas, aperturas, eventos; `todos=true` admin) | pantalla Actividad con datos reales y en vivo | eventos ya existentes |
| Seguridad | límite por IP (`Seguridad:LimiteAuthPorMinuto`), bloqueo de cuenta tras 5 fallos (15 min), contraseña ≥ 8 con letras y números, `POST /api/auth/renovar` | renovación automática de sesión (< 2 h para vencer), validación de contraseña | — |
| Recuperar contraseña | `POST /api/auth/recuperar` y `/restablecer` (código de 6 dígitos, 15 min, 5 intentos) | pantalla *¿Olvidaste tu contraseña?* | — |
| Notificaciones | Expo Push al abrir/rechazar/expirar, renta por vencer (30 min), excedida o finalizada; `PUT /api/auth/me/push-token` | registro del token (dispositivo físico), tocar la notificación abre la renta | — |
| Estado del locker | `Latido` actualiza `UltimoLatidoUtc`; `MonitorLatidosWorker` avisa `LOCKER_SIN_LATIDO`; en producción solo se rentan lockers con latido | "Sin señal del locker" | `HEARTBEAT_SECONDS` (60) |
| Escala y monitoreo | Redis opcional (idempotencia + difusión WebSocket entre instancias), Application Insights, migraciones automáticas | — | — |
| CI/CD | `.github/workflows/sorpresa-locker-ci.yml` (build, Pi, integración, app, Playwright) y `sorpresa-locker-cd.yml` (App Service, EAS, paquete Pi), en la raíz del repo | | |

```bash
node --test backend/pruebas/mejoras.test.mjs   # con el host de pruebas en :5106
```

## 7. Correr en local (backend + app con `npx expo start`)

> Versión detallada, con App Service: [PASO_A_PASO_EXPO_Y_APP_SERVICE.md](PASO_A_PASO_EXPO_Y_APP_SERVICE.md).

1. Claves del backend en User Secrets (se piden ocultas, nunca quedan en el repo):
   ```powershell
   cd backend
   powershell -ExecutionPolicy Bypass -File .\herramientas\configurar_user_secrets.ps1
   ```
2. Backend accesible desde el celular: `dotnet run --project ProyectoInteligente.API --launch-profile lan`
   (escucha en `0.0.0.0:5106`; permite el puerto 5106 en el Firewall de Windows la primera vez).
3. App: `Frontend/mobile/.env` ya trae `EXPO_PUBLIC_MODO_VISTA=0` (backend real). Ejecuta `npx expo start`.
   Con un celular físico la app sustituye `10.0.2.2`/`localhost` por la IP de tu PC automáticamente
   (la misma que usa Metro); con una URL de Azure no cambia nada.
4. Expo Go no admite notificaciones push (SDK 53+): se omiten sin error. Para probarlas usa un
   development build: `npx eas-cli@latest build --profile development -p android`.
