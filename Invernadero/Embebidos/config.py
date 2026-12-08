import os

from dotenv import load_dotenv

load_dotenv()

# Entradas
PIN_DHT = 4              # DHT11 (DATA, pull-up R3)
PIN_CAUDALIMETRO = 17
PIN_NIVEL_AGUA = None    # flotador a GND (pull-up interna): cerrado = sin agua; None = la PCB no tiene
ADS1115_CANAL_HUMEDAD = 0  # el ADS1115 y el BH1750 van por I2C (GPIO 2 y 3)
ADS1115_CANAL_NIVEL = 1  # sensor de nivel analógico (bornera NIVEL S → ADS A1); None si no hay

# Salidas
PIN_RELE_BOMBA = 24     # relé 1 (IN1)
PIN_RELE_VENTILADOR = 23  # relé 2 (IN2)
PIN_RELE_LAMPARA = 27    # relé 3 (IN3), empieza apagada; None si no hay lámpara
PIN_LED_VERDE = 5
PIN_LED_ROJO = 6
PIN_LED_AZUL = 12
PIN_LED_AGUA = 13        # LED D8 "AGUA": encendido cuando NO hay agua; None si no hay
RELES_ACTIVOS_EN_BAJO = True  # módulo con JD-VCC/optoacoplador: enciende con LOW (confirmar)

# Calibración (voltaje que entrega el sensor al ADS1115)
HUMEDAD_V_SECO = 3.29    # horquilla resistiva al aire (medido 2026-11-06)
HUMEDAD_V_MOJADO = 1.5   # PROVISIONAL: medir la horquilla en agua con verificar.py
NIVEL_V_VACIO = 0.0      # HW-038 fuera del agua
NIVEL_V_LLENO = 1.25     # HW-038 sumergido (~1.0-1.25 V)
# Si los voltajes de nivel siguen en el valor de ejemplo, se avisa al arrancar y "estado" manda nivelCalibrado: false
NIVEL_V_EJEMPLO = (0.0, 3.3)

# Riego (ajustar al calibrar con la planta elegida)
HUMEDAD_MINIMA = 35      # % para empezar a regar
HUMEDAD_OBJETIVO = 60    # % para dejar de regar
NIVEL_MINIMO = 10        # % de depósito para considerar "sin agua"
TIEMPO_MAX_BOMBA_S = 10       # duración de cada pulso de la bomba
ESPERA_ENTRE_PULSOS_S = 30    # pausa entre pulsos para que el agua llegue al sensor
MAX_PULSOS_RIEGO = 6          # pulsos máximos por sesión de riego automático
# Descanso entre sesiones de riego automático: 6 h para suculentas (los Burritos, Sedum morganianum, se pudren si
# el sustrato no se seca entre riegos). Para plantas de sustrato húmedo (lechuga, helecho) bajar a unos minutos.
ESPERA_ENTRE_RIEGOS_S = 21600

# Riego manual por volumen desde la app ("Regar 180 mL"): la bomba se apaga cuando el
# caudalímetro cuenta esos mL, o al llegar al tiempo máximo (por si el caudalímetro falla).
RIEGO_MANUAL_ML_MIN = 20
RIEGO_MANUAL_ML_MAX = 600
TIEMPO_MAX_RIEGO_MANUAL_S = 60   # 600 mL a ~1.1 L/min tardan ~33 s
INTERVALO_LECTURA_S = 60
PULSOS_POR_LITRO = 5880  # YF-S401 (F = 98 × L/min)

# Ventilador con histéresis
TEMP_VENT_ON = 30.0      # °C
TEMP_VENT_OFF = 28.0     # °C

# Lámpara en automático (con BH1750): se prende con poca luz y se apaga cuando ya hay suficiente
LUZ_LAMPARA_ON = 2000.0   # lux
LUZ_LAMPARA_OFF = 5000.0  # lux

# Cámara
CARPETA_FOTOS = "fotos"
CAMARA_INDICE = 0           # webcam USB: /dev/video0 (ver con ls /dev/video*)
FOTO_RESOLUCION = (1280, 720)
CUADROS_DESCARTADOS = 5     # la webcam sale oscura los primeros cuadros
INTERVALO_FOTO_S = 7200     # foto automática cada 2 h...
FOTO_HORA_INICIO = 8        # ...solo de día (hora local de la Pi): de las 8:00
FOTO_HORA_FIN = 20          # hasta antes de las 20:00
REINTENTO_FOTOS_S = 300  # cada cuánto se reintentan, con internet, las fotos que no se subieron

# Base de datos local
RUTA_DB_LOCAL = os.getenv("RUTA_DB_LOCAL", "riego.db")

# Limpieza (al arrancar y luego cada LIMPIEZA_CADA_S). Solo borra lo que ya se mandó a la nube.
LIMPIEZA_CADA_S = 24 * 3600   # una vez al día; None = no limpiar
LIMPIEZA_FOTOS_DIAS = 7       # fotos locales ya subidas
LIMPIEZA_DATOS_DIAS = 30      # lecturas y riegos ya enviados

# Nube (Azure IoT Hub). La cadena de conexión NO va aquí: va en .env como
# IOTHUB_DEVICE_CONNECTION_STRING (ver .env.example)
DISPOSITIVO_ID = "rpi-invernadero-01"
INVERNADERO_ID = int(os.getenv("INVERNADERO_ID", "1"))

# Subida de fotos a la API (POST /api/Fotos). Vacío = las fotos solo se guardan en la Raspberry.
TELEMETRIA_API_URL = os.getenv("TELEMETRIA_API_URL", "").strip()
TELEMETRIA_API_KEY = os.getenv("TELEMETRIA_API_KEY", "").strip()
ZONA_RIEGO = os.getenv("ZONA_RIEGO", "Zona A")
INTERVALO_ENVIO_S = 30   # cada cuánto se mandan a la nube las lecturas pendientes
