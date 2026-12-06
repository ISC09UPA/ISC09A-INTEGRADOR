# Alimentador Inteligente de Mascotas

Raspberry Pi 4 + back (.NET) + front (Expo), conectados por **Azure Service Bus**.

```
Alimentador/
├── Codigos_raps/   # alimentador_inteligente.py: script principal de la Raspberry
├── Backend/        # API en .NET 10 (4 capas) — AlimentadorInteligente.slnx
├── Frontend/
│   └── mobile/     # App móvil React Native (Expo Router)
└── Database/       # Script T-SQL para Azure SQL
```

## Cómo se conecta todo

```
               eventos (cola "eventos-alimentador")
 Raspberry  ───────────────────────────────────────▶  Backend  ──▶  Azure SQL
 (script)   ◀───────────────────────────────────────  (.NET)   ◀──  App (Expo)
               órdenes (cola "comandos-alimentador")
```

1. El sensor TOF detecta algo frente al plato → la cámara toma la foto → **Custom Vision** dice la especie
   (PERRO / GATO / CONEJO) → `dispensar()` revisa el depósito (HC-SR04) y el plato (HX711) y abre la compuerta 1 s.
2. Al terminar cada ciclo, el script sube la foto a **Blob Storage** y manda el evento a la cola `eventos-alimentador`.
   También avisa cuando el depósito cambia de nivel (LLENO / MEDIO / BAJO / VACÍO, con lógica difusa).
3. El backend lee esa cola en segundo plano (`ServiceBusEventListener`) y guarda:
   - cada **ciclo** en `feedings`, sirva o no comida (`DISPENSADO`, `PLATO_LLENO`, `DEPOSITO_BAJO`, `SIN_IDENTIFICACION`…);
   - los **cambios de nivel** en `level_changes`;
   - el **último estado** (depósito y peso del plato) en `devices`.
4. **¿De qué mascota es el ciclo?** La Raspberry solo conoce la especie. El backend se lo anota a la mascota del
   dueño del alimentador con esa especie (si hay dos de la misma especie, a la registrada primero). Por eso en la
   app las especies son solo **perro, gato y conejo**, las mismas etiquetas de Custom Vision.
5. **Gramos servidos** = peso del plato después − antes (el script no mide gramos directamente: la compuerta
   siempre abre 1 s). Si no hubo lectura de la báscula, el ciclo cuenta pero sin gramos.
6. **"Servir ahora"** en la app: el backend deja `{"comando": "ALIMENTAR"}` en la cola `comandos-alimentador`;
   el script la escucha (`escuchar_comandos`), llama a `dispensar(manual=True)` y reporta el ciclo como *Manual*
   con la mascota elegida. Si la Raspberry está apagada, la orden caduca en 2 minutos.

## Arquitectura del back (pizarrón → código)

| Pizarrón | Proyecto | Qué contiene |
|---|---|---|
| **.API** | `AlimentadorInteligente.API` | Controllers (`Auth`, `Pets`, `Feedings`, `Device`, `Iot`), JWT, manejo de errores |
| **.Application** | `AlimentadorInteligente.Application` | `Interfaces` y `Services` con la lógica (incluye `DeviceEventService`, que interpreta los eventos de la Raspberry) |
| **.Domain** | `AlimentadorInteligente.Domain` | `Models`, `DTOs` y `DAOs` (interfaces de acceso a datos) |
| **.Infrastructure** | `AlimentadorInteligente.Infrastructure` | DAOs con **ADO.NET** sobre **Azure SQL**, **Service Bus** (lectura de eventos y envío de órdenes), hash de contraseñas y JWT |

Dependencias: `API → Application, Infrastructure` · `Infrastructure → Application → Domain`.

| Acción | Endpoint |
|---|---|
| Login / registro | `POST /api/auth/login` · `POST /api/auth/register` |
| Mascotas (listar / insertar / actualizar / eliminar) | `GET /api/pets` · `POST /api/pets` · `PUT /api/pets/{id}` · `DELETE /api/pets/{id}` |
| Estadísticas (solo ciclos con comida servida) | `GET /api/pets/{id}/stats` |
| Historial de ciclos de la mascota | `GET /api/pets/{id}/feedings?source=auto\|manual&limit=&offset=` |
| Servir ahora (orden a la Raspberry) | `POST /api/pets/{id}/feedings` → 202 |
| Alimentador vinculado / vincular / desvincular | `GET /api/device` · `POST /api/device` `{ "device_id": "alimentador-01" }` · `DELETE /api/device` |
| Ciclos y avisos del depósito del alimentador | `GET /api/device/cycles` · `GET /api/device/levels` |
| Eventos de la Raspberry por HTTP (pruebas sin Service Bus) | `POST /api/iot/events` con header `x-device-key` |

El JSON de la app va en **snake_case** (`amount_g`, `daily_goal_g`…). Los eventos de la Raspberry usan los nombres
del script (`dispositivo`, `hora_utc`, `evento`, `modo`, `especie`, `peso_plato_antes_g`…).

## 1. Azure
1. **Azure SQL Database**: agrega tu IP en el firewall y ejecuta `Database/azure-sql-schema.sql`
   (Query editor del portal, SSMS o Azure Data Studio). Se puede correr otra vez sobre una base hecha con la
   versión anterior: agrega las tablas y columnas nuevas sin borrar datos.
2. **Service Bus**: crea un namespace con **dos colas**: `eventos-alimentador` y `comandos-alimentador`.
   Copia su cadena de conexión (*Shared access policies*).
3. **Blob Storage** (contenedor `capturas`) y **Custom Vision** (etiquetas `perro`, `gato`, `conejo`): los usa
   solo la Raspberry. Si quieres ver las fotos en la app, el contenedor debe permitir lectura pública de blobs.

## 2. Back
```bash
cd Backend
# Cadenas de conexión y llaves (no las subas a git):
dotnet user-secrets init --project AlimentadorInteligente.API
dotnet user-secrets set "ConnectionStrings:DefaultConnection" "Server=tcp:TU-SERVIDOR.database.windows.net,1433;Initial Catalog=petfeeder;User ID=...;Password=...;Encrypt=True;" --project AlimentadorInteligente.API
dotnet user-secrets set "Jwt:Key" "una-llave-larga-de-al-menos-32-caracteres" --project AlimentadorInteligente.API
dotnet user-secrets set "ServiceBus:ConnectionString" "Endpoint=sb://TU-NAMESPACE.servicebus.windows.net/;SharedAccessKeyName=...;SharedAccessKey=..." --project AlimentadorInteligente.API
dotnet user-secrets set "Device:Key" "clave-para-POST-api-iot-events" --project AlimentadorInteligente.API

dotnet run --project AlimentadorInteligente.API --urls http://0.0.0.0:5000
```
- Swagger: `http://localhost:5000/swagger` (botón *Authorize* con el token del login). OpenAPI en `/openapi/v1.json`.
- Sin `ServiceBus:ConnectionString` la API funciona, pero no recibe eventos de la Raspberry y "Servir ahora" responde 503.
- En **Azure App Service** pon los valores en *Settings → Environment variables*
  (`ConnectionStrings__DefaultConnection`, `Jwt__Key`, `ServiceBus__ConnectionString`, `Device__Key`).

## 3. Raspberry
```bash
cd Codigos_raps
sudo apt install python3-gpiozero python3-lgpio python3-picamera2
python3 -m venv --system-site-packages venv && source venv/bin/activate
pip install -r requirements.txt
sudo raspi-config           # Interface Options -> I2C -> Enable (y reiniciar)
cp .env.example .env        # llena las claves de Azure (no subir .env a GitHub)

python3 alimentador_inteligente.py --calibrar   # una sola vez: calibra la celda de carga
python3 alimentador_inteligente.py              # operación normal
```
Las conexiones de los sensores están al inicio del script. Sin claves de Azure funciona en modo simulación
(comandos `PRESENCIA`, `PERRO`, `GATO`, `CONEJO`, `ALIMENTAR`, `ESTADO`, `TARA`).

## 4. Front
```bash
cd Frontend/mobile
npm install
# edita src/config.ts -> API_URL (IP de tu PC con :5000 en pruebas locales, o la URL de Azure)
npx expo start
```
Escanea el QR con **Expo Go**. Celular y PC deben estar en la misma red.

| Pantalla | Archivo |
|---|---|
| Login · Registro | `src/app/login.tsx` · `src/app/register.tsx` |
| Inicio: progreso del día, aviso del depósito, **Servir ahora**, gráfica de 7 días, resumen | `src/app/(tabs)/index.tsx` |
| Historial: ciclos de la mascota con resultado, especie, confianza y foto (Todas/Automáticas/Manuales) | `src/app/(tabs)/historial.tsx` |
| Alimentador: vincular el `DEVICE_ID`, nivel del depósito, peso del plato, avisos y últimos ciclos | `src/app/(tabs)/alimentador.tsx` |
| Mascota: ver, editar, agregar, eliminar (**hábitat en texto libre**) | `src/app/(tabs)/mascota.tsx` |

Primer uso: registra a tu mascota con la especie correcta y vincula el alimentador en la pestaña **Alimentador**
con el mismo `DEVICE_ID` del `.env` de la Raspberry.
