"""Pruebas de contrato Raspberry (device_agent.py) <-> backend (sin red).

Encadenan:  endpoint abrir -> comando JSON -> DeviceAgent.handle/poll ->
evento JSON -> AzureServiceBusEventsWorker, usando la réplica de las reglas
del backend en backend_simulado.py. No usan GPIO, Azure ni SQL.

Ejecutar desde la carpeta raspberry:
    python -m unittest discover -s pruebas -p "test_contrato*.py" -v
"""
import json
import os
import shutil
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(AQUI))  # carpeta raspberry
sys.path.insert(0, AQUI)

import device_agent  # noqa: E402
from device_agent import CommandStore, MemoryEventPublisher  # noqa: E402
from test_agent import FakeHardware, _valid_snapshot, _occupied_snapshot  # noqa: E402
import backend_simulado as bs  # noqa: E402

USUARIO = 7
OTRO_USUARIO = 8


class _Base(unittest.TestCase):
    def setUp(self):
        self.backend = bs.BackendSimulado()
        self.backend.crear_locker("L-01")
        self.backend.crear_locker("L-02")
        self.renta = self.backend.crear_renta(USUARIO, "L-01")

    def nuevo_agente(self, code="L-01", snapshot=None, **hw):
        d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, d, True)
        store = CommandStore(os.path.join(d, "state.db"))
        self.addCleanup(store.close)
        self.hw = FakeHardware(snapshot=snapshot, **hw)
        self.pub = MemoryEventPublisher()
        return device_agent.DeviceAgent(publisher=self.pub, hw=self.hw, store=store, code=code)

    def entregar(self, agente):
        """Pasa los comandos encolados por el backend al agente (Service Bus)."""
        while self.backend.cola_comandos:
            agente.handle(self.backend.cola_comandos.pop(0))

    def publicar(self, desde=0):
        """Pasa los eventos publicados por el agente al worker del backend."""
        return [self.backend.procesar_evento(json.dumps(e, ensure_ascii=False))
                for e in self.pub.events[desde:]]

    def locker(self, codigo="L-01"):
        return self.backend.lockers[codigo]

    def abrir(self, renta_id=None, usuario=USUARIO, **kw):
        return self.backend.abrir(renta_id or self.renta["id"], usuario, **kw)


class ContratoComandoTests(_Base):
    def test_comando_del_backend_tiene_los_campos_que_exige_el_agente(self):
        status, body = self.abrir()
        self.assertEqual(status, 202)
        cmd = json.loads(self.backend.cola_comandos[0])
        for campo in ("commandId", "accion", "lockerCodigo"):
            self.assertTrue(cmd.get(campo), campo)
        self.assertEqual(cmd["accion"].lower(), "abrir")
        self.assertIsInstance(cmd["rentaId"], int)
        self.assertEqual(body["commandId"], cmd["commandId"])

    def test_todos_los_eventos_del_agente_usan_campos_del_dto(self):
        agente = self.nuevo_agente()
        self.abrir()
        self.entregar(agente)
        permitidos = {"eventId", "commandId", "lockerCodigo", "tipo", "timestampUtc",
                      "pesoKg", "puertaCerrada", "presenciaDetectada", "rentaId", "detalle"}
        for e in self.pub.events:
            self.assertLessEqual(set(e), permitidos)
            evt = bs.deserializar_evento(json.dumps(e))
            self.assertIsNotNone(evt["TimestampUtc"])

    def test_timestamp_del_agente_lo_acepta_el_backend(self):
        texto = device_agent.DeviceAgent.now()
        self.assertTrue(texto.endswith("Z"))
        dt = bs._parse_datetime(texto)
        self.assertLess(abs((dt - datetime.now(timezone.utc)).total_seconds()), 5)


class AperturaTests(_Base):
    def test_apertura_exitosa_actualiza_comando_y_puerta(self):
        agente = self.nuevo_agente()
        status, body = self.abrir()
        self.assertEqual(status, 202)
        self.entregar(agente)
        self.assertEqual(self.hw.open_calls, 1)
        self.assertEqual(self.publicar(), ["completado"])
        cmd = self.backend.comandos[body["commandId"]]
        self.assertEqual(cmd["estado"], bs.EJECUTADO)
        self.assertEqual(cmd["respuestaDispositivo"], "Apertura confirmada por el sensor de puerta")
        self.assertFalse(self.locker()["puertaCerrada"])

    def test_segunda_solicitud_reutiliza_el_comando_activo(self):
        _, b1 = self.abrir()
        _, b2 = self.abrir()
        self.assertEqual(b1["commandId"], b2["commandId"])
        self.assertEqual(len(self.backend.cola_comandos), 1)

    def test_tras_abrir_no_se_permite_otro_comando_con_puerta_abierta(self):
        agente = self.nuevo_agente()
        self.abrir()
        self.entregar(agente)
        self.publicar()
        status, body = self.abrir()
        self.assertEqual(status, 409)
        self.assertIn("puerta", body["error"].lower())

    def test_redelivery_no_acciona_dos_veces_y_el_backend_lo_ignora(self):
        agente = self.nuevo_agente()
        self.abrir()
        mensaje = self.backend.cola_comandos[0]
        self.entregar(agente)
        agente.handle(mensaje)  # Service Bus vuelve a entregar el mismo comando
        self.assertEqual(self.hw.open_calls, 1)
        self.assertEqual(self.pub.events[0]["eventId"], self.pub.events[1]["eventId"])
        self.assertEqual(self.publicar(), ["completado", "completado"])
        self.assertEqual(len(self.backend.eventos), 1)

    def test_error_de_hardware_marca_rechazado(self):
        agente = self.nuevo_agente(open_error="El sensor indica que la puerta ya está abierta")
        _, body = self.abrir()
        self.entregar(agente)
        self.assertEqual(self.publicar(), ["completado"])
        cmd = self.backend.comandos[body["commandId"]]
        self.assertEqual(cmd["estado"], bs.RECHAZADO)
        self.assertIn("puerta", cmd["respuestaDispositivo"])

    def test_hardware_sin_confirmacion_marca_rechazado(self):
        agente = self.nuevo_agente(open_result=False)
        _, body = self.abrir()
        self.entregar(agente)
        self.publicar()
        self.assertEqual(self.backend.comandos[body["commandId"]]["estado"], bs.RECHAZADO)

    def test_modo_simulacion_nunca_reporta_ejecutado(self):
        agente = self.nuevo_agente(simulation=True)
        _, body = self.abrir()
        self.entregar(agente)
        self.publicar()
        self.assertEqual(self.hw.open_calls, 0)
        cmd = self.backend.comandos[body["commandId"]]
        self.assertEqual(cmd["estado"], bs.RECHAZADO)
        self.assertIn("SIMULACIÓN", cmd["respuestaDispositivo"])

    def test_accion_no_soportada_se_rechaza(self):
        agente = self.nuevo_agente()
        _, body = self.abrir()
        cmd = json.loads(self.backend.cola_comandos.pop())
        cmd["accion"] = "Cerrar"
        agente.handle(json.dumps(cmd))
        self.publicar()
        self.assertEqual(self.hw.open_calls, 0)
        self.assertEqual(self.backend.comandos[body["commandId"]]["estado"], bs.RECHAZADO)

    def test_confirmacion_repetida_no_revierte_resultado(self):
        agente = self.nuevo_agente()
        _, body = self.abrir()
        self.entregar(agente)
        self.publicar()
        falso = dict(self.pub.events[0], eventId="otro-evento", tipo="ComandoRechazado")
        self.assertEqual(self.backend.procesar_evento(json.dumps(falso)), "completado")
        self.assertEqual(self.backend.comandos[body["commandId"]]["estado"], bs.EJECUTADO)

    def test_comando_sin_respuesta_expira(self):
        _, body = self.abrir()
        futuro = datetime.now(timezone.utc) + timedelta(minutes=3)
        self.assertEqual(self.backend.expirar_comandos(2, ahora=futuro), 1)
        self.assertEqual(self.backend.comandos[body["commandId"]]["estado"], bs.EXPIRADO)
        # Ya no bloquea: se puede pedir otra apertura.
        status, b2 = self.abrir()
        self.assertEqual(status, 202)
        self.assertNotEqual(b2["commandId"], body["commandId"])

    def test_confirmacion_tardia_de_comando_expirado_se_acepta(self):
        agente = self.nuevo_agente()
        _, body = self.abrir()
        self.backend.expirar_comandos(2, ahora=datetime.now(timezone.utc) + timedelta(minutes=3))
        self.entregar(agente)
        self.assertEqual(self.publicar(), ["completado"])
        # El worker no distingue Expirado: lo sobrescribe con el resultado real.
        self.assertEqual(self.backend.comandos[body["commandId"]]["estado"], bs.EJECUTADO)


class ComandoInvalidoTests(_Base):
    def test_comando_para_otro_locker_va_a_dead_letter_y_queda_enviado(self):
        """Hallazgo: el rechazo sale con lockerCodigo=L-02, el backend lo descarta
        y el comando queda en Enviado hasta que expire."""
        agente = self.nuevo_agente(code="L-02")
        _, body = self.abrir()
        self.entregar(agente)
        self.assertEqual(self.hw.open_calls, 0)
        evento = self.pub.events[0]
        self.assertEqual(evento["tipo"], "ComandoRechazado")
        self.assertEqual(evento["lockerCodigo"], "L-02")
        r = self.publicar()[0]
        self.assertEqual(r[:2], ("dead-letter", "InvalidEvent"))
        self.assertEqual(self.backend.comandos[body["commandId"]]["estado"], bs.ENVIADO)

    def test_comando_incompleto_genera_rechazo_sin_commandid(self):
        agente = self.nuevo_agente()
        agente.handle(json.dumps({"accion": "Abrir", "lockerCodigo": "L-01"}))
        self.assertNotIn("commandId", self.pub.events[0])
        r = self.publicar()[0]
        self.assertEqual(r[:2], ("dead-letter", "InvalidPayload"))

    def test_mensaje_no_json_lanza_excepcion(self):
        agente = self.nuevo_agente()
        with self.assertRaises(ValueError):
            agente.handle("esto no es json")
        self.assertEqual(self.pub.events, [])


class EndpointAbrirReglasTests(_Base):
    def test_token_sin_rostro_403(self):
        self.assertEqual(self.abrir(face_verified=False)[0], 403)

    def test_renta_inexistente_404(self):
        self.assertEqual(self.abrir(renta_id=999)[0], 404)

    def test_renta_de_otro_usuario_403_y_admin_202(self):
        self.assertEqual(self.abrir(usuario=OTRO_USUARIO)[0], 403)
        self.assertEqual(self.abrir(usuario=OTRO_USUARIO, admin=True)[0], 202)

    def test_renta_excedida_409(self):
        r = self.backend.crear_renta(USUARIO, "L-02", estado=bs.EXCEDIDA)
        self.assertEqual(self.abrir(renta_id=r["id"])[0], 409)

    def test_renta_finalizada_409(self):
        r = self.backend.crear_renta(USUARIO, "L-02", estado=bs.FINALIZADA)
        self.assertEqual(self.abrir(renta_id=r["id"])[0], 409)

    def test_locker_en_mantenimiento_409(self):
        self.locker()["estado"] = bs.MANTENIMIENTO
        self.assertEqual(self.abrir()[0], 409)

    def test_falla_de_service_bus_marca_error_envio(self):
        with self.assertRaises(RuntimeError):
            self.abrir(envio_falla=True)
        cmd = next(iter(self.backend.comandos.values()))
        self.assertEqual(cmd["estado"], bs.ERROR_ENVIO)
        # ErrorEnvio no bloquea un nuevo intento.
        self.assertEqual(self.abrir()[0], 202)


class TelemetriaTests(_Base):
    def _abrir_y_cerrar(self, agente):
        self.abrir()
        self.entregar(agente)
        self.hw.update(puertaCerrada=False)  # el sensor ve la puerta abierta
        agente.poll()
        self.hw.update(**_valid_snapshot())  # se cierra vacía
        agente.poll()

    def test_devolucion_finaliza_renta_y_libera_locker(self):
        self.locker()["estado"] = bs.OCUPADO
        agente = self.nuevo_agente()
        self._abrir_y_cerrar(agente)
        tipos = [e["tipo"] for e in self.pub.events]
        self.assertEqual(tipos, ["ComandoEjecutado", "DevolucionConfirmada"])
        self.assertEqual(self.publicar(), ["completado", "completado"])
        renta = self.backend.rentas[self.renta["id"]]
        self.assertEqual(renta["estado"], bs.FINALIZADA)
        self.assertEqual(renta["pesoFinalKg"], 0.12)
        l = self.locker()
        self.assertEqual((l["estado"], l["pesoActualKg"], l["puertaCerrada"]),
                         (bs.DISPONIBLE, 0.0, True))

    def test_devolucion_de_renta_excedida_tambien_finaliza(self):
        agente = self.nuevo_agente()
        self.abrir()
        self.renta["estado"] = bs.EXCEDIDA  # vence después de abrir
        self.entregar(agente)
        self.hw.update(puertaCerrada=False)
        agente.poll()
        self.hw.update(**_valid_snapshot())
        agente.poll()
        self.publicar()
        self.assertEqual(self.backend.rentas[self.renta["id"]]["estado"], bs.FINALIZADA)

    def test_devolucion_se_publica_una_sola_vez(self):
        agente = self.nuevo_agente()
        self._abrir_y_cerrar(agente)
        agente.poll()
        agente.poll()
        self.assertEqual([e["tipo"] for e in self.pub.events].count("DevolucionConfirmada"), 1)

    def test_sin_devolucion_mientras_hay_objeto(self):
        agente = self.nuevo_agente()
        self.abrir()
        self.entregar(agente)
        self.hw.update(puertaCerrada=False)
        agente.poll()
        self.hw.update(**_occupied_snapshot())
        agente.poll()
        tipos = [e["tipo"] for e in self.pub.events]
        self.assertNotIn("DevolucionConfirmada", tipos)
        self.assertIn("PresenciaDetectada", tipos)
        self.assertTrue(all(r == "completado" for r in self.publicar()))

    def test_presencia_ocupa_locker_disponible(self):
        agente = self.nuevo_agente(snapshot=_occupied_snapshot())
        agente.poll()
        self.assertEqual(self.pub.events[0]["tipo"], "PresenciaDetectada")
        self.assertEqual(self.publicar(), ["completado"])
        self.assertEqual(self.locker()["estado"], bs.OCUPADO)
        self.assertEqual(self.locker()["pesoActualKg"], 0.9)

    def test_presencia_no_saca_de_mantenimiento(self):
        self.locker()["estado"] = bs.MANTENIMIENTO
        agente = self.nuevo_agente(snapshot=_occupied_snapshot())
        agente.poll()
        self.publicar()
        self.assertEqual(self.locker()["estado"], bs.MANTENIMIENTO)

    def test_falla_persistente_pone_mantenimiento_y_bloquea_apertura(self):
        snap = _valid_snapshot(estadoLectura="INDETERMINADO", estadoPresencia="INDETERMINADO",
                               presenciaDetectada=None, detalle="sin_lecturas", pesoKg=None,
                               lecturasValidas={"peso": False, "distancia": False, "puerta": True})
        with patch.dict(os.environ, {"FAULT_CONFIRM_CYCLES": "3"}):
            agente = self.nuevo_agente(snapshot=snap)
            for _ in range(5):
                agente.poll()
        self.assertEqual([e["tipo"] for e in self.pub.events], ["Falla"])
        self.assertEqual(self.publicar(), ["completado"])
        self.assertEqual(self.locker()["estado"], bs.MANTENIMIENTO)
        self.assertEqual(self.abrir()[0], 409)

    def test_devolucion_en_mantenimiento_va_a_dead_letter(self):
        agente = self.nuevo_agente()
        self._abrir_y_cerrar(agente)
        self.locker()["estado"] = bs.MANTENIMIENTO
        r = self.publicar()
        self.assertEqual(r[0], "completado")
        self.assertEqual(r[1][:2], ("dead-letter", "InvalidPayload"))
        self.assertEqual(self.backend.rentas[self.renta["id"]]["estado"], bs.ACTIVA)
        self.assertEqual(self.locker()["estado"], bs.MANTENIMIENTO)

    def test_peso_negativo_nunca_se_publica(self):
        agente = self.nuevo_agente(snapshot=_occupied_snapshot(pesoKg=-0.3))
        agente.poll()
        for e in self.pub.events:
            self.assertNotIn("pesoKg", e)
        self.assertTrue(all(r == "completado" for r in self.publicar()))


class ValidacionWorkerTests(_Base):
    def _evt(self, **campos):
        base = {"eventId": "e-1", "lockerCodigo": "L-01", "tipo": "Telemetria"}
        base.update(campos)
        return self.backend.procesar_evento(json.dumps(base))

    def test_evento_minimo_valido(self):
        self.assertEqual(self._evt(), "completado")

    def test_campos_obligatorios(self):
        for falta in ("eventId", "lockerCodigo", "tipo"):
            with self.subTest(falta=falta):
                self.assertEqual(self._evt(**{falta: ""})[1], "InvalidPayload")

    def test_locker_inexistente(self):
        self.assertEqual(self._evt(lockerCodigo="L-99")[1], "InvalidEvent")

    def test_peso_negativo_rechazado(self):
        self.assertEqual(self._evt(pesoKg=-1)[1], "InvalidPayload")

    def test_timestamp_futuro_rechazado(self):
        futuro = (datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat()
        self.assertEqual(self._evt(timestampUtc=futuro)[1], "InvalidPayload")

    def test_tipos_json_incorrectos(self):
        self.assertEqual(self._evt(puertaCerrada="true")[1], "InvalidPayload")
        self.assertEqual(self._evt(eventId=5)[1], "InvalidPayload")

    def test_nombres_sin_distinguir_mayusculas_y_rentaid_texto(self):
        cuerpo = json.dumps({"EventId": "e-2", "LOCKERCODIGO": "L-01", "Tipo": "Telemetria",
                             "rentaId": "12"})
        self.assertEqual(self.backend.procesar_evento(cuerpo), "completado")

    def test_evento_duplicado_se_completa_sin_efecto(self):
        self._evt(tipo="Falla")
        self.locker()["estado"] = bs.DISPONIBLE
        self.assertEqual(self._evt(tipo="Falla"), "completado")
        self.assertEqual(self.locker()["estado"], bs.DISPONIBLE)

    def test_devolucion_requiere_todos_los_datos(self):
        casos = [
            {},
            {"rentaId": self.renta["id"]},
            {"rentaId": self.renta["id"], "pesoKg": 0.1},
            {"rentaId": self.renta["id"], "pesoKg": 0.1, "puertaCerrada": True},
            {"rentaId": self.renta["id"], "pesoKg": 0.1, "puertaCerrada": True,
             "presenciaDetectada": True},
            {"rentaId": 999, "pesoKg": 0.1, "puertaCerrada": True, "presenciaDetectada": False},
        ]
        for i, extra in enumerate(casos):
            with self.subTest(caso=i):
                r = self._evt(eventId=f"d-{i}", tipo="DevolucionConfirmada", **extra)
                self.assertEqual(r[1], "InvalidPayload")
        self.assertEqual(self.backend.rentas[self.renta["id"]]["estado"], bs.ACTIVA)

    def test_confirmacion_de_comando_inexistente(self):
        self.assertEqual(self._evt(tipo="ComandoEjecutado", commandId="nope")[1], "InvalidEvent")


if __name__ == "__main__":
    unittest.main()
