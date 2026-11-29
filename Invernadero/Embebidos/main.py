import sys
import threading
import time

import config
from actuadores.bomba import Bomba
from actuadores.indicadores import Indicadores
from actuadores.lampara import Lampara
from actuadores.ventilador import Ventilador
from almacenamiento.db_local import BaseLocal, fecha_actual
from comunicacion.iot_hub import EnlaceNube
from sensores.caudal import Caudalimetro
from sensores.humedad_suelo import SensorHumedad
from sensores.luz import SensorLuz
from sensores.nivel_agua import SensorNivel
from sensores.temperatura import SensorTemperatura

# Cada cuánto se revisa el riego y cada cuánto se imprime en pantalla
PERIODO_CONTROL_S = 0.5
PERIODO_REPORTE_S = 1


# Decide cuándo encender y apagar la bomba
class ControlRiego:
    # Guarda los dispositivos y el estado del riego
    def __init__(self, bomba, caudalimetro, indicadores, db):
        self.bomba = bomba
        self.caudalimetro = caudalimetro
        self.indicadores = indicadores
        self.db = db
        self.riego_manual = False
        self.automatico = True         # False = no riega solo (desde la app: modo_auto)
        self._detener = False          # la app pidió detener el riego en curso
        self._inicio_riego = 0.0
        self._inicio_fecha = ""
        self._humedad_inicio = None
        self._fin_ultimo_riego = None  # None = todavía no ha regado
        self._pulsos_inicio = 0

    # Pide un riego manual (desde la terminal o la app)
    def solicitar_riego_manual(self):
        if not self.bomba.encendida:
            self.riego_manual = True

    # Pide detener el riego en curso (desde la app)
    def solicitar_detener(self):
        self.riego_manual = False
        if self.bomba.encendida:
            self._detener = True

    # Revisa las condiciones y enciende o apaga la bomba
    def actualizar(self, humedad, sin_agua):
        ahora = time.monotonic()
        # Si está regando, ver si ya debe parar
        if self.bomba.encendida:
            tiempo_agotado = ahora - self._inicio_riego >= config.TIEMPO_MAX_BOMBA_S
            listo = (not self.riego_manual and humedad is not None
                     and humedad >= config.HUMEDAD_OBJETIVO)
            if self._detener:
                self._apagar(ahora, humedad, "detenido")
            elif sin_agua:
                self._apagar(ahora, humedad, "sin_agua")
            elif tiempo_agotado:
                self._apagar(ahora, humedad, "tiempo_maximo")
            elif listo:
                self._apagar(ahora, humedad, "humedad_objetivo")
        # Si no está regando y hay agua, ver si debe empezar
        elif not sin_agua:
            espera_cumplida = (self._fin_ultimo_riego is None
                               or ahora - self._fin_ultimo_riego >= config.ESPERA_ENTRE_RIEGOS_S)
            seco = humedad is not None and humedad < config.HUMEDAD_MINIMA
            if self.riego_manual or (self.automatico and seco and espera_cumplida):
                self._encender(ahora, humedad)
        # Sin agua no se puede hacer el riego manual
        elif self.riego_manual:
            print("!! Riego manual cancelado: no hay agua")
            self.riego_manual = False

    # Apaga la bomba al cerrar el programa
    def detener(self, humedad=None):
        if self.bomba.encendida:
            self._apagar(time.monotonic(), humedad, "detenido")

    # Enciende la bomba y anota cuándo empezó el riego
    def _encender(self, ahora, humedad):
        self.bomba.encender()
        self.indicadores.regando.on()
        self._inicio_riego = ahora
        self._inicio_fecha = fecha_actual()
        self._humedad_inicio = humedad
        self._pulsos_inicio = self.caudalimetro.pulsos
        print(">> Riego MANUAL iniciado" if self.riego_manual else ">> Riego automatico iniciado")

    # Apaga la bomba, calcula el agua usada y guarda el riego
    def _apagar(self, ahora, humedad, motivo):
        self.bomba.apagar()
        self.indicadores.regando.off()
        self._fin_ultimo_riego = ahora
        duracion = ahora - self._inicio_riego
        agua_ml = self.caudalimetro.mililitros(self.caudalimetro.pulsos - self._pulsos_inicio)
        print(f">> Riego terminado ({motivo}). Duracion: {duracion:.1f} s, agua: {agua_ml:.1f} mL")
        self.db.guardar_riego(self._inicio_fecha, duracion, agua_ml, self.riego_manual, motivo,
                              self._humedad_inicio, humedad)
        self.riego_manual = False
        self._detener = False


# Escucha la terminal: r + Enter pide un riego manual
def escuchar_terminal(control):
    for linea in sys.stdin:
        if linea.strip().lower() == "r":
            control.solicitar_riego_manual()


# Convierte un valor a texto para mostrarlo ("--" si no hay lectura)
def texto(valor, formato="", error=False):
    if error:
        return "ERR"
    return "--" if valor is None else format(valor, formato)


def main():
    # Crear sensores, actuadores y base de datos
    sensor_temp = SensorTemperatura(config.PIN_DHT22)
    sensor_humedad = SensorHumedad()
    sensor_nivel = SensorNivel()
    sensor_luz = SensorLuz()
    caudalimetro = Caudalimetro(config.PIN_CAUDALIMETRO)
    bomba = Bomba()
    ventilador = Ventilador()
    lampara = Lampara()  # empieza apagada
    indicadores = Indicadores()
    db = BaseLocal()
    control = ControlRiego(bomba, caudalimetro, indicadores, db)
    print(f"Los datos se guardan en {config.RUTA_DB_LOCAL} y se mandan a la nube cuando hay red")

    # Lo que la app puede consultar o cambiar con comandos
    estado = {}                     # última foto del sistema (comando "estado")
    ventilador_forzado = [None]     # None = automático por temperatura; True/False = la app manda

    # Atiende un comando de la app; corre en el hilo de la nube, por eso solo cambia banderas
    def atender_comando(nombre, datos):
        if nombre == "regar":
            if estado.get("sinAgua"):
                return 409, {"ok": False, "mensaje": "No hay agua en el depósito"}
            control.solicitar_riego_manual()
            return 200, {"ok": True, "mensaje": "Riego manual iniciado"}
        if nombre == "detener_riego":
            control.solicitar_detener()
            return 200, {"ok": True, "mensaje": "Riego detenido"}
        if nombre == "ventilador":
            encender = datos.get("encender")  # true, false o null (volver a automático)
            ventilador_forzado[0] = None if encender is None else bool(encender)
            texto_modo = "automático" if encender is None else ("encendido" if encender else "apagado")
            return 200, {"ok": True, "mensaje": f"Ventilador {texto_modo}"}
        if nombre == "modo_auto":
            control.automatico = bool(datos.get("activo", True))
            return 200, {"ok": True, "mensaje": "Riego automático " +
                         ("activado" if control.automatico else "pausado")}
        if nombre == "paro_emergencia":
            control.automatico = False
            control.solicitar_detener()
            ventilador_forzado[0] = False
            return 200, {"ok": True, "mensaje": "Paro de emergencia: bomba y ventilador apagados"}
        if nombre == "estado":
            return 200, {"ok": True, **estado}
        return 404, {"ok": False, "mensaje": f"Comando desconocido: {nombre}"}

    nube = EnlaceNube(atender_comando)
    nube.iniciar()

    # Iniciar la cámara (si falla, el sistema sigue sin ella)
    try:
        from sensores.camara import Camara  # aquí y no arriba: si falta picamera2, el riego sigue
        camara = Camara()
    except Exception as e:
        print(f"!! Cámara no disponible: {e}")
        camara = None

    # Escuchar la terminal en segundo plano y prender el LED verde
    threading.Thread(target=escuchar_terminal, args=(control,), daemon=True).start()
    indicadores.funcionando.on()
    print("Sistema de riego iniciado. Escribe r + Enter para riego manual.")

    # Ciclo principal
    ultimo_reporte = ultimo_envio = time.monotonic()
    ultima_foto = None
    try:
        while True:
            ahora = time.monotonic()

            # Leer todos los sensores
            temperatura = sensor_temp.actualizar()
            caudal = caudalimetro.actualizar()
            humedad = sensor_humedad.leer()
            nivel = sensor_nivel.porcentaje()
            luz = sensor_luz.leer()
            sin_agua = sensor_nivel.sin_agua(nivel)

            # LED rojo si falla algún sensor; LED AGUA si el depósito está vacío
            indicadores.error.value = sensor_temp.error or humedad is None
            indicadores.sin_agua.value = sin_agua

            # Controlar bomba y ventilador
            control.actualizar(humedad, sin_agua)
            if ventilador_forzado[0] is None:
                ventilador.actualizar(temperatura)
            elif ventilador_forzado[0] and not ventilador.encendido:
                ventilador.encender()
            elif not ventilador_forzado[0] and ventilador.encendido:
                ventilador.apagar()
            estado.update({
                "fechaHora": fecha_actual(), "humedadSuelo": humedad, "temperatura": temperatura,
                "humedadAire": sensor_temp.humedad, "luz": luz, "nivelDeposito": nivel,
                "caudal": caudal, "sinAgua": bool(sin_agua), "bomba": bomba.encendida,
                "ventilador": ventilador.encendido, "lampara": lampara.encendida,
                "ventiladorModo": "auto" if ventilador_forzado[0] is None else "manual",
                "riegoAutomatico": control.automatico, "nubeConectada": nube.conectado,
            })

            # Mostrar lecturas en pantalla
            if ahora - ultimo_reporte >= PERIODO_REPORTE_S:
                ultimo_reporte = ahora
                print(f"Hum {texto(humedad)}% | Nivel {texto(nivel)}% | Luz {texto(luz, '.0f')} lx"
                      f" | Temp {texto(temperatura, '.1f', sensor_temp.error)}C"
                      f" | Caudal {caudal:.2f} L/min"
                      f" | Agua {'SIN AGUA' if sin_agua else 'OK'}"
                      f" | Bomba {'ON' if bomba.encendida else 'off'}"
                      f" | Vent {'ON' if ventilador.encendido else 'off'}")

            # Guardar lecturas en la base de datos
            if ahora - ultimo_envio >= config.INTERVALO_LECTURA_S:
                ultimo_envio = ahora
                # La columna flotador_vacio guarda "depósito sin agua" (ya no hay flotador en la PCB)
                db.guardar_lectura(humedad, temperatura, luz, nivel, sin_agua, caudal,
                                   bomba.encendida, ventilador.encendido,
                                   humedad_aire=sensor_temp.humedad)

            # Tomar foto de la planta
            if camara and (ultima_foto is None or ahora - ultima_foto >= config.INTERVALO_FOTO_S):
                ultima_foto = ahora
                try:
                    ruta = camara.tomar_foto()
                    db.guardar_foto(ruta)
                    print(f">> Foto guardada: {ruta}")
                except Exception as e:
                    print(f"!! No se pudo tomar la foto: {e}")

            time.sleep(PERIODO_CONTROL_S)
    except KeyboardInterrupt:
        print("\nDeteniendo...")
    # Al salir: apagar todo y cerrar conexiones
    finally:
        nube.detener()
        control.detener()
        db.cerrar()
        bomba.apagar()
        ventilador.apagar()
        lampara.apagar()
        indicadores.apagar_todo()
        sensor_temp.cerrar()
        sensor_luz.cerrar()
        if camara:
            camara.cerrar()


if __name__ == "__main__":
    main()
