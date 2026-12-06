import sys
import threading
import time
import traceback
from datetime import datetime
from pathlib import Path

import ajustes
import config
from actuadores.bomba import Bomba
from actuadores.indicadores import Indicadores
from actuadores.lampara import Lampara
from actuadores.ventilador import Ventilador
from almacenamiento.db_local import BaseLocal, fecha_actual
from comunicacion import subida_fotos
from comunicacion.iot_hub import EnlaceNube
from sensores.caudal import Caudalimetro
from sensores.humedad_suelo import SensorHumedad
from sensores.luz import SensorLuz
from sensores.nivel_agua import SensorNivel, nivel_calibrado
from sensores.temperatura import SensorTemperatura

# Cada cuánto se revisa el riego y cada cuánto se imprime en pantalla
PERIODO_CONTROL_S = 0.5
PERIODO_REPORTE_S = 1


# Revisa el volumen que mandó la app para "regar". Devuelve (mL o None, mensaje de error o None).
# None = sin volumen: riego manual de un pulso, como desde la terminal.
def validar_volumen_riego(valor):
    if valor is None:
        return None, None
    if isinstance(valor, bool) or not isinstance(valor, (int, float)):
        return None, "volumenMl debe ser un número"
    if not config.RIEGO_MANUAL_ML_MIN <= valor <= config.RIEGO_MANUAL_ML_MAX:
        return None, (f"volumenMl debe estar entre {config.RIEGO_MANUAL_ML_MIN} y "
                      f"{config.RIEGO_MANUAL_ML_MAX} mL")
    return float(valor), None


# Decide cuándo encender y apagar la bomba.
# Una sesión de riego automático son varios pulsos de TIEMPO_MAX_BOMBA_S con una pausa de
# ESPERA_ENTRE_PULSOS_S (para que el agua llegue al sensor) hasta llegar a HUMEDAD_OBJETIVO
# o a MAX_PULSOS_RIEGO. El riego manual es un solo pulso.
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
        self._en_sesion = False
        self._pulsos = 0
        self._inicio_pulso = 0.0
        self._fin_pulso = 0.0
        self._tiempo_bomba = 0.0       # segundos de bomba encendida en la sesión
        self._inicio_fecha = ""
        self._humedad_inicio = None
        self._fin_ultimo_riego = None  # None = todavía no ha regado
        self._pulsos_inicio = 0
        self._objetivo_ml = None       # riego manual por volumen: mL a entregar (None = un pulso normal)
        ajustes.cargar()               # umbral que mandó la app (riego adaptativo)

    # True mientras haya una sesión de riego (bomba encendida o en pausa entre pulsos)
    @property
    def regando(self):
        return self._en_sesion

    # Pide un riego manual (desde la terminal o la app). Con volumen_ml, la bomba se apaga
    # al entregar esos mL (caudalímetro); sin él, es un pulso de TIEMPO_MAX_BOMBA_S.
    def solicitar_riego_manual(self, volumen_ml=None):
        if not self._en_sesion:
            self.riego_manual = True
            self._objetivo_ml = volumen_ml

    # mL que han pasado por el caudalímetro desde que empezó la sesión
    def agua_ml(self):
        return self.caudalimetro.mililitros(self.caudalimetro.pulsos - self._pulsos_inicio)

    # Pide detener el riego en curso (desde la app)
    def solicitar_detener(self):
        if self._en_sesion:
            self._detener = True
        else:
            self.riego_manual = False

    # Revisa las condiciones y enciende o apaga la bomba
    def actualizar(self, humedad, sin_agua):
        ahora = time.monotonic()
        llego = humedad is not None and humedad >= config.HUMEDAD_OBJETIVO
        if self._en_sesion:
            if self._detener:
                self._terminar(ahora, humedad, "detenido")
            elif sin_agua:
                self._terminar(ahora, humedad, "sin_agua")
            elif self.bomba.encendida:
                por_volumen = self.riego_manual and self._objetivo_ml is not None
                limite_s = config.TIEMPO_MAX_RIEGO_MANUAL_S if por_volumen else config.TIEMPO_MAX_BOMBA_S
                if por_volumen and self.agua_ml() >= self._objetivo_ml:
                    self._terminar(ahora, humedad, "volumen_entregado")
                elif not self.riego_manual and llego:
                    self._terminar(ahora, humedad, "humedad_objetivo")
                elif ahora - self._inicio_pulso >= limite_s:
                    self._fin_de_pulso(ahora, humedad)
            # En pausa entre pulsos
            elif llego:
                self._terminar(ahora, humedad, "humedad_objetivo")
            elif humedad is None:
                print("!! Sin lectura de humedad: se termina la sesión de riego")
                self._terminar(ahora, humedad, "detenido")
            elif ahora - self._fin_pulso >= config.ESPERA_ENTRE_PULSOS_S:
                self._pulso(ahora)
        # Si no está regando y hay agua, ver si debe empezar
        elif not sin_agua:
            espera_cumplida = (self._fin_ultimo_riego is None
                               or ahora - self._fin_ultimo_riego >= config.ESPERA_ENTRE_RIEGOS_S)
            seco = humedad is not None and humedad < config.HUMEDAD_MINIMA
            if self.riego_manual or (self.automatico and seco and espera_cumplida):
                self._iniciar(ahora, humedad)
        # Sin agua no se puede hacer el riego manual
        elif self.riego_manual:
            print("!! Riego manual cancelado: no hay agua")
            self.riego_manual = False

    # Apaga la bomba al cerrar el programa
    def detener(self, humedad=None):
        if self._en_sesion:
            self._terminar(time.monotonic(), humedad, "detenido")

    # Empieza una sesión de riego con el primer pulso
    def _iniciar(self, ahora, humedad):
        self._en_sesion = True
        self._pulsos = 0
        self._tiempo_bomba = 0.0
        self._inicio_fecha = fecha_actual()
        self._humedad_inicio = humedad
        self._pulsos_inicio = self.caudalimetro.pulsos
        self.indicadores.regando.on()
        print(">> Riego MANUAL iniciado" if self.riego_manual else
              f">> Riego automatico iniciado (humedad {humedad}% < {config.HUMEDAD_MINIMA}%)")
        self._pulso(ahora)

    # Enciende la bomba un pulso
    def _pulso(self, ahora):
        self._pulsos += 1
        self._inicio_pulso = ahora
        self.bomba.encender()
        if not self.riego_manual:
            print(f">> Pulso {self._pulsos}/{config.MAX_PULSOS_RIEGO}")

    # Apaga la bomba al terminar un pulso y decide si sigue la sesión
    def _fin_de_pulso(self, ahora, humedad):
        self.bomba.apagar()
        self._tiempo_bomba += ahora - self._inicio_pulso
        self._fin_pulso = ahora
        if self.riego_manual or self._pulsos >= config.MAX_PULSOS_RIEGO:
            self._terminar(ahora, humedad, "tiempo_maximo")

    # Termina la sesión: apaga la bomba, calcula el agua usada y guarda el riego
    def _terminar(self, ahora, humedad, motivo):
        if self.bomba.encendida:
            self.bomba.apagar()
            self._tiempo_bomba += ahora - self._inicio_pulso
        self.indicadores.regando.off()
        self._en_sesion = False
        self._fin_ultimo_riego = ahora
        agua_ml = self.agua_ml()
        print(f">> Riego terminado ({motivo}). Pulsos: {self._pulsos}, bomba: {self._tiempo_bomba:.1f} s,"
              f" agua: {agua_ml:.1f} mL")
        manual = self.riego_manual
        # Primero se limpia el estado: si guardar falla, no se debe repetir el riego manual en la siguiente vuelta
        self.riego_manual = False
        self._objetivo_ml = None
        self._detener = False
        self.db.guardar_riego(self._inicio_fecha, self._tiempo_bomba, agua_ml, manual, motivo,
                              self._humedad_inicio, humedad)


# Un error en una vuelta del ciclo principal: se registra (el traceback completo solo la primera vez
# que se repite el mismo error) y, si estaba regando, se apaga la bomba. El programa sigue.
def atender_error_vuelta(error, control, bomba, registro):
    texto_error = f"{type(error).__name__}: {error}"
    if registro.get("ultimo") != texto_error:
        registro["ultimo"] = texto_error
        print(f"!! Error en el ciclo principal (el sistema sigue): {texto_error}")
        traceback.print_exception(type(error), error, error.__traceback__)
    if control.regando or bomba.encendida:
        try:
            control.detener()  # guarda el riego como "detenido"
        except Exception as e:
            print(f"!! No se pudo cerrar el riego tras el error: {e}")
        finally:
            try:
                bomba.apagar()
            except Exception as e:
                print(f"!! No se pudo apagar la bomba: {e}")
        print("!! Bomba apagada por el error")


# Bomba y riego para el comando "estado". riegoEnCurso sigue en true en la pausa entre pulsos (la bomba
# se apaga y prende): la app lo usa para preguntar el estado más seguido hasta que el riego termine.
def estado_riego(control, bomba):
    return {"bomba": bomba.encendida, "riegoEnCurso": control.regando}


# Foto automática solo de día (FOTO_HORA_INICIO <= hora < FOTO_HORA_FIN, hora local de la Pi)
def es_hora_de_foto(momento=None):
    hora = (momento or datetime.now()).hour
    return config.FOTO_HORA_INICIO <= hora < config.FOTO_HORA_FIN


# Toma una foto, la registra en la base local y la sube en segundo plano (si se puede).
# db: la conexión del hilo que llama; sin ella se abre una propia (sqlite no comparte conexiones entre hilos).
def tomar_y_subir(camara, db=None):
    ruta = camara.tomar_foto()
    propia = db is None
    db = BaseLocal() if propia else db
    try:
        db.guardar_foto(ruta)
    finally:
        if propia:
            db.cerrar()
    print(f">> Foto guardada: {ruta}")
    # La app ve la foto (si hay TELEMETRIA_API_URL y _KEY en el .env); sin internet se reintenta después
    subida_fotos.subir_en_segundo_plano(ruta, al_subir=marcar_foto_subida)
    return ruta


# Comando "tomar_foto" de la app o la voz: foto al momento. Nunca lanza: devuelve (status, respuesta).
def comando_tomar_foto(camara):
    if camara is None:
        return 503, {"ok": False, "mensaje": "La Raspberry no tiene cámara disponible (revisa la webcam y OpenCV)"}
    try:
        ruta = tomar_y_subir(camara)
    except Exception as e:
        print(f"!! No se pudo tomar la foto pedida desde la app: {e}")
        return 503, {"ok": False, "mensaje": f"No se pudo tomar la foto: {e}"}
    if not subida_fotos.configurado():
        return 200, {"ok": True, "mensaje": f"Foto tomada ({Path(ruta).name}); falta configurar la API para subirla"}
    return 200, {"ok": True, "mensaje": "Foto tomada; aparecerá en la app en unos segundos"}


# La foto ya está en la nube: se marca para que la limpieza la pueda borrar (corre en el hilo de subida)
def marcar_foto_subida(ruta):
    db = BaseLocal()  # conexión propia: sqlite no comparte conexiones entre hilos
    try:
        db.marcar_foto_subida(ruta)
    finally:
        db.cerrar()


# Guarda modo automático y paro en ajustes.json; si no se puede, el cambio igual se aplica
def guardar_modo(automatico, paro):
    try:
        ajustes.guardar_modo(automatico, paro)
    except OSError as e:
        print(f"!! No se pudo guardar el modo (se perderá al reiniciar): {e}")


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
    sensor_temp = SensorTemperatura(config.PIN_DHT)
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
    if not nivel_calibrado():
        print("!! Sensor de nivel SIN CALIBRAR: NIVEL_V_VACIO/NIVEL_V_LLENO en config.py siguen con los"
              " valores de ejemplo; el % del depósito y el corte por falta de agua no son confiables")

    # Lo que la app puede consultar o cambiar con comandos
    estado = {}                     # última foto del sistema (comando "estado")
    ventilador_forzado = [None]     # None = automático por temperatura; True/False = la app manda
    lampara_forzada = [None]        # None = automático por luz (apagada si no hay BH1750); True/False = la app manda
    # Paro de emergencia: se queda así hasta que un admin reanuda (modo_auto con activo=true).
    # Paro y modo automático se guardan en ajustes.json y sobreviven a un reinicio.
    control.automatico, paro_guardado = ajustes.modo()
    paro = [paro_guardado]
    if paro_guardado:
        ventilador_forzado[0] = lampara_forzada[0] = False
        print("!! Sigue activo el PARO DE EMERGENCIA de antes del reinicio: un administrador debe reanudar")
    elif not control.automatico:
        print(">> Riego automático pausado desde la app (guardado)")
    MENSAJE_PARO = "Detenido por paro de emergencia; un administrador debe reanudar"

    # Iniciar la cámara antes que la nube (el comando tomar_foto la usa). Si falla, el sistema sigue sin ella.
    try:
        from sensores.camara import crear_camara  # aquí y no arriba: sin cámara, el riego sigue
        camara = crear_camara()
        print(f">> Cámara lista: {type(camara).__name__}")
    except Exception as e:
        print(f"!! Cámara no disponible: {e}")
        camara = None

    # Atiende un comando de la app; corre en el hilo de la nube, por eso solo cambia banderas
    def atender_comando(nombre, datos):
        if nombre == "regar":
            if paro[0]:
                return 409, {"ok": False, "mensaje": MENSAJE_PARO}
            volumen_ml, error = validar_volumen_riego(datos.get("volumenMl"))
            if error:
                return 400, {"ok": False, "mensaje": error}
            if control.regando:
                return 409, {"ok": False, "mensaje": "Ya hay un riego en curso"}
            if estado.get("sinAgua"):
                return 409, {"ok": False, "mensaje": "No hay agua en el depósito"}
            control.solicitar_riego_manual(volumen_ml)
            texto = f"Riego manual de {volumen_ml:.0f} mL iniciado" if volumen_ml else "Riego manual iniciado"
            return 200, {"ok": True, "mensaje": texto}
        if nombre == "detener_riego":
            control.solicitar_detener()
            return 200, {"ok": True, "mensaje": "Riego detenido"}
        if nombre == "ventilador":
            encender = datos.get("encender")  # true, false o null (volver a automático)
            ventilador_forzado[0] = None if encender is None else bool(encender)
            texto_modo = "automático" if encender is None else ("encendido" if encender else "apagado")
            return 200, {"ok": True, "mensaje": f"Ventilador {texto_modo}"}
        if nombre == "lampara":
            encender = datos.get("encender")  # true, false o null (volver a automático por luz)
            lampara_forzada[0] = None if encender is None else bool(encender)
            texto_modo = "automática" if encender is None else ("encendida" if encender else "apagada")
            return 200, {"ok": True, "mensaje": f"Lámpara {texto_modo}"}
        if nombre == "modo_auto":
            control.automatico = bool(datos.get("activo", True))
            reanudado = control.automatico and paro[0]
            if control.automatico:
                paro[0] = False  # activar el riego automático es "reanudar" después de un paro
            guardar_modo(control.automatico, paro[0])
            return 200, {"ok": True, "paroEmergencia": paro[0], "mensaje":
                         "Reanudado después del paro de emergencia: riego automático activado" if reanudado
                         else "Riego automático " + ("activado" if control.automatico else "pausado")}
        if nombre == "paro_emergencia":
            paro[0] = True
            control.automatico = False
            guardar_modo(False, True)
            control.solicitar_detener()
            ventilador_forzado[0] = False
            lampara_forzada[0] = False
            return 200, {"ok": True, "paroEmergencia": True,
                         "mensaje": "Paro de emergencia: bomba, ventilador y lámpara apagados"}
        if nombre == "umbral":
            try:
                # humedadObjetivo es opcional (riego por especie): sin él queda como antes
                minima, objetivo = ajustes.cambiar_umbral(datos.get("humedadMinima"), datos.get("humedadObjetivo"))
            except (TypeError, ValueError) as e:
                return 400, {"ok": False, "mensaje": f"Umbral inválido: {e}"}
            print(f">> Umbral cambiado desde la app: riega abajo de {minima:.0f} % hasta {objetivo:.0f} %")
            return 200, {"ok": True, "humedadMinima": minima, "humedadObjetivo": objetivo,
                         "mensaje": f"Riego automático abajo de {minima:.0f} % (hasta {objetivo:.0f} %)"}
        if nombre == "ventilador_umbral":
            try:
                on, off = ajustes.cambiar_ventilador(datos.get("encenderC"), datos.get("apagarC"))
            except (TypeError, ValueError) as e:
                return 400, {"ok": False, "mensaje": f"Ajuste del ventilador inválido: {e}"}
            print(f">> Ventilador desde la app: enciende a {on:g} °C y apaga a {off:g} °C")
            return 200, {"ok": True, "ventiladorEncenderC": on, "ventiladorApagarC": off,
                         "mensaje": f"Ventilador automático: enciende a {on:g} °C y apaga a {off:g} °C"}
        if nombre == "lampara_umbral":
            try:
                on, off = ajustes.cambiar_lampara(datos.get("encenderLux"), datos.get("apagarLux"))
            except (TypeError, ValueError) as e:
                return 400, {"ok": False, "mensaje": f"Ajuste de la lámpara inválido: {e}"}
            print(f">> Lámpara desde la app: enciende abajo de {on:g} lx y apaga arriba de {off:g} lx")
            return 200, {"ok": True, "lamparaEncenderLux": on, "lamparaApagarLux": off,
                         "mensaje": f"Lámpara automática: enciende abajo de {on:g} lx y apaga arriba de {off:g} lx"}
        if nombre == "tomar_foto":
            return comando_tomar_foto(camara)
        if nombre == "estado":
            return 200, {"ok": True, **estado, **ajustes.resumen()}
        return 404, {"ok": False, "mensaje": f"Comando desconocido: {nombre}"}

    nube = EnlaceNube(atender_comando)
    nube.iniciar()

    # Escuchar la terminal en segundo plano y prender el LED verde
    threading.Thread(target=escuchar_terminal, args=(control,), daemon=True).start()
    indicadores.funcionando.on()
    print("Sistema de riego iniciado. Escribe r + Enter para riego manual.")

    # Ciclo principal
    ultimo_reporte = ultimo_envio = time.monotonic()
    ultima_foto = ultima_limpieza = ultimo_reintento_fotos = None
    registro_errores = {}  # último error, para no repetir el traceback en cada vuelta
    try:
        while True:
            try:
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

                # Controlar bomba, ventilador y lámpara
                control.actualizar(humedad, sin_agua)
                if ventilador_forzado[0] is None:
                    ventilador.actualizar(temperatura)
                elif ventilador_forzado[0] and not ventilador.encendido:
                    ventilador.encender()
                elif not ventilador_forzado[0] and ventilador.encendido:
                    ventilador.apagar()
                if lampara_forzada[0] is None:
                    lampara.actualizar(luz)
                elif lampara_forzada[0] and not lampara.encendida:
                    lampara.encender()
                elif not lampara_forzada[0] and lampara.encendida:
                    lampara.apagar()
                estado.update({
                    "fechaHora": fecha_actual(), "humedadSuelo": humedad, "temperatura": temperatura,
                    "humedadAire": sensor_temp.humedad, "luz": luz, "nivelDeposito": nivel,
                    "caudal": caudal, "sinAgua": bool(sin_agua), **estado_riego(control, bomba),
                    "ventilador": ventilador.encendido, "lampara": lampara.encendida,
                    "ventiladorModo": "auto" if ventilador_forzado[0] is None else "manual",
                    "lamparaModo": "auto" if lampara_forzada[0] is None else "manual",
                    "riegoAutomatico": control.automatico, "paroEmergencia": paro[0],
                    "nubeConectada": nube.conectado, "nivelCalibrado": nivel_calibrado(),
                })

                # Mostrar lecturas en pantalla
                if ahora - ultimo_reporte >= PERIODO_REPORTE_S:
                    ultimo_reporte = ahora
                    print(f"Hum {texto(humedad)}% | Nivel {texto(nivel)}% | Luz {texto(luz, '.0f')} lx"
                          f" | Temp {texto(temperatura, '.1f', sensor_temp.error)}C"
                          f" | Caudal {caudal:.2f} L/min"
                          f" | Agua {'SIN AGUA' if sin_agua else 'OK'}"
                          f" | Bomba {'ON' if bomba.encendida else 'off'}"
                          f" | Vent {'ON' if ventilador.encendido else 'off'}"
                          f" | Lamp {'ON' if lampara.encendida else 'off'}")

                # Guardar lecturas en la base de datos
                if ahora - ultimo_envio >= config.INTERVALO_LECTURA_S:
                    ultimo_envio = ahora
                    # La columna flotador_vacio guarda "depósito sin agua" (ya no hay flotador en la PCB)
                    db.guardar_lectura(humedad, temperatura, luz, nivel, sin_agua, caudal,
                                       bomba.encendida, ventilador.encendido,
                                       humedad_aire=sensor_temp.humedad, lampara=lampara.encendida)

                # Foto de la planta cada INTERVALO_FOTO_S, solo de día
                if camara and es_hora_de_foto() and (ultima_foto is None
                                                     or ahora - ultima_foto >= config.INTERVALO_FOTO_S):
                    ultima_foto = ahora  # antes de tomarla: si falla, no se reintenta en cada vuelta
                    try:
                        tomar_y_subir(camara, db)
                    except Exception as e:
                        print(f"!! No se pudo tomar la foto: {e}")

                # Fotos que no se subieron por falta de internet: se reintentan al haber conexión
                if nube.conectado and (ultimo_reintento_fotos is None
                                       or ahora - ultimo_reintento_fotos >= config.REINTENTO_FOTOS_S):
                    ultimo_reintento_fotos = ahora
                    subida_fotos.reintentar_en_segundo_plano(BaseLocal)

                # Limpieza diaria de lo que ya está en la nube (fotos de la tarjeta SD y filas viejas)
                if config.LIMPIEZA_CADA_S and (ultima_limpieza is None
                                               or ahora - ultima_limpieza >= config.LIMPIEZA_CADA_S):
                    ultima_limpieza = ahora  # antes de limpiar: si falla, no se reintenta en cada vuelta
                    borrado = db.limpiar(config.LIMPIEZA_FOTOS_DIAS, config.LIMPIEZA_DATOS_DIAS)
                    print(f">> Limpieza: {borrado['fotos']} fotos, {borrado['lecturas']} lecturas y"
                          f" {borrado['riegos']} riegos viejos ya enviados")
                registro_errores.clear()  # vuelta sin error: si vuelve a fallar, se muestra completo
            except Exception as e:
                atender_error_vuelta(e, control, bomba, registro_errores)

            time.sleep(PERIODO_CONTROL_S)
    except KeyboardInterrupt:
        print("\nDeteniendo...")
    # Al salir: apagar todo y cerrar conexiones
    finally:
        nube.detener()
        try:
            control.detener()
        except Exception as e:
            print(f"!! No se pudo guardar el último riego: {e}")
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
