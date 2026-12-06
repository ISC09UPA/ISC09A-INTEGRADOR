# Probar desde otra computadora

La app usa la API de Azure por defecto. La laptop de Carlos puede estar apagada. No hay que cambiar IP ni rutas del código para usar el servidor publicado.

## Obtener el código

Usa la rama `carlos/alimentador` del repositorio del equipo. Si ya tienes cambios tuyos, guárdalos en tu rama y revisa la comparación antes de cambiar de rama; no uses reset ni descartes tu trabajo.

En una carpeta nueva puedes descargar esa rama:

```sh
git clone --branch carlos/alimentador --single-branch https://github.com/ISC09UPA/ISC09A-INTEGRADOR.git
cd ISC09A-INTEGRADOR/Alimentador/Frontend/mobile
npm ci
npm run web
```

Requiere Git y Node.js 24 con npm, la misma versión que usa la pipeline. Abre `http://localhost:8081`, crea tu cuenta, registra la mascota y vincula `alimentador-01`. No necesitas `.env` de frontend para conectarte a Azure: la URL pública ya es el valor predeterminado. Si tienes un `.env` previo con otra URL, corrígelo o quita esa variable antes de iniciar. El puerto web es 8081; si está ocupado, cierra tu instancia anterior de Expo.

También puedes abrir directamente https://alimentador-api-hzrtgt3jmnf64.azurewebsites.net sin instalar nada en la laptop. Para probar la versión nativa, usa `npm start` y una instalación de Expo Go/build compatible con el SDK 57 del proyecto. La pipeline comprueba la exportación web; no se ha probado una instalación Android/iOS en el teléfono de Ricardo.

## Raspberry Pi 4

El programa de GPIO/cámara corre en la Raspberry, no en la laptop. Ricardo se encarga de su Raspberry Pi OS, cableado, cámara, pines y calibración. El código actual de cámara usa CSI con Picamera2; una cámara USB requiere adaptar esa captura.

1. Copia la carpeta `Alimentador/Codigos_raps` a la Raspberry.
2. Copia de forma privada el archivo **ya configurado** `Codigos_raps/.env` que tiene Carlos. No aparece al hacer pull porque contiene las claves del dispositivo y de sus dos colas. No copies el `.env` del backend ni el respaldo administrador de SQL.
3. Ajusta `IR_PIN`/`IR_ACTIVE_LOW` al montaje. Mantén `ENABLE_DISPENSER=false` al empezar.
4. Dentro de esa carpeta, ejecuta `bash preparar_raspberry.sh` y después `.venv/bin/python alimentador_inteligente.py`.
5. Usa las imágenes del celular frente a la cámara de la Raspberry. El infrarrojo inicia cuatro capturas. El backend devuelve perro, gato o conejo, y la app permite ver el resultado.

El dispositivo debe quedar vinculado a la cuenta que usará Ricardo. Si otra persona lo tiene vinculado, primero debe desvincularlo desde su cuenta. No es necesario que la laptop o el backend local de Carlos estén encendidos.

### Contrato que ya está listo

- Reconocimiento: `POST /api/iot/recognitions`, header `x-device-key`; formulario `deviceId` y cuatro archivos `images`. Respuesta: `id`, `pet`, `confidence`, `matches`, `total_images` y datos de las fotos.
- Resultado: confirma al menos 3 de 4 con promedio mínimo de 90%; movimiento durante la captura no reinicia el lote. Las cuatro razas se agrupan como perro antes de comparar.
- Órdenes: escuchar `feed-commands` con la conexión Listen privada. `IDENTIFICAR` solo identifica; `ALIMENTAR` pide un ciclo de dispensado. El JSON lleva `dispositivo`, `comando`, `mascota_id` y `comando_id`.
- Eventos: enviar a `eventos-alimentador` con la conexión Send privada. El JSON incluye `dispositivo`, `hora_utc`, `evento`, `modo`, lecturas reales y, si corresponde, `recognition_id` y `comando_id`. Ver `CONTRATO-API.md` y los DTO del backend.
- La Raspberry conserva localmente los comandos ya procesados para evitar ejecutar otra vez una orden repetida. Conserva esa base SQLite durante las pruebas.

No se envió ninguna orden de alimentación real durante la preparación. Las comprobaciones de colas usaron identificación y un evento de prueba sin dispensar.

## Ejecutar también el backend local

Para las pruebas físicas no hace falta: ya está publicado en Azure. Si Ricardo quiere desarrollar el backend en su laptop, necesita SDK .NET 10, Python 3 y su configuración privada `Backend/.env`. Desde `Alimentador/Backend`, `python preparar_env.py` crea un ejemplo privado sin reemplazar uno existente y `python run.py` inicia el servidor. En sistemas que usan `python3`, usa ese nombre.

La base SQL permite actualmente las IP del servidor Azure y la sesión de preparación de Cloud Shell. Ejecutar el backend local con esa base requiere autorizar la IP de salida de la laptop en SQL. Eso no está configurado para Ricardo, cuya red no conocemos. No abrir el firewall a todas las IP.

Si eliges otro backend, la URL se configura con `EXPO_PUBLIC_API_URL` y debes permitir su origen web exacto en `Cors__Origins__0`; para el backend local en esta misma laptop puedes usar `http://localhost:8081`. La URL pública de la API no es una clave; las claves de Azure no van en Expo.

## Qué verificar en el montaje

Sigue `PRUEBAS-FISICAS.md`: medir las cuatro capturas, probar el celular moviéndose, revisar los tres tipos de mascota y comprobar sensores antes de habilitar el motor. Menos de 1.5 s es la meta de captura, todavía no una medición real. El tiempo de Azure se suma después.

Consulta `REVISION-RUBRICAS.md`: esta entrega permite empezar las pruebas del flujo actual; no acredita por sí sola todas las funciones de la rúbrica ni la presentación del equipo.
