# Backend y Azure

La guía de configuración y pruebas está en [INTEGRACION.md](INTEGRACION.md). El backend usa .NET 10 con las capas API, Application, Domain e Infrastructure de Ricardo.

- **Custom Vision:** recibe cuatro imágenes y traduce las razas a perro antes de comparar. Azure conserva su modelo de seis clases y su iteración publicada. No se reentrena ni se modifica el dataset.
- **Blob:** imágenes privadas por usuario. La app las obtiene a través de .NET autenticándose con su sesión.
- **Service Bus:** `feed-commands` para órdenes y `eventos-alimentador` para eventos; claves separadas con permisos mínimos por cola.
- **Maps:** mapa de referencia aproximada de la UPA; no representa una ubicación medida del dispositivo.
- **Email:** reporte de una detección al destinatario configurado en el servidor. `accepted` confirma la solicitud; la entrega se revisa por separado.

Los valores se configuran en `Backend/.env` (ignorado por Git) o App Service > Variables de entorno. El ejemplo no lleva secretos. Endpoint y Prediction Key se obtienen del mismo recurso **de predicción** de Custom Vision, en Keys and Endpoint. ProjectId y PublishedName se obtienen en Custom Vision > Performance > iteración publicada > Prediction URL. Publicar la iteración no corrige una clave incorrecta.

La app usa JWT del login; el dispositivo usa `x-device-key`. La antigua clave general `X-Api-Key` deja de ser el acceso de la app. `POST /api/feed-commands` devuelve 410 para impedir órdenes antiguas incompatibles; se usa `POST /api/pets/{id}/feedings`.

## Pipeline manual

https://dev.azure.com/up230562-alimentador/Alimentador/_build

Abrir **Alimentador-Despliegue > Run pipeline**. Mantener `carlos/alimentador`, conexión `alimentador-azure` y App Service `alimentador-api-hzrtgt3jmnf64`. `deploy=false` comprueba y genera el paquete sin publicar; `deploy=true` revisa la configuración antes de publicar.

La definición manual está en `infra/azure-pipelines-manual.yml` y tiene una copia en Azure DevOps. El código se obtiene de la carpeta `Alimentador` en GitHub. Un push no dispara el despliegue automáticamente; para la conexión directa se requiere al administrador del repositorio. El YAML directo está en `azure-pipelines.yml`, dentro de esta carpeta.

La plantilla `infra/main.bicep` prepara los servicios y las dos colas y recibe JWT, clave de dispositivo y conexión SQL como parámetros seguros. No crea una base SQL ni aplica su esquema. No ejecutarla sobre los recursos existentes sin revisar antes el `what-if`, la configuración actual y la región; puede actualizar ajustes del servidor. F1 tiene límites diarios y puede detener el consumidor de eventos cuando la web queda inactiva. Para recepción continua se debe usar un plan con Always On disponible y comprobar el funcionamiento del consumidor.

La API integrada y la app web ya están publicadas. La evidencia y pruebas reales están en `ESTADO-AZURE.md`; los pasos para otra computadora y Raspberry Pi 4, en `PARA-RICARDO.md`. Consultar `REVISION-RUBRICAS.md` para distinguir lo implementado de los requisitos todavía pendientes.
