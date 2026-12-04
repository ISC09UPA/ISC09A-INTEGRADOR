# Locker Inteligente de Renta

Backend .NET 10 + frontend Expo/React Native + agente Raspberry Pi para renta de lockers con autenticación por contraseña, reconocimiento facial y control remoto vía Azure Service Bus.

---

## 1. Descripción del proyecto

El sistema permite:

- Registrar usuarios con foto y rostro (Azure Blob Storage + Azure Face).
- Autenticar con contraseña o con reconocimiento facial.
- Crear y consultar rentas de lockers.
- Solicitar apertura de un locker mediante un comando enviado a Azure Service Bus.
- Recibir confirmaciones y telemetría del dispositivo en la cola de eventos.
- Consultar el historial de comandos y eventos desde endpoints de administración.

Los servicios externos compartidos son:

| Servicio | Uso |
|---|---|
| Azure SQL | Base de datos `lockerdb` (usuarios, lockers, rentas, eventos, comandos). |
| Azure Blob Storage | Contenedor `fotos-usuarios` para fotos de registro. |
| Azure Face | Registro e identificación de rostros. |
| Azure Service Bus | Colas `locker-commands` y `locker-events`. |

---

## 2. Arquitectura general

Solución: `backend/ProyectoInteligente.slnx` (formato `.slnx`, no `.sln`).

| Proyecto | Responsabilidad |
|---|---|
| `ProyectoInteligente.API` | Endpoints minimal APIs, arranque, JWT, CORS, configuración. |
| `ProyectoInteligente.Application` | Interfaces, DTOs y contratos de mensajería. |
| `ProyectoInteligente.Domain` | Entidades y enums. |
| `ProyectoInteligente.Infrastructure` | EF Core, Azure SQL, Blob, Face, Service Bus y workers. |

Todo el registro de dependencias está centralizado en `backend/ProyectoInteligente.API/Program.cs`.

---

## 3. Estructura de carpetas

```text
Sorpresa/
├── backend/
│   ├── ProyectoInteligente.API/
│   │   ├── Endpoints/
│   │   ├── Properties/launchSettings.json
│   │   ├── appsettings.json
│   │   ├── appsettings.Development.json
│   │   └── appsettings.Example.json   ← plantilla, no se carga automáticamente
│   ├── ProyectoInteligente.Application/
│   ├── ProyectoInteligente.Domain/
│   ├── ProyectoInteligente.Infrastructure/
│   │   ├── Data/
│   │   ├── Migrations/
│   │   └── Services/
│   └── global.json
├── Frontend/mobile/                    ← delegado a otro integrante
│   └── .env.example
├── postman/
├── raspberry/
├── .github/workflows/
├── .gitignore
└── GUIA_PRUEBAS_RASPBERRY.md
```

---

## 4. Requisitos de instalación

### Backend

- **SDK de .NET 10.x.** Se validó con `10.0.300`.
- Se agregó `backend/global.json` con `version: 10.0.100` y `rollForward: latestFeature`:
  - exige un SDK `10.0.x` mínimo `10.0.100`;
  - permite usar feature bands superiores instaladas (por ejemplo `10.0.300`);
  - evita fijar una sola versión incompatible con otras laptops.
- herramienta EF CLI para migraciones (solo si el responsable las aplica):

```powershell
dotnet tool install --global dotnet-ef --version 10.0.14
```

### Frontend

- **Node.js** y **npm**. En el equipo de trabajo se verificó Node `v24.14.0` y npm `11.9.0`.
- El proyecto usa Expo SDK 57 (`expo ~57.0.34`), React 19.2.3 y React Native 0.86.3.
- No hay `bun.lock`, por lo que se usa `npx`, no `bunx`.
- El frontend no fue modificado en esta etapa.

### Pruebas

- Postman (desktop o web) para importar la colección.
- Python 3 para el agente Raspberry y sus pruebas unitarias.

---

## 5. Configuración inicial

1. Clona o actualiza el repositorio (fuera de esta guía; no se ejecuta en la auditoría).
2. Instala el SDK de .NET 10.
3. Desde `backend`, restaura dependencias:

```powershell
cd backend
dotnet restore .\ProyectoInteligente.slnx
```

4. Compila:

```powershell
dotnet build .\ProyectoInteligente.slnx --no-restore --configuration Release
```

5. Configura credenciales locales con User Secrets o variables de entorno (sección 6).
6. Verifica la base de datos y migraciones (sección 14).
7. Ejecuta el backend (sección 10 u 11).

`backend/ProyectoInteligente.API/appsettings.Example.json` es una **plantilla de nombres**: .NET **no la carga automáticamente**. Cópiala como referencia, pero coloca los valores reales en User Secrets o variables de entorno.

---

## 6. Configuración de User Secrets

Los secretos se guardan fuera del repositorio, asociados al `UserSecretsId` declarado en `ProyectoInteligente.API.csproj`. **User Secrets se cargan solo cuando `ASPNETCORE_ENVIRONMENT=Development`**.

Desde `backend/ProyectoInteligente.API`:

```powershell
cd backend\ProyectoInteligente.API
dotnet user-secrets init

dotnet user-secrets set "ConnectionStrings:DefaultConnection" "<cadena Azure SQL>"
dotnet user-secrets set "Jwt:Key" "<clave de al menos 32 bytes>"
dotnet user-secrets set "Jwt:Issuer" "<issuer>"
dotnet user-secrets set "Jwt:Audience" "<audience>"
dotnet user-secrets set "Admin:Username" "lockeradmin"
dotnet user-secrets set "Admin:Password" "<contraseña administrativa>"

dotnet user-secrets set "AzureBlobStorage:ConnectionString" "<cadena Blob Storage>"
dotnet user-secrets set "AzureBlobStorage:ContainerName" "fotos-usuarios"

dotnet user-secrets set "AzureFace:Endpoint" "<endpoint Azure Face>"
dotnet user-secrets set "AzureFace:Key" "<key Azure Face>"
dotnet user-secrets set "AzureFace:PersonGroupId" "lockers-users"
dotnet user-secrets set "AzureFace:ApiVersion" "v1.0"

dotnet user-secrets set "AzureServiceBus:ConnectionString" "<cadena Service Bus>"
dotnet user-secrets set "AzureServiceBus:CommandsQueue" "locker-commands"
dotnet user-secrets set "AzureServiceBus:EventsQueue" "locker-events"

dotnet user-secrets set "FaceRecognition:Enabled" "true"

# Una vez por cada origen del frontend:
dotnet user-secrets set "Cors:AllowedOrigins:0" "http://localhost:8081"
dotnet user-secrets set "Cors:AllowedOrigins:1" "http://192.168.1.20:8081"
```

No copies secretos de la computadora original: pídelos al responsable del proyecto.

`FaceRecognition:Enabled` tiene valor `true` en `appsettings.json`, de modo que también aplica en Production. Configúralo explícitamente en `false` solo si Azure Face no está disponible; en ese caso el registro con foto guarda la imagen pero no crea `FaceId` y el login facial no funcionará para esos usuarios.

Para listar nombres configurados (sin mostrar valores en esta guía):

```powershell
dotnet user-secrets list
```

### Controles de arranque

Tres opciones independientes controlan los procesos automáticos del arranque. Si no se configuran, su valor predeterminado es `false`:

| Opción | Efecto cuando es `false` |
|---|---|
| `DatabaseInitializer:Enabled` | No ejecuta la siembra ni abre conexión a la base de datos durante el arranque. |
| `Workers:RentaExpiration:Enabled` | No registra el worker que marca rentas vencidas. |
| `Workers:ServiceBusEvents:Enabled` | No registra el consumidor de `locker-events`. |

```powershell
dotnet user-secrets set "DatabaseInitializer:Enabled" "false"
dotnet user-secrets set "Workers:RentaExpiration:Enabled" "false"
dotnet user-secrets set "Workers:ServiceBusEvents:Enabled" "false"
```

---

## 7. Configuración de Azure

El responsable del proyecto debe proporcionar credenciales y permisos. Ningún valor real debe escribirse en `appsettings.json`, `appsettings.Development.json`, `appsettings.Example.json`, README, Postman ni scripts versionables.

| Servicio | Datos necesarios | Permisos / comportamiento real |
|---|---|---|
| **Azure SQL** | Servidor, base `lockerdb`, cadena de conexión o identidad. | El backend usa `UseSqlServer`. La cuenta necesita lectura/escritura y permisos de DDL si se aplican migraciones. Si `DatabaseInitializer:Enabled=true`, el arranque siembra lockers y admin; falla si el esquema no existe. |
| **Blob Storage** | Cadena de conexión con `AccountName`/`AccountKey`; contenedor `fotos-usuarios`. | El servicio crea el contenedor si no existe (`CreateIfNotExists`) al resolverse; genera SAS de lectura de hasta 10 minutos. |
| **Azure Face** | `Endpoint`, `Key`, `PersonGroupId` (`lockers-users`), `ApiVersion` (`v1.0`). | Usa `recognition_04` y `detection_03`; el registro entrena el grupo y espera hasta ~60 s. Si `FaceRecognition:Enabled=true`, el registro depende de Face. |
| **Service Bus** | Cadena de conexión; colas `locker-commands`, `locker-events`. | Backend envía a `locker-commands` y escucha `locker-events`; Raspberry hace lo contrario. El worker de eventos solo inicia si `Workers:ServiceBusEvents:Enabled=true` y existe la cadena; el sender sí falla al resolverse. |
| **JWT** | `Key` (≥32 bytes), `Issuer`, `Audience`. | Tokens de 8 h; 10 min si incluyen `face_verified=true`. La apertura exige ese claim. |
| **Cuenta admin** | `Admin:Username` (default `lockeradmin`) y `Admin:Password` (obligatoria). | El seed crea el usuario solo si el email no existe; cambiar la password no actualiza un admin ya creado. |

Requisitos de red: la laptop debe poder alcanzar el servidor Azure SQL, el endpoint de Face, el namespace de Service Bus y la cuenta de Storage (firewall/IP permitido o VPN, según la configuración del recurso).

---

## 8. Precedencia de configuración

De menor a mayor prioridad (el último gana):

1. `appsettings.json`
2. `appsettings.{ASPNETCORE_ENVIRONMENT}.json` (por ejemplo `appsettings.Development.json`)
3. User Secrets (solo en `Development`)
4. Variables de entorno
5. Argumentos de línea de comandos

No edites `appsettings.json` ni `appsettings.Development.json` para poner credenciales personales.

---

## 9. Variables de entorno

Convención .NET: `:` se reemplaza por `__`. Ejemplos en PowerShell:

```powershell
$env:ASPNETCORE_ENVIRONMENT = 'Development'
$env:ASPNETCORE_URLS = 'http://0.0.0.0:5106'
$env:ConnectionStrings__DefaultConnection = '<cadena Azure SQL>'
$env:Jwt__Key = '<clave>'
$env:Jwt__Issuer = '<issuer>'
$env:Jwt__Audience = '<audience>'
$env:Admin__Username = 'lockeradmin'
$env:Admin__Password = '<contraseña>'
$env:AzureBlobStorage__ConnectionString = '<cadena Blob>'
$env:AzureBlobStorage__ContainerName = 'fotos-usuarios'
$env:AzureFace__Endpoint = '<endpoint>'
$env:AzureFace__Key = '<key>'
$env:AzureFace__PersonGroupId = 'lockers-users'
$env:AzureFace__ApiVersion = 'v1.0'
$env:AzureServiceBus__ConnectionString = '<cadena Service Bus>'
$env:AzureServiceBus__CommandsQueue = 'locker-commands'
$env:AzureServiceBus__EventsQueue = 'locker-events'
$env:FaceRecognition__Enabled = 'true'
$env:DatabaseInitializer__Enabled = 'false'
$env:Workers__RentaExpiration__Enabled = 'false'
$env:Workers__ServiceBusEvents__Enabled = 'false'

# Arreglo de orígenes CORS (índice cero, uno, etc.):
$env:Cors__AllowedOrigins__0 = 'http://localhost:8081'
$env:Cors__AllowedOrigins__1 = 'http://192.168.1.20:8081'
```

---

## 10. Ejecución local

### HTTP local (perfil existente)

```powershell
cd backend
dotnet run --project .\ProyectoInteligente.API --launch-profile http
```

Base URL: `http://localhost:5106`. OpenAPI disponible solo en Development.

### HTTPS local (perfil existente)

```powershell
dotnet run --project .\ProyectoInteligente.API --launch-profile https
```

- `https://localhost:7165` y `http://localhost:5106`.
- Requiere certificado de desarrollo. Si hace falta:

```powershell
dotnet dev-certs https --trust
```

Fuera de Development, `Program.cs` aplica `UseHttpsRedirection()`.

---

## 11. Ejecución accesible desde otra laptop

Se agregó el perfil `lan` en `launchSettings.json`. Escucha en todas las interfaces, sin fijar una IP:

```powershell
cd backend
dotnet run --project .\ProyectoInteligente.API --launch-profile lan
```

Escucha en `http://0.0.0.0:5106`. Desde otra laptop usa:

```text
http://<IP-de-la-laptop-del-backend>:5106
```

Alternativa sin perfil:

```powershell
$env:ASPNETCORE_ENVIRONMENT = 'Development'
$env:ASPNETCORE_URLS = 'http://0.0.0.0:5106'
dotnet run --project .\ProyectoInteligente.API --no-launch-profile
```

No se desactivó HTTPS ni autenticación para lograr conectividad. Asegúrate de que el firewall de Windows permita el puerto 5106 en la red privada.

---

## 12. Configuración CORS

Se implementó CORS configurable en `Program.cs` con la clave:

```json
"Cors": {
  "AllowedOrigins": []
}
```

Comportamiento:

- Solo se registra la política `Default` si hay al menos un origen no vacío.
- Se usa `WithOrigins(...)` con orígenes explícitos, `AllowAnyHeader()`, `AllowAnyMethod()` y `AllowCredentials()`.
- **No** se usa `AllowAnyOrigin`.
- El valor `*` se rechaza con un error de arranque.
- El middleware `UseCors` se ejecuta antes de `UseAuthentication`, `UseAuthorization` y el mapeo de endpoints.
- Si la lista está vacía, no hay middleware CORS: las llamadas cross-origin del navegador serán bloqueadas.

Cada origen debe incluir esquema, host y puerto, por ejemplo:

```text
http://localhost:8081
http://192.168.1.20:8081
```

Las apps nativas de Expo no están sujetas a CORS, pero sí necesitan una URL backend alcanzable. En producción, configura únicamente orígenes de confianza; no dejes `*` ni IP fijas como única alternativa.

---

## 13. Conexión del frontend

El frontend lee tres variables de entorno en `Frontend/mobile/`:

```dotenv
EXPO_PUBLIC_API_URL=
EXPO_PUBLIC_API_URL_WEB=
EXPO_PUBLIC_MODO_VISTA=0
```

- `EXPO_PUBLIC_API_URL`: backend alcanzable desde emulador o dispositivo.
- `EXPO_PUBLIC_API_URL_WEB`: backend alcanzable desde el navegador; si se deja vacío se reutiliza la anterior con `localhost`.
- `EXPO_PUBLIC_MODO_VISTA`: `1` usa datos de demostración y **no contacta al backend**. Para trabajar con el backend real, déjalo en `0`.

Procedimiento:

```powershell
cd Frontend\mobile
Copy-Item .env.example .env
npm install
npx expo start
```

Edita `.env` (ignorado por Git) con la URL reachable del backend:

- Emulador Android desde la misma laptop: `http://10.0.2.2:5106`.
- Expo Web en la misma laptop: `http://localhost:5106`.
- Otra laptop en la misma red: `http://<IP-del-backend>:5106`.

Agrega el origen del frontend (por ejemplo `http://<IP-del-frontend>:8081`) a `Cors:AllowedOrigins`.

Contratos ya alineados con el mobile actual:

- `GET /api/lockers` devuelve `estado` como texto (`Disponible`, `Ocupado`, `Mantenimiento`), no como número.
- `POST /api/auth/registro` acepta `multipart/form-data` con `Nombre`, `Email`, `Password` y `Foto` opcional (JPG/PNG, máximo 5 MB). La contraseña mínima es de 8 caracteres.
- `POST /api/auth/login` usa JSON `{ email, password }` y devuelve `{ token, usuario }`, con `usuario.rol` en texto (`Usuario` / `Administrador`).
- `POST /api/auth/login-rostro` usa `multipart/form-data` con el campo `Foto` (obligatorio) y devuelve un JWT con `face_verified=true` y 10 minutos de vigencia.
- `PUT /api/lockers/{id}/estado` (solo administrador) acepta `?estado=Mantenimiento` o el cuerpo JSON `{ "estado": "Mantenimiento" }`; también acepta valores numéricos `0|1|2`.
- `POST /api/rentas` recibe JSON `{ "pesoDeclaradoKg": 4.5, "duracionHoras": 24 }`. El backend elige el locker; sin disponibilidad responde 409.
- `GET /api/rentas/mis-rentas`, `GET /api/rentas/{id}` y `GET /api/rentas/activas` (solo administrador) devuelven la entidad `Renta` con `estado` (`Activa`, `Finalizada`, `Excedida`).

El frontend ya envía la foto de registro y ofrece login facial desde la pantalla de login existente. El token se guarda en `expo-secure-store` en nativo y se envía como `Authorization: Bearer`. La validación facial real depende de Azure Face y debe verificarse en el entorno configurado; no se da por probada solo por el código.

La sección **Rentas** está integrada como pestaña y acceso rápido: `Mis rentas` lista el historial real, `Nueva renta` envía peso y duración al backend, y el detalle muestra la renta y su locker sin abrir la puerta. La consulta de rentas activas solo se solicita cuando `usuario.rol === 'Administrador'`. La apertura física y la consulta de comandos/eventos siguen pendientes en el mobile, sin cambios en el backend.

---

## 14. Base de datos y migraciones

**El arranque NO aplica migraciones.** `Program.cs` llama a `DatabaseInitializer.InitializeAsync`, que solo siembra lockers y la cuenta administrativa. No se agregó `Migrate()` ni `MigrateAsync()`.

Desde `backend`:

```powershell
# Verificar conexión y ver migraciones aplicadas/pendientes:
dotnet ef migrations list --project .\ProyectoInteligente.Infrastructure --startup-project .\ProyectoInteligente.API

# Generar script SQL revisable (no aplica cambios):
dotnet ef migrations script --project .\ProyectoInteligente.Infrastructure --startup-project .\ProyectoInteligente.API
```

Aplicación manual y controlada, solo autorizada por el responsable:

```powershell
dotnet ef database update --project .\ProyectoInteligente.Infrastructure --startup-project .\ProyectoInteligente.API
```

La migración `20261129000000_AlinearRestriccionesEventosDispositivo` debe considerarse **pendiente de verificación** hasta comprobar con `dotnet ef migrations list` que aparece aplicada en la base compartida. No asumas que ya está aplicada.

Para comprobar alineación:

1. `dotnet ef migrations list` contra `lockerdb`.
2. Comparar el script generado con el esquema real.
3. Confirmar que el arranque del API siembra sin errores de tabla faltante.

---

## 15. Pruebas con Postman

Importa `postman/LockerSmart_Pruebas_Raspberry.postman_collection.json`.

Variables de colección:

| Variable | Valor |
|---|---|
| `baseUrl` | `http://localhost:5106` o `http://<IP-del-backend>:5106` |
| `token` | JWT devuelto por el login |
| `rentaId` | Id de una renta activa |
| `commandId` | Lo captura la prueba de apertura |

Flujo recomendado y detalle de contratos: ver `GUIA_PRUEBAS_RASPBERRY.md`.

Recordatorio: el token de `/api/auth/login` no incluye `face_verified=true`; la apertura devuelve 403 con ese token. Usa `/api/auth/login-rostro`.

---

## 16. Problemas frecuentes

| Síntoma | Causa probable | Acción |
|---|---|---|
| `Falta ConnectionStrings:DefaultConnection.` | Falta User Secret/env var. | Configura `ConnectionStrings:DefaultConnection`. |
| `Falta Jwt:Key.` | Falta User Secret/env var. | Configura `Jwt:Key` (≥32 bytes). |
| Error al iniciar por admin | Falta `Admin:Password`. | Configúrala; recuerda que no actualiza un admin ya existente. |
| Error de tabla faltante al arrancar | Esquema no migrado. | Verifica/aplica migraciones según sección 14. |
| `400` al registrar desde JSON | Cuerpo inválido o contraseña menor a 8 caracteres. | Envía `{ nombre, email, password }`; usa `multipart/form-data` si incluyes `Foto`. |
| `estado` llega como número | Cliente con contrato anterior. | El backend ahora serializa enums como texto; no requiere cambios en el mobile. |
| Login facial no reconoce un usuario registrado | Usuario creado sin foto o con `FaceRecognition:Enabled=false`. | Registra con foto y Face habilitado; de lo contrario no existe `FaceId`. |
| CORS bloqueado en navegador | Origen ausente o con formato incorrecto. | Agrega `http://host:puerto` a `Cors:AllowedOrigins`. |
| 403 al abrir locker | Token sin `face_verified=true`. | Usa login facial. |
| Face falla en registro | Endpoint/key/group inválidos o timeout de entrenamiento. | Revisa `AzureFace:*` y permisos. |
| Worker de eventos no arranca | Falta `AzureServiceBus:ConnectionString`. | Configúrala; el worker solo avisa. |
| Blob falla al resolver servicio | Falta cadena o permisos. | Revisa `AzureBlobStorage:*`. |
| Frontend no conecta | IP/puerto inalcanzable o `.env` no definido. | Ajusta `EXPO_PUBLIC_API_URL` y firewall. |
| No aparece `dotnet` | SDK no instalado o `global.json` sin compatible. | Instala SDK 10.0.x (≥10.0.100). |

---

## 17. Servicios que necesitan credenciales externas

Sin credenciales/permisos reales no se pueden probar:

- Azure SQL (`lockerdb`).
- Azure Blob Storage (`fotos-usuarios`).
- Azure Face.
- Azure Service Bus (`locker-commands` / `locker-events`).
- JWT (clave local, pero obligatoria).
- Cuenta administrativa inicial.

Se pueden ejecutar sin Azure: `dotnet restore`, `dotnet build`, y las pruebas unitarias de `raspberry/test_agent.py` (usan mocks y SQLite temporal).

**Estado preciso de esta etapa:**

- **Preparación para clonar y compilar:** correcta. El repositorio contiene plantillas, documentación, CORS configurable, perfil LAN y SDK compatible. `dotnet restore` y `dotnet build` se ejecutaron sin errores en la laptop original.
- **Inicio real de la API:** no comprobado. Requiere secretos y esquema migrado. La siembra, el worker de expiración y el consumidor de Service Bus solo se ejecutan si `DatabaseInitializer:Enabled`, `Workers:RentaExpiration:Enabled` y `Workers:ServiceBusEvents:Enabled` están en `true`, respectivamente (por defecto `false`).
- **Conexión a Azure:** no comprobada. Requiere credenciales, permisos, firewall y verificación de la migración pendiente en la base compartida.
- **Funcionamiento integral:** no comprobado. Requiere SQL, Blob, Face, Service Bus, Raspberry/frontend y pruebas end-to-end.

Los artefactos `bin/obj` ya fueron retirados del índice y quedan ignorados; falta decidir qué archivos no rastreados se versionarán antes de compartir el repositorio.
