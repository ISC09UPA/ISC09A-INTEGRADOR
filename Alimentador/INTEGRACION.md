# Integración del alimentador

Se juntó el código de Ricardo (`4b8f833`) con el backend de Azure en `carlos/alimentador`. Solo se cambió `Alimentador`.

## Cómo funciona

1. La app permite registrarse, iniciar sesión y vincular `alimentador-01`.
2. El sensor IR de la Raspberry detecta presencia. La cámara toma cuatro fotos del celular, separadas por 0.35 s. El movimiento no reinicia el lote.
3. La Raspberry envía las cuatro fotos a .NET. El backend usa el modelo publicado, sin reentrenarlo. Agrupa las razas como **perro** y compara solo **perro, gato y conejo**: confirma al menos 3 de 4 con confianza promedio mínima de 90%.
4. .NET guarda el lote y el resultado en Blob privado, dentro del espacio del dueño del alimentador.
5. En **Reconocer**, la app permite consultar el resultado, ver la foto, solicitar un reporte por correo y mostrar el mapa de referencia de la UPA. El botón **Identificar con cámara** pide una muestra a la Raspberry; esa acción no sirve comida.
6. **Servir ahora** manda `ALIMENTAR` por Service Bus. El historial se actualiza cuando el dispositivo reporta el ciclo. En pruebas el motor está deshabilitado; se muestra ese resultado, no una comida servida.

La separación de 0.35 s busca alrededor de 1.05 s entre la primera y la cuarta captura. El tiempo real depende de la cámara. La consulta a Azure ocurre después y puede tardar más; todavía se debe medir en la Raspberry.

## Configuración local

Para las pruebas físicas usa la URL HTTPS publicada; no necesitas compilar ni dejar el backend corriendo en la laptop. Los pasos locales de abajo son para desarrollo. SQL admite las IP del backend en Azure y la sesión de preparación de Cloud Shell; ejecutar el backend desde otra red requiere configurar su acceso a SQL.

Backend (requiere SDK .NET 10):

```sh
cd Alimentador/Backend
python3 preparar_env.py
# Abrir .env en VS Code y completar la conexión real de Azure SQL y los servicios.
python3 run.py
```

`preparar_env.py` crea las claves locales de sesión y dispositivo sin imprimirlas y no reemplaza un `.env` existente. SQL, Custom Vision, Blob, Service Bus, Maps y Email siguen requiriendo sus valores reales. No pegarlos en Git ni en el chat.

Base de datos: el esquema `Database/azure-sql-schema.sql` ya se aplicó a la base dedicada `alimentador` del servidor `alimentador-sql-hzrtgt3jmnf64`. La API tiene un usuario de lectura y escritura, sin permisos de administración. La conexión real está guardada en el `.env` privado y en App Service; no hace falta volver a crear la base para las pruebas.

App:

```sh
cd Alimentador/Frontend/mobile
npm ci
npm run web
# Para abrir en Expo Go/build nativo compatible: npm start
```

La app usa la API publicada por defecto; para empezar en otra computadora no hace falta un `.env` de frontend. Ver `PARA-RICARDO.md`. Si eliges desarrollar contra un backend local, el celular y la laptop deben poder comunicarse por la red. La API local escucha por defecto solo en `127.0.0.1`; para probar desde el celular, configurar `ASPNETCORE_URLS=http://0.0.0.0:5080` en el `.env` del backend. En Azure se usa HTTPS. La app únicamente guarda el token de sesión; no lleva claves de Azure.

Raspberry Pi 4: para el montaje de Ricardo, copiar de forma privada el archivo `Codigos_raps/.env` ya configurado de Carlos. Si preparas otro entorno, partir de `.env.example` y configurar la URL del backend, `DEVICE_KEY` y las dos conexiones de Service Bus indicadas abajo. Ajustar `IR_PIN` al cableado real; GPIO17 es solo el valor inicial del ejemplo. Conservar `ENABLE_DISPENSER=false` para las pruebas. En Raspberry Pi OS:

```sh
cd Alimentador/Codigos_raps
sudo apt install python3-gpiozero python3-lgpio python3-picamera2
python3 -m venv --system-site-packages .venv
.venv/bin/pip install -r requirements.txt
cp -n .env.example .env
# Completar .env y revisar el pin IR; no habilitar el motor para estas pruebas.
.venv/bin/python alimentador_inteligente.py
```

La prueba física del dispensador también requiere calibrar la báscula con `--calibrar` y verificar el cableado. El sensor TOF es opcional: si el equipo lo conserva, requiere su biblioteca e I2C en lugar del IR.

## Colas y permisos

| Cola | Backend | Raspberry |
|---|---|---|
| `feed-commands` | Send (`ServiceBus__CommandsConnectionString`) | Listen (`SERVICEBUS_COMMANDS_CONNECTION_STRING`) |
| `eventos-alimentador` | Listen (`ServiceBus__EventsConnectionString`) | Send (`SERVICEBUS_CONNECTION_STRING`) |

Se reutiliza `feed-commands` y ya está creada `eventos-alimentador`, ambas con los accesos limitados de la tabla. No usar una clave de administración del namespace en la Raspberry. `Device__Id` del backend y `DEVICE_ID` de la Raspberry deben coincidir.

El dispositivo registra los `comando_id` en SQLite antes de ejecutarlos, de modo que una reentrega no repita el motor. Si se apaga después de reservar la orden, puede perderse su ejecución; se revisa el resultado y no se reintenta automáticamente. La confirmación de Service Bus no acredita que se haya servido comida.

## Publicación

La app web se sirve desde la misma URL HTTPS que la API. La pipeline compila Expo y copia el resultado a `wwwroot` del backend; publica ambos en un solo paquete. En la versión web la sesión se mantiene en memoria y se vuelve a iniciar sesión al recargar.

La pipeline manual sigue en Azure DevOps. Para este backend integrado exige previamente `Jwt__Key`, `Device__Key`, `Device__Id`, `ConnectionStrings__DefaultConnection` y las dos conexiones de Service Bus en App Service. Si faltan, detiene la publicación antes de reemplazar la API anterior.

La app y esta API integrada ya están publicadas juntas. Se verificaron con servicios reales el registro/login en SQL, reconocimiento con cuatro imágenes artificiales, Blob privado, historial, Maps y el recorrido completo de comandos y eventos por Service Bus hasta SQL. La prueba usó `IDENTIFICAR` y `PRUEBA_SIN_DISPENSAR`; no se accionó hardware. El dispositivo quedó libre para vincularlo a tu cuenta desde la app.

La revisión completa de rúbricas está en `REVISION-RUBRICAS.md`: hay funciones adicionales de software pendientes y no se acredita cumplimiento total solo con estas pruebas.

Los archivos privados `Backend/.env`, `Codigos_raps/.env` y `Frontend/mobile/.env` están configurados en esta laptop y excluidos de Git. `infra/.env.azure-admin` es el respaldo privado del administrador de SQL; no se copia a la Raspberry. Un clon nuevo no incluye estos archivos: copia de forma privada solo `Codigos_raps/.env` al dispositivo. Revisa `PRUEBAS-FISICAS.md` para empezar.

## Comprobaciones sin hardware

```sh
cd Alimentador/Backend
dotnet run --project AlimentadorInteligente.Checks -c Release
cd ../Codigos_raps
python3 -m unittest discover -p 'test_*.py'
cd ../Frontend/mobile
npx tsc --noEmit
npx expo lint
```

Las pruebas usan respuestas simuladas y no accionan motores ni envían comida. Se comprueban clases agrupadas, confirmación, errores, acceso por cuenta, autenticación del dispositivo, captura del lote y comandos repetidos. No sustituyen la prueba física. La conectividad con SQL real se comprobó por separado en Azure.

npm detectó avisos heredados de Expo. Se aplicaron las correcciones compatibles; permanecen 6 avisos (3 moderados y 3 altos) que npm propone resolver cambiando versiones mayores. No se forzó una migración del SDK durante esta integración.
