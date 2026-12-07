# LockerSmart en Azure: paso a paso

Esta guía cubre dos casos:

- **Ya tienes el backend en Azure.** Ve directo a la [§0](#0-si-ya-tienes-el-backend-desplegado-cambios-de-esta-versión).
- **Instalación desde cero.** Sigue las secciones 1 a 12 en orden.

Cada paso trae dos caminos: el **Portal** (clics) y la **CLI** (`az`, para copiar y pegar).

> **Secretos.** No escribas claves en el repositorio ni en el chat.
> - Backend: van en *App Service → Variables de entorno*.
> - CI/CD: en *GitHub → Secrets*.
> - Raspberry: en el `.env` de la Pi.
>
> En App Service el separador `:` de .NET se escribe `__` (por ejemplo, `Jwt:Key` se escribe `Jwt__Key`).

```
             HTTPS + WebSocket /ws                  AMQP (Service Bus)
  App móvil ─────────────────────────► App Service ◄─────────────────────► Raspberry Pi
  (Expo/EAS)  ◄── push (Expo) ───────  (.NET 10 API)  locker-commands ►     device_agent.py
                                         │   │   │    ◄ locker-events        (latido 60 s)
                       Azure SQL ◄───────┘   │   └──► Blob (fotos) + Face
                       Redis (opcional) ◄────┘        Correo SMTP / ACS Email
                       Application Insights (logs, alertas)
```

---

## 0. Si ya tienes el backend desplegado: cambios de esta versión

Haz esto en orden.

1. **Base de datos.** Hay una migración nueva, `MejorasRentasLatidoNotificaciones`, que agrega columnas sin borrar nada.
   - `appsettings.Production.json` trae `DatabaseInitializer:AplicarMigraciones=true`, así que **se aplica sola al arrancar**.
   - Si prefieres aplicarla a mano, pon `DatabaseInitializer__AplicarMigraciones=false` y sigue la §2.4.
2. **App Service → Configuración → Configuración general**:
   - **Web sockets: Activado.** Es obligatorio para `/ws`.
   - **Siempre activo (Always On): Activado.** Así los workers no se duermen.
   - **Afinidad ARR: Activado** si tienes más de una instancia y no usas Redis.
   - **Solo HTTPS: Activado.**
3. **App Service → Supervisión → Comprobación de estado.** Configura la ruta `/api/salud`.
4. **Variables nuevas** (ver tabla completa en la §6.3):
   - `Rentas__TarifaPorHora`: por defecto vale 15.
   - `Correo__Smtp__*`: necesarias para recuperar contraseña. Sin ellas, `/api/auth/recuperar` responde **503**.
   - `APPLICATIONINSIGHTS_CONNECTION_STRING`: para monitoreo.
   - `ConnectionStrings__Redis`: solo si escalas a más de una instancia.
   - `ExpoPush__AccessToken`: opcional; solo si activas la seguridad de push en Expo.
5. **Raspberry.** Actualiza `device_agent.py` y agrega `HEARTBEAT_SECONDS=60` al `.env` (ver §10).
   - **Ojo:** en producción `Dispositivos:ExigirLatidoParaRentar=true`. Solo se pueden rentar lockers cuya Pi envió un latido en los últimos 180 s.
   - Si todavía no tienes la Pi conectada, pon `Dispositivos__ExigirLatidoParaRentar=false`.
6. **App.** Genera un build nuevo con EAS (§9). Incluye notificaciones push, recuperación de contraseña, extender/cancelar renta y la pantalla de actividad real.
7. **Migración `IdempotenciaRentas`** (también automática): guarda la Idempotency-Key en la renta para que un reenvío sin conexión no la duplique aunque el backend se reinicie.
8. **Raspberry: comandos con vigencia en Service Bus.** El backend envía cada comando con `TimeToLive` = `Workers:CommandExpiration:TimeoutMinutes` (2 min). Si la Pi no tiene la hora sincronizada, ya no rechaza todas las aperturas: confía en ese TTL. Aun así activa NTP con `sudo timedatectl set-ntp true`.
9. **Login facial con Custom Vision.** Agrega las variables `CustomVision__*` y `FaceRecognition__Proveedor=CustomVision` (§4.1). Después, liga cada etiqueta a su usuario: es automático si la etiqueta se llama igual que el nombre o el correo del usuario.
10. Despliega (§7 o §8) y verifica (§11).

> Para desarrollo local, las mismas claves van en **User Secrets**: `backend/herramientas/configurar_user_secrets.ps1` (ver [DESPLIEGUE.md](DESPLIEGUE.md) §7).

---

## 1. Requisitos

| Necesitas | Para qué |
|---|---|
| Suscripción de Azure con rol *Owner* o *Contributor* | crear recursos |
| [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) 2.60+ (opcional si usas el Portal) | comandos `az` |
| .NET SDK 10 | publicar el backend a mano |
| Cuenta de Expo (gratis) y `npx eas-cli@latest` | builds y push de la app |
| Repositorio en GitHub | CI/CD |

Variables de shell que se usan en los comandos de esta guía. Ajusta los nombres: los de App Service, SQL, Storage y Service Bus deben ser **únicos en Azure**.

```bash
az login
az account set --subscription "<id-o-nombre-de-tu-suscripcion>"

RG=rg-lockersmart
LOC=mexicocentral            # o eastus / southcentralus si algún servicio no está en tu región
APP=lockersmart-api-<sufijo>  # https://$APP.azurewebsites.net
PLAN=plan-lockersmart
SQL=sql-lockersmart-<sufijo>
DB=lockersmart
SB=sb-lockersmart-<sufijo>
ST=stlockersmart<sufijo>      # solo minúsculas y números
AI=ai-lockersmart

az group create -n $RG -l $LOC
```

---

## 2. Azure SQL

### 2.1 Crear el servidor y la base

**Portal**

1. Ve a *Crear recurso → Azure SQL → Bases de datos SQL → Crear*.
2. Servidor nuevo: autenticación SQL, con un usuario y una contraseña fuerte.
3. Proceso: *Uso general – sin servidor*, o *Básico* (5 DTU) para pruebas.
4. Redes: *Punto de conexión público* y *Permitir que los servicios de Azure accedan = Sí*.

**CLI**

```bash
az sql server create -g $RG -n $SQL -l $LOC --admin-user lockeradmin --admin-password "<contraseña-fuerte>"
az sql db create -g $RG -s $SQL -n $DB --service-objective Basic
# Permite el acceso desde servicios de Azure (App Service)
az sql server firewall-rule create -g $RG -s $SQL -n AllowAzure --start-ip-address 0.0.0.0 --end-ip-address 0.0.0.0
```

### 2.2 Cadena de conexión

Ve a *Base de datos → Cadenas de conexión → ADO.NET* y reemplaza `{your_password}`. La cadena va en `ConnectionStrings__DefaultConnection` (§6.3).

### 2.3 Primer arranque

- Con `DatabaseInitializer__AplicarMigraciones=true` (ya viene en Production), el backend crea o actualiza el esquema solo.
- En el **primer** arranque pon también `DatabaseInitializer__Enabled=true`. Crea los lockers L-01..L-03 y el administrador `Admin__Username` / `Admin__Password`.
- Después cámbialo a `false`.

### 2.4 Aplicar migraciones a mano (opcional)

Desde tu PC, agrega tu IP al firewall del servidor SQL y ejecuta:

```powershell
cd Sorpresa/backend
$env:ConnectionStrings__DefaultConnection = "<cadena-azure-sql>"
dotnet ef database update --project .\ProyectoInteligente.Infrastructure --startup-project .\ProyectoInteligente.API
```

---

## 3. Service Bus (comandos y eventos de la Raspberry)

### 3.1 Espacio de nombres y colas

**Portal**

1. Ve a *Crear recurso → Service Bus*, con nivel **Básico**, que alcanza para colas.
2. Dentro del espacio de nombres, crea las colas `locker-commands` y `locker-events`.
3. Configura cada cola así: *Tiempo de vida del mensaje* 1 día, *Duración del bloqueo* 30 s, *Entrega máxima* 10.

**CLI**

```bash
az servicebus namespace create -g $RG -n $SB -l $LOC --sku Basic
for q in locker-commands locker-events; do
  az servicebus queue create -g $RG --namespace-name $SB -n $q \
    --default-message-time-to-live P1D --lock-duration PT30S --max-delivery-count 10
done
```

### 3.2 Permisos mínimos con directivas SAS por cola

Crea dos identidades, una para el backend y otra para la Pi. Así una Pi comprometida no puede emitir comandos de apertura.

| Cola | Directiva para el backend | Directiva para la Pi |
|---|---|---|
| `locker-commands` | `backend-send` (**Send**) | `pi-listen` (**Listen**) |
| `locker-events` | `backend-listen` (**Listen**) | `pi-send` (**Send**) |

```bash
az servicebus queue authorization-rule create -g $RG --namespace-name $SB --queue-name locker-commands -n backend-send --rights Send
az servicebus queue authorization-rule create -g $RG --namespace-name $SB --queue-name locker-events   -n backend-listen --rights Listen
az servicebus queue authorization-rule create -g $RG --namespace-name $SB --queue-name locker-commands -n pi-listen --rights Listen
az servicebus queue authorization-rule create -g $RG --namespace-name $SB --queue-name locker-events   -n pi-send --rights Send
```

**Una cadena por cola.** Una cadena SAS de cola sirve solo para esa cola, pero el backend y la Pi usan **una sola cadena** cada uno para las dos colas. Si no quieres crear directivas cruzadas, la opción simple es una directiva a nivel de **espacio de nombres**:

- `backend` con `Send` + `Listen`.
- `raspberry` con `Send` + `Listen`.

Copia su *Cadena de conexión principal*:

```bash
az servicebus namespace authorization-rule create -g $RG --namespace-name $SB -n backend   --rights Send Listen
az servicebus namespace authorization-rule create -g $RG --namespace-name $SB -n raspberry --rights Send Listen
az servicebus namespace authorization-rule keys list -g $RG --namespace-name $SB -n backend   --query primaryConnectionString -o tsv
az servicebus namespace authorization-rule keys list -g $RG --namespace-name $SB -n raspberry --query primaryConnectionString -o tsv
```

- La cadena `backend` va en `AzureServiceBus__ConnectionString`.
- La cadena `raspberry` va en el `.env` de la Pi.

Son cadenas distintas: si una se filtra, regeneras solo esa.

---

## 4. Storage (fotos) y Face (ya existentes)

```bash
az storage account create -g $RG -n $ST -l $LOC --sku Standard_LRS --min-tls-version TLS1_2 --allow-blob-public-access false
az storage container create --account-name $ST -n fotos-usuarios --auth-mode login
az storage account show-connection-string -g $RG -n $ST -o tsv   # -> AzureBlobStorage__ConnectionString
```

Para Face (solo si no usas Custom Vision), copia *Endpoint* y *Key 1* del recurso. Van en `AzureFace__Endpoint` y `AzureFace__Key`.

### 4.1 Login facial con Custom Vision

El backend identifica el rostro con un proyecto de **clasificación** de Custom Vision: cada persona es una etiqueta y la etiqueta **"Desconocido"** se entrena con rostros ajenos.

**Cómo decide el backend**
- Toma la etiqueta con mayor probabilidad.
- La rechaza si es "Desconocido", si su probabilidad es menor que `CustomVision:UmbralConfianza` (0.80) o si no supera a la segunda por `CustomVision:MargenMinimo` (0.20).
- Si la acepta, busca al usuario ligado a esa etiqueta.

**Cómo se liga una etiqueta a un usuario** (se guarda en `Usuario.FaceId`):
1. **Automático:** si la etiqueta se llama igual que el **nombre** o el **correo** de un único usuario, se liga en su primer login facial.
2. **Manual (administrador):** `PUT /api/auth/usuarios/{id}/etiqueta-facial` con `{ "etiqueta": "<nombre en customvision.ai>" }`. Hay un ejemplo en `backend/ProyectoInteligente.API/ProyectoInteligente.API.http`.
3. **Registro con foto:** si configuras las claves de entrenamiento, el backend crea la etiqueta `usuario-<id>-<nombre>` y le sube la foto. La persona se reconoce cuando esa etiqueta tenga **al menos 5 fotos** y entrenes y publiques una iteración nueva.

**Pasos en customvision.ai**
1. Entrena y publica la iteración (*Performance → Publish*), eligiendo tu recurso de **predicción**. El nombre que escribas es `CustomVision__PublishedName`.
2. Copia los valores:

   | Variable | Dónde está |
   |---|---|
   | `CustomVision__ProjectId` | ⚙ *Project Settings → Project Id* |
   | `CustomVision__PredictionEndpoint` | *Performance → Prediction URL*, solo la parte `https://<recurso>.cognitiveservices.azure.com` |
   | `CustomVision__PredictionKey` | *Prediction URL → Prediction-Key* |
   | `CustomVision__PublishedName` | nombre de publicación de la iteración |
   | `CustomVision__TrainingEndpoint` / `CustomVision__TrainingKey` | opcional, para el registro con foto: ⚙ *Project Settings* del recurso de entrenamiento |
   | `FaceRecognition__Proveedor` | `CustomVision`. Si lo dejas vacío, se elige solo cuando hay `PredictionKey` |

3. Al arrancar, el log muestra `ProveedorFacial=CustomVision CustomVisionConfigurado=True`.

Para pruebas locales sin Azure: `node --test backend/pruebas/custom_vision.test.mjs` usa un Custom Vision simulado.

---

## 5. Correo para recuperar contraseña (SMTP)

El backend envía un código de 6 dígitos, válido 15 minutos. Elige una de dos opciones.

### Opción A: Azure Communication Services Email (recomendada)

1. *Crear recurso → Email Communication Services*. Dentro, *Provision domains → Add a free Azure subdomain*. Esto te da un remitente `DoNotReply@<guid>.azurecomm.net`.
2. *Crear recurso → Communication Services*. Luego, en *Email → Domains → Connect domain*, elige el dominio anterior.
3. **Credenciales SMTP.** Crea una aplicación de Entra ID:
   1. Ve a *Microsoft Entra ID → Registros de aplicaciones → Nuevo*.
   2. Crea un **secreto de cliente**.
   3. En el recurso de Communication Services, *Control de acceso (IAM)*, asígnale el rol **Communication and Email Service Owner**.
4. Variables:

   | Variable | Valor |
   |---|---|
   | `Correo__Smtp__Host` | `smtp.azurecomm.net` |
   | `Correo__Smtp__Puerto` | `587` |
   | `Correo__Smtp__Ssl` | `true` |
   | `Correo__Smtp__Usuario` | `<nombre-recurso-ACS>.<client-id-app>.<tenant-id>` |
   | `Correo__Smtp__Password` | el secreto de cliente |
   | `Correo__Smtp__Remitente` | `DoNotReply@<guid>.azurecomm.net` |

### Opción B: cuenta de correo existente

Por ejemplo Gmail con *contraseña de aplicación* o Outlook. Configura `Host=smtp.gmail.com`, `Puerto=587`, `Ssl=true`, el usuario y la contraseña de aplicación, y `Remitente` = tu correo.

---

## 6. App Service (API)

### 6.1 Crear el plan y la aplicación

**Portal**

1. Ve a *Crear recurso → Aplicación web*.
2. Pila: **.NET 10 (LTS)**. Sistema operativo: **Linux**. Plan **B1** o superior; el nivel gratuito F1 no tiene *Always On*.
3. Habilita **Application Insights** en la pestaña *Supervisión*. Esto crea `APPLICATIONINSIGHTS_CONNECTION_STRING`.

**CLI**

```bash
az appservice plan create -g $RG -n $PLAN --is-linux --sku B1
az webapp list-runtimes --os linux | grep -i dotnet     # confirma el nombre exacto del runtime de .NET 10
az webapp create -g $RG -p $PLAN -n $APP --runtime "DOTNETCORE:10.0"
```

> **Si tu región aún no ofrece .NET 10**, publica *self-contained*:
> `dotnet publish -c Release -r linux-x64 --self-contained true`
> y usa como comando de inicio `./ProyectoInteligente.API`.

### 6.2 Configuración general (obligatoria)

```bash
az webapp config set -g $RG -n $APP --web-sockets-enabled true --always-on true --http20-enabled true \
  --min-tls-version 1.2 --ftps-state Disabled --generic-configurations '{"healthCheckPath":"/api/salud"}'
az webapp update -g $RG -n $APP --https-only true
# Varias instancias sin Redis: deja afinidad ARR activada (el WebSocket queda en su instancia).
az webapp update -g $RG -n $APP --client-affinity-enabled true
```

En el Portal: *Configuración → Configuración general*. Activa **Web sockets**, **Siempre activo** y **Solo HTTPS**. Después ve a *Supervisión → Comprobación de estado* y pon la ruta `/api/salud`.

### 6.3 Variables de entorno

> **Atajo:** `backend/herramientas/app_service/appsettings.appservice.json` trae todas estas variables (secretos vacíos) y `configurar_app_service.ps1` las aplica junto con los ajustes de §6.2. Ver [PASO_A_PASO_EXPO_Y_APP_SERVICE.md](PASO_A_PASO_EXPO_Y_APP_SERVICE.md) §B.

Ruta en el Portal: *Configuración → Variables de entorno → Configuración de la aplicación*. Las cadenas de conexión pueden ir aquí mismo.

**Seguridad y base**

| Variable | Valor | Obligatoria |
|---|---|---|
| `ASPNETCORE_ENVIRONMENT` | `Production` | sí |
| `ConnectionStrings__DefaultConnection` | cadena Azure SQL (§2.2) | sí |
| `Jwt__Key` | 64 caracteres aleatorios (ver nota) | sí |
| `Admin__Username` | `lockeradmin` | sí |
| `Admin__Password` | contraseña fuerte | sí |
| `DatabaseInitializer__Enabled` | `true` solo en el primer arranque; luego `false` | primer arranque |
| `Cors__AllowedOrigins__0` | URL de la app web, si la publicas (§9.5) | si hay web |

Para generar `Jwt__Key`:
- Linux/macOS: `openssl rand -base64 48`
- PowerShell: `[Convert]::ToBase64String((1..48 \| % {Get-Random -Max 256}))`

**Raspberry, fotos y rostro**

| Variable | Valor | Obligatoria |
|---|---|---|
| `AzureServiceBus__ConnectionString` | cadena `backend` (§3.2) | sí |
| `AzureBlobStorage__ConnectionString` | §4 | sí |
| `FaceRecognition__Proveedor` | `CustomVision` (o `AzureFace`) | recomendado |
| `CustomVision__ProjectId`, `__PredictionEndpoint`, `__PredictionKey`, `__PublishedName` | §4.1 | sí, con Custom Vision |
| `CustomVision__TrainingEndpoint`, `__TrainingKey` | §4.1 | solo para registro con foto |
| `AzureFace__Endpoint` / `AzureFace__Key` | §4 | solo con el proveedor `AzureFace` |

**Correo, monitoreo y push**

| Variable | Valor | Obligatoria |
|---|---|---|
| `Correo__Smtp__Host` / `Puerto` / `Usuario` / `Password` / `Remitente` / `Ssl` | §5 | para recuperar contraseña |
| `APPLICATIONINSIGHTS_CONNECTION_STRING` | del recurso Application Insights | recomendado |
| `ConnectionStrings__Redis` | `<nombre>.redis.cache.windows.net:6380,password=<clave>,ssl=True,abortConnect=False` | solo con 2+ instancias |
| `ExpoPush__AccessToken` | token de Expo, si activas *Enhanced push security* | no |

**Ajustes de negocio** (todos opcionales)

| Variable | Valor por defecto |
|---|---|
| `Rentas__TarifaPorHora` | `15` |
| `Dispositivos__ExigirLatidoParaRentar` | `true` en Production. Ponlo en `false` si aún no hay Pi conectada |
| `Dispositivos__LatidoVigenteSegundos` | `180` |
| `Seguridad__LimiteAuthPorMinuto` | `20` (por IP: login, registro, recuperar) |
| `Latencia__ObjetivoMs` | `2000`. Las peticiones más lentas se registran como advertencia |

CLI, si guardaste los valores en un archivo local fuera del repo, por ejemplo `C:\Users\<tu-usuario>\.lockersmart\appsettings-azure.json` en formato `[{"name":"Jwt__Key","value":"...","slotSetting":false}, ...]`:

```bash
az webapp config appsettings set -g $RG -n $APP --settings @"$HOME/.lockersmart/appsettings-azure.json"
```

### 6.4 Redis (solo si escalas a 2+ instancias)

Redis cumple dos funciones:
- Comparte la idempotencia de rentas.
- Difunde los mensajes del WebSocket entre instancias.

Con una sola instancia no lo necesitas.

```bash
az redis create -g $RG -n redis-lockersmart-<sufijo> -l $LOC --sku Basic --vm-size c0
az redis list-keys -g $RG -n redis-lockersmart-<sufijo>
```

---

## 7. Primer despliegue manual del backend

Atajo con prueba de humo incluida: `backend/herramientas/app_service/publicar_app_service.ps1 -ResourceGroup <rg> -AppName <APP>`.

```powershell
cd Sorpresa/backend
dotnet publish .\ProyectoInteligente.API\ProyectoInteligente.API.csproj -c Release -o .\out
Compress-Archive -Path .\out\* -DestinationPath .\api.zip -Force
az webapp deploy -g rg-lockersmart -n <APP> --src-path .\api.zip --type zip
```

Las compilaciones y `.zip` antiguos quedaron en `_archivo/` (ignorada por git). **No los subas.**

---

## 8. CI/CD con GitHub Actions

### 8.1 Ubicación de los workflows

GitHub solo ejecuta los workflows que están en `<raíz-del-repo>/.github/workflows`, por eso viven en la raíz de `ISC09A-INTEGRADOR`:

- `.github/workflows/sorpresa-locker-ci.yml` (CI)
- `.github/workflows/sorpresa-locker-cd.yml` (CD)

El prefijo `sorpresa-locker-` evita choques con los workflows de otros equipos. El CI solo se dispara con cambios en `Sorpresa/**` o en esos dos archivos.

### 8.2 Qué hace el CI (`sorpresa-locker-ci.yml`)

| Job | Contenido |
|---|---|
| `backend` | Compila la solución y el host de pruebas en Release. Avisa si hay paquetes NuGet vulnerables |
| `raspberry` | Pruebas unitarias del agente (`test_agent`, `test_resiliencia`) y de contrato con el backend |
| `integracion` | Levanta la API real (SQLite) con el agente Python real como "Pi simulada". Ejecuta: suite de endpoints con apertura de extremo a extremo; `tiempo_real.test.mjs` (WebSocket, errores, latencia < 2 s); `mejoras.test.mjs` |
| `app` | `npm ci`, `tsc`, `expo lint` y build web |
| `recorrido` | Playwright en un celular emulado (Pixel 7) sobre la app web. Recorre registro, renta, apertura, devolución en vivo, modo sin conexión, extender/cancelar, recuperar contraseña y administrador. Sube las capturas como artefacto |

### 8.3 Autenticación de GitHub en Azure

**Opción 1: OIDC, sin secretos de larga duración (recomendada)**

```bash
SUB=$(az account show --query id -o tsv)
TENANT=$(az account show --query tenantId -o tsv)
APPID=$(az ad app create --display-name gh-lockersmart-cd --query appId -o tsv)
az ad sp create --id $APPID
# Permiso solo sobre la Web App
az role assignment create --assignee $APPID --role "Website Contributor" \
  --scope $(az webapp show -g $RG -n $APP --query id -o tsv)
# Confianza: solo el entorno "produccion" de tu repositorio
az ad app federated-credential create --id $APPID --parameters '{
  "name": "github-produccion",
  "issuer": "https://token.actions.githubusercontent.com",
  "subject": "repo:<usuario-o-org>/<repositorio>:environment:produccion",
  "audiences": ["api://AzureADTokenExchange"]
}'
echo "AZURE_CLIENT_ID=$APPID  AZURE_TENANT_ID=$TENANT  AZURE_SUBSCRIPTION_ID=$SUB"
```

**Opción 2: perfil de publicación (más simple)**

1. En *App Service → Información general*, haz clic en **Descargar perfil de publicación**.
2. Si aparece deshabilitado, activa *Configuración → Configuración general → Autenticación básica SCM = Activado*.
3. Pega el contenido completo en el secreto `AZURE_WEBAPP_PUBLISH_PROFILE`.

### 8.4 Configurar GitHub

En *Settings → Environments*, crea **`produccion`**. Opcional: agrega *Required reviewers* para aprobar cada despliegue.

En *Settings → Secrets and variables → Actions*:

| Tipo | Nombre | Valor |
|---|---|---|
| Variable | `AZURE_WEBAPP_NAME` | nombre de la Web App (`$APP`) |
| Variable | `API_URL` | `https://<APP>.azurewebsites.net` |
| Variable | `EAS_HABILITADO` | `true` cuando completes la §9; mientras tanto `false` |
| Secreto | `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | opción 1 |
| Secreto | `AZURE_WEBAPP_PUBLISH_PROFILE` | opción 2 |
| Secreto | `EXPO_TOKEN` | expo.dev → *Account settings → Access tokens* |

### 8.5 Qué hace el CD (`sorpresa-locker-cd.yml`)

Se dispara cuando el CI termina **en verde en `main`**. También se puede lanzar a mano en *Actions → CD LockerSmart → Run workflow*.

1. **backend**:
   1. `dotnet publish`.
   2. Despliegue a App Service.
   3. Prueba de humo: `/api/salud` debe dar `ok`, `/api/lockers` debe dar `401` y `/ws` debe responder 101.
2. **app** (si `EAS_HABILITADO=true`):
   - `eas update` publica la actualización OTA en el canal `production`.
   - A mano, con la casilla *compilar_apk*, ejecuta `eas build` del APK.
3. **raspberry**: genera el artefacto `agente-raspberry`, un zip con el agente, las pruebas y `deploy/`, listo para copiar a la Pi (§10).

---

## 9. App móvil (EAS)

Todos los comandos se ejecutan en `Sorpresa/Frontend/mobile`.

1. `npx eas-cli@latest login`
2. `npx eas-cli@latest init`. Crea el proyecto en Expo y escribe `extra.eas.projectId` en `app.json`. **Las notificaciones push lo requieren.**
3. En `eas.json`, reemplaza `https://REEMPLAZAR-con-tu-app.azurewebsites.net` por tu `API_URL` en los perfiles `preview` y `production`.
4. **Push en Android** (FCM v1):
   1. Crea un proyecto en Firebase y agrega una app Android con paquete `com.lockersmart.app`.
   2. En Firebase: *Configuración del proyecto → Cuentas de servicio → Generar clave privada*.
   3. Súbela con `npx eas-cli@latest credentials` → Android → *Google Service Account → FCM V1*.
   4. En iOS, EAS configura la clave APNs durante `eas build`.
5. **Actualizaciones OTA (opcional, para el job `app` del CD):**
   ```bash
   npx expo install expo-updates
   npx eas-cli@latest update:configure
   ```
6. **Build:**
   - APK de prueba: `npx eas-cli@latest build -p android --profile preview`
   - Tiendas: `--profile production`
7. **Web (opcional), en Azure Static Web Apps:**
   ```bash
   EXPO_PUBLIC_MODO_VISTA=0 EXPO_PUBLIC_API_URL=https://<APP>.azurewebsites.net npx expo export --platform web
   ```
   - Publica la carpeta `dist` en Static Web Apps. El archivo `public/staticwebapp.config.json` ya resuelve las rutas como `/rentas/123`.
   - Después agrega esa URL en `Cors__AllowedOrigins__0` del backend.

---

## 10. Raspberry Pi

1. Descarga el artefacto **agente-raspberry** del CD, o copia la carpeta `Sorpresa/raspberry`, a la Pi en `~/Desktop/raspberry`.
2. Crea `.env` a partir de `.env.example`:
   ```
   SERVICE_BUS_CONNECTION_STRING=<cadena "raspberry" de la §3.2>
   COMMANDS_QUEUE=locker-commands
   EVENTS_QUEUE=locker-events
   LOCKER_CODE=L-01
   HEARTBEAT_SECONDS=60
   RECEIVE_WAIT_SECONDS=1
   COMMAND_MAX_AGE_SECONDS=120
   ```
   Deja el resto de los valores de hardware como ya los tienes calibrados. No cambies `RELAY_GPIO` sin revisar el esquema eléctrico.
3. Instala o actualiza el servicio:
   ```bash
   bash deploy/instalar_agente.sh
   ```
   El script ejecuta las pruebas antes de activar el servicio.
   Para actualizar: `sudo systemctl restart locker-agent`.
4. Comprueba el latido:
   - `journalctl -u locker-agent -f` debe mostrar `Latido` cada 60 s.
   - En la app, el locker **deja de mostrar "Sin señal del locker"**.

---

## 11. Verificación final

| Prueba | Resultado esperado |
|---|---|
| `curl https://<APP>.azurewebsites.net/api/salud` | `{"estado":"ok","baseDatos":{"ok":true,...}}` |
| `curl -i https://<APP>.azurewebsites.net/api/lockers` | `401` |
| App: registro e inicio de sesión | entra |
| App: el locker con Pi aparece sin el aviso "Sin señal" | latido recibido |
| App: crear renta → abrir (con rostro) | la Pi abre y la app muestra *Ejecutado* en ~1–2 s |
| Devolución física | la renta pasa a *Finalizada* sin recargar |
| App: Perfil → cerrar sesión → *¿Olvidaste tu contraseña?* | llega el correo con el código |
| Apagar la Pi más de 3 min | log `LOCKER_SIN_LATIDO` y el locker muestra "Sin señal" |

---

## 12. Monitoreo y alertas (Application Insights)

1. *Application Insights → Registros*, consultas útiles:
   ```kusto
   traces | where message startswith "LOCKER_SIN_LATIDO" | order by timestamp desc
   requests | summarize p95=percentile(duration,95) by bin(timestamp, 5m), name | where p95 > 2000
   exceptions | summarize count() by type, bin(timestamp, 1h)
   ```
2. **Alerta de locker sin conexión.** En *Alertas → Crear → Búsqueda de registros personalizada*:
   - Consulta: la primera de arriba.
   - Umbral: > 0 en 5 min.
   - Acción: correo.
3. **Disponibilidad.** En *Disponibilidad → Prueba estándar*, configura la URL `/api/salud` cada 5 min desde 3 ubicaciones.

---

## 13. Solución de problemas

| Síntoma | Causa y solución |
|---|---|
| Los cambios (apertura, devolución) tardan ~8 s o solo aparecen al recargar; el CD avisa "/ws respondió ..." | *Web sockets* desactivado en App Service (§6.2); la app cae a sondeo |
| Error 503 al recuperar la contraseña | faltan las variables `Correo__Smtp__*` |
| "No hay lockers disponibles" con lockers libres | `ExigirLatidoParaRentar=true` y la Pi no envía latido: revisa el `.env` (`HEARTBEAT_SECONDS`, cadena de Service Bus) o desactiva temporalmente |
| La apertura queda en *Pendiente* y expira | la Pi no recibe: revisa `journalctl -u locker-agent`, el nombre de la cola y los permisos *Listen* de la cadena |
| Error de migración al arrancar (`There is already an object named ...`) | la base se creó sin historial de migraciones. Pon `DatabaseInitializer__AplicarMigraciones=false` y aplica la migración a mano (§2.4) o regístrala en `__EFMigrationsHistory` |
| Error 429 en el login | límite por IP (`Seguridad__LimiteAuthPorMinuto`) o 5 intentos fallidos en la cuenta (bloqueo de 15 min) |
| No llegan notificaciones push | falta `projectId` (`eas init`), FCM sin configurar, o la app corre en emulador o Expo Go |
