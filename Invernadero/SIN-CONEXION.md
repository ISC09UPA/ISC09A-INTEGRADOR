# Sin conexión · Invernadero Inteligente (RiegoSmart IA)

El riego no depende de internet: la Raspberry decide sola con sus sensores. La nube y la app sirven para ver,
avisar y dar órdenes manuales.

## Qué pasa si falla la Pi, el celular o los dos

| Falla | Riego | Datos | Órdenes desde la app | Alertas | Al volver |
|---|---|---|---|---|---|
| **La Raspberry se queda sin internet** | Sigue en automático (humedad, ventilador y lámpara por sus umbrales). | Guarda lecturas, riegos y fotos en su SQLite (`enviado = 0`). En la app se ven los últimos que llegaron. | Desactivadas: "RPi Offline". La API respondería 503. | A los `Alertas__MinutosSinDatos` (5) minutos llega la alerta crítica "Raspberry sin datos" (push y correo). | Manda las lecturas y riegos pendientes en lotes (cada 30 s) y reintenta las fotos (cada 5 min). Se cierra la alerta. |
| **La Raspberry se apaga o se cuelga** | **No hay riego.** systemd la reinicia si el programa falla (`Restart=on-failure`). Sin luz no hay nada que hacer. | Nada nuevo. Lo guardado en la SD no se pierde. | Desactivadas: "RPi Offline". | Igual: "Raspberry sin datos". | Al prender sigue con su configuración (`ajustes.json`) y manda lo pendiente. |
| **El celular se queda sin internet** | Sigue en automático (no depende del celular). | La app muestra los datos guardados de los últimos 7 días con el banner "Sin conexión · datos de hace X min". | Desactivadas con "Sin conexión: la Raspberry sigue en automático". No se encolan. | Push y correo llegan cuando el celular vuelve a tener red. | Manda sola la cola (mediciones, alertas leídas, fotos para identificar), una sola vez cada una, y actualiza los datos. |
| **Los dos sin internet** | Sigue en automático. | La Raspberry guarda todo localmente; la app muestra lo último guardado. | Desactivadas con "Sin conexión: la Raspberry sigue en automático". | "Raspberry sin datos" queda esperando en la nube hasta que el celular vuelva. | Cada uno manda lo suyo al volver, en cualquier orden. |

La sesión de la app **no se cierra por falta de red**: solo con un 401 de la API (sesión vencida, contraseña
cambiada, usuario desactivado) o al cerrar sesión.

## App: qué se guarda en el teléfono

En SQLite (`offline.db`, expo-sqlite), solo en Android/iOS (la versión web trabaja siempre en línea):

- **Consultas de lectura**: lecturas, último riego, estado de la Raspberry, eventos, historial, mediciones,
  predicción, alertas, diagnósticos, foto de la cámara (solo sus datos, no la imagen), viveros y "mi cuenta".
  **Nunca** la lista de usuarios, la bitácora ni el token de teselas. Una consulta nueva no se guarda hasta
  agregarla a la lista de `services/offline/cacheConsultas.ts`.
  - Máximo 7 días. Se borran al cerrar sesión o con un 401.
  - Nunca se guarda el token: las imágenes protegidas reciben `Authorization` solo al mostrarse (`conSesion`).
- **Cola de pendientes**: mediciones, alertas marcadas como leídas y fotos para identificar (la foto se copia a
  la carpeta de documentos hasta mandarla). Cada envío lleva una `Idempotency-Key` desde que se crea: si la red
  se corta a medio envío y se reintenta, la API devuelve la misma respuesta y no lo repite. Se manda al volver
  la red, al regresar a la app y al entrar.
  - Si la API rechaza uno (por ejemplo, 400), se descarta y se avisa.
  - Con un 401 la cola se conserva para cuando esa misma persona vuelva a entrar. Si entra otra cuenta, se
    descarta. Al cerrar sesión se borra.

Las órdenes a la Raspberry (regar, ventilador, lámpara, ajustes, umbral y voz) nunca se encolan: una orden que
llega horas después puede ser peligrosa (por ejemplo, regar con el depósito ya vacío).

## Cómo probarlo

Necesita un development build (expo-sqlite y NetInfo son módulos nativos; no corre en Expo Go).

1. Con red, abre Inicio, Historial, Alertas y Cámara para que se guarden.
2. Pon el celular en modo avión: aparece "Sin conexión · datos de hace X min" y las pantallas muestran lo guardado.
3. En Cámara y Ajustes los controles quedan desactivados con "Sin conexión: la Raspberry sigue en automático";
   el micrófono avisa lo mismo.
4. Registra una medición, marca una alerta como leída e identifica una foto: el banner cuenta los pendientes.
5. Cierra la app y ábrela sin red: la sesión sigue y los datos también.
6. Quita el modo avión: el banner dice "Enviando…", desaparece y la medición, la alerta y el diagnóstico aparecen
   una sola vez.
7. Raspberry: desconecta el Wi-Fi unos minutos (sigue regando), vuelve a conectarlo y revisa que las fotos de ese
   rato aparezcan en la app.
