# Alimentador Inteligente de Mascotas

Back (.NET) y front (Expo) **separados**, siguiendo la arquitectura del pizarrón.

```
Alimentador/
├── Backend/     # API en .NET 10 (4 capas) — AlimentadorInteligente.slnx
├── Frontend/
│   └── mobile/  # App móvil React Native (Expo Router)
└── Database/    # Script T-SQL para Azure SQL
```

## Arquitectura (pizarrón → código)

| Pizarrón | Proyecto | Qué contiene |
|---|---|---|
| **.API** | `AlimentadorInteligente.API` | Controllers/Endpoints (`Auth`, `Pets`, `Feedings`, `Device`), JWT, manejo de errores |
| **.Application** | `AlimentadorInteligente.Application` | `Interfaces` (IAuthService, IPetService, IFeedingService…) y `Services` con la lógica |
| **.Domain** | `AlimentadorInteligente.Domain` | `Models`, `DTOs` y `DAOs` (interfaces de acceso a datos) |
| **.Infrastructure** | `AlimentadorInteligente.Infrastructure` | Implementación de los DAOs con **ADO.NET** sobre **Azure SQL**, hash de contraseñas y generación de JWT |

Dependencias: `API → Application, Infrastructure` · `Infrastructure → Application → Domain`.

Flujo del diagrama: **Front** (formulario insertar/actualizar, botón eliminar) ⇄ **Back** (GET, POST, PUT, DELETE) ⇄ **Base de datos**.

| Acción del front | Endpoint |
|---|---|
| Login / registro | `POST /api/auth/login` · `POST /api/auth/register` |
| Listar mascotas | `GET /api/pets` |
| Formulario → insertar | `POST /api/pets` |
| Formulario → actualizar | `PUT /api/pets/{id}` |
| Botón eliminar | `DELETE /api/pets/{id}` |
| Estadísticas | `GET /api/pets/{id}/stats` |
| Historial | `GET /api/pets/{id}/feedings?source=auto\|manual&limit=&offset=` |
| Alimentar manualmente | `POST /api/pets/{id}/feedings` |
| Dispensador (ESP32) | `POST /api/device/feedings` con header `x-device-key` |

El JSON va en **snake_case** (`amount_g`, `daily_goal_g`, `birth_date`…); la API lo configura así para coincidir con el front.

## 1. Base de datos (Azure SQL)
1. Crea una **Azure SQL Database** y agrega tu IP en el firewall del servidor.
2. Ejecuta `Database/azure-sql-schema.sql` (Query editor del portal, SSMS o Azure Data Studio).

## 2. Back
```bash
cd Backend
# Cadena de conexión y llaves (no las subas a git):
dotnet user-secrets init --project AlimentadorInteligente.API
dotnet user-secrets set "ConnectionStrings:DefaultConnection" "Server=tcp:TU-SERVIDOR.database.windows.net,1433;Initial Catalog=petfeeder;User ID=...;Password=...;Encrypt=True;" --project AlimentadorInteligente.API
dotnet user-secrets set "Jwt:Key" "una-llave-larga-de-al-menos-32-caracteres" --project AlimentadorInteligente.API
dotnet user-secrets set "Device:Key" "clave-del-dispensador" --project AlimentadorInteligente.API

dotnet run --project AlimentadorInteligente.API --urls http://0.0.0.0:5000
```
- Swagger para probar: `http://localhost:5000/swagger` (botón *Authorize* con el token del login). El documento OpenAPI está en `/openapi/v1.json`.
- Los valores de `appsettings.json` son solo de ejemplo. Al publicar en **Azure App Service**, ponlos en *Settings → Environment variables* (`ConnectionStrings__DefaultConnection`, `Jwt__Key`, `Device__Key`).

## 3. Front
```bash
cd Frontend/mobile
npm install
# edita src/config.ts -> API_URL (IP de tu PC con :5000 en pruebas locales, o la URL de Azure)
npx expo start
```
Escanea el QR con **Expo Go**. Celular y PC deben estar en la misma red.

Estructura (Expo Router, las rutas viven en `src/app/`):

| Ruta | Archivo |
|---|---|
| Login · Registro | `src/app/login.tsx` · `src/app/register.tsx` |
| Pestañas | `src/app/(tabs)/_layout.tsx` |
| Inicio (progreso del día, servir ahora, gráfica de 7 días, resumen) | `src/app/(tabs)/index.tsx` |
| Historial (filtro Todas/Automáticas/Manuales) | `src/app/(tabs)/historial.tsx` |
| Mascota (ver, editar, agregar, eliminar; **hábitat en texto libre**) | `src/app/(tabs)/mascota.tsx` |

Código que no es pantalla: `src/api.ts`, `src/config.ts`, `src/types.ts`, `src/utils.ts`, `src/context/app-context.tsx`, `src/components/`.

## Dispensador
Cuando el ESP32 sirva comida: `POST /api/device/feedings`, header `x-device-key: <Device:Key>`, body `{ "pet_id": 1, "amount_g": 40 }`. Aparece en el historial como *Automática*.
