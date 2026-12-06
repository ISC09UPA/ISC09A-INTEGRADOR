# Estado de Azure - 5 de diciembre de 2026

## Integración local posterior

El backend, app y Raspberry de Ricardo se integraron con los servicios de Azure. Esta versión usa JWT, clave de dispositivo, Azure SQL y dos colas. Conserva tres etiquetas (perro, gato y conejo) y confirma cuatro capturas.

La evidencia de despliegue que sigue corresponde al backend anterior, commit `1e8c8ff`; **no acredita todavía el despliegue de esta integración**. Antes de publicar hay que configurar Azure SQL/esquema, JWT y dispositivo, y la cola de eventos con sus accesos. La pipeline integrada verifica la presencia de esos ajustes antes de reemplazar el servidor. Consultar `INTEGRACION.md`.

## Pipeline de despliegue comprobada el 5 de diciembre

- Organización privada: `up230562-alimentador`; proyecto `Alimentador`.
- Pipeline: `Alimentador-Despliegue` (id 1).
- Ejecución comprobada: `20261206.2` (id 2). Azure numera con fecha UTC; se ejecutó el 5 de diciembre en México.
- Evidencia: https://dev.azure.com/up230562-alimentador/Alimentador/_build/results?buildId=2
- Resultado: compilación, 16 comprobaciones, ZIP, artefacto `alimentador-api`, despliegue en App Service y verificación HTTPS correctos.
- Verificación posterior: `/health` HTTP 200 y `/api/services` HTTP 401 sin clave.
- Código del backend obtenido de GitHub: rama `carlos/alimentador`, commit `1e8c8ff`.
- YAML manual: `Alimentador/infra/azure-pipelines-manual.yml`, con copia en el repositorio privado de Azure DevOps, rama `carlos/alimentador`. Solo existe esa rama en ese repositorio nuevo; no se creó ni modificó `main`.
- Conexión `alimentador-azure`: identidad federada; permisos limitados a `rg-alimentador-2026`; autorizada solo para esta pipeline.

La primera ejecución falló al leer archivos `obj` del repositorio base con marcas de conflicto. Se corrigió regenerando `obj`, `bin` y `.vs` solo en la copia temporal del agente. La segunda ejecución terminó correctamente. No se eliminaron esos archivos del repositorio local o remoto.

La ejecución es **manual**, no automática al hacer push. El asistente de Azure DevOps no muestra el repositorio del grupo con la conexión actual; la cuenta tiene permiso de escritura, pero no de administración. Para activar disparos directos de GitHub queda pendiente la intervención de un administrador de la organización. La pipeline manual obtiene solo la carpeta `Alimentador` desde la rama pública y no cambia el repositorio del grupo.

La publicación cubre el backend Azure preparado en esta rama. El código de Ricardo todavía no se ha fusionado aquí, por lo que no se afirma que la app completa ni el hardware estén desplegados.

## Pruebas iniciales del 27 de noviembre

Backend .NET 10 publicado inicialmente por ZIP desde Azure Cloud Shell y después por la pipeline indicada arriba:

https://alimentador-api-hzrtgt3jmnf64.azurewebsites.net

La ruta pública `/health` respondió HTTP 200. Las rutas de la app exigen `X-Api-Key`; la prueba sin clave respondió 401. La clave propia de la API está en App Service > Variables de entorno > `Security__ApiKey`; consultar su valor de forma privada, sin pegarlo en Git o en el chat. Las claves de los cinco servicios permanecen en la configuración del servidor.

Se repitieron las 16 comprobaciones del código usando el SDK estable .NET 10.0.404 dentro de Cloud Shell. Después se publicó el paquete y se comprobaron operaciones reales:

| Función | Resultado observado |
|---|---|
| Custom Vision y Blob | POST con cuatro imágenes artificiales: 201; cuatro listas de predicciones y registro guardado |
| Consulta del registro | GET por id: 200 |
| Consulta de imagen | GET imagen 0: 200; bytes coinciden con el archivo enviado |
| Historial | GET: 200; contiene el registro de prueba |
| Azure Maps | GET mapa: 200, imagen PNG |
| Azure Email | POST reporte: 202. Entrega confirmada después en el correo escolar: llegó a Spam el 27 de noviembre a las 20:56 de México |
| Service Bus | Mensaje enviado, recibido y completado en `verification-only`, una cola aislada de diagnóstico |

La imagen artificial comprueba conectividad y recorrido de datos, no la precisión del modelo con mascotas ni la captura con cámara. El registro `45feaba3-b458-4b53-a29d-f6e6bb0027aa` pertenece a esa prueba artificial. No se enviaron órdenes a la cola de alimentación ni se activó hardware. El modelo publicado y el dataset se conservaron.

## Recursos del proyecto

Grupo dedicado: `rg-alimentador-2026`, región Sweden Central.

- App Service: `alimentador-api-hzrtgt3jmnf64`.
- Plan: `alimentador-plan-free`, nivel F1.
- Storage: `alimentadorhzrtgt3jmnf64`; contenedor privado `recognitions`.
- Service Bus Standard: `alimentador-bus-hzrtgt3jmnf64`; cola `feed-commands`.
- Azure Maps: `alimentador-maps-hzrtgt3jmnf64`.
- Email Communication Services: `alimentador-email-hzrtgt3jmnf64`, con dominio administrado por Azure.
- Communication Services: `alimentador-comm-hzrtgt3jmnf64`, conectado al dominio de correo.
- El recurso existente `AlimentadorInteligente-Prediction` sigue en `rg-orderflow-upa`; no se reentrenó ni se volvió a publicar el modelo para estas pruebas.

Los despliegues ARM iniciales quedaron con estado Failed por el plan B1. Ese estado no significa que se hayan revertido todos los recursos. Los servicios listados se crearon y la API se publicó después por CLI con el plan F1. No recrear todo ni intentar mover recursos existentes de región sin revisar su estado.

B1 falló por capacidad en Sweden Central, incluso con la opción asincrónica indicada por Azure. Canada Central reportó cuota B1 igual a cero durante la validación. F1 sí se creó. Tiene límites diarios, no ofrece Always On y puede tener un arranque más lento después de inactividad. No representa una garantía de disponibilidad de producción; para B1 hay que resolver la cuota/capacidad de la suscripción. La plantilla quedó preparada para elegir F1 o B1, sin subir de nivel automáticamente.

## Ubicación y correo

Se configuró el correo indicado por el usuario únicamente en Azure. No se incluye la dirección en el repositorio.

Para Maps se usa una dirección pública de referencia del plantel, no una ubicación medida del alimentador:

- Dirección publicada por la UPA: Calle Paseo San Gerardo No. 207, Fracc. San Gerardo, C.P. 20342, Aguascalientes.
- Fuente: https://upa.edu.mx/contacto/
- Posición devuelta por Azure Maps para esa dirección: latitud `21.8057`, longitud `-102.294422`.
- Etiqueta: UPA - dirección geocodificada de referencia para pruebas.

La app debe indicarla como referencia aproximada de pruebas y cambiarla cuando exista una ubicación definida del dispositivo. No se afirma que estas coordenadas sean el punto exacto de instalación del alimentador.

## Lo que sigue con el equipo

1. Conectar las pantallas con las rutas de `CONTRATO-API.md` y probar las acciones desde la app, como exige la rúbrica.
2. Integrar cámara, infrarrojo y dispensador en Raspberry. El celular sigue mostrando las imágenes de mascotas.
3. Acordar confirmación física de las órdenes y protección contra reentregas antes de conectar el motor.
4. Si se requiere ejecución automática al hacer push, un administrador debe habilitar la conexión directa del repositorio con Azure DevOps. La pipeline manual ya está registrada y probada con despliegue real.
5. Reunir evidencia de GitHub, dailys y presentación. El backend Azure y la definición de pipeline ya están comprometidos y subidos a `carlos/alimentador`; la integración con el código de Ricardo sigue pendiente.

Los recursos nuevos pueden generar consumo después del 11 de diciembre. No hay apagado o borrado automático programado. Cualquier presupuesto de Azure es una alerta de gasto, no un corte garantizado de consumo.
