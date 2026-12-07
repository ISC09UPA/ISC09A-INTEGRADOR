# Paso a paso: probar con `expo start` y publicar en App Service

Esta guía tiene tres partes:

- **A.** Probar la app en tu celular con `npx expo start` y el backend en tu PC.
- **B.** Dejar listo Azure App Service (con el portal o con la CLI).
- **C.** Comprobar que todo funciona.

> **Regla de oro de las claves.** Las claves (contraseñas, cadenas de conexión, keys de Azure)
> **nunca** van en el repositorio ni en el chat.
> - En tu PC van en **.NET User Secrets**. El script las pide ocultas.
> - En Azure van en **App Service → Variables de entorno**.
>
> Lo que **no** es secreto (nombres de colas, contenedor, Issuer/Audience, umbrales, puertos) ya
> está en `backend/ProyectoInteligente.API/appsettings*.json`. No tienes que tocarlo.

Al arrancar, el backend revisa la configuración y te dice **qué claves faltan, solo por nombre**
(nunca muestra valores):

- Si falta una **obligatoria** (base de datos o `Jwt:Key`), no arranca y muestra cuáles faltan.
- Si falta una **opcional** (Custom Vision, correo...), arranca y avisa en una línea
  `Claves sin configurar ... -> login facial (Custom Vision): CustomVision:ProjectId, ...`.
  Mientras falten las claves de Custom Vision, el login con contraseña sigue funcionando y el
  login facial responde "no disponible".

---

## A. Probar en el celular con `expo start`

Necesitas: .NET 10 SDK, Node 20 o superior, la app **Expo Go** en el celular, y que **la PC y el
celular estén en la misma red Wi-Fi**.

### A1. Guardar las claves en User Secrets (una sola vez)

```powershell
cd Sorpresa\backend
powershell -ExecutionPolicy Bypass -File .\herramientas\configurar_user_secrets.ps1
```

- El script pregunta clave por clave. Lo que escribes en las claves secretas **no se ve**.
- **Enter sin escribir nada** conserva el valor que ya tenías.
- En `Jwt:Key` escribe `generar` y el script crea una clave segura.
- Para **Custom Vision**: si tienes `C:\Users\<tú>\.lockersmart\customvision.env`, el script
  ofrece sus valores (Project Id, nombre publicado y claves de entrenamiento) sin mostrarlos.
  Solo te faltará escribir `CustomVision:PredictionEndpoint` y `CustomVision:PredictionKey`.
  Los encuentras en customvision.ai → *Performance* → *Prediction URL*.

¿Solo quieres saber qué falta? Este comando no pide nada:

```powershell
powershell -ExecutionPolicy Bypass -File .\herramientas\configurar_user_secrets.ps1 -Revisar
```

Para cambiar solo una parte: `-Secciones CustomVision` (o `Base`, `Azure`, `Correo`, `Opcionales`, `Redis`).

**Qué claves pide el script:**

| Sección | Claves | ¿Para qué? |
|---|---|---|
| Base | `ConnectionStrings:DefaultConnection`, `Jwt:Key`, `Admin:Password` | base de datos, sesiones y el admin `lockeradmin` |
| Azure | `AzureServiceBus:ConnectionString`, `AzureBlobStorage:ConnectionString` | abrir lockers (Raspberry) y fotos |
| CustomVision | `CustomVision:ProjectId`, `PredictionEndpoint`, `PredictionKey`, `PublishedName` (+ `TrainingEndpoint`, `TrainingKey` opcionales) | login facial |
| Correo | `Correo:Smtp:Host`, `Usuario`, `Password`, `Remitente` | recuperar contraseña |
| Opcionales | `APPLICATIONINSIGHTS_CONNECTION_STRING`, `ExpoPush:AccessToken` | monitoreo y push seguro |
| Redis | `ConnectionStrings:Redis` | solo con varias instancias |

### A2. Abrir el puerto 5106 en el Firewall (una sola vez)

Abre PowerShell **como administrador** (clic derecho → *Ejecutar como administrador*):

```powershell
cd Sorpresa\backend
powershell -ExecutionPolicy Bypass -File .\herramientas\abrir_puerto_5106.ps1
```

Si el script avisa que tu Wi-Fi está como **red pública**, cámbiala a privada con el comando que
te muestra. Hazlo solo si es una red de confianza (casa o escuela).

### A3. Levantar el backend

```powershell
cd Sorpresa\backend
powershell -ExecutionPolicy Bypass -File .\herramientas\iniciar_local.ps1
```

El script hace cuatro cosas:

1. Revisa qué claves faltan.
2. Muestra la IP de tu PC, por ejemplo `http://192.168.100.41:5106`.
3. Avisa si falta la regla del Firewall.
4. Ejecuta `dotnet run --launch-profile lan`, que escucha en `0.0.0.0:5106`.

Busca en la consola:

- `Now listening on: http://0.0.0.0:5106`
- `Configuración de arranque ... FacialActivo=True` (será `False` si faltan las claves de Custom Vision)
- La primera vez verás también `Aplicando migraciones: ...`. Es normal: en desarrollo el backend
  actualiza la base solo.

> **Prueba rápida desde el celular:** abre el navegador del celular en
> `http://<IP-de-tu-PC>:5106/api/salud`. Debe decir `"estado":"ok"`.
> Si Azure SQL estaba dormida (plan serverless), la primera vez puede decir `degradado`.
> Espera unos 30 segundos y recarga.

### A4. Arrancar la app

En **otra** terminal:

```powershell
cd Sorpresa\Frontend\mobile
npm install            # solo la primera vez o si cambió package.json
npx expo start
```

- `Frontend/mobile/.env` ya trae `EXPO_PUBLIC_MODO_VISTA=0`, o sea, backend real. Si cambias el
  `.env`, reinicia Expo con `npx expo start -c`.
- **No necesitas poner tu IP en el `.env`.** La app ve que la URL es local (`10.0.2.2` o
  `localhost`) y la cambia sola por la IP de la PC que sirve Metro. Funciona en Android, en
  iPhone y en emuladores.
- **Android:** abre Expo Go y escanea el código QR.
- **iPhone:** escanea el QR con la cámara.
- **Si el puerto 8081 está ocupado** (por ejemplo, por otro servidor de pruebas), usa otro:
  `npx expo start --port 8082`.
- Expo Go no admite notificaciones push. Simplemente se omiten.

### A5. Recorrido de prueba

1. Inicia sesión con `lockeradmin` y la contraseña que guardaste en `Admin:Password`, o crea una
   cuenta nueva.
2. Revisa que aparezca la lista de lockers.
3. Crea una renta.
4. **Abrir locker:** con Service Bus configurado, el comando llega a la Raspberry.
   ⚠️ **Esto acciona la cerradura real.** Hazlo solo con el locker listo.
5. **Login facial:** funciona cuando ya están las 4 claves de Custom Vision (§A1).

> **Ojo con Service Bus.** Si tu backend local y el de App Service están encendidos al mismo
> tiempo, los dos leen la cola `locker-events` y se reparten los eventos de la Raspberry. La
> base de datos se actualiza igual, pero el aviso en vivo puede llegarle a la otra instancia.
> Para pruebas locales finas, detén el App Service o arranca el local con
> `$env:Workers__ServiceBusEvents__Enabled='false'`.

---

## B. Azure App Service

Archivos preparados en `backend/herramientas/app_service/`:

| Archivo | Qué hace |
|---|---|
| `appsettings.appservice.json` | **Todas** las variables de App Service en formato `Seccion__Clave`. Los secretos van **vacíos**. |
| `configurar_app_service.ps1` | Aplica los ajustes generales y las variables. Puede copiar tus secretos desde User Secrets. |
| `publicar_app_service.ps1` | Publica a mano: `dotnet publish` + zip deploy + prueba de `/api/salud`. |

Además está el **CD automático** (`.github/workflows/sorpresa-locker-cd.yml` en la raíz del repo), que publica cuando el CI pasa en `main`.
Revisa la [AZURE_PASO_A_PASO.md §8](AZURE_PASO_A_PASO.md).

### B1. Con la CLI (recomendado: 3 comandos)

Instala Azure CLI si no lo tienes (`winget install -e --id Microsoft.AzureCLI`) y abre una
terminal nueva.

```powershell
az login
cd Sorpresa\backend\herramientas\app_service

# 1) Ajustes generales + variables. Con -CopiarDeUserSecrets toma tus secretos de esta PC.
#    Agrega -Crear -Location mexicocentral si la Web App todavía no existe (crea un plan B1 Linux).
powershell -ExecutionPolicy Bypass -File .\configurar_app_service.ps1 `
  -ResourceGroup <tu-grupo> -AppName <tu-app> -CopiarDeUserSecrets

# 2) Publicar el backend y probarlo
powershell -ExecutionPolicy Bypass -File .\publicar_app_service.ps1 -ResourceGroup <tu-grupo> -AppName <tu-app>

# 3) (cuando quieras) ver qué variables obligatorias faltan, solo nombres
powershell -ExecutionPolicy Bypass -File .\configurar_app_service.ps1 -ResourceGroup <tu-grupo> -AppName <tu-app> -Revisar
```

Qué hace `configurar_app_service.ps1`:

- **Ajustes generales:**
  - Web sockets: activado
  - Always On: activado
  - HTTP/2
  - TLS 1.2
  - FTPS: desactivado
  - Solo HTTPS
  - Comprobación de estado en `/api/salud`
  - Pila .NET 10 (Linux)
- **Variables:** aplica los valores no secretos del archivo. Los secretos vacíos **nunca se suben
  vacíos**:
  - Se toman de tus User Secrets si usas `-CopiarDeUserSecrets`.
  - Si no, se quedan como ya estén en Azure.
  - Si App Service no tiene `Jwt__Key`, se genera una nueva.
- No imprime valores. Los manda a `az` en un archivo temporal que borra al terminar.
- Al final lista **por nombre** lo que aún falta.

> Puedes correr el script las veces que quieras. Ojo: vuelve a poner los valores **no secretos**
> del archivo, así que si cambias uno en el portal, cámbialo también en `appsettings.appservice.json`.

### B2. Con el Portal (clics)

1. **Crear la Web App:** *Crear recurso → Aplicación web*.
   - Pila: **.NET 10 (LTS)**
   - Sistema operativo: **Linux**
   - Plan: **B1** o superior (el F1 no tiene Always On)
   - En *Supervisión*, activa Application Insights.
2. **Configuración → Configuración general:**
   - **Web sockets: Activado**
   - **Siempre activo: Activado**
   - **Solo HTTPS: Activado**
   - Versión mínima de TLS: **1.2**
   - Estado de FTP: **Deshabilitado**
   - Guarda.
3. **Supervisión → Comprobación de estado:** activa y pon la ruta `/api/salud`.
4. **Configuración → Variables de entorno → Configuración de la aplicación → Edición avanzada:**
   1. Copia el contenido de `backend/herramientas/app_service/appsettings.appservice.json`.
   2. **Llena los valores vacíos** (tabla de abajo).
   3. **Borra las líneas que dejes vacías.** Una variable vacía apaga esa función.
   4. Pégalo **junto** a las variables que ya existen, sin borrarlas
      (por ejemplo `APPLICATIONINSIGHTS_CONNECTION_STRING`, que pone el portal).
   5. Aceptar → **Aplicar** → Confirmar (la app se reinicia).
5. **Publicar:**
   - Con `publicar_app_service.ps1`,
   - o con el CD de GitHub,
   - o en *Centro de implementación*.

**Variables que debes llenar (secretos):**

| Variable | Dónde se obtiene | Obligatoria |
|---|---|---|
| `ConnectionStrings__DefaultConnection` | Azure SQL → *Cadenas de conexión* → ADO.NET (con tu contraseña) | sí |
| `Jwt__Key` | genera una: `[Convert]::ToBase64String((1..48 \| % {Get-Random -Max 256}))` | sí |
| `Admin__Password` | la que quieras para `lockeradmin` (mín. 8, letras y números) | sí |
| `AzureServiceBus__ConnectionString` | Service Bus → *Directivas de acceso compartido* → backend | sí |
| `AzureBlobStorage__ConnectionString` | Cuenta de almacenamiento → *Claves de acceso* | sí |
| `CustomVision__ProjectId`, `__PredictionEndpoint`, `__PredictionKey`, `__PublishedName` | customvision.ai (ver [AZURE_PASO_A_PASO.md §4.1](AZURE_PASO_A_PASO.md)) | sí, para login facial |
| `CustomVision__TrainingEndpoint`, `__TrainingKey` | customvision.ai → engrane | solo para el registro con foto |
| `Correo__Smtp__Host`, `__Usuario`, `__Password`, `__Remitente` | ACS Email o Gmail ([§5](AZURE_PASO_A_PASO.md)) | para recuperar contraseña |
| `APPLICATIONINSIGHTS_CONNECTION_STRING` | la pone el portal si activaste Application Insights | recomendado |
| `Cors__AllowedOrigins__0` | URL de la versión web, si la publicas | no |
| `ExpoPush__AccessToken`, `ConnectionStrings__Redis` | ver la AZURE_PASO_A_PASO.md | no |

**Valores que ya vienen llenos** (puedes cambiarlos):

| Variable | Valor | Nota |
|---|---|---|
| `ASPNETCORE_ENVIRONMENT` | `Production` | |
| `DatabaseInitializer__Enabled` | `true` | crea los lockers L-01..L-03 y el admin si no existen; no duplica nada |
| `DatabaseInitializer__AplicarMigraciones` | `true` | actualiza la base al arrancar |
| `Dispositivos__ExigirLatidoParaRentar` | `true` | ponlo en `false` mientras la Raspberry no esté conectada; si no, verás "No hay lockers disponibles" |
| `FaceRecognition__Proveedor` | `CustomVision` | |
| `Workers__*__Enabled` | `true` | expiración de rentas y comandos, y eventos de la Raspberry |

> **Azure SQL:** en *Redes* del servidor SQL activa **"Permitir que los servicios y recursos de
> Azure accedan a este servidor"**. Para probar desde tu PC, agrega también tu IP.

### B3. La app apuntando a Azure

- **Para `expo start` contra Azure:** en `Frontend/mobile/.env` pon
  `EXPO_PUBLIC_API_URL=https://<tu-app>.azurewebsites.net` y reinicia con `npx expo start -c`.
  Para volver a local, deja `http://10.0.2.2:5106`.
- **Para un APK (EAS):** reemplaza `https://REEMPLAZAR-con-tu-app.azurewebsites.net` en
  `Frontend/mobile/eas.json` y sigue la [AZURE_PASO_A_PASO.md §9](AZURE_PASO_A_PASO.md).

---

## C. Comprobar que todo funcione

### C1. Local

| Prueba | Resultado esperado |
|---|---|
| `configurar_user_secrets.ps1 -Revisar` | "No falta ninguna clave necesaria." |
| Consola del backend al arrancar | `Now listening on: http://0.0.0.0:5106` y `FacialActivo=True` |
| Navegador del celular: `http://<IP-PC>:5106/api/salud` | `"estado":"ok"` |
| App en Expo Go: iniciar sesión | entra y muestra los lockers |
| Barra de conexión de la app | en línea; tiempo real conectado |
| Login facial | reconoce el rostro (necesita las claves de Custom Vision) |

### C2. Azure

| Prueba | Resultado esperado |
|---|---|
| `publicar_app_service.ps1` (al final) | `/api/salud -> estado=ok` y `/api/lockers -> 401` |
| `configurar_app_service.ps1 -Revisar` | "No falta ninguna obligatoria." |
| Portal → *Secuencia de registro* (Log stream) | sin la línea `Faltan claves obligatorias`; `FacialActivo=True` |
| `https://<tu-app>.azurewebsites.net/api/salud` en el navegador | `"estado":"ok"` |
| App con la URL de Azure | inicia sesión, rentas y apertura en vivo |

### C3. Si algo falla

| Síntoma | Solución |
|---|---|
| El backend no arranca: `Faltan claves obligatorias ... ConnectionStrings:DefaultConnection` | En local corre `configurar_user_secrets.ps1`. En Azure agrega la variable con `__`. |
| `/api/salud` dice `degradado` | Azure SQL dormida (espera 30 s) o tu IP no está permitida en el firewall de SQL. |
| El celular no abre `http://<IP>:5106/api/salud` | Revisa: la regla del Firewall (§A2), que la red sea privada, que estén en el mismo Wi-Fi y que usaste el perfil `lan`. |
| La app dice "Sin conexión" pero el navegador del celular sí llega | Reinicia Expo con `npx expo start -c`. Revisa que `.env` tenga `EXPO_PUBLIC_MODO_VISTA=0`. |
| Login facial: "no disponible" | Faltan las claves de Custom Vision. El aviso de arranque dice cuáles. |
| Error 500 con `Invalid column name` | Faltan migraciones. Arranca en Development (se aplican solas) o revisa `DatabaseInitializer__AplicarMigraciones=true`. |
| En Azure los cambios tardan ~8 s | Activa Web sockets (§B2 paso 2). |

Más detalle de cada recurso de Azure: [AZURE_PASO_A_PASO.md](AZURE_PASO_A_PASO.md).
