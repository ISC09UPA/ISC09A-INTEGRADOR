# Estado de Azure - 27 de noviembre de 2026

## Publicación comprobada

Backend .NET 10 publicado por ZIP desde Azure Cloud Shell:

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
| Azure Email | POST reporte: 202, solicitud aceptada; no acredita entrega al buzón |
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
4. Registrar `azure-pipelines.yml` en la organización/proyecto de Azure DevOps del equipo y crear su Service Connection. El archivo está preparado; no se ha activado una pipeline remota. La publicación comprobada fue por ZIP.
5. Subir los cambios a la rama personal y reunir evidencia de GitHub, dailys y presentación. Estos cambios todavía no están comprometidos ni subidos.

Los recursos nuevos pueden generar consumo después del 11 de diciembre. No hay apagado o borrado automático programado. Cualquier presupuesto de Azure es una alerta de gasto, no un corte garantizado de consumo.
