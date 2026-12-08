"""Capa de hardware. No asigna pines por defecto: requiere configuración confirmada."""
import math
import os
import threading
import time
try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

class HardwareError(RuntimeError):
    pass


# Estados internos de presencia. No forman parte del contrato JSON del backend.
PRESENCE_EMPTY = "VACIO"
PRESENCE_OCCUPIED = "OCUPADO"
PRESENCE_INDETERMINADO = "INDETERMINADO"


def _env_float(name, default):
    try:
        return float(os.getenv(name, str(default)))
    except (TypeError, ValueError) as exc:
        raise HardwareError(f"{name} debe ser numérico") from exc


def _env_int(name, default):
    try:
        return int(os.getenv(name, str(default)))
    except (TypeError, ValueError) as exc:
        raise HardwareError(f"{name} debe ser entero") from exc


def _parse_weight_presets(texto):
    """WEIGHT_PRESETS="maleta:2.5,cuaderno:0.6" -> {"maleta": 2.5, "cuaderno": 0.6}."""
    presets = {}
    for trozo in (texto or "").split(","):
        if ":" not in trozo:
            continue
        nombre, valor = trozo.split(":", 1)
        nombre = nombre.strip().lower()
        if not nombre:
            continue
        try:
            kg = float(valor)
        except (TypeError, ValueError):
            continue
        if math.isfinite(kg) and kg > 0:
            presets[nombre] = round(kg, 3)
    return presets


class _HX711Adapter:
    """Adaptador pasivo del HX711; el muestreo lo ejecuta `_SensorSampler`."""

    def __init__(self, dt_pin, sck_pin, input_device, output_device, *, factor, sentido,
                 ruido_raw, tare_samples, median_samples, timeout_seconds,
                 raw_min, raw_max, sample_interval_seconds, stop_event=None):
        if factor <= 0:
            raise HardwareError("HX711_FACTOR debe ser mayor que cero")
        if sentido not in (-1, 1):
            raise HardwareError("HX711_SENTIDO debe ser 1 o -1")
        if ruido_raw < 0:
            raise HardwareError("HX711_RUIDO_RAW no puede ser negativo")
        if tare_samples <= 0 or median_samples <= 0:
            raise HardwareError("Las muestras del HX711 deben ser mayores que cero")
        if timeout_seconds <= 0 or sample_interval_seconds <= 0:
            raise HardwareError("Los tiempos del HX711 deben ser mayores que cero")
        if raw_min >= raw_max:
            raise HardwareError("HX711_RAW_MIN debe ser menor que HX711_RAW_MAX")

        self.factor = factor
        self.sentido = sentido
        self.ruido_raw = ruido_raw
        self.tare_samples = tare_samples
        self.median_samples = median_samples
        self.timeout_seconds = timeout_seconds
        self.raw_min = raw_min
        self.raw_max = raw_max
        self.sample_interval_seconds = sample_interval_seconds

        self.dt = input_device(dt_pin)
        self.sck = output_device(sck_pin, initial_value=False)

        self._stop = stop_event or threading.Event()
        self._lock = threading.Lock()
        self._tare_raw = None
        self._weight_kg = None
        self._closed = False

    def bind_stop_event(self, event):
        self._stop = event

    def close(self):
        if self._closed:
            return
        try:
            self.dt.close()
        finally:
            self.sck.close()
        self._closed = True

    def weight_kg(self):
        with self._lock:
            return self._weight_kg

    def has_tare(self):
        with self._lock:
            return self._tare_raw is not None

    def set_weight_none(self):
        with self._lock:
            self._weight_kg = None

    def _pause(self, seconds):
        """Espera `seconds` o devuelve False si se solicitó detener el muestreador."""
        return not self._stop.wait(seconds)

    def _raw_is_valid(self, raw):
        return raw is not None and self.raw_min < raw < self.raw_max

    def _read_raw_once(self):
        # El HX711 indica disponibilidad con DT en LOW.
        deadline = time.monotonic() + self.timeout_seconds
        while self.dt.is_active:
            if self._stop.is_set() or time.monotonic() >= deadline:
                return None
            self._stop.wait(0.001)

        valor = 0
        for _ in range(24):
            if self._stop.is_set():
                return None
            self.sck.on()
            valor = (valor << 1) & 0xFFFFFF
            self.sck.off()
            if self.dt.is_active:
                valor |= 1

        # Pulso adicional (25º reloj) para seleccionar ganancia 128.
        if self._stop.is_set():
            return None
        self.sck.on()
        self.sck.off()

        if valor & 0x800000:
            valor -= 0x1000000
        return valor

    def _read_filtered_raw(self, samples=None):
        samples = samples or self.median_samples
        datos = []
        intentos = 0
        max_intentos = samples * 3
        while len(datos) < samples and intentos < max_intentos:
            if self._stop.is_set():
                return None
            raw = self._read_raw_once()
            if self._raw_is_valid(raw):
                datos.append(raw)
            intentos += 1
            if not self._pause(0.004):
                return None
        if not datos:
            return None
        datos.sort()
        return datos[len(datos) // 2]

    def _grams_from_raw(self, raw, tara=None):
        if raw is None:
            return None
        with self._lock:
            tara = self._tare_raw if tara is None else tara
        if tara is None:
            return None
        dif = (raw - tara) * self.sentido
        if dif < self.ruido_raw:
            return 0.0
        return round(dif / self.factor, 1)

    def _kg_from_grams(self, grams):
        if grams is None:
            return None
        return round(grams / 1000.0, 4)

    def _kg_from_raw(self, raw):
        return self._kg_from_grams(self._grams_from_raw(raw))

    def _calibrate_tare(self):
        raw = self._read_filtered_raw(self.tare_samples)
        with self._lock:
            self._tare_raw = raw
            self._weight_kg = None
        return raw is not None

    def _refresh_once(self):
        kg = self._kg_from_raw(self._read_filtered_raw())
        with self._lock:
            self._weight_kg = kg
        return kg


class _UltrasonicAdapter:
    """Adaptador pasivo del HC-SR04; distancia en cm con caché y filtrado."""

    def __init__(self, trig_pin, echo_pin, output_device, input_device, *, timeout_seconds,
                 min_distance_cm, max_distance_cm, reference_cm, median_samples,
                 ping_gap_seconds, stop_event=None):
        if timeout_seconds <= 0:
            raise HardwareError("ULTRASONIC_TIMEOUT_SECONDS debe ser mayor que cero")
        if min_distance_cm < 0 or max_distance_cm <= min_distance_cm:
            raise HardwareError("Rango de distancia del HC-SR04 inválido")
        if median_samples <= 0:
            raise HardwareError("ULTRASONIC_MEDIAN_SAMPLES debe ser mayor que cero")
        if ping_gap_seconds < 0:
            raise HardwareError("ULTRASONIC_PING_GAP_SECONDS no puede ser negativo")
        if not min_distance_cm <= reference_cm <= max_distance_cm:
            raise HardwareError("ULTRASONIC_REFERENCE_CM debe estar dentro del rango válido")

        self.timeout_seconds = timeout_seconds
        self.min_distance_cm = min_distance_cm
        self.max_distance_cm = max_distance_cm
        self.reference_cm = reference_cm
        self.median_samples = median_samples
        self.ping_gap_seconds = ping_gap_seconds

        self.trig = output_device(trig_pin, initial_value=False)
        # ECHO llega por un divisor resistivo: la pull-down interna por defecto de
        # gpiozero lo mantiene en LOW y no se detecta ningún flanco. Se deja flotante.
        self.echo = input_device(echo_pin, pull_up=None, active_state=True)

        self._stop = stop_event or threading.Event()
        self._lock = threading.Lock()
        self._distance_cm = None
        self._last_valid_distance_cm = None
        self._closed = False

    def bind_stop_event(self, event):
        self._stop = event

    def close(self):
        if self._closed:
            return
        try:
            self.trig.close()
        finally:
            self.echo.close()
        self._closed = True

    def distance_cm(self):
        with self._lock:
            return self._distance_cm

    def set_distance_none(self):
        with self._lock:
            self._distance_cm = None

    def _pause(self, seconds):
        return not self._stop.wait(seconds)

    def _distance_is_valid(self, distance):
        return distance is not None and self.min_distance_cm <= distance <= self.max_distance_cm

    def _read_once(self):
        if self._stop.is_set():
            return None
        # Pulso TRIG de 10 microsegundos.
        self.trig.on()
        if not self._pause(0.00001):
            self.trig.off()
            return None
        self.trig.off()

        # Espera independiente al flanco de subida.
        # Espera activa (sin dormir): el pulso ECHO dura ~0.06 ms por cm, así que
        # una pausa de 1 ms perdería flancos y anularía las lecturas cercanas.
        deadline = time.monotonic() + self.timeout_seconds
        while not self.echo.is_active:
            if self._stop.is_set() or time.monotonic() >= deadline:
                return None
        t0 = time.monotonic()

        # Espera independiente al flanco de bajada.
        deadline = time.monotonic() + self.timeout_seconds
        while self.echo.is_active:
            if self._stop.is_set() or time.monotonic() >= deadline:
                return None
        t1 = time.monotonic()

        distance = round(((t1 - t0) * 34300) / 2, 1)
        return distance if self._distance_is_valid(distance) else None

    def _read_filtered_distance(self, samples=None):
        samples = samples or self.median_samples
        datos = []
        intentos = 0
        max_intentos = samples * 3
        while len(datos) < samples and intentos < max_intentos:
            if self._stop.is_set():
                return None
            distance = self._read_once()
            if self._distance_is_valid(distance):
                datos.append(distance)
            intentos += 1
            if not self._pause(self.ping_gap_seconds):
                return None
        if not datos:
            return None
        datos.sort()
        return datos[len(datos) // 2]

    def _refresh_once(self):
        distance = self._read_filtered_distance()
        with self._lock:
            if distance is not None:
                self._last_valid_distance_cm = distance
            self._distance_cm = distance
        return distance


class _PresenceTracker:
    """Deriva la presencia de peso, distancia y puerta con confirmación consecutiva.

    No consulta GPIO: recibe las cachés ya muestreadas. Mantiene separados el
    estado confirmado (histéresis) y el estado de la lectura actual.

    ``require_weight=False`` (PRESENCE_REQUIRE_WEIGHT=false) sirve para plantas
    donde el HX711 es inestable: la presencia se decide con distancia + puerta y
    el peso solo se reporta como dato informativo/respaldo.
    """

    def __init__(self, weight_threshold_kg, distance_cm, confirm_samples, *,
                 require_weight=True, weight_max_kg=10.0):
        if not math.isfinite(weight_threshold_kg) or weight_threshold_kg <= 0:
            raise HardwareError("PRESENCE_WEIGHT_THRESHOLD_KG debe ser mayor que cero")
        if not math.isfinite(distance_cm) or distance_cm <= 0:
            raise HardwareError("PRESENCE_DISTANCE_CM debe ser mayor que cero")
        if confirm_samples < 1:
            raise HardwareError("PRESENCE_CONFIRM_SAMPLES debe ser al menos 1")
        if not math.isfinite(weight_max_kg) or weight_max_kg <= weight_threshold_kg:
            raise HardwareError("WEIGHT_MAX_KG debe ser mayor que PRESENCE_WEIGHT_THRESHOLD_KG")
        self.weight_threshold_kg = weight_threshold_kg
        self.weight_max_kg = weight_max_kg
        self.distance_cm = distance_cm
        self.confirm_samples = confirm_samples
        self.require_weight = bool(require_weight)

        self._lock = threading.Lock()
        self._confirmed_state = PRESENCE_INDETERMINADO
        self._candidate_state = None
        self._candidate_count = 0
        self._current_state = PRESENCE_INDETERMINADO
        self._detail = "sin_lecturas"
        self._snapshot = self._build_snapshot(None, None, None)

    def _is_usable_weight(self, weight):
        # Fuera de [0, WEIGHT_MAX_KG] la lectura es implausible (HX711 con
        # descalibración/ruido eléctrico): se descarta, no se publica ni cuenta.
        return (weight is not None and math.isfinite(weight)
                and 0.0 <= weight <= self.weight_max_kg)

    @staticmethod
    def _is_usable_distance(distance):
        return distance is not None and math.isfinite(distance) and distance >= 0.0

    def _build_snapshot(self, weight, distance, door_closed, weight_source=None):
        detected = (False if self._confirmed_state == PRESENCE_EMPTY else
                    True if self._confirmed_state == PRESENCE_OCCUPIED else None)
        return {
            "pesoKg": weight,
            # "sensor" = lectura real del HX711; "respaldo" = peso configurado por objeto.
            "pesoFuente": weight_source,
            "distanciaCm": distance,
            "puertaCerrada": door_closed,
            "estadoPresencia": self._confirmed_state,
            "presenciaDetectada": detected,
            "lecturasValidas": {
                "peso": self._is_usable_weight(weight) and weight_source != "respaldo",
                "distancia": self._is_usable_distance(distance),
                "puerta": door_closed is not None,
            },
            "estadoLectura": self._current_state,
            "detalle": self._detail,
        }

    def _resolve_reported_weight(self, weight, state, fallback_kg):
        """Peso que se publica: el real si es coherente; si no, el de respaldo.

        Devuelve (peso, fuente). En modo con peso no confiable, mientras hay
        objeto se publica el peso configurado para ese objeto cuando el sensor
        no alcanza el umbral (lectura inestable), y el real en caso contrario.
        """
        tiene_respaldo = (fallback_kg is not None and math.isfinite(fallback_kg)
                          and fallback_kg > 0)
        if self._is_usable_weight(weight):
            if not self.require_weight and state == PRESENCE_OCCUPIED and tiene_respaldo \
                    and weight < self.weight_threshold_kg:
                return fallback_kg, "respaldo"
            return weight, "sensor"
        if state == PRESENCE_OCCUPIED and tiene_respaldo:
            return fallback_kg, "respaldo"
        return None, None

    def _evaluate(self, weight, distance, door_closed):
        """Clasifica una lectura. No modifica estado; devuelve (estado, detalle)."""
        peso_valido = self._is_usable_weight(weight)
        dist_valida = self._is_usable_distance(distance)

        if door_closed is None:
            return PRESENCE_INDETERMINADO, "puerta_sin_lectura"
        if not door_closed:
            return PRESENCE_INDETERMINADO, "puerta_abierta"

        peso_ocupado = peso_valido and weight >= self.weight_threshold_kg
        dist_ocupado = dist_valida and distance <= self.distance_cm

        if not self.require_weight:
            # HX711 no confiable: la distancia manda y el peso no se contradice.
            if dist_valida:
                if dist_ocupado:
                    return PRESENCE_OCCUPIED, "distancia_confirma_objeto"
                return PRESENCE_EMPTY, "distancia_confirma_vacio"
            if peso_ocupado:
                return PRESENCE_OCCUPIED, "peso_confirma_objeto"
            if peso_valido:
                return PRESENCE_EMPTY, "peso_confirma_vacio"
            return PRESENCE_INDETERMINADO, "sin_lecturas"

        # Conflicto entre sensores: nunca se usa para confirmar una devolución.
        if peso_ocupado and dist_valida and not dist_ocupado:
            return PRESENCE_INDETERMINADO, "contradiccion_peso_distancia"
        if dist_ocupado and peso_valido and not peso_ocupado:
            return PRESENCE_INDETERMINADO, "contradiccion_peso_distancia"

        if peso_ocupado and dist_ocupado:
            return PRESENCE_OCCUPIED, "peso_y_distancia_confirman_objeto"
        if peso_ocupado:
            return PRESENCE_OCCUPIED, "peso_confirma_objeto"
        if dist_ocupado:
            return PRESENCE_OCCUPIED, "distancia_confirma_objeto"

        # VACÍO exige ambas lecturas válidas: una sola lectura no basta.
        if peso_valido and dist_valida:
            return PRESENCE_EMPTY, "peso_y_distancia_confirman_vacio"
        if not peso_valido and not dist_valida:
            return PRESENCE_INDETERMINADO, "sin_lecturas"
        if not peso_valido:
            return PRESENCE_INDETERMINADO, "peso_no_disponible"
        return PRESENCE_INDETERMINADO, "distancia_no_disponible"

    def update(self, weight, distance, door_closed, weight_fallback=None):
        """Actualiza el estado confirmado con una nueva lectura del muestreador."""
        state, detail = self._evaluate(weight, distance, door_closed)
        peso_publicado, peso_fuente = self._resolve_reported_weight(
            weight, state, weight_fallback)
        with self._lock:
            self._current_state = state
            self._detail = detail
            if state == PRESENCE_INDETERMINADO:
                # Una lectura inválida corta la secuencia, pero no borra el
                # último estado confirmado.
                self._candidate_state = None
                self._candidate_count = 0
            elif state == self._candidate_state:
                self._candidate_count += 1
            else:
                self._candidate_state = state
                self._candidate_count = 1
            if (self._candidate_count >= self.confirm_samples and
                    self._candidate_state is not None):
                self._confirmed_state = self._candidate_state
            self._snapshot = self._build_snapshot(
                peso_publicado, distance, door_closed, peso_fuente)
        return state

    def state(self):
        with self._lock:
            return self._confirmed_state

    def detected(self):
        state = self.state()
        if state == PRESENCE_EMPTY:
            return False
        if state == PRESENCE_OCCUPIED:
            return True
        return None

    def snapshot(self):
        with self._lock:
            return dict(self._snapshot)


class _SensorSampler:
    """Único hilo de muestreo para HX711, HC-SR04 y estado de presencia."""

    def __init__(self, hx711, ultrasonic, interval_seconds, *, door_reader=None,
                 state_updater=None, weight_fallback=None):
        if interval_seconds <= 0:
            raise HardwareError("El intervalo de muestreo debe ser mayor que cero")
        self.hx711 = hx711
        self.ultrasonic = ultrasonic
        self.interval_seconds = interval_seconds
        self.door_reader = door_reader
        self.state_updater = state_updater
        # Proveedor del peso de respaldo (None = no usar respaldo).
        self.weight_fallback = weight_fallback
        self._stop = threading.Event()
        self._thread = None
        self._closed = False
        self.hx711.bind_stop_event(self._stop)
        self.ultrasonic.bind_stop_event(self._stop)

    def start(self):
        if self._closed:
            raise HardwareError("El muestreador ya fue cerrado")
        if self._thread and self._thread.is_alive():
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._run, name="sensor-sampler", daemon=True)
        self._thread.start()

    def stop(self):
        self._stop.set()
        thread = self._thread
        if thread and thread.is_alive() and thread is not threading.current_thread():
            thread.join(timeout=2.0)
        self._closed = True

    def _pause(self, seconds):
        return not self._stop.wait(seconds)

    def _sample_hx711(self):
        try:
            if not self.hx711.has_tare() and not self.hx711._calibrate_tare():
                return
            self.hx711._refresh_once()
        except Exception:
            self.hx711.set_weight_none()

    def _sample_ultrasonic(self):
        try:
            self.ultrasonic._refresh_once()
        except Exception:
            self.ultrasonic.set_distance_none()

    def _sample_presence(self):
        if self.state_updater is None:
            return
        try:
            door_closed = bool(self.door_reader()) if self.door_reader else None
        except Exception:
            door_closed = None
        try:
            respaldo = None
            if self.weight_fallback is not None:
                try:
                    respaldo = self.weight_fallback()
                except Exception:
                    respaldo = None
            # Se usan las cachés ya actualizadas en este ciclo; no se hace GPIO
            # desde los métodos consultados por el agente.
            self.state_updater(
                self.hx711.weight_kg(),
                self.ultrasonic.distance_cm(),
                door_closed,
                weight_fallback=respaldo,
            )
        except Exception:
            # Un fallo al derivar el estado no debe detener el muestreo.
            pass

    def _run(self):
        while not self._stop.is_set():
            # Cada sensor se muestrea por separado: un fallo del HC-SR04 no impide
            # que el HX711 continúe en el siguiente ciclo.
            self._sample_hx711()
            self._sample_ultrasonic()
            self._sample_presence()
            if not self._pause(self.interval_seconds):
                break


class LockerHardware:
    def __init__(self):
        self.simulation = os.getenv("SIMULATION_MODE", "true").lower() == "true"
        self.relay = self.door = self.presence = None
        self.hx711 = self.ultrasonic = self._sampler = None
        # Contingencia para HX711 inestable: 'auto' usa el sensor y cae al peso
        # configurado, 'real' solo el sensor, 'preset' siempre el respaldo.
        self.weight_sensor_mode = os.getenv("WEIGHT_SENSOR_MODE", "auto").strip().lower()
        if self.weight_sensor_mode not in ("auto", "real", "preset"):
            raise HardwareError("WEIGHT_SENSOR_MODE debe ser auto, real o preset")
        self.weight_presets = _parse_weight_presets(os.getenv("WEIGHT_PRESETS", ""))
        self.weight_preset_default_kg = _env_float("WEIGHT_PRESET_DEFAULT_KG", 0.8)
        self._preset_lock = threading.Lock()
        self._peso_respaldo_kg = self.weight_preset_default_kg
        require_weight = os.getenv("PRESENCE_REQUIRE_WEIGHT", "true").lower() == "true"
        if self.weight_sensor_mode == "preset":
            # Sin lectura real no hay peso en el que confiar.
            require_weight = False
        self._presence_tracker = _PresenceTracker(
            weight_threshold_kg=_env_float("PRESENCE_WEIGHT_THRESHOLD_KG", 0.5),
            distance_cm=_env_float("PRESENCE_DISTANCE_CM", 25.0),
            confirm_samples=_env_int("PRESENCE_CONFIRM_SAMPLES", 3),
            require_weight=require_weight,
            weight_max_kg=_env_float("WEIGHT_MAX_KG", 10.0),
        )
        if self.simulation:
            return
        required = [
            "RELAY_GPIO", "DOOR_SENSOR_GPIO",
            "HX711_DT_GPIO", "HX711_SCK_GPIO",
            "ULTRASONIC_TRIG_GPIO", "ULTRASONIC_ECHO_GPIO",
        ]
        missing = [key for key in required if not os.getenv(key, "").strip()]
        if missing:
            raise HardwareError("Faltan pines confirmados: " + ", ".join(missing))
        if os.getenv("RELAY_ACTIVE_HIGH", "false").lower() == "true":
            raise HardwareError("RELAY_ACTIVE_HIGH debe ser false para un relé Active-LOW.")
        if os.getenv("DOOR_CLOSED_ACTIVE_HIGH", "false").lower() == "true":
            raise HardwareError("DOOR_CLOSED_ACTIVE_HIGH debe ser false; MC-38 cerrado es LOW.")
        try:
            from gpiozero import DigitalInputDevice, DigitalOutputDevice
            # Active-LOW: con active_high=False, value=False deja el pin físico en HIGH
            # (cerradura desactivada). La llamada a off() refuerza ese estado.
            self.relay = DigitalOutputDevice(
                int(os.environ["RELAY_GPIO"]),
                active_high=False,
                initial_value=False)
            self.relay.off()
            # MC-38 cerrado = LOW. Con pull_up=True gpiozero ya invierte la lógica
            # (is_active=True cuando el pin está en LOW); pasar active_state junto
            # con pull_up provoca PinInvalidState en hardware real.
            self.door = DigitalInputDevice(
                int(os.environ["DOOR_SENSOR_GPIO"]), pull_up=True)
            # PRESENCE_SENSOR_GPIO queda obsoleto: la presencia se deriva de
            # peso + distancia + puerta. Solo se crea si quedó configurado, para
            # no romper despliegues anteriores; nunca se usa en la decisión.
            legacy_presence_pin = os.getenv("PRESENCE_SENSOR_GPIO", "").strip()
            if legacy_presence_pin:
                self.presence = DigitalInputDevice(
                    int(legacy_presence_pin), pull_up=None,
                    active_state=os.getenv("PRESENCE_ACTIVE_HIGH", "true").lower() == "true")
            self.hx711 = _HX711Adapter(
                int(os.environ["HX711_DT_GPIO"]),
                int(os.environ["HX711_SCK_GPIO"]),
                DigitalInputDevice,
                DigitalOutputDevice,
                factor=_env_float("HX711_FACTOR", 21.5),
                sentido=_env_int("HX711_SENTIDO", 1),
                ruido_raw=_env_int("HX711_RUIDO_RAW", 3000),
                tare_samples=_env_int("HX711_TARE_SAMPLES", 15),
                median_samples=_env_int("HX711_MEDIAN_SAMPLES", 7),
                timeout_seconds=_env_float("HX711_TIMEOUT_SECONDS", 0.4),
                raw_min=_env_int("HX711_RAW_MIN", -8300000),
                raw_max=_env_int("HX711_RAW_MAX", 8300000),
                sample_interval_seconds=_env_float("HX711_SAMPLE_INTERVAL_SECONDS", 0.5),
            )
            self.ultrasonic = _UltrasonicAdapter(
                int(os.environ["ULTRASONIC_TRIG_GPIO"]),
                int(os.environ["ULTRASONIC_ECHO_GPIO"]),
                DigitalOutputDevice,
                DigitalInputDevice,
                timeout_seconds=_env_float("ULTRASONIC_TIMEOUT_SECONDS", 0.04),
                min_distance_cm=_env_float("ULTRASONIC_MIN_DISTANCE_CM", 2.0),
                max_distance_cm=_env_float("ULTRASONIC_MAX_DISTANCE_CM", 400.0),
                reference_cm=_env_float("ULTRASONIC_REFERENCE_CM", 25.0),
                median_samples=_env_int("ULTRASONIC_MEDIAN_SAMPLES", 5),
                ping_gap_seconds=_env_float("ULTRASONIC_PING_GAP_SECONDS", 0.06),
            )
            self._sampler = _SensorSampler(
                self.hx711, self.ultrasonic,
                _env_float("HX711_SAMPLE_INTERVAL_SECONDS", 0.5),
                door_reader=lambda: self.door_closed(),
                state_updater=self._presence_tracker.update,
                weight_fallback=(None if self.weight_sensor_mode == "real"
                                 else self.weight_preset_kg),
            )
            self._sampler.start()
        except Exception as exc:
            # Una inicializacion parcial no debe dejar dispositivos GPIO ni hilos abiertos.
            try:
                self.close()
            except Exception:
                pass
            # Si el GPIO quedo ocupado (caso visto en campo), liberar como en PruebaTODO.py.
            self._cleanup_gpio_best_effort()
            raise HardwareError(f"No se pudo inicializar GPIO: {exc}") from exc

    def weight_preset_kg(self):
        """Peso de respaldo vigente para el objeto en curso."""
        with self._preset_lock:
            return self._peso_respaldo_kg

    def set_weight_preset(self, objeto=None, peso_kg=None):
        """Fija el peso de respaldo: explícito (peso_kg) o por objeto (WEIGHT_PRESETS).

        Devuelve el peso aplicado. Se puede cambiar en caliente desde un comando
        (Datos["objeto"] o Datos["pesoKg"]) sin reiniciar el agente.
        """
        kg = None
        if peso_kg is not None:
            try:
                kg = float(peso_kg)
            except (TypeError, ValueError):
                kg = None
        if kg is None or not math.isfinite(kg) or kg <= 0:
            nombre = str(objeto).strip().lower() if objeto is not None else ""
            kg = self.weight_presets.get(nombre, self.weight_preset_default_kg)
        kg = round(float(kg), 3)
        with self._preset_lock:
            self._peso_respaldo_kg = kg
        return kg

    def door_closed_real(self):
        """Lectura real del sensor magnetico (sin forzar)."""
        if self.simulation:
            return True
        if not self.door:
            return True
        return bool(self.door.is_active)

    def door_closed(self):
        """Estado reportado. DOOR_FORCE_CLOSED evita que un sensor inestable trabe el sistema."""
        if self.simulation:
            return True
        if os.getenv("DOOR_FORCE_CLOSED", "false").lower() == "true":
            return True
        return bool(self.door.is_active)

    def presence_state(self):
        """Estado confirmado: VACIO, OCUPADO o INDETERMINADO."""
        if self.simulation or self._presence_tracker is None:
            return PRESENCE_INDETERMINADO
        return self._presence_tracker.state()

    def presence_detected(self):
        """False = vacío, True = ocupado, None = indeterminado."""
        state = self.presence_state()
        if state == PRESENCE_EMPTY:
            return False
        if state == PRESENCE_OCCUPIED:
            return True
        return None

    def snapshot(self):
        """Lecturas en caché y estado derivado, sin acceso a GPIO."""
        if self.simulation or self._presence_tracker is None:
            return {
                "pesoKg": None,
                "pesoFuente": None,
                "distanciaCm": None,
                "puertaCerrada": None,
                "estadoPresencia": PRESENCE_INDETERMINADO,
                "presenciaDetectada": None,
                "lecturasValidas": {"peso": False, "distancia": False, "puerta": False},
                "estadoLectura": PRESENCE_INDETERMINADO,
                "detalle": "simulacion_sin_sensores",
            }
        return self._presence_tracker.snapshot()

    def weight_kg(self):
        # Caché del muestreador HX711. Sin lectura válida se devuelve None.
        if self.simulation or self.hx711 is None:
            return None
        return self.hx711.weight_kg()

    def distance_cm(self):
        # Caché del muestreador HC-SR04. Sin lectura válida se devuelve None.
        if self.simulation or self.ultrasonic is None:
            return None
        return self.ultrasonic.distance_cm()

    def open_locker(self):
        if self.simulation:
            print("[SIMULACION] Activacion logica de apertura")
            return True
        # Siempre se envia la señal al rele (a peticion del flujo de operacion).
        # El sensor magnetico puede leerse en logs, pero no bloquea la apertura.
        pulse = float(os.getenv("RELAY_PULSE_SECONDS", "1.0"))
        if not 0.1 <= pulse <= 3.0:
            raise HardwareError("RELAY_PULSE_SECONDS debe estar entre 0.1 y 3 segundos")
        try:
            self.relay.on()
            time.sleep(pulse)
        finally:
            self.relay.off()
        # Con sensor no confiable se omite confirmacion post-apertura.
        if os.getenv("REQUIRE_DOOR_CONFIRMATION", "true").lower() != "true":
            return True
        deadline = time.monotonic() + float(os.getenv("DOOR_CONFIRM_TIMEOUT_SECONDS", "5"))
        while time.monotonic() < deadline:
            if not self.door_closed_real():
                return True
            time.sleep(0.1)
        raise HardwareError("No se confirmo la apertura mediante el sensor de puerta")

    def _cleanup_gpio_best_effort(self):
        """Libera GPIOs (equivalente a GPIO.cleanup() de PruebaTODO.py) sin tumbar el agente."""
        try:
            import RPi.GPIO as GPIO
            GPIO.setwarnings(False)
            try:
                GPIO.setmode(GPIO.BCM)
            except Exception:
                pass
            GPIO.cleanup()
        except Exception:
            pass
    def close(self):
        try:
            if self.relay:
                self.relay.off()
        finally:
            if self._sampler:
                try:
                    self._sampler.stop()
                except Exception:
                    pass
            for adapter in (self.hx711, self.ultrasonic):
                if adapter:
                    try:
                        adapter.close()
                    except Exception:
                        pass
            for device in (self.relay, self.door, self.presence):
                if device:
                    try:
                        device.close()
                    except Exception:
                        pass
            # Liberar GPIO al cerrar (evita "GPIO busy" en el siguiente arranque, como PruebaTODO.py).
            self._cleanup_gpio_best_effort()
