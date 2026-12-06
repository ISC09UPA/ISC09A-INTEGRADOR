# Respaldo con cámara de laptop: los-temerarios

Esta rama permite empezar las pruebas con la Raspberry Pi 4 sin cámara CSI. El nombre de Git es `los-temerarios` porque no admite espacios. El código con cámara propia sigue en `carlos/alimentador`.

## Qué cambia

El infrarrojo se conecta a la Raspberry. Cuando detecta presencia, la Pi pide una identificación a la laptop. La laptop abre su cámara, toma cuatro fotos del celular y las envía por HTTPS al mismo backend de Azure. El resultado aparece en la terminal de la laptop y regresa a la Raspberry, que continúa con la lectura de sensores y el dispensador.

Se mantienen perro/gato/conejo, al menos 3 de 4 coincidencias y 90% de confianza promedio. Mover el celular no reinicia la captura. El botón Identificar con cámara de la app también usa este respaldo cuando la Pi está iniciada con su archivo de configuración. Esa acción solo identifica; no sirve comida.

La cámara está cerrada mientras espera al sensor. Solo se abre para el lote solicitado. La laptop no recibe órdenes de motor ni escucha la cola de alimentación. Un error de cámara, autenticación o conexión no produce una confirmación para el ciclo automático.

La comunicación laptop-Pi usa el puerto local 8787 y una clave exclusiva de cámara. Usa una red privada compartida; ese enlace HTTP transmite la solicitud y el resultado, no las fotografías ni la clave del backend. Las fotos van directamente de la laptop a Azure por HTTPS. No publiques el puerto en internet. La laptop y la Pi deben poder comunicarse entre sí; una red de invitados con aislamiento no sirve para este enlace.

## 1. Descargar esta rama

En la copia de Ricardo, con sus cambios propios guardados antes de cambiar de rama:

```sh
git fetch origin
git switch --track origin/los-temerarios
```

Si ya tiene esa rama local, usar `git switch los-temerarios` y después `git pull --ff-only`. Solo cambia Alimentador; no se modificó `main` ni se desplegó otra API en Azure para este respaldo.

## 2. Preparar Python en la laptop

Requiere Python 3.10 o posterior y permiso para usar su cámara. Desde `Alimentador/RespaldoLaptop`:

Windows:

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
```

Linux o macOS:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
```

No hace falta activar el entorno con `source`; se usa directamente su Python. Instalar OpenCV solo en este entorno de laptop; la Pi no lo necesita para el respaldo. `CAMERA_INDEX=0` elige la cámara predeterminada; se puede cambiar a 1 si la laptop tiene otra.

## 3. Preparar los dos archivos privados

Necesitas el `Codigos_raps/.env` ya configurado del alimentador, entregado de forma privada por Carlos. Git no lo incluye. No usar `.env.example` vacío como si tuviera las claves reales.

Conoce la **IPv4 privada de la laptop** en la red de pruebas. En Windows aparece en `ipconfig`; en Linux puedes usar `hostname -I`; en macOS, los detalles de la red. El siguiente `192.168.1.50` es solo un ejemplo: reemplázalo por la IP real de la laptop de Ricardo.

Windows:

```powershell
.venv\Scripts\python preparar_respaldo.py --ip-laptop 192.168.1.50
```

Linux/macOS:

```sh
.venv/bin/python preparar_respaldo.py --ip-laptop 192.168.1.50
```

El script crea:

- `RespaldoLaptop/.env`: URL del backend, identificación del dispositivo, su clave y la configuración de cámara.
- `Codigos_raps/.env.los-temerarios`: la configuración de la Raspberry con `CAMERA_SOURCE=LAPTOP`, la URL local y la clave de cámara correspondiente. Comienza con `ENABLE_DISPENSER=false`.

El `.env` original no se reemplaza. Tampoco se reemplazan archivos de respaldo que ya existan. No se imprimen las claves. Si cambia la red, edita únicamente `CAMERA_LAPTOP_URL` del archivo de respaldo con la IP nueva y vuelve a copiarlo a la Pi. Si eliges otro puerto, cambia `CAMERA_PORT` en la laptop y ese mismo puerto en la URL de la Pi.

## 4. Comprobar la cámara y arrancar el servicio

Primero puedes probar cuatro capturas **sin Azure ni Raspberry**:

```sh
.venv/bin/python camara_laptop.py --probar-camara
```

En Windows, en estos comandos cambia `.venv/bin/python` por `.venv\Scripts\python`.

Después abre la app publicada, crea/inicia tu sesión y vincula `alimentador-01`:

https://alimentador-api-hzrtgt3jmnf64.azurewebsites.net

Para probar una sola identificación real sin la Pi, muestra la imagen en el celular frente a la cámara de la laptop y ejecuta:

```sh
.venv/bin/python camara_laptop.py --probar
```

Esa prueba usa Azure, guarda el resultado normal en el historial y no puede mover el motor. Para el funcionamiento con sensor deja esta terminal abierta:

```sh
.venv/bin/python camara_laptop.py
```

Si el firewall pregunta, permite Python/TCP 8787 únicamente en la red privada de pruebas. La clave de cámara no se pega en la app ni en el navegador.

## 5. Iniciar la Raspberry Pi 4

Ricardo conserva los mismos sensores, pines y calibración del montaje. Al actualizar el código no debe borrar `calibracion_peso.json`, `comandos_procesados.sqlite3` ni los eventos pendientes de su Raspberry. Copia a la Pi la carpeta `Codigos_raps` de esta rama y el archivo privado `.env.los-temerarios`. Instala sus dependencias como en la guía principal; el respaldo utiliza `requests`, ya incluido en `requirements.txt`. No necesita instalar Picamera2 si solo usa la cámara de laptop, aunque el instalador general también lo incluye.

Desde `Alimentador/Codigos_raps` en la Raspberry:

```sh
.venv/bin/python alimentador_inteligente.py --env .env.los-temerarios
```

La Pi no abrirá su cámara CSI. Muestra la imagen del celular ante la cámara de la laptop y activa el infrarrojo de la Pi. Debe aparecer la clase y confianza en ambas terminales y el resultado en la app. Con el motor deshabilitado, el ciclo se registra como prueba sin dispensar.

Para iniciar otro ciclo, retira el teléfono del sensor y espera el intervalo de diez segundos del programa.

La cámara de la laptop puede estar físicamente separada del IR: durante la prueba acerca el teléfono al sensor y mantenlo visible para la cámara. La cámara de la laptop no detecta el infrarrojo por sí sola.

Calibra y comprueba el montaje antes de habilitar el dispensador en el archivo de respaldo. Para volver a la cámara CSI, usa la rama `carlos/alimentador` y el `.env` original. En esta rama también se conserva el modo `CAMERA_SOURCE=RASPBERRY`.

## Si algo falla

- **No contacta la laptop:** servidor cerrado, IP incorrecta, puerto bloqueado o equipos en redes aisladas. La conexión se intenta durante 3 segundos; la respuesta de Azure tiene su espera independiente.
- **CAMERA_TOKEN rechazado:** los archivos privados de laptop y Pi no corresponden. No imprimas ni mandes la clave al chat.
- **Cámara ocupada:** hay otra identificación o una aplicación usando la webcam; cierra esa aplicación y prueba nuevamente.
- **Error del backend:** revisar en la terminal de laptop la configuración/vinculación del alimentador y su internet. Azure mantiene la clave de Custom Vision en el servidor.
- **No hay mascota confirmada:** la clasificación no alcanzó el criterio; mejora iluminación, distancia y reflejos del celular. No se sirve comida automáticamente por ese resultado.

## Lo comprobado y lo que falta

Se verificaron 21 pruebas automáticas: seis del flujo original y quince del respaldo. Incluyen recorrido HTTP autenticado con cámara/Azure simulados, errores, exclusión de lotes simultáneos, configuración separada y ausencia de dispensado desde Identificar o cuando falla la laptop.

En la cámara disponible del equipo de desarrollo se tomaron cuatro fotografías en **1.07 s**, sin guardarlas ni enviarlas a Azure. La latencia de abrir la cámara y consultar Azure se suma al tiempo de ese lote; el resultado puede tardar más. Esa medición no garantiza el mismo tiempo en otra laptop.

Todavía se necesita la prueba de red entre la laptop de Ricardo y su Pi 4, las imágenes del celular frente a esa webcam y el montaje real. No se activó ningún motor ni se cambió el modelo o el dataset. No se desplegaron cambios de esta rama sobre la API compartida.

Para repetir las comprobaciones sin cámaras ni motores, desde `Alimentador`:

```sh
python -m unittest discover -s Codigos_raps -p "test_*.py"
python -m unittest discover -s RespaldoLaptop -p "test_*.py"
```

En Linux/macOS usa `python3` si es el nombre disponible. Las pruebas de red usan solo loopback y valores ficticios. Las pipelines ya publicadas del backend siguen usando `carlos/alimentador`; no se presentan como validación de esta rama de respaldo.
