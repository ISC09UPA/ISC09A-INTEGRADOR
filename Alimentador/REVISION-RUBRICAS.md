# Revisión de requisitos - 5 de diciembre de 2026

Se revisaron los documentos proporcionados por Carlos: `F-71-I-RevC (2) (2) (2).pdf` (Inteligencia de Negocio), `Rubrica Integrador Final.pdf`, `Propuesta proyecto integrador ISC09-3.pdf` y `Sensores_por_proyecto_integrador (1).docx`. Se consideran fuentes de requisitos para esta revisión, no instrucciones para cambiar otros proyectos.

**Conclusión:** el flujo actual de reconocimiento, registro y comunicación con Azure está preparado para empezar pruebas físicas. No se puede afirmar que la rúbrica completa ya esté cubierta ni que solo falten pruebas de hardware. Hay funciones de software todavía pendientes.

## Inteligencia de Negocio: formato F-71-I Rev. C

| Criterio | Evidencia actual | Lo que falta acreditar |
|---|---|---|
| 25: configuración, compilación, ejecución y funcionalidades | Pipeline 6 correcta; API/app web publicadas; pruebas reales de servicios y SQL | Presentación completa sin errores y funciones pendientes de la rúbrica general |
| 20: backend .NET y arquitectura ordenada | Backend .NET 10 en API, Application, Domain e Infrastructure | Estas son capas de una sola API, no microservicios independientes |
| 15: proyecto en Azure mediante pipelines | App web y API en App Service; pipeline manual compila, prueba y publica | Comprobar la experiencia nativa si se presenta como aplicación móvil instalada; el hardware corre en la Raspberry |
| 10: dailys y GitHub por participante | Cambios de Carlos en `carlos/alimentador` | Cada integrante debe entregar sus propios avances y evidencia; no se acredita con un solo commit del equipo |
| 20: Blob, Service Bus, Maps, AI y Email llamados desde la app | Pantalla Reconocer con identificación, foto privada, correo y mapa; Servir ahora usa Service Bus; servicios probados por API | Demostración de todos los botones desde la app con la Raspberry. La entrega de correo confirmada corresponde al 27 de noviembre; no se repitió desde la nueva pantalla |
| 10: presentación de todos los integrantes | No es verificable con el código | Preparación y participación de todo el equipo |

Pipeline de portabilidad comprobada: https://dev.azure.com/up230562-alimentador/Alimentador/_build/results?buildId=7. **Resultado correcto**: clon limpio de la rama, instalación npm, build .NET, 26 comprobaciones del backend, 6 de Python, TypeScript, lint, exportación web, publicación y comprobaciones HTTPS/CORS. Código: `ef0ef30`.

Se sirvió además una copia del bundle público de Azure en `localhost:8081`: el formulario logró consultar el backend y mostrar el rechazo de credenciales inválidas esperado, sin error de conexión ni CORS. Esta prueba comprueba comunicación desde otro origen, no un inicio de sesión válido ni ejecución física en la Raspberry. El servidor temporal se cerró al terminar.

La rama remota actual de Ricardo (`96a48e4`) se comparó con la versión integrada (`4b8f833`): el contenido de `Alimentador` coincide; no hay funciones adicionales de esa carpeta por importar en ese punto.

## Rúbrica final: Alimentador Inteligente de Mascotas

| Requisito | Estado comprobado |
|---|---|
| Maqueta con cámara y detección de proximidad | Código para cámara CSI e IR; montaje y ejecución física pendientes de Ricardo |
| Sensores en depósito y tazón | Código actual: HC-SR04 para depósito y HX711/celda para tazón. Falta verificar y calibrar el montaje |
| Acceso a cámara en tiempo real | **Pendiente de software e integración**. Ver la foto de un lote no equivale a una transmisión de cámara en vivo |
| Login y registro de mascota | Implementados; registro/login verificados con SQL real. Campos de raza, alimentación y hábitat se capturan manualmente |
| Estadísticas e historial | Pantallas, endpoints y almacenamiento implementados; comprobar con los eventos y pesos del montaje |
| Alimentación manual desde la app | Orden `ALIMENTAR` implementada; comprobar el dispensado real. No se accionó el motor durante las pruebas de Azure |
| Ajustar cantidad de alimento desde la app y control automático según estadísticas | **Parcial**. `daily_goal_g` guarda una meta diaria, pero no controla la ración del servo. La apertura sigue fija en un segundo. Falta conectar una ración configurable con el control/calibración del montaje |
| Tomar fotos desde la app para identificar mascotas | **Pendiente**. La pantalla actual solicita fotos a la Raspberry; no abre la cámara del celular ni permite elegir y subir una imagen local. El backend sí acepta lotes de cuatro imágenes |
| Información identificada: raza, alimentación, hábitat | **Parcial**. Por instrucción de Carlos se entregan solo perro/gato/conejo. La ficha permite datos manuales; no existe consulta automática de raza/alimentación/hábitat. No se reentrenó el modelo ni se cambió el dataset |

## Propuesta general: puntos que requieren acuerdo del equipo/profesor

El documento se presenta como propuesta y deja la ponderación a cada profesor. No se convierten sus sugerencias en requisitos adicionales sin distinguirlas de la rúbrica específica. Aun así, se registran las diferencias relevantes:

- **Microservicios independientes:** se sugieren 2-3 y el apartado 4.1 pide más de uno. Actualmente se publica una API con capas y un receptor de cola dentro de ese mismo proceso. No equivale a varios servicios desplegables independientemente.
- **Dos roles en la app:** no hay roles administrador/usuario en el modelo ni autorización por rol. Una cuenta de usuario y una clave de dispositivo son dos autenticaciones, no dos roles de la app.
- **Horarios y raciones locales, incluso sin internet:** no hay programación de horarios ni raciones por mascota. Se guardan eventos fallidos para reenvío al iniciar o al lograr otro envío; el reconocimiento necesita la API en línea. Esto no acredita alimentación programada offline.
- **Fusión de sensores:** el flujo automático usa presencia, visión, nivel del depósito y peso del tazón para decidir; falta evidencia física. El peso antes/después estima la porción servida, no demuestra por sí solo el consumo real posterior de la mascota.
- **Agua restante:** la propuesta lo menciona; el código actual no mide agua. La rúbrica final específica y la lista de sensores se enfocan en alimento de depósito/tazón. Acordar su exigencia con el docente.
- **Actualización y alertas:** hay consultas y alertas de depósito en las pantallas. No hay notificaciones push ni WebSocket/SignalR. La propuesta los sugiere dentro de su arquitectura.
- **CI/CD automático:** opcional en el apartado 4.2. La pipeline manual ya funciona; activar push automático depende de permisos del administrador del repositorio.

La lista de sensores propone dos celdas con sus interfaces de pesaje; lo presenta como propuesta, no cantidades impuestas. El montaje actual utiliza ultrasónico para el depósito y una celda en el tazón. Ricardo debe confirmar el material real y si se requiere cambiar ese lector; no se asumió que ya hubiera dos HX711.

## Portabilidad y entrega a Ricardo

La app usa la URL pública de Azure por defecto, sin rutas del equipo de Carlos. Los archivos de compilación/cache se retiran del seguimiento para que cada equipo regenere los suyos. Las dependencias se instalan desde el lockfile. El código GPIO/Picamera2 se ejecuta en la **Raspberry Pi 4**, no en cualquier laptop.

Los secretos no se clonan desde Git. Ricardo necesita una copia privada de `Codigos_raps/.env` para el montaje. Para ejecutar solo la app con el backend publicado no necesita claves ni acceso SQL en su laptop. Para ejecutar además un backend local, requiere .NET 10, configuración privada y autorizar su IP en SQL; no se ha hecho esa autorización.

La pipeline en un agente limpio de Azure sirve como evidencia de compilación fuera de la laptop de Carlos. Todavía no hay evidencia de ejecución en la laptop de Ricardo ni en su Raspberry. Pasos en `PARA-RICARDO.md`.
