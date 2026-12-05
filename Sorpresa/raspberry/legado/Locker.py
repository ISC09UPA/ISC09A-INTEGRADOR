import time
import os
import threading
import subprocess
from datetime import datetime
import RPi.GPIO as GPIO

# =====================================================================
# PINES BCM (RASPBERRY PI 4 - COINCIDEN CON TU PLACA PCB J1)
# =====================================================================
PIN_RELE         = 22  # Pin físico 15 (Active-LOW -> J2)
PIN_PUERTA       = 17  # Pin físico 11 (MC-38 con PULL_UP -> J3)
PIN_HX_DT        = 23  # Pin físico 16 (HX711 Data -> J4)
PIN_HX_SCK       = 24  # Pin físico 18 (HX711 Clock -> J4)
PIN_TRIG         = 27  # Pin físico 13 (HC-SR04 Trig -> J5)
PIN_ECHO         = 13  # Pin físico 33 (HC-SR04 Echo con divisor 1k/2k -> J5)
PIN_LED_VERDE    = 16  # Pin físico 36 (Semáforo Disponible)
PIN_LED_ROJO     = 20  # Pin físico 38 (Semáforo Ocupado / Alerta)
PIN_LED_AMARILLO = 21  # Pin físico 40 (Semáforo Espera / Aviso tiempo)

# =====================================================================
# PARÁMETROS DE CALIBRACIÓN Y REGLAS DEL LOCKER
# =====================================================================
SENTIDO_PESO          = 1
UMBRAL_RUIDO_CRUDO    = 3000
FACTOR_CALIBRACION    = 21.5

LIMITE_RENTA_GRAMOS   = 20000.0  # Límite máximo permitido (20 kg)
TOLERANCIA_GRAMOS     = 1000.0   # Variación máxima tolerada con puerta cerrada (1 kg)
PESO_VACIO_GRAMOS     = 500.0    # Menos de 500 g se considera vacío
DISTANCIA_OBJETO_CM   = 25.0     # Menos de 25 cm detecta paquete por ultrasonido
USAR_SONAR_VACIO      = True     # True para exigir que también el ultrasonido esté libre al finalizar

TIEMPO_RENTA_SEG      = 60       # Duración de la renta en segundos (ajusta según tu prueba)
AVISO_ANTES_SEG       = 15       # Aviso amarillo cuando falten 15 s
PULSO_CERROJO_SEG     = 3.0      # Tiempo que el relé mantiene abierta la chapa
CARPETA_EVIDENCIAS    = "evidencias_locker"

# =====================================================================
# CONFIGURACIÓN DE GPIO
# =====================================================================
GPIO.setmode(GPIO.BCM)
GPIO.setwarnings(False)

GPIO.setup(PIN_RELE, GPIO.OUT, initial=GPIO.HIGH)
GPIO.setup(PIN_HX_SCK, GPIO.OUT, initial=GPIO.LOW)
GPIO.setup(PIN_TRIG, GPIO.OUT, initial=GPIO.LOW)
GPIO.setup(PIN_LED_VERDE, GPIO.OUT, initial=GPIO.LOW)
GPIO.setup(PIN_LED_ROJO, GPIO.OUT, initial=GPIO.LOW)
GPIO.setup(PIN_LED_AMARILLO, GPIO.OUT, initial=GPIO.LOW)

GPIO.setup(PIN_PUERTA, GPIO.IN, pull_up_down=GPIO.PUD_UP)
GPIO.setup(PIN_HX_DT, GPIO.IN)
GPIO.setup(PIN_ECHO, GPIO.IN)

comando_pendiente = None
ejecutando = True


# =====================================================================
# FUNCIONES DE HARDWARE (SENSORES Y ACTUADORES)
# =====================================================================
def set_semaforo(verde=False, amarillo=False, rojo=False):
    GPIO.output(PIN_LED_VERDE, GPIO.HIGH if verde else GPIO.LOW)
    GPIO.output(PIN_LED_AMARILLO, GPIO.HIGH if amarillo else GPIO.LOW)
    GPIO.output(PIN_LED_ROJO, GPIO.HIGH if rojo else GPIO.LOW)


def pulso_apertura(segundos=PULSO_CERROJO_SEG):
    GPIO.output(PIN_RELE, GPIO.LOW)   # Activa relé (abre cerradura)
    time.sleep(segundos)
    GPIO.output(PIN_RELE, GPIO.HIGH)  # Desactiva relé (bloquea)


def puerta_cerrada():
    return GPIO.input(PIN_PUERTA) == GPIO.LOW


def leer_hx711_g128():
    inicio = time.time()
    while GPIO.input(PIN_HX_DT) == 1:
        if time.time() - inicio > 0.4:
            return None
    valor = 0
    for _ in range(24):
        GPIO.output(PIN_HX_SCK, GPIO.HIGH)
        valor = valor << 1
        GPIO.output(PIN_HX_SCK, False)
        if GPIO.input(PIN_HX_DT):
            valor += 1
    GPIO.output(PIN_HX_SCK, GPIO.HIGH)
    GPIO.output(PIN_HX_SCK, GPIO.LOW)
    if valor & 0x800000:
        valor -= 0x1000000
    return valor


def leer_peso_filtrado(muestras=7):
    datos = []
    intentos = 0
    while len(datos) < muestras and intentos < muestras * 3:
        val = leer_hx711_g128()
        if val is not None and -8300000 < val < 8300000:
            datos.append(val)
        intentos += 1
        time.sleep(0.004)
    if not datos:
        return None
    datos.sort()
    return datos[len(datos) // 2]


def obtener_gramos(tara):
    crudo = leer_peso_filtrado(7)
    if crudo is None:
        return 0.0
    dif = (crudo - tara) * SENTIDO_PESO
    if dif < UMBRAL_RUIDO_CRUDO:
        return 0.0
    return round(dif / FACTOR_CALIBRACION, 1)


def leer_distancia_cm():
    GPIO.output(PIN_TRIG, True)
    time.sleep(0.00001)
    GPIO.output(PIN_TRIG, False)

    timeout = time.time() + 0.04
    t0 = time.time()
    while GPIO.input(PIN_ECHO) == 0:
        t0 = time.time()
        if t0 > timeout:
            return 999.0

    timeout = time.time() + 0.04
    t1 = time.time()
    while GPIO.input(PIN_ECHO) == 1:
        t1 = time.time()
        if t1 > timeout:
            return 999.0

    return round(((t1 - t0) * 34300) / 2, 1)


def locker_vacio(gramos, dist_cm):
    peso_ok = gramos < PESO_VACIO_GRAMOS
    if not USAR_SONAR_VACIO:
        return peso_ok
    return peso_ok and (dist_cm > DISTANCIA_OBJETO_CM)


def capturar_evidencia(evento):
    os.makedirs(CARPETA_EVIDENCIAS, exist_ok=True)
    nombre = f"{evento}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.jpg"
    ruta = os.path.join(CARPETA_EVIDENCIAS, nombre)
    comandos = [
        ["rpicam-still", "-o", ruta, "-t", "500", "--nopreview"],
        ["libcamera-still", "-o", ruta, "-t", "500", "--nopreview"],
        ["fswebcam", "-r", "1280x720", "--no-banner", ruta]
    ]
    for cmd in comandos:
        try:
            res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5)
            if res.returncode == 0 and os.path.exists(ruta):
                print(f"📸 Evidencia guardada: {ruta}")
                return
        except (FileNotFoundError, subprocess.TimeoutExpired):
            continue
    print("⚠️  No se pudo tomar foto (verifica cámara).")


# =====================================================================
# INTERFAZ DE CONSOLA (COMANDOS R, A, C, F, S, T, 0)
# =====================================================================
def mostrar_menu():
    print("\n============================================================")
    print("  [R] Rentar locker        [A] Abrir con QR (Acceso)")
    print("  [C] Confirmar cierre     [F] Finalizar renta y retirar")
    print("  [S] Ver estado actual    [T] Tarar báscula    [0] Salir")
    print("============================================================")


def escuchar_teclado():
    global comando_pendiente, ejecutando
    while ejecutando:
        try:
            entrada = input().strip().upper()
            if entrada in ("R", "A", "C", "F", "S", "T", "0"):
                comando_pendiente = entrada
                if entrada == "0":
                    ejecutando = False
                    break
            elif entrada != "":
                print("⚠️  Comando no válido. Usa: R, A, C, F, S, T o 0.")
        except EOFError:
            break


# =====================================================================
# BUCLE PRINCIPAL DE OPERACIÓN
# =====================================================================
def main():
    global comando_pendiente, ejecutando

    print("============================================================")
    print("         SMART LOCKER INTELIGENTE - RASPBERRY PI 4          ")
    print("============================================================")
    print("Calibrando cero inicial de celda de carga (HX711)...")

    for _ in range(3):
        leer_hx711_g128()
    tara = leer_peso_filtrado(15)
    if tara is None:
        print("❌ Error crítico: El módulo HX711 no responde en GPIO 23/24.")
        GPIO.cleanup()
        return

    print(f"✅ Sistema listo y calibrado (Tara inicial: {tara})")
    mostrar_menu()

    hilo_teclado = threading.Thread(target=escuchar_teclado, daemon=True)
    hilo_teclado.start()

    # Variables de estado
    rentado = False
    armado = False
    esperando_cierre_deposito = False
    puerta_fue_abierta = False
    inicio_renta = 0.0
    peso_inicial = 0.0
    ultimo_aviso_tiempo = 0.0
    alerta_activa = False

    try:
        while ejecutando:
            # 1. Lectura de sensores
            cerrada = puerta_cerrada()
            gramos = obtener_gramos(tara)
            dist_cm = leer_distancia_cm()

            # 2. Procesar comandos del usuario
            if comando_pendiente is not None:
                cmd = comando_pendiente
                comando_pendiente = None

                if cmd == "R":  # INICIAR RENTA
                    if rentado:
                        print("⚠️  El locker ya tiene una renta activa.")
                    elif not cerrada:
                        print("⚠️  Cierra la puerta antes de iniciar una renta.")
                    else:
                        rentado = True
                        armado = False
                        esperando_cierre_deposito = False
                        inicio_renta = time.time()
                        peso_inicial = 0.0
                        set_semaforo(amarillo=True)
                        print("\n✅ RENTA INICIADA. Usa [A] para abrir con QR e ingresar tu paquete.")

                elif cmd == "A":  # ABRIR CON QR
                    if not rentado:
                        print("⚠️  Primero inicia una renta con [R].")
                    elif (time.time() - inicio_renta) > TIEMPO_RENTA_SEG:
                        print("🚫 ACCESO BLOQUEADO: Tiempo de renta excedido. Se requiere pago extra.")
                    else:
                        armado = False
                        esperando_cierre_deposito = True
                        puerta_fue_abierta = False
                        set_semaforo(amarillo=True)
                        print("\n🔓 QR VÁLIDO. Cerrojo abierto. Ingresa/revisa paquete y cierra la puerta...")
                        pulso_apertura()

                elif cmd == "C":  # CONFIRMAR CIERRE Y ARMAR VIGILANCIA
                    if not rentado:
                        print("⚠️  No hay renta activa.")
                    elif not cerrada:
                        print("⚠️  Cierra físicamente la puerta (MC-38) antes de confirmar cierre.")
                    elif gramos > LIMITE_RENTA_GRAMOS:
                        print(f"🚫 SOBREPESO ({gramos} g > {LIMITE_RENTA_GRAMOS} g). Retira carga antes de cerrar.")
                    else:
                        peso_inicial = gramos
                        armado = True
                        esperando_cierre_deposito = False
                        set_semaforo(rojo=True)
                        capturar_evidencia("deposito_armado")
                        print(f"\n🔒 LOCKER ARMADO Y VIGILADO. Peso registrado: {peso_inicial} g | Dist: {dist_cm} cm")
                        if locker_vacio(gramos, dist_cm):
                            print("ℹ️  AVISO: El locker quedó cerrado pero parece vacío.")
                        mostrar_menu()

                elif cmd == "F":  # FINALIZAR RENTA Y RETIRAR
                    if not rentado:
                        print("⚠️  No hay renta activa para finalizar.")
                    else:
                        armado = False
                        print("\n🔓 Cerrojo abierto para RETIRO. Saca tus pertenencias y cierra la puerta...")
                        set_semaforo(amarillo=True)
                        pulso_apertura()

                        # Esperar hasta 10 segundos a que retire y cierre
                        limite_espera = time.time() + 10.0
                        while time.time() < limite_espera:
                            if not puerta_cerrada():
                                puerta_fue_abierta = True
                            elif puerta_fue_abierta and puerta_cerrada():
                                break
                            time.sleep(0.2)

                        time.sleep(0.6)
                        gramos_final = obtener_gramos(tara)
                        dist_final = leer_distancia_cm()

                        if puerta_cerrada() and locker_vacio(gramos_final, dist_final):
                            rentado = False
                            armado = False
                            capturar_evidencia("retiro_finalizado")
                            tara = leer_peso_filtrado(11) or tara
                            set_semaforo(verde=True)
                            print("\n✅ RENTA FINALIZADA. Locker vacío y DISPONIBLE nuevamente.")
                            mostrar_menu()
                        else:
                            print(f"\n⚠️  NO SE PUDO FINALIZAR: Puerta {'CERRADA' if puerta_cerrada() else 'ABIERTA'} | "
                                  f"Peso: {gramos_final} g | Dist: {dist_final} cm.")
                            print("   Retira todos los objetos, cierra la puerta y vuelve a pulsar [F].")

                elif cmd == "S":  # VER ESTADO ACTUAL
                    restante = max(0, int(TIEMPO_RENTA_SEG - (time.time() - inicio_renta))) if rentado else 0
                    print("\n📊 --- ESTADO DEL SMART LOCKER ---")
                    print(f"   • Renta      : {'ACTIVA (' + str(restante) + ' s restantes)' if rentado else 'LIBRE (Disponible)'}")
                    print(f"   • Vigilancia : {'ARMADO' if armado else 'DESARMADO'}")
                    print(f"   • Puerta     : {'CERRADA' if cerrada else 'ABIERTA'}")
                    print(f"   • Peso       : {gramos} g (Inicial: {peso_inicial} g)")
                    print(f"   • Distancia  : {dist_cm} cm")
                    mostrar_menu()

                elif cmd == "T":  # TARAR BÁSCULA
                    if rentado:
                        print("⚠️  No puedes tarar mientras hay una renta activa.")
                    else:
                        tara = leer_peso_filtrado(15) or tara
                        print(f"\n⚖️  Nueva tara calibrada: {tara}")
                        mostrar_menu()

            # 3. Cierre automático al detectar que abrió y cerró tras [A]
            if rentado and esperando_cierre_deposito:
                if not cerrada:
                    puerta_fue_abierta = True
                elif puerta_fue_abierta and cerrada:
                    time.sleep(0.6)
                    gramos_act = obtener_gramos(tara)
                    if gramos_act <= LIMITE_RENTA_GRAMOS:
                        peso_inicial = gramos_act
                        armado = True
                        esperando_cierre_deposito = False
                        capturar_evidencia("cierre_automatico")
                        print(f"\n🔒 Puerta cerrada detectada. Locker ARMADO automáticamente ({peso_inicial} g).")
                        mostrar_menu()
                    else:
                        print(f"\n🚫 SOBREPESO ({gramos_act} g). Abre [A] y retira exceso de carga.")
                        esperando_cierre_deposito = False

            # 4. Supervisión continua de seguridad y semáforo
            if not rentado:
                if not cerrada:
                    set_semaforo(amarillo=True, rojo=True)
                    if not alerta_activa:
                        print("\n🚨 ALERTA: Puerta abierta sin renta activa.")
                        alerta_activa = True
                else:
                    set_semaforo(verde=True)
                    alerta_activa = False
            else:
                transcurrido = time.time() - inicio_renta
                alerta_seguridad = False
                aviso_tiempo = False

                # Revisar tiempo de renta
                if transcurrido > TIEMPO_RENTA_SEG:
                    alerta_seguridad = True
                    if time.time() - ultimo_aviso_tiempo >= 3.0:
                        ultimo_aviso_tiempo = time.time()
                        print("🚨 ALERTA: Tiempo de renta excedido. Se aplica cargo extra.")
                elif transcurrido > (TIEMPO_RENTA_SEG - AVISO_ANTES_SEG):
                    aviso_tiempo = True
                    if time.time() - ultimo_aviso_tiempo >= 5.0:
                        ultimo_aviso_tiempo = time.time()
                        print(f"⏳ AVISO: Quedan {int(TIEMPO_RENTA_SEG - transcurrido)} s de renta.")

                # Revisar sobrepeso
                if gramos > LIMITE_RENTA_GRAMOS:
                    alerta_seguridad = True
                    if not alerta_activa:
                        print(f"🚨 ALERTA: Sobrepeso detectado ({gramos} g).")

                # Vigilancia cuando el locker está cerrado y armado
                if armado:
                    if not cerrada:
                        alerta_seguridad = True
                        if not alerta_activa:
                            print("🚨 ALERTA DE SEGURIDAD: Puerta abierta sin autorización.")
                    if abs(gramos - peso_inicial) > TOLERANCIA_GRAMOS:
                        alerta_seguridad = True
                        if not alerta_activa:
                            print(f"🚨 ALERTA DE SEGURIDAD: Cambio inesperado de peso ({gramos} g vs {peso_inicial} g).")

                alerta_activa = alerta_seguridad

                if alerta_seguridad:
                    set_semaforo(amarillo=True, rojo=True)
                elif armado:
                    set_semaforo(rojo=True)
                elif aviso_tiempo or esperando_cierre_deposito:
                    set_semaforo(amarillo=True)
                else:
                    set_semaforo(amarillo=True)

            time.sleep(0.2)

    except KeyboardInterrupt:
        pass
    finally:
        ejecutando = False
        set_semaforo(False, False, False)
        GPIO.output(PIN_RELE, GPIO.HIGH)
        GPIO.cleanup()
        print("\n🛑 Sistema detenido y pines GPIO liberados.")


if __name__ == "__main__":
    main()