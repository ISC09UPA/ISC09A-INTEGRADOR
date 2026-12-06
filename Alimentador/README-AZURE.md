# Alimentador: backend y Azure

Esta parte se preparó en la rama `carlos/alimentador`. La app del equipo sigue en su carpeta original. El backend es .NET 10. Python puede quedarse en la Raspberry para capturar las imágenes y leer el sensor; las claves de Azure se guardan en el backend.

## Qué hace

- Recibe cuatro imágenes JPEG o PNG, consulta el modelo publicado de Custom Vision y compara los resultados. Confirma si tres de cuatro coinciden y su confianza promedio es al menos 90%. La confianza se expresa de 0 a 1; no es una medición de exactitud del modelo.
- Guarda las cuatro imágenes y el resultado en un contenedor privado de Blob. Permite consultar los últimos 50 resultados y sus imágenes desde la app.
- Envía una orden manual a Service Bus. El resultado `queued` significa pendiente, no comida dispensada.
- Devuelve un mapa de Azure Maps centrado en las coordenadas configuradas del alimentador.
- Solicita por Azure Communication Services Email un correo con el resultado de una detección. `accepted` no garantiza entrega.
- Tiene errores claros, límite de dos operaciones simultáneas y protección básica `X-Api-Key`. `/health` es público.

No se reentrena el modelo. Se usa el recurso de predicción y la iteración ya publicada. No hay llamadas reales a Azure durante las comprobaciones automáticas.

## Probar en Fedora

Desde `Alimentador/Backend`, ejecuta:

```sh
cp -n .env.example .env
python3 run.py
```

Antes de ejecutar, abre `.env` en VS Code y configura los valores. `run.py` carga el archivo tanto en bash como en fish. No hace falta activar el entorno virtual de la prueba anterior: este servidor usa .NET. Las variables que ya existan en la terminal tienen prioridad sobre `.env`.

Se necesita el SDK **.NET 10 estable**. El servidor local usa `http://127.0.0.1:5080`. En Azure utiliza HTTPS. Las imágenes se toman en el dispositivo; este backend recibe el lote ya capturado. Capturar en 1.05 s no significa que Azure responda en ese tiempo.

La configuración puede completarse por servicio. Si falta un valor, la función correspondiente devuelve 503 y las demás pueden usarse. `/api/services` revisa presencia de valores, no conectividad ni permisos.

## Dónde obtener cada valor

| Variables de `.env` | Lugar en Azure |
|---|---|
| `Azure__CustomVision__Endpoint`, `PredictionKey` | Recurso **de predicción** de Custom Vision > Keys and Endpoint. Usa la URL base HTTPS y una de sus claves. No uses la clave de entrenamiento. |
| `Azure__CustomVision__ProjectId`, `PublishedName` | Custom Vision > proyecto > Performance > iteración publicada > Prediction URL. El ejemplo conserva el ID y `Iteration2` que se proporcionaron; comprobar que sigan publicados. |
| `Azure__Storage__ConnectionString` | Storage Account > Security + networking > Access keys > Connection string. Contenedor privado `recognitions`. |
| `Azure__ServiceBus__ConnectionString` | Service Bus > cola `feed-commands` > Shared access policies > política `backend-send` con permiso **Send**. |
| `Azure__Maps__Key` | Azure Maps Account > Authentication > Primary key. |
| `Azure__Maps__Latitude`, `Longitude` | Coordenadas reales del alimentador, en grados decimales. No se inventan. |
| `Azure__Email__ConnectionString` | Communication Services > Keys. El recurso debe tener conectado un dominio verificado de Email Communication Services. |
| `Azure__Email__Sender` | Email Communication Services > dominio provisionado > MailFrom. Copiar el remitente habilitado exacto. |
| `Azure__Email__Recipient` | Correo acordado para recibir los avisos. Se configura en servidor, no se acepta cualquier destinatario de la app. |
| `Security__ApiKey` | Generar una clave propia para acceder a esta API, distinta de las claves de Azure. Guardarla localmente; nunca subirla al repo. |

Publicar una iteración habilita el nombre publicado; **no corrige una Prediction Key incorrecta**. Endpoint y clave deben pertenecer al mismo recurso de predicción. Los secretos no deben aparecer en capturas, Git, URLs de la app ni logs. `.env` está ignorado por el `.gitignore` de Alimentador.

## Desplegar recursos

`infra/main.bicep` prepara Storage privado, Service Bus Standard (con detección de duplicados), Maps, Email con dominio administrado por Azure, App Service Linux y configuración del backend. El nivel F1 se usa como alternativa porque la suscripción bloqueó B1 por capacidad/cuota. F1 tiene límites diarios y no ofrece Always On; el primer acceso después de inactividad puede tardar. No equivale a disponibilidad garantizada de producción. **Crea recursos con costo**, incluyendo Service Bus Standard; App Service usa F1 de forma predeterminada. Revisar región, permisos, presupuesto y las restricciones de la suscripción educativa antes de ejecutarlo. No crea ni modifica el modelo existente de Custom Vision.

Desde una terminal con Azure CLI instalada y sesión iniciada (`az login`), selecciona la suscripción del proyecto y un grupo de recursos dedicado. Copia `infra/main.example.bicepparam` a `infra/main.local.bicepparam`. En ese archivo local puedes poner los valores reales o conservar `readEnvironmentVariable` y cargarlos en el entorno sin escribirlos en el historial. No cambies el archivo de ejemplo para pegar secretos.

Ejecuta desde `Alimentador`, sustituyendo el nombre del grupo por el real:

```sh
az deployment group what-if --resource-group GRUPO_REAL --template-file infra/main.bicep --parameters infra/main.local.bicepparam
az deployment group create --resource-group GRUPO_REAL --template-file infra/main.bicep --parameters infra/main.local.bicepparam --query properties.outputs --output json
```

El grupo debe existir previamente. Los nombres llevan un sufijo para evitar colisiones. Las salidas solo incluyen nombres y URL pública. Las claves se pasan como parámetros seguros o se resuelven dentro del despliegue. Confirmar disponibilidad de `.NET 10` y de Communication Services en la región/suscripción. Verificar en el portal que el dominio de correo se provisionó y quedó enlazado; los errores de cuotas o permisos requieren ajustes en la suscripción.

## Pipeline

La pipeline manual **Alimentador-Despliegue** está registrada en el proyecto privado:

https://dev.azure.com/up230562-alimentador/Alimentador/_build

1. Subir el código de `Alimentador` a `carlos/alimentador` en GitHub.
2. Abrir **Alimentador-Despliegue > Run pipeline** y mantener la rama `carlos/alimentador` del repositorio de Azure DevOps.
3. Mantener `deploy=true`, conexión `alimentador-azure` y App Service `alimentador-api-hzrtgt3jmnf64`. Con `deploy=false` solo compila, comprueba y genera el paquete.
4. Esperar a que termine. El despliegue comprueba `/health` con HTTP 200 y una ruta protegida con HTTP 401 sin usar claves de la API.

La definición es `Alimentador/infra/azure-pipelines-manual.yml`. Azure DevOps conserva una copia en su repositorio privado, también en la rama `carlos/alimentador`. El código del backend se descarga desde GitHub al ejecutar; solo se materializa la carpeta `Alimentador`. Si se cambia la definición manual, hay que actualizar también esa copia de Azure DevOps.

La conexión de Azure usa identidad federada y está limitada a `rg-alimentador-2026`; solo esta pipeline tiene permiso para usarla. Las claves de los servicios siguen en App Service y no se pasan al agente.

Se regeneran las carpetas `obj`, `bin` y `.vs` únicamente en la copia temporal del agente porque el repositorio base contiene archivos generados con conflictos. No se eliminan del proyecto local ni de GitHub.

**El despliegue se inicia manualmente: un push de GitHub no lo dispara.** La cuenta puede subir código al repositorio del grupo, pero no administrarlo, y el asistente de Azure DevOps no permite seleccionar ese repositorio con la conexión actual. Un administrador del grupo debe habilitar la integración si se desea el disparo automático. `Alimentador/azure-pipelines.yml` queda preparado para esa conexión directa sin modificar `.github` ni `main`.

La pipeline publica el backend de Azure de esta rama. La unión con el backend y la app de Ricardo sigue pendiente; no despliega código que todavía no se haya integrado en `carlos/alimentador`.

## Comprobar el código

Desde `Alimentador/Backend`:

```sh
dotnet build AlimentadorInteligente.slnx -c Release
dotnet run --project AlimentadorInteligente.Checks -c Release
```

Las comprobaciones usan respuestas simuladas para revisar el acuerdo de clases, confianza insuficiente, empates, errores de Custom Vision, validación de imágenes y separación entre reconocer y ordenar comida. Aún se deben comprobar credenciales, cuotas y conectividad reales con Azure.

## Pendientes para integrar

- Equipo de app: conectar las rutas de `CONTRATO-API.md`, mostrar resultados, historial, mapa y correo; completar autenticación de usuarios. `X-Api-Key` sirve para la integración académica privada y debe sustituirse por autenticación de usuarios antes de distribuir una app pública. No incrustar claves de Azure en el frontend.
- Raspberry: cámara real, sensor infrarrojo, captura de cuatro imágenes sin reinicio y consumidor de la cola. El celular sigue mostrando las imágenes de mascotas. No se ha activado ningún motor con este backend.
- Hardware: calibrar gramos y límites de alimentación, confirmar ejecución y registrar fallas del dispensador. El máximo de 100 g de la API es un límite de validación de prueba, no una recomendación de alimentación.
- Cuenta Azure: mantener la configuración de los recursos y validar el recorrido completo después de integrar el código del equipo. La pipeline manual ya tiene conexión federada al grupo del alimentador.
- Entrega: dailys propios, evidencia real de aportaciones en GitHub y presentación de cada integrante. Los documentos no sustituyen los commits.

## Referencias oficiales

- Blob: https://learn.microsoft.com/azure/storage/blobs/storage-blob-upload
- Duplicados en Service Bus: https://learn.microsoft.com/azure/service-bus-messaging/duplicate-detection
- Maps: https://learn.microsoft.com/rest/api/maps/render/get-map-static-image
- Email: https://learn.microsoft.com/azure/communication-services/quickstarts/email/send-email
- Pipeline: https://learn.microsoft.com/azure/devops/pipelines/tasks/reference/azure-web-app-v1
