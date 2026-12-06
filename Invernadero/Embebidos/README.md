# Embebidos · Raspberry Pi del invernadero

`main.py` controla el riego, el ventilador y la lámpara con los sensores, guarda todo en SQLite y lo manda a la
nube (IoT Hub). Sin internet sigue en automático y manda lo pendiente al volver (ver `../SIN-CONEXION.md`).

## Instalación

```bash
cd Invernadero/Embebidos
python3 -m venv --system-site-packages .venv   # --system-site-packages: así ve OpenCV de apt
.venv/bin/pip install -r requirements.txt
cp .env.example .env                           # y pega IOTHUB_DEVICE_CONNECTION_STRING
bash servicio/instalar.sh                      # servicio systemd "invernadero"
```

## Cámara (webcam USB)

La foto se toma con OpenCV (`sensores/camara.py`). La cámara se abre solo para cada foto: descarta los primeros 5
cuadros (la webcam sale oscura al arrancar), guarda uno de 1280x720 y la libera. Si no hay cámara o falla, el
riego sigue normal y el log dice qué pasó. Si OpenCV no está instalado se usa el módulo de cámara de la Pi
(picamera2) como alternativa.

1. Instalar OpenCV:

   ```bash
   sudo apt install python3-opencv
   .venv/bin/python -c "import cv2; print(cv2.__version__)"   # debe imprimir la versión
   ```

2. Ver el índice de la webcam:

   ```bash
   ls /dev/video*
   ```

   `/dev/video0` es `CAMARA_INDICE = 0` en `config.py` (el valor por defecto). Algunas webcams crean dos
   (`/dev/video0` y `/dev/video1`): normalmente la imagen es la primera.

3. Probarla: `.venv/bin/python verificar.py` (toma una foto de prueba en `fotos/`).

**Cuándo toma fotos** (`config.py`):

| Ajuste | Valor | Qué hace |
|---|---|---|
| `INTERVALO_FOTO_S` | 7200 | Foto automática cada 2 h |
| `FOTO_HORA_INICIO` / `FOTO_HORA_FIN` | 8 / 20 | Solo de 8:00 a 19:59 (hora local de la Pi) |
| `CAMARA_INDICE` | 0 | `/dev/videoN` de la webcam |
| `FOTO_RESOLUCION` | (1280, 720) | Tamaño de la foto |

Además, el comando `tomar_foto` (botón "Tomar foto" de la app o la voz: "toma una foto", "take a photo") toma una
al momento, a cualquier hora. Cada foto se sube a la API (`POST /api/Fotos`, necesita `TELEMETRIA_API_URL` y
`TELEMETRIA_API_KEY` en el `.env`). Las que no se suben por falta de internet se reintentan cada 5 min.

## Pruebas

```bash
python3 -m unittest discover -s tests -p "test_*.py"
python3 simular_rpi.py --foto-camara planta.jpg   # simula la Pi; tomar_foto sube esa foto
```
