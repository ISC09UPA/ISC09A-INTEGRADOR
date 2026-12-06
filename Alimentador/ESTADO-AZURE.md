# Estado de Azure - 5 de diciembre de 2026

La app de Ricardo y la API integrada ya están publicadas en:

https://alimentador-api-hzrtgt3jmnf64.azurewebsites.net

La versión actual usa JWT para la app y una clave distinta para el dispositivo. La clave antigua `X-Api-Key` ya no es el acceso de la app. Custom Vision conserva sus seis clases entrenadas; el backend agrupa las cuatro razas en **perro** y entrega solo **perro, gato o conejo**.

## Recursos preparados

Todo lo nuevo está en `rg-alimentador-2026`.

- App Service `alimentador-api-hzrtgt3jmnf64`, plan **B1** y Always On activado. App web y API comparten HTTPS.
- Azure SQL `alimentador-sql-hzrtgt3jmnf64`, base `alimentador`, nivel Basic. Esquema aplicado y usuario de API limitado a lectura/escritura. Firewall limitado a las IP de salida de la API y la IP de preparación de Cloud Shell; no se abrió a todos los servicios de Azure.
- Blob privado `recognitions` en `alimentadorhzrtgt3jmnf64`, separado por dueño del dispositivo.
- Service Bus `alimentador-bus-hzrtgt3jmnf64`: `feed-commands` y `eventos-alimentador`, con Send/Listen independientes para backend y Raspberry. La Raspberry no recibe permisos de administración.
- Custom Vision publicado `Iteration2`, reutilizando el recurso de predicción existente. No se reentrenó ni se cambió el dataset.
- Maps y Communication/Email configurados. El mapa sigue usando la UPA como referencia aproximada de pruebas; no es una posición medida del montaje.

Las claves quedan en App Service y archivos `.env` privados, excluidos de Git. El respaldo administrativo de SQL está en `infra/.env.azure-admin`; no se usa en la API ni se lleva a la Raspberry.

## Verificación real sin hardware

| Prueba | Resultado |
|---|---|
| Registro, login y sesión | SQL guarda la cuenta; JWT permite consultar su perfil |
| Seguridad | API y fotos responden 401 sin sesión |
| Reconocimiento del dispositivo | Cuatro PNG artificiales enviados al backend: HTTP 201; Custom Vision respondió y Blob guardó el lote |
| Historial y foto | El dueño consulta el registro y recupera la imagen privada |
| Azure Maps | Mapa PNG recibido mediante la API |
| Comando a Raspberry | `IDENTIFICAR` enviado, recibido y completado sin accionar ningún motor |
| Evento al backend | `PRUEBA_SIN_DISPENSAR` enviado por la cola de eventos, procesado y visible en el historial SQL |
| Vinculación | El dispositivo de prueba se desvinculó al terminar y está libre para la cuenta del usuario |

Registro de conectividad: `0e119ebb-31e2-407a-8bf5-c0abf148033f`. Las imágenes artificiales prueban conectividad, no precisión para mascotas. La cuenta de pruebas está aislada de la cuenta que usarás en el montaje.

Email conserva la configuración real. La entrega del reporte de la versión anterior se confirmó en el correo escolar: llegó a Spam el 27 de noviembre a las 20:56 de México. No se presenta esa evidencia como un nuevo envío de esta integración.

## Despliegue

Pipeline manual `Alimentador-Despliegue`, proyecto privado `Alimentador`, organización `up230562-alimentador`. Compila .NET 10, ejecuta 26 comprobaciones de backend y 6 de Python, comprueba TypeScript/lint, exporta Expo y publica app/API en un solo paquete.

La ejecución 4 terminó correctamente sin desplegar. La 5 publicó el paquete, pero su comprobación alcanzó a consultar el proceso anterior durante el reinicio; después se comprobaron `/`, `/login` y `/health` con 200 y la API privada con 401. La espera se corrigió para verificar conjuntamente la app y la API. La ejecución **6 terminó correctamente**, incluyendo compilación, pruebas, artefacto, publicación y verificación HTTPS de la app y API. Código desplegado: `cce48e9`.

Evidencia: https://dev.azure.com/up230562-alimentador/Alimentador/_build/results?buildId=6

La ejecución **7 también terminó correctamente**, con código `ef0ef30`: app portable con URL Azure predeterminada, archivos generados fuera de Git y comprobación CORS para `localhost:8081` y `127.0.0.1:8081`, rechazando un origen ajeno. Evidencia: https://dev.azure.com/up230562-alimentador/Alimentador/_build/results?buildId=7. La configuración `Cors:Origins` permite definir otros orígenes explícitos.

La identidad federada `alimentador-azure` está limitada a este grupo y a esta pipeline. La ejecución sigue siendo manual: activar disparos directos de GitHub requiere un administrador del repositorio del equipo. Eso no impide publicar ni hacer pruebas físicas. Los cambios se suben a `carlos/alimentador`, nunca a `main`.

La revisión contra todas las rúbricas está en `REVISION-RUBRICAS.md`. Además del montaje, hay funciones de software pendientes como cámara en vivo, raciones configurables y captura desde el celular. La preparación del flujo actual no equivale a cumplir toda la rúbrica.

## Pendiente en el montaje

Conectar cámara CSI, IR y sensores reales; medir el tiempo de cuatro capturas; probar las imágenes del celular moviéndose; ajustar distancias y calibrar la báscula; comprobar compuerta y alimentación. El código mantiene `ENABLE_DISPENSER=false` hasta verificar el montaje. Ver `PRUEBAS-FISICAS.md`.

La meta es menos de 1.5 s para las cuatro fotos. La respuesta de Azure llega después y depende de la red. No se afirma que la latencia ni la precisión física estén medidas todavía.

Los recursos siguen generando consumo después del 11 de diciembre; no hay apagado o borrado automático programado. Los avisos de dependencias compatibles con Expo siguen documentados en `INTEGRACION.md`.
