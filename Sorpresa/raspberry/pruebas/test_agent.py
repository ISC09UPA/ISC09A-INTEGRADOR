import json, os, shutil, sqlite3, sys, tempfile, time, types, unittest
from unittest.mock import patch
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # carpeta raspberry
import device_agent
import hardware
from device_agent import CommandStore, HardwareError, MemoryEventPublisher


class FakeOutputDevice:
    created = []

    def __init__(self, pin, active_high=True, initial_value=None):
        self.pin_number = pin
        self.active_high = active_high
        self.initial_value = initial_value
        self._value = None
        self.pin_state = False
        self.function = "output"
        self.closed = False
        self.on_calls = 0
        self.off_calls = 0
        FakeOutputDevice.created.append(self)
        if initial_value is not None:
            self.value = initial_value

    @property
    def value(self):
        return self._value

    @value.setter
    def value(self, value):
        self._value = bool(value)
        self.pin_state = (self._value == self.active_high)

    def on(self):
        self.on_calls += 1
        self.value = True

    def off(self):
        self.off_calls += 1
        self.value = False

    def close(self):
        self.closed = True
        self.function = "input"


class FakeInputDevice:
    created = []

    def __init__(self, pin, pull_up=False, active_state=None):
        # Igual que gpiozero: con resistencia interna (pull_up True/False) no se
        # permite fijar active_state.
        if pull_up is not None and active_state is not None:
            raise ValueError("Pin is not floating, but active_state is not None")
        self.pin_number = pin
        self.pull_up = pull_up
        self.active_state = active_state
        self.levels = []
        self.default_level = False
        self.read_count = 0
        self.closed = False
        FakeInputDevice.created.append(self)

    @property
    def is_active(self):
        self.read_count += 1
        if self.levels:
            return bool(self.levels.pop(0))
        return bool(self.default_level)

    def close(self):
        self.closed = True


class Clock:
    def __init__(self, value=0.0):
        self.value = value

    def __call__(self):
        return self.value

    def advance(self, seconds):
        self.value += seconds


class ClockEcho(FakeInputDevice):
    """ECHO falso que avanza un reloj inyectado en cada lectura."""

    def __init__(self, pin, clock, steps=None, default_level=False, default_dt=0.0):
        super().__init__(pin)
        self.clock = clock
        self.steps = list(steps or [])
        self.default_level = default_level
        self.default_dt = default_dt

    @property
    def is_active(self):
        self.read_count += 1
        if self.steps:
            level, dt = self.steps.pop(0)
        else:
            level, dt = self.default_level, self.default_dt
        self.clock.advance(dt)
        return bool(level)


REAL_ENV = {
    "SIMULATION_MODE": "false",
    "RELAY_GPIO": "22",
    "DOOR_SENSOR_GPIO": "17",
    "PRESENCE_SENSOR_GPIO": "26",
    "RELAY_ACTIVE_HIGH": "false",
    "DOOR_CLOSED_ACTIVE_HIGH": "false",
    "PRESENCE_ACTIVE_HIGH": "true",
    "RELAY_PULSE_SECONDS": "0.1",
    "DOOR_CONFIRM_TIMEOUT_SECONDS": "1",
    "HX711_DT_GPIO": "23",
    "HX711_SCK_GPIO": "24",
    "HX711_FACTOR": "21.5",
    "HX711_SENTIDO": "1",
    "HX711_RUIDO_RAW": "3000",
    "HX711_TARE_SAMPLES": "15",
    "HX711_MEDIAN_SAMPLES": "7",
    "HX711_TIMEOUT_SECONDS": "0.01",
    "HX711_RAW_MIN": "-8300000",
    "HX711_RAW_MAX": "8300000",
    "HX711_SAMPLE_INTERVAL_SECONDS": "0.01",
    "ULTRASONIC_TRIG_GPIO": "27",
    "ULTRASONIC_ECHO_GPIO": "13",
    "ULTRASONIC_TIMEOUT_SECONDS": "0.04",
    "ULTRASONIC_MIN_DISTANCE_CM": "2.0",
    "ULTRASONIC_MAX_DISTANCE_CM": "400.0",
    "ULTRASONIC_REFERENCE_CM": "25.0",
    "ULTRASONIC_MEDIAN_SAMPLES": "5",
    "ULTRASONIC_PING_GAP_SECONDS": "0.001",
    "PRESENCE_WEIGHT_THRESHOLD_KG": "0.5",
    "PRESENCE_DISTANCE_CM": "25.0",
    "PRESENCE_CONFIRM_SAMPLES": "3",
}


def _reset_fakes():
    FakeOutputDevice.created = []
    FakeInputDevice.created = []


def _fake_gpiozero():
    module = types.ModuleType("gpiozero")
    module.DigitalOutputDevice = FakeOutputDevice
    module.DigitalInputDevice = FakeInputDevice
    return module


def _bits24(value):
    value &= 0xFFFFFF
    return [1 if (value >> bit) & 1 else 0 for bit in range(23, -1, -1)]


def _echo_steps(distance_cm, samples=1):
    elapsed = (distance_cm * 2.0) / 34300.0
    steps = []
    for _ in range(samples):
        steps.extend([(False, 0.0), (True, 0.0), (True, 0.0), (False, elapsed)])
    return steps


def _new_adapter(levels=None, **overrides):
    dt = FakeInputDevice(23)
    dt.levels = list(levels or [])
    sck = FakeOutputDevice(24)
    params = dict(
        factor=21.5,
        sentido=1,
        ruido_raw=3000,
        tare_samples=15,
        median_samples=7,
        timeout_seconds=0.01,
        raw_min=-8300000,
        raw_max=8300000,
        sample_interval_seconds=0.01,
    )
    params.update(overrides)
    adapter = hardware._HX711Adapter(
        23, 24,
        lambda pin: dt,
        lambda pin, **kwargs: sck,
        **params,
    )
    return adapter, dt, sck


def _new_ultrasonic(echo=None, **overrides):
    trig = FakeOutputDevice(27)
    echo_device = echo if echo is not None else FakeInputDevice(13)
    params = dict(
        timeout_seconds=0.04,
        min_distance_cm=2.0,
        max_distance_cm=400.0,
        reference_cm=25.0,
        median_samples=5,
        ping_gap_seconds=0.0,
    )
    params.update(overrides)
    adapter = hardware._UltrasonicAdapter(
        27, 13,
        lambda pin, **kwargs: trig,
        lambda pin, **kwargs: echo_device,
        **params,
    )
    return adapter, trig, echo_device


def _new_tracker(**overrides):
    params = dict(weight_threshold_kg=0.5, distance_cm=25.0, confirm_samples=3)
    params.update(overrides)
    return hardware._PresenceTracker(**params)


def _feed(tracker, weight, distance, door_closed=True, times=1):
    for _ in range(times):
        tracker.update(weight, distance, door_closed)


class AgentContractTests(unittest.TestCase):
    def test_store_is_idempotent(self):
        with tempfile.TemporaryDirectory() as d:
            store = CommandStore(os.path.join(d, 'state.db'))
            try:
                event = {'eventId':'evt-1','commandId':'cmd-1','tipo':'ComandoEjecutado'}
                store.put('cmd-1', event)
                self.assertEqual(store.get('cmd-1'), event)
                self.assertIsNone(store.get('cmd-2'))
                # Repetir el mismo commandId mantiene una única entrada con el mismo evento.
                store.put('cmd-1', event)
                self.assertEqual(store.get('cmd-1'), event)
            finally:
                # SQLite debe cerrarse antes de que Windows elimine el directorio temporal.
                store.close()
                store = None

    def test_confirmation_contract_keys(self):
        command = {'commandId':'cmd-1','accion':'Abrir','lockerCodigo':'L-01'}
        # Validación del contrato JSON que el backend espera.
        payload = {'eventId':'evt-1','commandId':command['commandId'],'lockerCodigo':command['lockerCodigo'],
                   'tipo':'ComandoEjecutado','timestampUtc':'2026-11-27T00:00:00Z',
                   'puertaCerrada':False,'detalle':'Apertura confirmada'}
        required = {'eventId','commandId','lockerCodigo','tipo'}
        self.assertTrue(required.issubset(payload))
        self.assertEqual(json.loads(json.dumps(payload))['tipo'], 'ComandoEjecutado')


class HX711UnitTests(unittest.TestCase):
    def test_raw_to_grams_and_kg_with_tare(self):
        adapter, _, _ = _new_adapter()
        adapter._tare_raw = 1000
        raw = 1000 + (1000 * adapter.factor)
        self.assertEqual(adapter._grams_from_raw(raw), 1000.0)
        self.assertEqual(adapter._kg_from_grams(1000.0), 1.0)
        self.assertEqual(adapter._kg_from_raw(raw), 1.0)

    def test_noise_below_threshold_is_zero(self):
        adapter, _, _ = _new_adapter()
        adapter._tare_raw = 1000
        self.assertEqual(adapter._grams_from_raw(1000 + 2999), 0.0)
        self.assertEqual(adapter._kg_from_raw(1000 + 2999), 0.0)
        self.assertEqual(adapter._grams_from_raw(999), 0.0)

    def test_negative_raw_is_signed_and_gain_128_clock_is_sent(self):
        adapter, _, sck = _new_adapter([False] + _bits24(22500))
        self.assertEqual(adapter._read_raw_once(), 22500)
        self.assertEqual(sck.on_calls, 25)
        self.assertEqual(sck.off_calls, 25)
        self.assertFalse(sck.pin_state)

        negative, _, _ = _new_adapter([False] + _bits24(-5))
        self.assertEqual(negative._read_raw_once(), -5)

    def test_timeout_returns_none(self):
        adapter, dt, _ = _new_adapter()
        dt.default_level = True
        started = time.monotonic()
        self.assertIsNone(adapter._read_raw_once())
        self.assertLess(time.monotonic() - started, 0.2)

    def test_out_of_range_raw_is_rejected(self):
        raw = 0x7FFFFF  # 8388607, fuera del rango válido.
        adapter, dt, _ = _new_adapter([False] + _bits24(raw))
        dt.default_level = True
        self.assertEqual(adapter._read_raw_once(), raw)
        self.assertFalse(adapter._raw_is_valid(raw))
        self.assertIsNone(adapter._read_filtered_raw(samples=1))

    def test_median_and_max_attempts(self):
        adapter, _, _ = _new_adapter()
        with patch.object(adapter, "_read_raw_once", side_effect=[10, 30, 20]):
            self.assertEqual(adapter._read_filtered_raw(samples=3), 20)

        adapter, _, _ = _new_adapter()
        with patch.object(adapter, "_read_raw_once", return_value=None) as read:
            self.assertIsNone(adapter._read_filtered_raw(samples=7))
            self.assertEqual(read.call_count, 21)

    def test_tare_uses_15_samples_and_applies_to_kg(self):
        adapter, _, _ = _new_adapter()
        with patch.object(adapter, "_read_filtered_raw", side_effect=[1000, 22500]) as read:
            self.assertTrue(adapter._calibrate_tare())
            read.assert_any_call(15)
            self.assertIsNone(adapter.weight_kg())
            self.assertEqual(adapter._refresh_once(), 1.0)
            self.assertEqual(adapter.weight_kg(), 1.0)

    def test_no_valid_reading_is_none(self):
        adapter, _, _ = _new_adapter()
        adapter._tare_raw = 1000
        with patch.object(adapter, "_read_filtered_raw", return_value=None):
            self.assertIsNone(adapter._refresh_once())
            self.assertIsNone(adapter.weight_kg())


class UltrasonicUnitTests(unittest.TestCase):
    def test_trig_pulse_and_time_to_cm(self):
        clock = Clock()
        echo = ClockEcho(13, clock, _echo_steps(171.5))
        adapter, trig, _ = _new_ultrasonic(echo)
        with patch.object(hardware.time, "monotonic", clock):
            self.assertEqual(adapter._read_once(), 171.5)
        self.assertEqual(trig.on_calls, 1)
        self.assertEqual(trig.off_calls, 1)
        self.assertFalse(trig.value)
        self.assertFalse(trig.pin_state)

    def test_timeout_waiting_rising_edge(self):
        clock = Clock()
        echo = ClockEcho(13, clock, default_level=False, default_dt=0.01)
        adapter, _, _ = _new_ultrasonic(echo)
        with patch.object(hardware.time, "monotonic", clock):
            self.assertIsNone(adapter._read_once())

    def test_timeout_waiting_falling_edge(self):
        clock = Clock()
        steps = [(False, 0.0), (True, 0.0)] + [(True, 0.01)] * 10
        echo = ClockEcho(13, clock, steps)
        adapter, _, _ = _new_ultrasonic(echo)
        with patch.object(hardware.time, "monotonic", clock):
            self.assertIsNone(adapter._read_once())

    def test_out_of_range_and_invalid_are_rejected(self):
        clock = Clock()
        echo = ClockEcho(13, clock, _echo_steps(500.0))
        adapter, _, _ = _new_ultrasonic(echo)
        with patch.object(hardware.time, "monotonic", clock):
            self.assertIsNone(adapter._read_once())
        self.assertFalse(adapter._distance_is_valid(500.0))
        self.assertFalse(adapter._distance_is_valid(None))
        self.assertTrue(adapter._distance_is_valid(25.0))

    def test_median_filter(self):
        adapter, _, _ = _new_ultrasonic()
        with patch.object(adapter, "_read_once", side_effect=[100, 300, 200]):
            self.assertEqual(adapter._read_filtered_distance(samples=3), 200)

    def test_invalid_readings_are_discarded_and_valid_median_kept(self):
        adapter, _, _ = _new_ultrasonic()
        readings = [None, 500, 150, 160, 155] + [None] * 10
        with patch.object(adapter, "_read_once", side_effect=readings):
            self.assertEqual(adapter._read_filtered_distance(samples=5), 155)

    def test_cache_last_valid_and_clear_on_invalid(self):
        adapter, _, _ = _new_ultrasonic()
        self.assertIsNone(adapter.distance_cm())
        with patch.object(adapter, "_read_once", return_value=180.0):
            self.assertEqual(adapter._refresh_once(), 180.0)
        self.assertEqual(adapter.distance_cm(), 180.0)
        with patch.object(adapter, "_read_once", return_value=None):
            self.assertIsNone(adapter._refresh_once())
        self.assertIsNone(adapter.distance_cm())
        self.assertEqual(adapter._last_valid_distance_cm, 180.0)


class SamplerIsolationTests(unittest.TestCase):
    def test_ultrasonic_error_does_not_stop_hx711_sampling(self):
        class StubHX:
            def __init__(self):
                self.calls = 0

            def bind_stop_event(self, event):
                self.stop = event

            def has_tare(self):
                return True

            def _calibrate_tare(self):
                return True

            def _refresh_once(self):
                self.calls += 1

            def set_weight_none(self):
                self.cleared = True

        class StubUltrasonic:
            def __init__(self):
                self.calls = 0
                self.cleared = False

            def bind_stop_event(self, event):
                self.stop = event

            def _refresh_once(self):
                self.calls += 1
                raise RuntimeError("fallo simulado del HC-SR04")

            def set_distance_none(self):
                self.cleared = True

        hx = StubHX()
        ultrasonic = StubUltrasonic()
        sampler = hardware._SensorSampler(hx, ultrasonic, 0.001)
        sampler.start()
        try:
            deadline = time.monotonic() + 1.0
            while hx.calls < 5 and time.monotonic() < deadline:
                time.sleep(0.005)
            self.assertGreaterEqual(hx.calls, 5)
            self.assertGreaterEqual(ultrasonic.calls, 1)
            self.assertTrue(ultrasonic.cleared)
        finally:
            sampler.stop()
        self.assertFalse(sampler._thread.is_alive())


class PresenceDerivationTests(unittest.TestCase):
    def test_empty_when_weight_and_distance_valid(self):
        tracker = _new_tracker()
        _feed(tracker, 0.1, 100.0, True, times=3)
        self.assertEqual(tracker.state(), hardware.PRESENCE_EMPTY)
        self.assertIs(tracker.detected(), False)
        snap = tracker.snapshot()
        self.assertEqual(snap["pesoKg"], 0.1)
        self.assertEqual(snap["distanciaCm"], 100.0)
        self.assertTrue(snap["puertaCerrada"])
        self.assertEqual(snap["estadoPresencia"], "VACIO")
        self.assertIs(snap["presenciaDetectada"], False)
        self.assertEqual(snap["estadoLectura"], "VACIO")
        self.assertTrue(all(snap["lecturasValidas"].values()))

    def test_occupied_by_weight(self):
        tracker = _new_tracker()
        # Sin distancia válida, el peso basta para confirmar objeto.
        _feed(tracker, 0.8, None, True, times=3)
        self.assertEqual(tracker.state(), hardware.PRESENCE_OCCUPIED)
        self.assertIs(tracker.detected(), True)
        self.assertEqual(tracker.snapshot()["detalle"], "peso_confirma_objeto")

    def test_occupied_by_distance(self):
        tracker = _new_tracker()
        # Sin peso válido, la distancia basta para confirmar objeto.
        _feed(tracker, None, 10.0, True, times=3)
        self.assertEqual(tracker.state(), hardware.PRESENCE_OCCUPIED)
        self.assertIs(tracker.detected(), True)
        self.assertEqual(tracker.snapshot()["detalle"], "distancia_confirma_objeto")

    def test_occupied_when_both_sensors_agree(self):
        tracker = _new_tracker()
        _feed(tracker, 1.2, 15.0, True, times=3)
        self.assertEqual(tracker.state(), hardware.PRESENCE_OCCUPIED)
        self.assertEqual(tracker.snapshot()["detalle"], "peso_y_distancia_confirman_objeto")

    def test_contradictory_sensors_are_indeterminate(self):
        for weight, distance in [(0.8, 100.0), (0.1, 10.0)]:
            tracker = _new_tracker()
            _feed(tracker, weight, distance, True, times=5)
            self.assertEqual(tracker.state(), hardware.PRESENCE_INDETERMINADO)
            self.assertIsNone(tracker.detected())
            self.assertEqual(tracker.snapshot()["detalle"], "contradiccion_peso_distancia")

    def test_door_open_is_indeterminate(self):
        tracker = _new_tracker()
        _feed(tracker, 0.8, 10.0, False, times=5)
        self.assertEqual(tracker.state(), hardware.PRESENCE_INDETERMINADO)
        self.assertIsNone(tracker.detected())
        self.assertEqual(tracker.snapshot()["detalle"], "puerta_abierta")
        # La lectura de puerta es válida; lo que invalida el estado es que está abierta.
        self.assertTrue(tracker.snapshot()["lecturasValidas"]["puerta"])

        without_door = _new_tracker()
        _feed(without_door, 0.8, 10.0, None, times=5)
        self.assertEqual(without_door.state(), hardware.PRESENCE_INDETERMINADO)
        self.assertEqual(without_door.snapshot()["detalle"], "puerta_sin_lectura")

    def test_weight_none_is_indeterminate(self):
        tracker = _new_tracker()
        _feed(tracker, None, 100.0, True, times=5)
        self.assertEqual(tracker.state(), hardware.PRESENCE_INDETERMINADO)
        self.assertIsNone(tracker.detected())
        self.assertEqual(tracker.snapshot()["detalle"], "peso_no_disponible")
        self.assertFalse(tracker.snapshot()["lecturasValidas"]["peso"])

    def test_distance_none_is_indeterminate(self):
        tracker = _new_tracker()
        _feed(tracker, 0.1, None, True, times=5)
        self.assertEqual(tracker.state(), hardware.PRESENCE_INDETERMINADO)
        self.assertIsNone(tracker.detected())
        self.assertEqual(tracker.snapshot()["detalle"], "distancia_no_disponible")
        self.assertFalse(tracker.snapshot()["lecturasValidas"]["distancia"])

    def test_both_sensors_missing_is_indeterminate(self):
        tracker = _new_tracker()
        _feed(tracker, None, None, True, times=5)
        self.assertEqual(tracker.state(), hardware.PRESENCE_INDETERMINADO)
        self.assertIsNone(tracker.detected())
        self.assertEqual(tracker.snapshot()["detalle"], "sin_lecturas")
        valid = tracker.snapshot()["lecturasValidas"]
        self.assertFalse(valid["peso"])
        self.assertFalse(valid["distancia"])
        self.assertTrue(valid["puerta"])

    def test_confirmation_after_three_consecutive_samples(self):
        tracker = _new_tracker()
        _feed(tracker, 0.1, 100.0, True, times=2)
        self.assertEqual(tracker.state(), hardware.PRESENCE_INDETERMINADO)
        self.assertIsNone(tracker.detected())
        tracker.update(0.1, 100.0, True)
        self.assertEqual(tracker.state(), hardware.PRESENCE_EMPTY)
        self.assertIs(tracker.detected(), False)

    def test_invalid_reading_resets_sequence(self):
        tracker = _new_tracker()
        _feed(tracker, 0.1, 100.0, True, times=2)
        tracker.update(0.1, 100.0, False)  # puerta abierta interrumpe la secuencia
        _feed(tracker, 0.1, 100.0, True, times=2)
        self.assertEqual(tracker.state(), hardware.PRESENCE_INDETERMINADO)
        tracker.update(0.1, 100.0, True)
        self.assertEqual(tracker.state(), hardware.PRESENCE_EMPTY)

    def test_confirmed_state_survives_current_invalid_reading(self):
        tracker = _new_tracker()
        _feed(tracker, None, 10.0, True, times=3)
        self.assertEqual(tracker.state(), hardware.PRESENCE_OCCUPIED)
        tracker.update(None, None, True)
        snap = tracker.snapshot()
        # Estado confirmado y lectura actual son conceptos distintos.
        self.assertEqual(snap["estadoPresencia"], "OCUPADO")
        self.assertIs(snap["presenciaDetectada"], True)
        self.assertEqual(snap["estadoLectura"], "INDETERMINADO")
        self.assertEqual(snap["detalle"], "sin_lecturas")
        self.assertFalse(snap["lecturasValidas"]["peso"])
        self.assertFalse(snap["lecturasValidas"]["distancia"])
        self.assertNotEqual(snap["estadoPresencia"], snap["estadoLectura"])

    def test_prevents_rapid_alternation(self):
        tracker = _new_tracker()
        _feed(tracker, 0.1, 100.0, True, times=3)
        self.assertEqual(tracker.state(), hardware.PRESENCE_EMPTY)
        # Una lectura aislada de objeto no cambia el estado confirmado.
        tracker.update(None, 10.0, True)
        self.assertEqual(tracker.state(), hardware.PRESENCE_EMPTY)
        _feed(tracker, 0.1, 100.0, True, times=2)
        self.assertEqual(tracker.state(), hardware.PRESENCE_EMPTY)

        alternante = _new_tracker()
        for index in range(12):
            if index % 2:
                alternante.update(None, 10.0, True)
            else:
                alternante.update(0.1, 100.0, True)
        self.assertEqual(alternante.state(), hardware.PRESENCE_INDETERMINADO)
        self.assertIsNone(alternante.detected())

    def test_non_finite_and_negative_readings_are_invalid(self):
        tracker = _new_tracker()
        tracker.update(float("nan"), 10.0, True)
        self.assertFalse(tracker.snapshot()["lecturasValidas"]["peso"])
        tracker.update(0.1, -1.0, True)
        self.assertFalse(tracker.snapshot()["lecturasValidas"]["distancia"])
        self.assertEqual(tracker.snapshot()["estadoLectura"], hardware.PRESENCE_INDETERMINADO)
        self.assertEqual(tracker.state(), hardware.PRESENCE_INDETERMINADO)

    def test_custom_confirm_samples(self):
        tracker = _new_tracker(confirm_samples=2)
        _feed(tracker, 0.8, None, True, times=2)
        self.assertEqual(tracker.state(), hardware.PRESENCE_OCCUPIED)


class HX711IntegrationTests(unittest.TestCase):
    def _start_hardware(self):
        _reset_fakes()
        with patch.dict(os.environ, REAL_ENV, clear=False), \
             patch.dict(sys.modules, {"gpiozero": _fake_gpiozero()}):
            return hardware.LockerHardware()

    def _wait_for_weight(self, hw):
        deadline = time.monotonic() + 3.0
        while hw.weight_kg() is None and time.monotonic() < deadline:
            time.sleep(0.005)
        self.assertIsNotNone(hw.weight_kg())

    def test_simulation_mode_does_not_import_gpio(self):
        _reset_fakes()
        with patch.dict(os.environ, {"SIMULATION_MODE": "true"}, clear=False), \
             patch.dict(sys.modules, {"gpiozero": None}):
            hw = hardware.LockerHardware()
            self.assertTrue(hw.simulation)
            self.assertIsNone(hw.hx711)
            self.assertIsNone(hw.ultrasonic)
            self.assertIsNone(hw._sampler)
            self.assertIsNone(hw.weight_kg())
            self.assertIsNone(hw.distance_cm())
            self.assertEqual(hw.presence_state(), hardware.PRESENCE_INDETERMINADO)
            self.assertIsNone(hw.presence_detected())
            snap = hw.snapshot()
            self.assertEqual(snap["estadoPresencia"], "INDETERMINADO")
            self.assertIsNone(snap["presenciaDetectada"])
            self.assertFalse(any(snap["lecturasValidas"].values()))
            self.assertEqual(snap["detalle"], "simulacion_sin_sensores")
            self.assertTrue(hw.open_locker())
            hw.close()
        self.assertEqual(FakeOutputDevice.created, [])
        self.assertEqual(FakeInputDevice.created, [])

    def test_non_simulation_initializes_pins_and_background_sampler(self):
        hw = self._start_hardware()
        try:
            relay, sck, trig = FakeOutputDevice.created
            door, presence, dt, echo = FakeInputDevice.created
            self.assertEqual(relay.pin_number, 22)
            self.assertFalse(relay.active_high)
            self.assertFalse(relay.value)
            self.assertIs(relay.pin_state, True)
            self.assertEqual(door.pin_number, 17)
            self.assertTrue(door.pull_up)
            self.assertIsNone(door.active_state)
            self.assertEqual(presence.pin_number, 26)
            self.assertEqual(dt.pin_number, 23)
            self.assertEqual(sck.pin_number, 24)
            self.assertEqual(trig.pin_number, 27)
            self.assertEqual(echo.pin_number, 13)
            self.assertIsNone(echo.pull_up)
            self.assertTrue(echo.active_state)
            self._wait_for_weight(hw)
            # ECHO sin flancos no debe inventar una distancia.
            self.assertIsNone(hw.distance_cm())
            self.assertIsNotNone(hw._sampler._thread)
        finally:
            hw.close()

    def test_close_stops_sampler_and_releases_resources(self):
        hw = self._start_hardware()
        self._wait_for_weight(hw)
        thread = hw._sampler._thread
        hw.close()
        self.assertFalse(thread.is_alive())
        self.assertTrue(hw.hx711.dt.closed)
        self.assertTrue(hw.hx711.sck.closed)
        self.assertTrue(hw.ultrasonic.trig.closed)
        self.assertTrue(hw.ultrasonic.echo.closed)
        self.assertTrue(FakeOutputDevice.created[0].closed)
        snapshot_after_close = hw.snapshot()
        time.sleep(0.05)
        # Sin hilo activo, el estado derivado queda congelado.
        self.assertEqual(hw.snapshot(), snapshot_after_close)
        hw.close()

    def test_sampler_updates_presence_from_cached_readings(self):
        hw = self._start_hardware()
        try:
            door = FakeInputDevice.created[0]
            door.default_level = True  # MC-38 cerrado
            # Se parchea el filtro, no _refresh_once: este último es el que
            # escribe la caché que consume la derivación de presencia.
            with patch.object(hw.ultrasonic, "_read_filtered_distance", return_value=100.0):
                deadline = time.monotonic() + 3.0
                while (hw.presence_state() != hardware.PRESENCE_EMPTY and
                       time.monotonic() < deadline):
                    time.sleep(0.005)
                self.assertEqual(hw.presence_state(), hardware.PRESENCE_EMPTY)
                self.assertIs(hw.presence_detected(), False)
                snap = hw.snapshot()
                self.assertEqual(snap["pesoKg"], 0.0)
                self.assertEqual(snap["distanciaCm"], 100.0)
                self.assertTrue(snap["puertaCerrada"])
                self.assertTrue(all(snap["lecturasValidas"].values()))
        finally:
            hw.close()

    def test_relay_and_door_behavior_preserved_with_mocks(self):
        hw = self._start_hardware()
        relay = FakeOutputDevice.created[0]
        door = FakeInputDevice.created[0]
        door.default_level = True
        try:
            with patch.object(hardware.time, "sleep", lambda *_: None):
                original_on = relay.on

                def on_then_open():
                    original_on()
                    self.assertIs(relay.pin_state, False)
                    door.default_level = False

                relay.on = on_then_open
                self.assertTrue(hw.open_locker())
            self.assertFalse(relay.value)
            self.assertIs(relay.pin_state, True)
            self.assertFalse(hw.door_closed())
        finally:
            hw.close()


ALLOWED_EVENT_KEYS = {
    "eventId", "commandId", "lockerCodigo", "tipo", "timestampUtc",
    "pesoKg", "puertaCerrada", "presenciaDetectada", "rentaId", "detalle",
}


def _valid_snapshot(**changes):
    snap = {
        "pesoKg": 0.12,
        "distanciaCm": 100.0,
        "puertaCerrada": True,
        "estadoPresencia": "VACIO",
        "presenciaDetectada": False,
        "lecturasValidas": {"peso": True, "distancia": True, "puerta": True},
        "estadoLectura": "VACIO",
        "detalle": "peso_y_distancia_confirman_vacio",
    }
    snap.update(changes)
    return snap


def _occupied_snapshot(**changes):
    snap = _valid_snapshot(
        pesoKg=0.9, distanciaCm=10.0, estadoPresencia="OCUPADO",
        presenciaDetectada=True, estadoLectura="OCUPADO",
        detalle="peso_y_distancia_confirman_objeto")
    snap.update(changes)
    return snap


def _reconcile_and_close(hw, agent):
    """Simula observar la puerta abierta y, después, un cierre físico real."""
    hw.update(puertaCerrada=False)
    agent.poll()
    hw.update(puertaCerrada=True)


class SelectiveFailurePublisher(MemoryEventPublisher):
    """Publicador falso que falla únicamente para ciertos tipos de evento."""

    def __init__(self, fail_tipos):
        super().__init__()
        self.fail_tipos = set(fail_tipos)

    def send(self, event):
        if event.get("tipo") in self.fail_tipos:
            raise RuntimeError("Falla selectiva de publicación")
        super().send(event)


class FakeHardware:
    """Hardware simulado: expone snapshot y cachés, nunca GPIO."""

    def __init__(self, snapshot=None, simulation=False, open_result=True, open_error=None):
        self._snapshot = snapshot or _valid_snapshot()
        self.simulation = simulation
        self.open_result = open_result
        self.open_error = open_error
        self.open_calls = 0
        self.closed = False

    def snapshot(self):
        return dict(self._snapshot)

    def update(self, **changes):
        self._snapshot.update(changes)

    def open_locker(self):
        self.open_calls += 1
        if self.open_error:
            raise HardwareError(self.open_error)
        return self.open_result

    def door_closed(self):
        return bool(self._snapshot.get("puertaCerrada"))

    def presence_detected(self):
        return self._snapshot.get("presenciaDetectada")

    def close(self):
        self.closed = True


class DeviceAgentEventTests(unittest.TestCase):
    def _new_agent(self, snapshot=None, publisher=None, simulation=False, **hw):
        directory = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, directory, True)
        store = CommandStore(os.path.join(directory, "state.db"))
        self.addCleanup(store.close)
        fake_hw = FakeHardware(snapshot=snapshot, simulation=simulation, **hw)
        pub = publisher if publisher is not None else MemoryEventPublisher()
        agent = device_agent.DeviceAgent(publisher=pub, hw=fake_hw, store=store, code="L-01")
        return agent, pub, fake_hw

    @staticmethod
    def _command(**changes):
        command = {
            "commandId": "cmd-1", "accion": "Abrir",
            "lockerCodigo": "L-01", "rentaId": 77,
        }
        command.update(changes)
        return command

    def test_snapshot_read_from_agent(self):
        agent, _, hw = self._new_agent()
        snap = agent.snapshot()
        self.assertEqual(snap["pesoKg"], 0.12)
        self.assertEqual(snap["distanciaCm"], 100.0)
        self.assertIs(snap["puertaCerrada"], True)
        self.assertEqual(snap["estadoPresencia"], "VACIO")
        self.assertEqual(snap["estadoLectura"], "VACIO")
        self.assertEqual(snap["detalle"], "peso_y_distancia_confirman_vacio")
        # None no se convierte en False.
        hw.update(presenciaDetectada=None, estadoPresencia="INDETERMINADO",
                  estadoLectura="INDETERMINADO")
        event = agent._build_event("PresenciaDetectada")
        self.assertNotIn("presenciaDetectada", event)
        # La puerta sigue cerrada: se conserva el booleano, no se inventa uno.
        self.assertIs(event["puertaCerrada"], True)
        self.assertIn("lockerCodigo", event)

    def test_comando_ejecutado(self):
        agent, pub, hw = self._new_agent()
        agent.handle(json.dumps(self._command()))
        self.assertEqual(hw.open_calls, 1)
        self.assertEqual(len(pub.events), 1)
        event = pub.events[0]
        self.assertEqual(event["tipo"], "ComandoEjecutado")
        self.assertEqual(event["commandId"], "cmd-1")
        self.assertEqual(event["lockerCodigo"], "L-01")
        self.assertEqual(event["pesoKg"], 0.12)
        # H-03: la confirmación física prevalece sobre la caché anterior.
        self.assertIs(event["puertaCerrada"], False)
        self.assertIs(hw.snapshot()["puertaCerrada"], True)
        self.assertIs(event["presenciaDetectada"], False)
        self.assertEqual(event["rentaId"], 77)

    def test_comando_rechazado(self):
        agent, pub, hw = self._new_agent()
        agent.handle(json.dumps(self._command(accion="Cerrar")))
        event = pub.events[0]
        self.assertEqual(event["tipo"], "ComandoRechazado")
        self.assertIn("Acción no soportada", event["detalle"])
        self.assertEqual(hw.open_calls, 0)

        agent2, pub2, _ = self._new_agent()
        agent2.handle(json.dumps(self._command(lockerCodigo="L-99")))
        self.assertEqual(pub2.events[0]["tipo"], "ComandoRechazado")
        self.assertEqual(pub2.events[0]["lockerCodigo"], "L-01")

    def test_simulation_does_not_claim_execution(self):
        agent, pub, hw = self._new_agent(simulation=True)
        agent.handle(json.dumps(self._command()))
        self.assertEqual(pub.events[0]["tipo"], "ComandoRechazado")
        self.assertIn("SIMULACIÓN", pub.events[0]["detalle"])
        self.assertEqual(hw.open_calls, 0)

    def test_presencia_detectada_on_transition(self):
        agent, pub, _ = self._new_agent(snapshot=_occupied_snapshot())
        agent.poll()
        eventos = [e for e in pub.events if e["tipo"] == "PresenciaDetectada"]
        self.assertEqual(len(eventos), 1)
        self.assertIs(eventos[0]["presenciaDetectada"], True)
        self.assertEqual(eventos[0]["pesoKg"], 0.9)
        self.assertIs(eventos[0]["puertaCerrada"], True)
        agent.poll()
        eventos = [e for e in pub.events if e["tipo"] == "PresenciaDetectada"]
        self.assertEqual(len(eventos), 1)

    def test_no_duplicate_events(self):
        agent, pub, _ = self._new_agent(snapshot=_occupied_snapshot())
        agent.handle(json.dumps(self._command()))
        agent.poll()
        agent.poll()
        cantidad = len(pub.events)
        self.assertEqual(cantidad, 2)
        agent.handle(json.dumps(self._command()))
        self.assertEqual(pub.events[-1]["eventId"], pub.events[0]["eventId"])

    def _assert_no_devolucion(self, **changes):
        agent, pub, hw = self._new_agent()
        agent.handle(json.dumps(self._command()))
        hw.update(**changes)
        agent.poll()
        self.assertFalse([e for e in pub.events if e["tipo"] == "DevolucionConfirmada"])

    def test_devolucion_confirmada_all_valid(self):
        agent, pub, hw = self._new_agent()
        agent.handle(json.dumps(self._command()))
        _reconcile_and_close(hw, agent)
        agent.poll()
        devoluciones = [e for e in pub.events if e["tipo"] == "DevolucionConfirmada"]
        self.assertEqual(len(devoluciones), 1)
        event = devoluciones[0]
        self.assertEqual(event["rentaId"], 77)
        self.assertIs(event["presenciaDetectada"], False)
        self.assertIs(event["puertaCerrada"], True)
        self.assertEqual(event["pesoKg"], 0.12)
        self.assertNotIn("distanciaCm", event)
        agent.poll()
        self.assertEqual(len([e for e in pub.events if e["tipo"] == "DevolucionConfirmada"]), 1)

    def test_devolucion_bloqueada_estado_indeterminado(self):
        self._assert_no_devolucion(
            estadoPresencia="INDETERMINADO", estadoLectura="INDETERMINADO",
            detalle="sin_lecturas")

    def test_devolucion_bloqueada_puerta_abierta(self):
        self._assert_no_devolucion(
            puertaCerrada=False, estadoLectura="INDETERMINADO", detalle="puerta_abierta")

    def test_devolucion_bloqueada_peso_none(self):
        validas = {"peso": False, "distancia": True, "puerta": True}
        self._assert_no_devolucion(
            pesoKg=None, lecturasValidas=validas, estadoPresencia="INDETERMINADO",
            estadoLectura="INDETERMINADO", detalle="peso_no_disponible")

    def test_devolucion_bloqueada_distancia_none(self):
        validas = {"peso": True, "distancia": False, "puerta": True}
        self._assert_no_devolucion(
            distanciaCm=None, lecturasValidas=validas, estadoPresencia="INDETERMINADO",
            estadoLectura="INDETERMINADO", detalle="distancia_no_disponible")

    def test_devolucion_bloqueada_contradiccion(self):
        self._assert_no_devolucion(
            estadoLectura="INDETERMINADO", detalle="contradiccion_peso_distancia")

    def test_devolucion_bloqueada_sin_renta_id(self):
        agent, pub, _ = self._new_agent()
        agent.handle(json.dumps(self._command(rentaId=None)))
        agent.poll()
        self.assertFalse([e for e in pub.events if e["tipo"] == "DevolucionConfirmada"])

        otro, pub2, _ = self._new_agent()
        otro.poll()
        self.assertFalse([e for e in pub2.events if e["tipo"] == "DevolucionConfirmada"])

    def test_falla_transitoria_no_publicada(self):
        agent, pub, _ = self._new_agent(snapshot=_valid_snapshot(
            estadoPresencia="INDETERMINADO", estadoLectura="INDETERMINADO",
            detalle="sin_lecturas"))
        agent.poll()
        agent.poll()
        self.assertFalse([e for e in pub.events if e["tipo"] == "Falla"])

    def test_falla_persistente_publicada_una_sola_vez(self):
        agent, pub, _ = self._new_agent(snapshot=_valid_snapshot(
            estadoPresencia="INDETERMINADO", estadoLectura="INDETERMINADO",
            detalle="sin_lecturas"))
        for _ in range(6):
            agent.poll()
        fallas = [e for e in pub.events if e["tipo"] == "Falla"]
        self.assertEqual(len(fallas), 1)
        self.assertIn("sin_lecturas", fallas[0]["detalle"])

    def test_fallo_del_publicador_falso(self):
        pub = MemoryEventPublisher(fail=True)
        agent, pub, hw = self._new_agent(publisher=pub)
        with self.assertRaises(RuntimeError):
            agent.handle(json.dumps(self._command()))
        self.assertEqual(hw.open_calls, 1)
        self.assertEqual(len(pub.events), 0)
        pub.fail = False
        agent.handle(json.dumps(self._command()))
        self.assertEqual(len(pub.events), 1)
        self.assertEqual(pub.events[0]["commandId"], "cmd-1")
        # La redelivery reenvía el evento almacenado sin reactivar el relevador.
        self.assertEqual(hw.open_calls, 1)

    def test_json_camelcase_compatible_con_contrato(self):
        agent, pub, hw = self._new_agent()
        agent.handle(json.dumps(self._command()))
        hw.update(**_occupied_snapshot())
        agent.poll()
        self.assertGreaterEqual(len(pub.events), 2)
        for event in pub.events:
            self.assertTrue(set(event).issubset(ALLOWED_EVENT_KEYS))
            self.assertIsInstance(event["eventId"], str)
            self.assertIsInstance(event["lockerCodigo"], str)
            self.assertIsInstance(event["timestampUtc"], str)
            self.assertTrue(event["timestampUtc"].endswith("Z"))
            # Round-trip JSON sin valores no serializables.
            self.assertEqual(json.loads(json.dumps(event))["tipo"], event["tipo"])

    def test_idempotencia_de_eventos(self):
        agent, pub, _ = self._new_agent()
        agent.handle(json.dumps(self._command(commandId="cmd-a")))
        agent.handle(json.dumps(self._command(commandId="cmd-b")))
        self.assertNotEqual(pub.events[0]["eventId"], pub.events[1]["eventId"])
        agent.handle(json.dumps(self._command(commandId="cmd-a")))
        self.assertEqual(pub.events[2]["eventId"], pub.events[0]["eventId"])
        self.assertEqual(len(pub.events), 3)


class RentaContextTests(unittest.TestCase):
    """H-01/H-02: contexto solo tras apertura confirmada y asociación inequívoca."""

    def setUp(self):
        self.directory = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.directory, True)
        self.path = os.path.join(self.directory, "state.db")
        self.store = CommandStore(self.path)
        self.addCleanup(self._close_store)
        self.publisher = MemoryEventPublisher()
        self.hw = FakeHardware()
        self.agent = self._make_agent()

    def _close_store(self):
        store = getattr(self, "store", None)
        if store is not None:
            self.store = None
            store.close()

    def _make_agent(self, store=None, publisher=None, hw=None, code="L-01"):
        return device_agent.DeviceAgent(
            publisher=publisher if publisher is not None else self.publisher,
            hw=hw if hw is not None else self.hw,
            store=store if store is not None else self.store,
            code=code)

    def _restart(self, snapshot=None, simulation=False, **hw_args):
        """Cierra el SQLite y crea un agente nuevo sobre el mismo archivo."""
        self._close_store()
        self.store = CommandStore(self.path)
        self.addCleanup(self._close_store)
        self.publisher = MemoryEventPublisher()
        self.hw = FakeHardware(snapshot=snapshot, simulation=simulation, **hw_args)
        self.agent = self._make_agent()
        return self.agent, self.publisher, self.hw

    @staticmethod
    def _command(command_id="cmd-1", renta_id=77, **changes):
        command = {
            "commandId": command_id, "accion": "Abrir",
            "lockerCodigo": "L-01", "rentaId": renta_id,
        }
        command.update(changes)
        return command

    @staticmethod
    def _devoluciones(publisher):
        return [event for event in publisher.events
                if event["tipo"] == "DevolucionConfirmada"]

    def _rows(self):
        cur = self.store.db.execute(
            "SELECT command_id, renta_id, locker_codigo, event_id, confirmada "
            "FROM aperturas_confirmadas ORDER BY id")
        try:
            return cur.fetchall()
        finally:
            cur.close()

    # ------------------------------- H-01 ---------------------------------

    def test_01_apertura_exitosa_registra_contexto(self):
        self.agent.handle(json.dumps(self._command()))
        context = self.store.get_pending_context("L-01")
        self.assertIsNotNone(context)
        self.assertEqual(context["command_id"], "cmd-1")
        self.assertEqual(context["renta_id"], 77)
        self.assertEqual(context["locker_codigo"], "L-01")
        self.assertEqual(context["event_id"], self.publisher.events[0]["eventId"])
        self.assertEqual(self.store.get("cmd-1")["tipo"], "ComandoEjecutado")

    def test_02_apertura_rechazada_no_registra_contexto(self):
        self.hw.open_result = False
        self.agent.handle(json.dumps(self._command()))
        self.assertEqual(self.publisher.events[0]["tipo"], "ComandoRechazado")
        self.assertIsNone(self.store.get_pending_context("L-01"))
        self.assertEqual(self._rows(), [])

    def test_03_accion_no_soportada_no_registra_contexto(self):
        self.agent.handle(json.dumps(self._command(accion="Cerrar")))
        self.assertEqual(self.publisher.events[0]["tipo"], "ComandoRechazado")
        self.assertEqual(self.hw.open_calls, 0)
        self.assertIsNone(self.store.get_pending_context("L-01"))
        self.assertEqual(self._rows(), [])

    def test_04_fallo_de_open_locker_no_registra_contexto(self):
        self.hw.open_error = "timeout del sensor de puerta"
        self.agent.handle(json.dumps(self._command()))
        self.assertEqual(self.publisher.events[0]["tipo"], "ComandoRechazado")
        self.assertIn("timeout", self.publisher.events[0]["detalle"])
        self.assertIsNone(self.store.get_pending_context("L-01"))
        self.assertEqual(self._rows(), [])

    def test_05_simulacion_no_registra_contexto(self):
        agent, pub, hw = self._restart(simulation=True)
        agent.handle(json.dumps(self._command()))
        self.assertEqual(pub.events[0]["tipo"], "ComandoRechazado")
        self.assertEqual(hw.open_calls, 0)
        self.assertIsNone(self.store.get_pending_context("L-01"))
        self.assertEqual(self._rows(), [])

    def test_06_comando_invalido_no_registra_contexto(self):
        self.agent.handle(json.dumps(self._command(lockerCodigo="L-99")))
        self.agent.handle(json.dumps({"accion": "Abrir", "lockerCodigo": "L-01", "rentaId": 77}))
        with self.assertRaises((TypeError, ValueError)):
            self.agent.handle("no-es-json")
        self.assertIsNone(self.store.get_pending_context("L-01"))
        self.assertEqual(self._rows(), [])

    def test_07_contexto_solo_despues_de_persistir_evento_ejecutado(self):
        order = []
        original_put = self.store.put
        original_set = self.store.set_renta_context

        def recording_put(command_id, event):
            order.append(("put", command_id, event.get("tipo")))
            return original_put(command_id, event)

        def recording_set(renta_id, locker_codigo, command_id, event_id=None):
            order.append(("context", command_id, renta_id, event_id))
            return original_set(renta_id, locker_codigo, command_id, event_id)

        with patch.object(self.store, "put", recording_put), \
             patch.object(self.store, "set_renta_context", recording_set):
            self.agent.handle(json.dumps(self._command()))

        self.assertEqual([call[0] for call in order], ["put", "context"])
        self.assertEqual(order[0][2], "ComandoEjecutado")
        self.assertEqual(order[1][1:], ("cmd-1", 77, self.publisher.events[0]["eventId"]))

    def test_08_contexto_conserva_command_id_y_renta_id_correctos(self):
        self.agent.handle(json.dumps(self._command(command_id="cmd-08", renta_id=808)))
        event = self.publisher.events[0]
        self.assertEqual(event["commandId"], "cmd-08")
        self.assertEqual(event["rentaId"], 808)
        context = self.store.get_pending_context("L-01")
        self.assertEqual((context["command_id"], context["renta_id"]), ("cmd-08", 808))

    # ------------------------------- H-02 ---------------------------------

    def test_09_dos_aperturas_mantienen_asociaciones_separadas(self):
        self.agent.handle(json.dumps(self._command("cmd-a", 900)))
        self.agent.handle(json.dumps(self._command("cmd-b", 100)))
        asociaciones = {row[0]: row[1] for row in self._rows()}
        self.assertEqual(asociaciones, {"cmd-a": 900, "cmd-b": 100})
        self.assertTrue(all(row[4] == 0 for row in self._rows()))

    def test_10_devolucion_usa_renta_id_del_contexto(self):
        self.agent.handle(json.dumps(self._command("cmd-10", 314)))
        _reconcile_and_close(self.hw, self.agent)
        self.agent.poll()
        devoluciones = self._devoluciones(self.publisher)
        self.assertEqual(len(devoluciones), 1)
        self.assertEqual(devoluciones[0]["rentaId"], 314)
        self.assertEqual(self._rows()[0][4], 1)

    def test_11_no_selecciona_la_renta_de_mayor_id(self):
        self.agent.handle(json.dumps(self._command("cmd-high", 900)))
        self.agent.handle(json.dumps(self._command("cmd-low", 100)))
        # Dos contextos pendientes: ambiguo, no se publica nada.
        self.agent.poll()
        self.assertEqual(self._devoluciones(self.publisher), [])
        # Al consumir el de mayor ID, la devolución debe usar el otro contexto.
        self.store.mark_renta_confirmed(900, command_id="cmd-high")
        _reconcile_and_close(self.hw, self.agent)
        self.agent.poll()
        devoluciones = self._devoluciones(self.publisher)
        self.assertEqual(len(devoluciones), 1)
        self.assertEqual(devoluciones[0]["rentaId"], 100)

    def test_12_renta_historica_confirmada_no_vuelve_a_pendiente(self):
        self.agent.handle(json.dumps(self._command()))
        _reconcile_and_close(self.hw, self.agent)
        self.agent.poll()
        self.assertEqual(len(self._devoluciones(self.publisher)), 1)
        self.assertFalse(self.store.set_renta_context(77, "L-01", "cmd-nuevo", "evt-nuevo"))
        self.assertIsNone(self.store.get_pending_context("L-01"))
        rows = self._rows()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0][0], "cmd-1")
        self.assertEqual(rows[0][4], 1)

    def test_13_no_se_reinicia_estado_con_insert_or_replace(self):
        self.assertTrue(self.store.set_renta_context(55, "L-01", "cmd-13", "evt-13"))
        self.assertFalse(self.store.set_renta_context(55, "L-01", "cmd-13", "evt-otro"))
        self.assertEqual(self._rows()[0][3], "evt-13")
        self.store.mark_renta_confirmed(55, command_id="cmd-13")
        self.assertFalse(self.store.set_renta_context(55, "L-01", "cmd-13", "evt-otro"))
        rows = self._rows()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0][3], "evt-13")
        self.assertEqual(rows[0][4], 1)
        cur = self.store.db.execute("SELECT COUNT(*) FROM rentas_contexto")
        try:
            self.assertEqual(cur.fetchone()[0], 0)
        finally:
            cur.close()

    def test_14_renta_sin_apertura_confirmada_no_puede_devolverse(self):
        cur = self.store.db.execute(
            "INSERT INTO aperturas_confirmadas "
            "(command_id, renta_id, locker_codigo, event_id, confirmada) "
            "VALUES ('huerfano', 55, 'L-01', 'evt-falso', 0)")
        cur.close()
        self.store.db.commit()
        self.agent.poll()
        self.assertEqual(self._devoluciones(self.publisher), [])

    def test_15_contexto_de_otro_locker_no_puede_devolverse(self):
        otro_evento = {
            "eventId": "evt-otro", "commandId": "cmd-otro",
            "lockerCodigo": "L-02", "tipo": "ComandoEjecutado",
            "timestampUtc": "2026-11-29T00:00:00Z",
        }
        self.store.put("cmd-otro", otro_evento)
        self.assertTrue(self.store.set_renta_context(66, "L-02", "cmd-otro", "evt-otro"))
        self.agent.poll()
        self.assertEqual(self._devoluciones(self.publisher), [])
        self.assertIsNone(self.store.get_pending_context("L-01"))
        self.assertIsNotNone(self.store.get_pending_context("L-02"))

    def test_16_contexto_se_recupera_tras_reiniciar_agente(self):
        self.agent.handle(json.dumps(self._command("cmd-16", 161)))
        antes = self.store.get_pending_context("L-01")
        agent2, pub2, hw2 = self._restart()
        self.assertEqual(self.store.get_pending_context("L-01"), antes)
        _reconcile_and_close(hw2, agent2)
        agent2.poll()
        devoluciones = self._devoluciones(pub2)
        self.assertEqual(len(devoluciones), 1)
        self.assertEqual(devoluciones[0]["rentaId"], 161)

    def test_17_devolucion_ya_publicada_no_se_republica(self):
        self.agent.handle(json.dumps(self._command()))
        _reconcile_and_close(self.hw, self.agent)
        self.agent.poll()
        originales = self._devoluciones(self.publisher)
        self.assertEqual(len(originales), 1)
        event_id_original = originales[0]["eventId"]
        agent2, pub2, hw2 = self._restart()
        _reconcile_and_close(hw2, agent2)
        for _ in range(3):
            agent2.poll()
        self.assertEqual(self._devoluciones(pub2), [])
        self.assertEqual(len(originales), 1)
        persistido = self.store.get_event("devolucion:L-01:77")
        self.assertEqual(persistido["eventId"], event_id_original)

    def test_18_redelivery_no_activa_nuevamente_la_cerradura(self):
        self.agent.handle(json.dumps(self._command("cmd-18", 181)))
        self.agent.handle(json.dumps(self._command("cmd-18", 181)))
        self.assertEqual(self.hw.open_calls, 1)
        self.assertEqual(len(self.publisher.events), 2)
        self.assertEqual(self.publisher.events[1]["eventId"],
                         self.publisher.events[0]["eventId"])
        self.assertEqual(len(self._rows()), 1)
        self.assertEqual(self._rows()[0][4], 0)

    def test_19_contexto_ambiguo_bloquea_la_devolucion(self):
        self.agent.handle(json.dumps(self._command("cmd-x", 900)))
        self.agent.handle(json.dumps(self._command("cmd-y", 100)))
        for _ in range(3):
            self.agent.poll()
        self.assertEqual(self._devoluciones(self.publisher), [])
        self.assertIsNone(self.store.get_pending_context("L-01"))

    def test_20_sin_contexto_bloquea_la_devolucion_sin_excepcion(self):
        for _ in range(3):
            self.agent.poll()
        self.assertEqual(self.publisher.events, [])
        self.assertIsNone(self.store.get_pending_context("L-01"))

    def test_21_registros_heredados_nunca_quedan_pendientes(self):
        legacy_path = os.path.join(self.directory, "legacy.db")
        conn = sqlite3.connect(legacy_path)
        try:
            conn.execute("CREATE TABLE commands (command_id TEXT PRIMARY KEY, event_json TEXT NOT NULL)")
            conn.execute("CREATE TABLE store_values (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
            conn.execute(
                "CREATE TABLE rentas_contexto "
                "(renta_id INTEGER PRIMARY KEY, locker_codigo TEXT NOT NULL, command_id TEXT, "
                "confirmada INTEGER NOT NULL DEFAULT 0)")
            conn.execute("INSERT INTO rentas_contexto VALUES (700, 'L-01', 'cmd-viejo', 0)")
            conn.execute("INSERT INTO rentas_contexto VALUES (701, 'L-01', 'cmd-usado', 1)")
            conn.execute("INSERT INTO commands VALUES ('cmd-viejo', ?)",
                         (json.dumps({"eventId": "evt-viejo", "tipo": "ComandoEjecutado"}),))
            conn.commit()
        finally:
            conn.close()

        legacy = CommandStore(legacy_path)
        self.addCleanup(legacy.close)
        self.assertIsNone(legacy.get_pending_context("L-01"))
        rows = legacy.db.execute(
            "SELECT command_id, renta_id, event_id, confirmada "
            "FROM aperturas_confirmadas ORDER BY id").fetchall()
        self.assertEqual(rows, [("cmd-viejo", 700, "evt-viejo", 1),
                                ("cmd-usado", 701, "", 1)])
        legacy.close()
        legacy = CommandStore(legacy_path)
        self.addCleanup(legacy.close)
        self.assertEqual(legacy.db.execute(
            "SELECT COUNT(*) FROM aperturas_confirmadas").fetchone()[0], 2)
        self.assertEqual(legacy.db.execute(
            "SELECT COUNT(*) FROM rentas_contexto").fetchone()[0], 2)

    def test_22_fallo_del_publicador_no_pierde_contexto_persistido(self):
        self.publisher.fail = True
        with self.assertRaises(RuntimeError):
            self.agent.handle(json.dumps(self._command("cmd-22", 222)))
        self.assertEqual(self.hw.open_calls, 1)
        self.assertEqual(self.store.get_pending_context("L-01")["renta_id"], 222)
        self.publisher.fail = False
        self.agent.handle(json.dumps(self._command("cmd-22", 222)))
        self.assertEqual(self.hw.open_calls, 1)
        self.assertEqual(len(self.publisher.events), 1)
        _reconcile_and_close(self.hw, self.agent)
        self.agent.poll()
        self.assertEqual([event["rentaId"] for event in self._devoluciones(self.publisher)], [222])


class DoorSyncTests(unittest.TestCase):
    """H-03: state de puerta coherente con la confirmación física de apertura."""

    def setUp(self):
        self.directory = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.directory, True)
        self.path = os.path.join(self.directory, "state.db")
        self.store = CommandStore(self.path)
        self.addCleanup(self.store.close)
        self.publisher = MemoryEventPublisher()
        self.hw = FakeHardware(snapshot=_valid_snapshot())
        self.agent = self._make_agent()

    def _make_agent(self, store=None, publisher=None, hw=None):
        return device_agent.DeviceAgent(
            publisher=publisher if publisher is not None else self.publisher,
            hw=hw if hw is not None else self.hw,
            store=store if store is not None else self.store,
            code="L-01")

    @staticmethod
    def _command(command_id="cmd-h03", renta_id=321, **changes):
        command = {
            "commandId": command_id, "accion": "Abrir",
            "lockerCodigo": "L-01", "rentaId": renta_id,
        }
        command.update(changes)
        return command

    def _eventos(self, tipo):
        return [event for event in self.publisher.events if event["tipo"] == tipo]

    def _door_value(self):
        return self.store.get_value("puerta_abierta:L-01")

    # ------------------------------- H-03 ---------------------------------

    def test_01_apertura_confirmada_con_snapshot_obsoleto_cerrado(self):
        self.assertIs(self.hw.snapshot()["puertaCerrada"], True)
        self.agent.handle(json.dumps(self._command()))
        eventos = self._eventos("ComandoEjecutado")
        self.assertEqual(len(eventos), 1)
        self.assertIs(eventos[0]["puertaCerrada"], False)
        self.assertIs(self.hw.snapshot()["puertaCerrada"], True)
        self.assertEqual(self.hw.open_calls, 1)

    def test_02_comando_ejecutado_reporta_puerta_abierta_de_forma_determinista(self):
        self.agent.handle(json.dumps(self._command()))
        event = self._eventos("ComandoEjecutado")[0]
        self.assertIs(type(event["puertaCerrada"]), bool)
        self.assertIs(event["puertaCerrada"], False)
        for key in ("eventId", "lockerCodigo", "tipo", "timestampUtc",
                    "commandId", "rentaId", "detalle"):
            self.assertIn(key, event)

    def test_03_apertura_fallida_no_genera_comando_ejecutado(self):
        self.hw.open_result = False
        self.agent.handle(json.dumps(self._command()))
        self.assertEqual(self._eventos("ComandoEjecutado"), [])
        rechazos = self._eventos("ComandoRechazado")
        self.assertEqual(len(rechazos), 1)
        self.assertIs(rechazos[0]["puertaCerrada"], True)
        self.assertIsNone(self._door_value())
        self.assertIsNone(self.store.get_pending_context("L-01"))

    def test_04_open_locker_none_no_genera_comando_ejecutado(self):
        self.hw.open_result = None
        self.agent.handle(json.dumps(self._command()))
        self.assertEqual(self._eventos("ComandoEjecutado"), [])
        rechazo = self._eventos("ComandoRechazado")[0]
        self.assertIn("no confirmó", rechazo["detalle"])
        self.assertIsNone(self._door_value())

    def test_05_resultado_distinto_de_true_no_es_apertura_confirmada(self):
        for resultado in (1, "True"):
            with self.subTest(resultado=resultado):
                directory = tempfile.mkdtemp()
                self.addCleanup(shutil.rmtree, directory, True)
                store = CommandStore(os.path.join(directory, "state.db"))
                self.addCleanup(store.close)
                pub = MemoryEventPublisher()
                hw = FakeHardware(snapshot=_valid_snapshot(), open_result=resultado)
                agente = self._make_agent(store=store, publisher=pub, hw=hw)
                agente.handle(json.dumps(self._command()))
                self.assertEqual([e["tipo"] for e in pub.events], ["ComandoRechazado"])
                self.assertIsNone(store.get_value("puerta_abierta:L-01"))

    def test_06_lectura_obsoleta_no_hace_que_poll_trate_la_puerta_como_cerrada(self):
        self.agent.handle(json.dumps(self._command()))
        for _ in range(3):
            self.agent.poll()
        self.assertEqual(self._eventos("DevolucionConfirmada"), [])
        self.assertEqual(self._door_value(), "cmd-h03")
        self.assertEqual(self.store.get_pending_context("L-01")["renta_id"], 321)

    def test_07_cache_se_reconcilia_al_observar_puerta_abierta(self):
        self.agent.handle(json.dumps(self._command()))
        self.hw.update(puertaCerrada=False)
        self.agent.poll()
        self.assertEqual(self._door_value(), "")
        self.assertEqual(self._eventos("DevolucionConfirmada"), [])
        self.assertIsNotNone(self.store.get_pending_context("L-01"))

    def test_08_cierre_posterior_puede_representar_un_cierre_real(self):
        self.agent.handle(json.dumps(self._command()))
        _reconcile_and_close(self.hw, self.agent)
        self.agent.poll()
        devoluciones = self._eventos("DevolucionConfirmada")
        self.assertEqual(len(devoluciones), 1)
        self.assertEqual(devoluciones[0]["rentaId"], 321)
        self.assertIs(devoluciones[0]["puertaCerrada"], True)
        self.assertIsNone(self.store.get_pending_context("L-01"))

    def test_09_puerta_abierta_bloquea_devolucion_confirmada(self):
        self.agent.handle(json.dumps(self._command()))
        self.hw.update(puertaCerrada=False)
        for _ in range(3):
            self.agent.poll()
        self.assertEqual(self._eventos("DevolucionConfirmada"), [])
        self.assertIsNotNone(self.store.get_pending_context("L-01"))
        self.hw.update(puertaCerrada=True)
        self.agent.poll()
        self.assertEqual(len(self._eventos("DevolucionConfirmada")), 1)

    def test_10_peso_y_distancia_no_se_alteran(self):
        self.hw = FakeHardware(snapshot=_valid_snapshot(pesoKg=0.33, distanciaCm=88.0))
        self.agent = self._make_agent()
        self.agent.handle(json.dumps(self._command()))
        event = self._eventos("ComandoEjecutado")[0]
        self.assertEqual(event["pesoKg"], 0.33)
        self.assertNotIn("distanciaCm", event)
        self.assertEqual(self.hw.snapshot()["distanciaCm"], 88.0)
        self.assertIs(event["presenciaDetectada"], False)

    def test_11_presencia_none_permanece_none(self):
        self.hw = FakeHardware(snapshot=_valid_snapshot(
            presenciaDetectada=None, estadoPresencia="INDETERMINADO",
            estadoLectura="INDETERMINADO", detalle="sin_lecturas"))
        self.agent = self._make_agent()
        self.agent.handle(json.dumps(self._command()))
        event = self._eventos("ComandoEjecutado")[0]
        self.assertNotIn("presenciaDetectada", event)
        self.assertIsNone(self.hw.snapshot()["presenciaDetectada"])
        self.assertIs(event["puertaCerrada"], False)

    def test_12_comando_rechazado_conserva_su_comportamiento(self):
        self.agent.handle(json.dumps(self._command(accion="Cerrar")))
        rechazo = self._eventos("ComandoRechazado")[0]
        self.assertIn("Acción no soportada", rechazo["detalle"])
        self.assertIs(rechazo["puertaCerrada"], True)
        self.assertEqual(self.hw.open_calls, 0)
        self.agent.handle(json.dumps(self._command(
            command_id="cmd-rechazo-2", lockerCodigo="L-99")))
        self.assertEqual(len(self._eventos("ComandoRechazado")), 2)
        self.assertEqual(self._eventos("ComandoRechazado")[1]["lockerCodigo"], "L-01")
        # Un rechazo posterior a una apertura confirmada sigue usando la caché.
        self.agent.handle(json.dumps(self._command()))
        self.agent.handle(json.dumps(self._command("cmd-rechazo-3", accion="Cerrar")))
        self.assertIs(self._eventos("ComandoRechazado")[-1]["puertaCerrada"], True)

    def test_13_command_id_y_renta_id_permanecen_asociados(self):
        self.agent.handle(json.dumps(self._command("cmd-13", 1300)))
        event = self._eventos("ComandoEjecutado")[0]
        self.assertEqual((event["commandId"], event["rentaId"]), ("cmd-13", 1300))
        context = self.store.get_pending_context("L-01")
        self.assertEqual((context["command_id"], context["renta_id"]), ("cmd-13", 1300))
        self.assertEqual(self._door_value(), "cmd-13")
        _reconcile_and_close(self.hw, self.agent)
        self.agent.poll()
        self.assertEqual(self._eventos("DevolucionConfirmada")[0]["rentaId"], 1300)
        self.assertEqual(self.store.get("cmd-13")["tipo"], "ComandoEjecutado")

    def test_14_redelivery_no_activa_nuevamente_la_cerradura(self):
        self.agent.handle(json.dumps(self._command("cmd-14", 1400)))
        self.agent.handle(json.dumps(self._command("cmd-14", 1400)))
        self.assertEqual(self.hw.open_calls, 1)
        eventos = self._eventos("ComandoEjecutado")
        self.assertEqual(len(eventos), 2)
        self.assertEqual(eventos[0]["eventId"], eventos[1]["eventId"])
        self.assertTrue(all(e["puertaCerrada"] is False for e in eventos))
        self.assertEqual(self._door_value(), "cmd-14")

    def test_15_lectura_invalida_no_elimina_la_proteccion_temporal(self):
        self.agent.handle(json.dumps(self._command()))
        self.hw.update(
            puertaCerrada=None, estadoPresencia="INDETERMINADO",
            estadoLectura="INDETERMINADO", detalle="puerta_sin_lectura")
        for _ in range(4):
            self.agent.poll()
        self.assertEqual(self._eventos("DevolucionConfirmada"), [])
        self.assertEqual(self._door_value(), "cmd-h03")
        for falla in self._eventos("Falla"):
            self.assertNotIn("puertaCerrada", falla)
        self.hw.update(puertaCerrada=False)
        self.agent.poll()
        self.assertEqual(self._door_value(), "")

    def test_16_idempotencia_de_eventos_no_afectada(self):
        self.agent.handle(json.dumps(self._command("cmd-a", 321)))
        self.agent.handle(json.dumps(self._command("cmd-a", 321)))
        self.agent.handle(json.dumps(self._command("cmd-b", 999, accion="Cerrar")))
        self.agent.handle(json.dumps(self._command("cmd-b", 999, accion="Cerrar")))
        ids = [event["eventId"] for event in self.publisher.events]
        self.assertEqual(len(ids), 4)
        self.assertEqual(ids[0], ids[1])
        self.assertEqual(ids[2], ids[3])
        self.assertNotEqual(ids[0], ids[2])
        _reconcile_and_close(self.hw, self.agent)
        self.agent.poll()
        self.agent.poll()
        devoluciones = self._eventos("DevolucionConfirmada")
        self.assertEqual(len(devoluciones), 1)
        self.assertEqual(devoluciones[0]["rentaId"], 321)


class OutboxTests(unittest.TestCase):
    """H-05: outbox persistente, reintentos con el mismo eventId y JSON."""

    def setUp(self):
        self.directory = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.directory, True)
        self.path = os.path.join(self.directory, "state.db")
        self.store = CommandStore(self.path)
        self.addCleanup(self._close_store)
        self.publisher = MemoryEventPublisher()
        self.hw = FakeHardware()
        self.agent = self._make_agent()

    def _close_store(self):
        store = getattr(self, "store", None)
        if store is not None:
            self.store = None
            store.close()

    def _make_agent(self, store=None, publisher=None, hw=None):
        return device_agent.DeviceAgent(
            publisher=publisher if publisher is not None else self.publisher,
            hw=hw if hw is not None else self.hw,
            store=store if store is not None else self.store,
            code="L-01")

    @staticmethod
    def _command(command_id="cmd-h05", renta_id=505, **changes):
        command = {
            "commandId": command_id, "accion": "Abrir",
            "lockerCodigo": "L-01", "rentaId": renta_id,
        }
        command.update(changes)
        return command

    @staticmethod
    def _event(event_id, tipo="Falla", **changes):
        event = {
            "eventId": event_id,
            "lockerCodigo": "L-01",
            "tipo": tipo,
            "timestampUtc": "2026-11-29T00:00:00Z",
            "detalle": "evento de prueba",
        }
        event.update(changes)
        return event

    def _pending(self):
        return self.store.outbox_get_pending()

    # ------------------------------- H-05 ---------------------------------

    def test_01_fallo_del_publicador_antes_de_enviar(self):
        pub = MemoryEventPublisher(fail=True)
        agente = self._make_agent(publisher=pub)
        event = self._event("evt-01", tipo="Falla")
        self.assertFalse(agente.publish_once(event, "falla:L-01:01"))
        self.assertEqual(pub.events, [])
        pending = self._pending()
        self.assertEqual(len(pending), 1)
        self.assertEqual(pending[0][0], "falla:L-01:01")
        self.assertEqual(json.loads(pending[0][1]), event)

    def test_02_publicacion_exitosa_marca_como_publicado(self):
        event = self._event("evt-02", tipo="Falla")
        key = "falla:L-01:02"
        self.assertTrue(self.agent.publish_once(event, key))
        self.assertEqual(self.publisher.events, [event])
        self.assertEqual(self._pending(), [])
        fila = self.store.outbox_get(key)
        self.assertEqual(json.loads(fila[0]), event)
        self.assertEqual(fila[1], 1)
        self.assertEqual(self.store.get_event(key), event)

    def test_03_fallo_al_guardar_despues_de_publicar(self):
        event = self._event("evt-03", tipo="Falla")
        key = "falla:L-01:03"
        with patch.object(self.store, "outbox_mark_published",
                          side_effect=RuntimeError("SQLite caído")):
            self.assertFalse(self.agent.publish_once(event, key))
        self.assertEqual([e["eventId"] for e in self.publisher.events], ["evt-03"])
        self.assertEqual(len(self._pending()), 1)
        otro = self._event("evt-03-reemplazo", tipo="Falla")
        self.assertTrue(self.agent.publish_once(otro, key))
        self.assertEqual([e["eventId"] for e in self.publisher.events],
                         ["evt-03", "evt-03"])
        self.assertEqual(self.publisher.events[0], self.publisher.events[1])
        self.assertEqual(self._pending(), [])

    def test_04_reinicio_con_eventos_pendientes_recupera_y_publica(self):
        pub_fail = MemoryEventPublisher(fail=True)
        agente = self._make_agent(publisher=pub_fail)
        event = self._event("evt-04", tipo="Falla")
        self.assertFalse(agente.publish_once(event, "falla:L-01:04"))
        self.assertEqual(len(self._pending()), 1)
        self._close_store()
        self.store = CommandStore(self.path)
        self.addCleanup(self._close_store)
        pub_ok = MemoryEventPublisher()
        self._make_agent(publisher=pub_ok)
        self.assertEqual(pub_ok.events, [event])
        self.assertEqual(self._pending(), [])

    def test_05_reintento_conserva_event_id_y_json(self):
        pub1 = MemoryEventPublisher(fail=True)
        agente1 = self._make_agent(publisher=pub1)
        event = self._event("evt-05", tipo="Falla", pesoKg=0.5)
        self.assertFalse(agente1.publish_once(event, "falla:L-01:05"))
        pub2 = MemoryEventPublisher(fail=True)
        self._make_agent(publisher=pub2)
        self.assertEqual(pub2.events, [])
        pending = self._pending()
        self.assertEqual(json.loads(pending[0][1]), event)
        pub3 = MemoryEventPublisher()
        agente3 = self._make_agent(publisher=pub3)
        self.assertEqual(pub3.events, [event])
        otro = self._event("evt-05-nuevo", tipo="Falla", pesoKg=9.9)
        self.assertTrue(agente3.publish_once(otro, "falla:L-01:05"))
        self.assertEqual([e["eventId"] for e in pub3.events], ["evt-05"])

    def test_06_eventos_diferentes_no_se_mezclan(self):
        pub_fail = MemoryEventPublisher(fail=True)
        agente = self._make_agent(publisher=pub_fail)
        e1 = self._event("evt-a", tipo="Falla")
        e2 = self._event("evt-b", tipo="DevolucionConfirmada", rentaId=606)
        k1 = "falla:L-01:a"
        k2 = "devolucion:L-01:606"
        agente.publish_once(e1, k1)
        agente.publish_once(e2, k2)
        pendientes = dict(self._pending())
        self.assertEqual(json.loads(pendientes[k1]), e1)
        self.assertEqual(json.loads(pendientes[k2]), e2)
        pub_ok = MemoryEventPublisher()
        self._make_agent(publisher=pub_ok)
        self.assertEqual({e["eventId"] for e in pub_ok.events}, {"evt-a", "evt-b"})
        self.assertEqual(self._pending(), [])

    def test_07_devolucion_no_se_duplica_logicamente(self):
        pub_fail = MemoryEventPublisher(fail=True)
        agente = self._make_agent(publisher=pub_fail)
        with self.assertRaises(RuntimeError):
            agente.handle(json.dumps(self._command("cmd-07", 707)))
        _reconcile_and_close(self.hw, agente)
        agente.poll()
        self.assertEqual([e for e in pub_fail.events
                          if e["tipo"] == "DevolucionConfirmada"], [])
        pending = self._pending()
        self.assertEqual(len(pending), 1)
        self.assertTrue(pending[0][0].startswith("devolucion:"))
        event_id = json.loads(pending[0][1])["eventId"]

        self._close_store()
        self.store = CommandStore(self.path)
        self.addCleanup(self._close_store)
        pub_ok = MemoryEventPublisher()
        agente2 = self._make_agent(publisher=pub_ok, hw=FakeHardware())
        devoluciones = [e for e in pub_ok.events if e["tipo"] == "DevolucionConfirmada"]
        self.assertEqual(len(devoluciones), 1)
        self.assertEqual(devoluciones[0]["eventId"], event_id)
        agente2.poll()
        devoluciones = [e for e in pub_ok.events if e["tipo"] == "DevolucionConfirmada"]
        self.assertEqual(len(devoluciones), 1)
        self.assertIsNone(self.store.get_pending_context("L-01"))

    def test_08_comando_duplicado_no_activa_nuevamente_la_cerradura(self):
        self.agent.handle(json.dumps(self._command("cmd-08", 808)))
        self.agent.handle(json.dumps(self._command("cmd-08", 808)))
        self.assertEqual(self.hw.open_calls, 1)
        ejecutados = [e for e in self.publisher.events if e["tipo"] == "ComandoEjecutado"]
        self.assertEqual(len(ejecutados), 2)
        self.assertEqual(ejecutados[0]["eventId"], ejecutados[1]["eventId"])
        self.assertEqual(ejecutados[0]["rentaId"], 808)
        self.assertEqual(self._pending(), [])

    def test_09_fallo_de_publicacion_no_bloquea_otros_comandos(self):
        pub = SelectiveFailurePublisher({"DevolucionConfirmada"})
        agente = self._make_agent(publisher=pub)
        agente.handle(json.dumps(self._command("cmd-09", 909)))
        _reconcile_and_close(self.hw, agente)
        agente.poll()
        self.assertEqual([e for e in pub.events if e["tipo"] == "DevolucionConfirmada"], [])
        self.assertEqual(len(self._pending()), 1)
        agente.handle(json.dumps(self._command("cmd-10", 910)))
        self.assertEqual(self.hw.open_calls, 2)
        ejecutados = [e for e in pub.events if e["tipo"] == "ComandoEjecutado"]
        self.assertEqual([e["commandId"] for e in ejecutados], ["cmd-09", "cmd-10"])

    def test_10_eventos_heredados_se_consideran_publicados(self):
        event = self._event("evt-legacy", tipo="Falla")
        key = "falla:L-01:legacy"
        self.store.put_event(key, event)
        self._close_store()
        self.store = CommandStore(self.path)
        self.addCleanup(self._close_store)
        fila = self.store.outbox_get(key)
        self.assertEqual(json.loads(fila[0]), event)
        self.assertEqual(fila[1], 1)
        pub = MemoryEventPublisher()
        agente = self._make_agent(publisher=pub)
        otro = self._event("evt-nuevo", tipo="Falla")
        self.assertTrue(agente.publish_once(otro, key))
        # Ya se consideraba publicado: no se reenvía ni se regenera el eventId.
        self.assertEqual(pub.events, [])
        self.assertEqual(json.loads(self.store.outbox_get(key)[0]), event)


if __name__ == '__main__': unittest.main(verbosity=2)
