"""Raspberry Pi simulada para pruebas locales del backend.

Ejecuta el device_agent.py REAL con hardware falso (sin GPIO) y se comunica
por stdin/stdout en líneas JSON, en lugar de Service Bus:

  entrada  {"op": "comando", "body": "<json del comando>"}
           {"op": "devolver"}   # puerta abierta -> cerrada vacía (DevolucionConfirmada)
           {"op": "ocupar"}     # objeto dentro (PresenciaDetectada)
           {"op": "falla"}      # lecturas inválidas persistentes (Falla)
           {"op": "latido"}     # latido del agente (locker en línea)
  salida   {"eventos": [ ...eventos publicados... ]}

Lo usa el host de pruebas del backend (backend/pruebas/LockerSmart.HostPruebas).
"""
import json
import os
import sys
import tempfile

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(AQUI))

os.environ.setdefault("FAULT_CONFIRM_CYCLES", "3")

import device_agent  # noqa: E402
from device_agent import CommandStore, MemoryEventPublisher  # noqa: E402
from test_agent import FakeHardware, _valid_snapshot, _occupied_snapshot  # noqa: E402


def main():
    codigo = sys.argv[1] if len(sys.argv) > 1 else "L-01"
    carpeta = tempfile.mkdtemp(prefix="pi_simulada_")
    store = CommandStore(os.path.join(carpeta, "state.db"))
    hw = FakeHardware(snapshot=_valid_snapshot())
    pub = MemoryEventPublisher()
    agente = device_agent.DeviceAgent(publisher=pub, hw=hw, store=store, code=codigo)

    for linea in sys.stdin:
        linea = linea.strip()
        if not linea:
            continue
        inicio = len(pub.events)
        try:
            orden = json.loads(linea)
            op = orden.get("op")
            if op == "comando":
                agente.handle(orden["body"])
            elif op == "devolver":
                hw.update(puertaCerrada=False)
                agente.poll()
                hw.update(**_valid_snapshot())
                agente.poll()
            elif op == "ocupar":
                hw.update(**_occupied_snapshot())
                agente.poll()
            elif op == "latido":
                agente.send_heartbeat()
            elif op == "falla":
                hw.update(**_valid_snapshot(
                    estadoLectura="INDETERMINADO", estadoPresencia="INDETERMINADO",
                    presenciaDetectada=None, detalle="sin_lecturas", pesoKg=None,
                    lecturasValidas={"peso": False, "distancia": False, "puerta": True}))
                for _ in range(3):
                    agente.poll()
            respuesta = {"eventos": pub.events[inicio:]}
        except Exception as exc:  # se informa al host sin detener el puente
            respuesta = {"eventos": pub.events[inicio:], "error": f"{type(exc).__name__}: {exc}"}
        sys.stdout.write(json.dumps(respuesta, ensure_ascii=False) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
