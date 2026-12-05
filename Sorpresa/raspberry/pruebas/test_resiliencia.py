"""Resiliencia del agente: comandos vencidos, mensajes inválidos, reconexión y outbox.

python -m unittest discover -s pruebas -p "test_resiliencia.py"
"""
import json
import os
import shutil
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock
from unittest.mock import patch

import sys
AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(AQUI))  # carpeta raspberry
sys.path.insert(0, AQUI)

import device_agent
from device_agent import CommandStore, MemoryEventPublisher
from test_agent import FakeHardware


class FakeReceiver:
    """Receptor de Service Bus falso: entrega lotes programados o lanza errores."""

    def __init__(self, lotes):
        self.lotes = list(lotes)
        self.completados, self.abandonados, self.dead_letter = [], [], []
        self.cerrado = False

    def receive_messages(self, max_message_count=1, max_wait_time=None):
        if not self.lotes:
            raise KeyboardInterrupt  # fin del escenario
        lote = self.lotes.pop(0)
        if isinstance(lote, Exception):
            raise lote
        return lote

    def complete_message(self, msg):
        self.completados.append(msg)

    def abandon_message(self, msg):
        self.abandonados.append(msg)

    def dead_letter_message(self, msg, reason=None, error_description=None):
        self.dead_letter.append((msg, reason))

    def close(self):
        self.cerrado = True


def _iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%S.%f") + "1Z"  # 7 decimales, como .NET


class ResilienciaTests(unittest.TestCase):
    def _agent(self, publisher=None, **hw):
        carpeta = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, carpeta, True)
        store = CommandStore(os.path.join(carpeta, "state.db"))
        self.hw = FakeHardware(**hw)
        self.pub = publisher or MemoryEventPublisher()
        agent = device_agent.DeviceAgent(publisher=self.pub, hw=self.hw, store=store, code="L-01")
        self.addCleanup(store.close)
        return agent

    @staticmethod
    def _cmd(cid="c-1", **extra):
        c = {"commandId": cid, "accion": "Abrir", "lockerCodigo": "L-01", "rentaId": 5}
        c.update(extra)
        return json.dumps(c)

    # --- Comandos vencidos -------------------------------------------------
    def test_comando_reciente_abre(self):
        agent = self._agent()
        agent.handle(self._cmd(creadoUtc=_iso(datetime.now(timezone.utc) - timedelta(seconds=1))))
        self.assertEqual(self.hw.open_calls, 1)
        self.assertEqual(self.pub.events[-1]["tipo"], "ComandoEjecutado")

    def test_comando_vencido_no_abre(self):
        agent = self._agent()
        viejo = datetime.now(timezone.utc) - timedelta(seconds=device_agent.COMMAND_MAX_AGE_SECONDS + 30)
        with patch.object(device_agent, "reloj_confiable", return_value=True):
            agent.handle(self._cmd(creadoUtc=_iso(viejo)))
        self.assertEqual(self.hw.open_calls, 0, "No debe activar el relevador")
        evento = self.pub.events[-1]
        self.assertEqual(evento["tipo"], "ComandoRechazado")
        self.assertIn("vencido", evento["detalle"])

    def test_reloj_sin_sincronizar_no_rechaza_por_edad(self):
        # Sin NTP la edad no es medible; Service Bus (TTL) ya descartó los comandos vencidos.
        agent = self._agent()
        viejo = datetime.now(timezone.utc) - timedelta(hours=3)
        with patch.object(device_agent, "reloj_confiable", return_value=False):
            agent.handle(self._cmd(creadoUtc=_iso(viejo)))
        self.assertEqual(self.hw.open_calls, 1)

    def test_reloj_confiable_detecta_ntp_sin_sincronizar(self):
        class Salida:
            stdout = "no\n"
        device_agent._estado_reloj.update(revisado=0.0, confiable=True)
        self.addCleanup(device_agent._estado_reloj.update, revisado=0.0, confiable=True)
        with patch("subprocess.run", return_value=Salida()):
            self.assertFalse(device_agent.reloj_confiable())

    def test_comando_sin_fecha_se_atiende(self):
        agent = self._agent()
        agent.handle(self._cmd())
        self.assertEqual(self.hw.open_calls, 1)

    # --- Liquidación de mensajes ------------------------------------------
    def test_json_invalido_va_a_dead_letter(self):
        agent = self._agent()
        agent.receiver = FakeReceiver([["{no es json"]])
        with mock.patch.object(device_agent.time, "sleep"), self.assertRaises(KeyboardInterrupt):
            agent.run()
        self.assertEqual(len(agent.receiver.dead_letter), 1)
        self.assertEqual(agent.receiver.dead_letter[0][1], "json_invalido")
        self.assertEqual(agent.receiver.abandonados, [])

    def test_error_de_publicacion_se_reintenta_con_abandon(self):
        class Falla(MemoryEventPublisher):
            def send(self, event):
                raise RuntimeError("sin red")
        agent = self._agent(publisher=Falla())
        receptor = FakeReceiver([[self._cmd()]])
        agent.receiver = receptor
        with mock.patch.object(device_agent.time, "sleep"), self.assertRaises(KeyboardInterrupt):
            agent.run()
        self.assertEqual(len(receptor.abandonados), 1)
        self.assertEqual(receptor.completados, [])

    def test_comando_valido_se_completa(self):
        agent = self._agent()
        receptor = FakeReceiver([[self._cmd()]])
        agent.receiver = receptor
        with mock.patch.object(device_agent.time, "sleep"), self.assertRaises(KeyboardInterrupt):
            agent.run()
        self.assertEqual(len(receptor.completados), 1)

    # --- Reconexión --------------------------------------------------------
    def test_reconecta_con_espera_creciente_y_sigue_vigilando(self):
        agent = self._agent()
        agent.receiver = FakeReceiver([ConnectionError("red caída"), ConnectionError("red caída")])
        nuevo = FakeReceiver([[self._cmd("c-2")]])
        reconexiones = []

        def reconectar():
            reconexiones.append(1)
            if len(reconexiones) == 2:
                agent.receiver = nuevo

        esperas = []
        with mock.patch.object(agent, "_reconnect", side_effect=reconectar), \
                mock.patch.object(agent, "poll") as poll, \
                mock.patch.object(device_agent.time, "sleep", side_effect=esperas.append), \
                self.assertRaises(KeyboardInterrupt):
            agent.run()
        self.assertEqual(len(reconexiones), 2)
        self.assertEqual(esperas[:2], [1.0, 2.0], "backoff exponencial")
        self.assertGreaterEqual(poll.call_count, 2, "los sensores se revisan aun sin red")
        self.assertEqual(len(nuevo.completados), 1, "tras reconectar atiende comandos")

    # --- Outbox ------------------------------------------------------------
    def test_outbox_se_vacia_periodicamente(self):
        class Intermitente(MemoryEventPublisher):
            caido = True

            def send(self, event):
                if self.caido:
                    raise RuntimeError("sin red")
                super().send(event)
        pub = Intermitente()
        agent = self._agent(publisher=pub)
        self.assertFalse(agent.publish_once({"tipo": "Falla", "lockerCodigo": "L-01"}, "k1"))
        pub.caido = False
        agent.receiver = FakeReceiver([[], []])
        relojes = iter([0, 0, device_agent.OUTBOX_FLUSH_SECONDS + 1] + [10_000] * 50)
        with mock.patch.object(device_agent.time, "monotonic", side_effect=lambda: next(relojes)), \
                mock.patch.object(device_agent.time, "sleep"), self.assertRaises(KeyboardInterrupt):
            agent.run()
        self.assertTrue(any(e.get("tipo") == "Falla" for e in pub.events),
                        "el evento pendiente se publicó sin reiniciar el agente")

    def test_latido_se_publica_al_iniciar_y_periodicamente(self):
        agent = self._agent()
        agent.receiver = FakeReceiver([[], [], []])
        relojes = iter([0, 0, 0, 1, device_agent.HEARTBEAT_SECONDS + 5] + [10_000] * 50)
        with mock.patch.object(device_agent.time, "monotonic", side_effect=lambda: next(relojes)),                 mock.patch.object(device_agent.time, "sleep"), self.assertRaises(KeyboardInterrupt):
            agent.run()
        latidos = [e for e in self.pub.events if e["tipo"] == "Latido"]
        self.assertGreaterEqual(len(latidos), 2)
        self.assertEqual(latidos[0]["lockerCodigo"], "L-01")
        self.assertIn("eventId", latidos[0])

    def test_latido_fallido_no_detiene_el_agente(self):
        class Falla(MemoryEventPublisher):
            def send(self, event):
                raise RuntimeError("sin red")
        agent = self._agent(publisher=Falla())
        self.assertFalse(agent.send_heartbeat())

    def test_fecha_net_con_siete_decimales(self):
        f = device_agent._parse_utc("2026-12-05T10:00:00.1234567Z")
        self.assertEqual(f.tzinfo, timezone.utc)
        self.assertIsNone(device_agent._parse_utc("no-fecha"))


if __name__ == "__main__":
    unittest.main()
