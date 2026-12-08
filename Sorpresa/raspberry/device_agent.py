"""Agente LockerSmart: recibe comandos y publica eventos desde cachés de hardware."""
import json, math, os, re, sqlite3, time, uuid, logging
from datetime import datetime, timezone
import hardware
from hardware import LockerHardware, HardwareError
try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass
logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("lockersmart-device")

def _env_float(nombre, defecto):
    try:
        return float(os.getenv(nombre, defecto))
    except (TypeError, ValueError):
        return float(defecto)


# Latencia: la espera de recepción también marca cada cuánto se revisa la telemetría
# (devolución/presencia/fallas); 1 s mantiene el ciclo completo por debajo de ~2 s.
RECEIVE_WAIT_SECONDS = _env_float("RECEIVE_WAIT_SECONDS", 1)
# Un comando más viejo que esto no abre la puerta: el usuario probablemente ya se fue
# (coincide con el vencimiento de comandos del backend, 2 min).
COMMAND_MAX_AGE_SECONDS = _env_float("COMMAND_MAX_AGE_SECONDS", 120)
OUTBOX_FLUSH_SECONDS = _env_float("OUTBOX_FLUSH_SECONDS", 10)
RECONNECT_MAX_SECONDS = _env_float("RECONNECT_MAX_SECONDS", 30)
# Latido: el backend marca el locker "en línea" y solo renta lockers con latido reciente.
HEARTBEAT_SECONDS = _env_float("HEARTBEAT_SECONDS", 60)

_estado_reloj = {"revisado": 0.0, "confiable": True}


def reloj_confiable():
    """False si el sistema reporta que el reloj NO está sincronizado (Pi sin RTC ni NTP).

    En ese caso la antigüedad del comando no es medible: se confía en el TTL de Service Bus
    (el backend fija TimeToLive = vigencia del comando) y no se rechaza por edad.
    Si no se puede consultar (Windows, contenedor) se asume confiable.
    """
    ahora = time.monotonic()
    if ahora - _estado_reloj["revisado"] < 60 and _estado_reloj["revisado"]:
        return _estado_reloj["confiable"]
    confiable = datetime.now(timezone.utc).year >= 2025
    if confiable:
        try:
            import subprocess
            salida = subprocess.run(
                ["timedatectl", "show", "-p", "NTPSynchronized", "--value"],
                capture_output=True, text=True, timeout=2).stdout.strip().lower()
            if salida == "no":
                confiable = False
        except Exception:
            pass
    if not confiable and _estado_reloj["confiable"]:
        log.warning("Reloj del sistema sin sincronizar: se omite la validación de antigüedad "
                    "de comandos (Service Bus descarta los vencidos). Revisa 'timedatectl'.")
    _estado_reloj.update(revisado=ahora, confiable=confiable)
    return confiable


def _parse_utc(texto):
    """ISO-8601 de .NET (hasta 7 decimales, con o sin Z) a datetime UTC; None si no aplica."""
    if not isinstance(texto, str) or not texto:
        return None
    t = texto.strip().replace("Z", "+00:00").replace("z", "+00:00")
    t = re.sub(r"(\.\d{6})\d+", r"\1", t)
    try:
        fecha = datetime.fromisoformat(t)
    except ValueError:
        return None
    if fecha.tzinfo is None:
        fecha = fecha.replace(tzinfo=timezone.utc)
    return fecha.astimezone(timezone.utc)


class MensajeInvalido(ValueError):
    """El cuerpo no es JSON: reintentar no lo arregla, va a dead-letter."""


# Centinelas: "sin override", "usar caché sin protección" y override explícito.
_PUERTA_SIN_OVERRIDE = object()
_PUERTA_DESDE_CACHE = object()


class CommandStore:
    """Persistencia local de idempotencia; nunca consulta Azure SQL.

    La tabla heredada ``rentas_contexto`` se conserva únicamente como histórico.
    Las asociaciones utilizables por el agente viven en ``aperturas_confirmadas``:
    ``command_id`` identifica la apertura confirmada y ``confirmada`` indica que
    ese contexto ya se consumió en una devolución.
    """

    def __init__(self, path):
        self.db = sqlite3.connect(path)
        self.db.execute("CREATE TABLE IF NOT EXISTS commands (command_id TEXT PRIMARY KEY, event_json TEXT NOT NULL)")
        self.db.execute("CREATE TABLE IF NOT EXISTS store_values (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        # H-05: el evento completo se persiste antes de intentar publicarlo.
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS outbox "
            "(key TEXT PRIMARY KEY, event_json TEXT NOT NULL, published INTEGER NOT NULL DEFAULT 0)")
        # Histórico: no se elimina ni se reinicializa.
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS rentas_contexto "
            "(renta_id INTEGER PRIMARY KEY, locker_codigo TEXT NOT NULL, command_id TEXT, "
            "confirmada INTEGER NOT NULL DEFAULT 0)")
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS aperturas_confirmadas "
            "(id INTEGER PRIMARY KEY AUTOINCREMENT, "
            "command_id TEXT NOT NULL UNIQUE, "
            "renta_id INTEGER NOT NULL, "
            "locker_codigo TEXT NOT NULL, "
            "event_id TEXT NOT NULL, "
            "confirmada INTEGER NOT NULL DEFAULT 0)")
        # Una renta no puede tener dos contextos pendientes a la vez.
        self.db.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS ux_aperturas_renta_pendiente "
            "ON aperturas_confirmadas(renta_id) WHERE confirmada=0")
        self.db.execute(
            "CREATE INDEX IF NOT EXISTS ix_aperturas_locker_confirmada "
            "ON aperturas_confirmadas(locker_codigo, confirmada)")
        self._migrate_legacy_outbox()
        self._migrate_legacy_contexts()
        self.db.commit()

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        self.close()

    def get(self, command_id):
        cur = self.db.execute("SELECT event_json FROM commands WHERE command_id=?", (command_id,))
        try:
            row = cur.fetchone()
            return json.loads(row[0]) if row else None
        finally:
            cur.close()

    def put(self, command_id, event):
        cur = self.db.execute("INSERT OR REPLACE INTO commands VALUES (?,?)", (command_id, json.dumps(event, ensure_ascii=False)))
        try:
            self.db.commit()
        finally:
            cur.close()

    def get_value(self, key):
        cur = self.db.execute("SELECT value FROM store_values WHERE key=?", (key,))
        try:
            row = cur.fetchone()
            return row[0] if row else None
        finally:
            cur.close()

    def set_value(self, key, value):
        cur = self.db.execute("INSERT OR REPLACE INTO store_values VALUES (?,?)", (key, str(value)))
        try:
            self.db.commit()
        finally:
            cur.close()

    def get_event(self, key):
        raw = self.get_value(key)
        return json.loads(raw) if raw else None

    def put_event(self, key, event):
        self.set_value(key, json.dumps(event, ensure_ascii=False))

    def _migrate_legacy_outbox(self):
        """Los eventos ya guardados en store_values se consideran publicados."""
        cur = self.db.execute("SELECT key, value FROM store_values")
        rows = cur.fetchall()
        cur.close()
        for key, value in rows:
            try:
                event = json.loads(value)
            except (TypeError, ValueError):
                continue
            if not isinstance(event, dict) or not isinstance(event.get("eventId"), str):
                continue
            cur = self.db.execute(
                "INSERT OR IGNORE INTO outbox (key, event_json, published) VALUES (?, ?, 1)",
                (key, value))
            cur.close()

    def outbox_enqueue(self, key, event):
        """Persiste el evento antes de publicar; devuelve (evento, publicado)."""
        payload = json.dumps(event, ensure_ascii=False)
        cur = self.db.execute("SELECT event_json, published FROM outbox WHERE key=?", (key,))
        row = cur.fetchone()
        cur.close()
        if row:
            return json.loads(row[0]), row[1] == 1
        cur = self.db.execute(
            "INSERT OR IGNORE INTO outbox (key, event_json, published) VALUES (?, ?, 0)",
            (key, payload))
        cur.close()
        self.db.commit()
        cur = self.db.execute("SELECT event_json, published FROM outbox WHERE key=?", (key,))
        row = cur.fetchone()
        cur.close()
        return json.loads(row[0]), row[1] == 1

    def outbox_get(self, key):
        cur = self.db.execute("SELECT event_json, published FROM outbox WHERE key=?", (key,))
        try:
            return cur.fetchone()
        finally:
            cur.close()

    def outbox_get_pending(self):
        cur = self.db.execute(
            "SELECT key, event_json FROM outbox WHERE published=0 ORDER BY rowid")
        try:
            return cur.fetchall()
        finally:
            cur.close()

    def outbox_mark_published(self, key):
        """Confirma la entrega y refleja el evento en store_values de forma atómica."""
        cur = None
        try:
            cur = self.db.execute(
                "SELECT event_json FROM outbox WHERE key=? AND published=0", (key,))
            row = cur.fetchone()
            cur.close()
            cur = None
            if row is None:
                return False
            cur = self.db.execute(
                "UPDATE outbox SET published=1 WHERE key=? AND published=0", (key,))
            self.db.execute("INSERT OR REPLACE INTO store_values VALUES (?,?)", (key, row[0]))
            self.db.commit()
            return True
        except Exception:
            self.db.rollback()
            raise
        finally:
            if cur is not None:
                cur.close()

    @staticmethod
    def _legacy_command_key(renta_id, command_id):
        return command_id if command_id else "legacy:%s" % renta_id

    def _event_id_for_command(self, command_id):
        """Recupera el eventId persistido de un comando, si existe."""
        if not command_id:
            return ""
        cur = self.db.execute("SELECT event_json FROM commands WHERE command_id=?", (command_id,))
        try:
            row = cur.fetchone()
        finally:
            cur.close()
        if not row:
            return ""
        try:
            event = json.loads(row[0])
        except (TypeError, ValueError):
            return ""
        event_id = event.get("eventId") if isinstance(event, dict) else None
        return event_id if isinstance(event_id, str) else ""

    def _migrate_legacy_contexts(self):
        """Copia el histórico una sola vez y lo marca como consumido.

        El esquema anterior no distinguía aperturas confirmadas de rechazadas,
        por lo que ningún registro heredado puede volver a quedar pendiente.
        La tabla original se conserva intacta.
        """
        cur = self.db.execute(
            "SELECT renta_id, locker_codigo, command_id FROM rentas_contexto")
        rows = cur.fetchall()
        cur.close()
        for renta_id, locker_codigo, command_id in rows:
            key = self._legacy_command_key(renta_id, command_id)
            event_id = self._event_id_for_command(command_id)
            cur = self.db.execute(
                "INSERT INTO aperturas_confirmadas "
                "(command_id, renta_id, locker_codigo, event_id, confirmada) "
                "SELECT ?, ?, ?, ?, 1 "
                "WHERE NOT EXISTS (SELECT 1 FROM aperturas_confirmadas WHERE command_id=?)",
                (key, renta_id, locker_codigo, event_id, key))
            cur.close()

    def set_renta_context(self, renta_id, locker_codigo, command_id, event_id=None):
        """Asocia un RentaId a un commandId cuya apertura fue confirmada.

        Nunca reabre un contexto consumido ni sobrescribe otro existente.
        Devuelve True solo cuando se insertó una asociación nueva.
        """
        if not command_id or renta_id is None:
            return False
        cur = self.db.execute(
            "SELECT 1 FROM aperturas_confirmadas "
            "WHERE renta_id=? AND confirmada=1 LIMIT 1", (renta_id,))
        consumed = cur.fetchone() is not None
        cur.close()
        if consumed:
            log.warning("Renta %s ya fue utilizada; no se registra otro contexto", renta_id)
            return False
        cur = self.db.execute(
            "SELECT command_id FROM aperturas_confirmadas "
            "WHERE renta_id=? AND confirmada=0 LIMIT 1", (renta_id,))
        row = cur.fetchone()
        cur.close()
        if row and row[0] != command_id:
            log.warning("Renta %s ya tiene un contexto pendiente; se conserva el original", renta_id)
            return False
        try:
            cur = self.db.execute(
                "INSERT INTO aperturas_confirmadas "
                "(command_id, renta_id, locker_codigo, event_id, confirmada) "
                "VALUES (?, ?, ?, ?, 0) "
                "ON CONFLICT(command_id) DO NOTHING",
                (command_id, renta_id, locker_codigo, event_id or ""))
            inserted = cur.rowcount > 0
            cur.close()
            self.db.commit()
            return inserted
        except sqlite3.IntegrityError:
            log.warning("No se pudo registrar el contexto del comando %s", command_id)
            return False

    def get_pending_context(self, locker_codigo):
        """Devuelve el único contexto pendiente del locker, o None si es ambiguo."""
        cur = self.db.execute(
            "SELECT command_id, renta_id, locker_codigo, event_id "
            "FROM aperturas_confirmadas WHERE locker_codigo=? AND confirmada=0",
            (locker_codigo,))
        rows = cur.fetchall()
        cur.close()
        if len(rows) != 1:
            return None
        command_id, renta_id, locker, event_id = rows[0]
        if locker != locker_codigo:
            return None
        return {
            "command_id": command_id,
            "renta_id": renta_id,
            "locker_codigo": locker,
            "event_id": event_id,
        }

    def get_pending_renta(self, locker_codigo):
        context = self.get_pending_context(locker_codigo)
        return context["renta_id"] if context else None

    def mark_renta_confirmed(self, renta_id, command_id=None):
        """Marca como consumido el contexto utilizado por una devolución."""
        if command_id:
            cur = self.db.execute(
                "UPDATE aperturas_confirmadas SET confirmada=1 "
                "WHERE command_id=? AND renta_id=? AND confirmada=0",
                (command_id, renta_id))
        else:
            cur = self.db.execute(
                "UPDATE aperturas_confirmadas SET confirmada=1 "
                "WHERE renta_id=? AND confirmada=0", (renta_id,))
        cur.close()
        self.db.commit()

    def close(self):
        self.db.close()


class ServiceBusEventPublisher:
    """Publicador real. Solo se crea cuando no se inyecta uno falso."""

    def __init__(self, sender, message_factory):
        self.sender = sender
        self.message_factory = message_factory

    def send(self, event):
        self.sender.send_messages(
            self.message_factory(json.dumps(event, ensure_ascii=False), content_type="application/json"))

    def close(self):
        self.sender.close()


class MemoryEventPublisher:
    """Publicador falso: captura eventos en memoria, sin Service Bus."""

    def __init__(self, fail=False):
        self.events = []
        self.fail = fail

    def send(self, event):
        if self.fail:
            raise RuntimeError("Falla simulada de publicación")
        self.events.append(json.loads(json.dumps(event, ensure_ascii=False)))


class DeviceAgent:
    FAULT_DETAILS = frozenset({
        "sin_lecturas", "peso_no_disponible", "distancia_no_disponible",
        "contradiccion_peso_distancia", "puerta_sin_lectura",
    })

    def __init__(self, publisher=None, hw=None, store=None, code=None):
        self.receiver = None
        self.client = None
        self._conn = None
        if publisher is None:
            conn = os.getenv("SERVICE_BUS_CONNECTION_STRING", "")
            if not conn or "REEMPLAZAR" in conn:
                raise RuntimeError("Configura SERVICE_BUS_CONNECTION_STRING en .env")
            self._conn = conn
            publisher = self._connect()

        self.publisher = publisher
        self.code = code or os.getenv("LOCKER_CODE", "L-01")
        self.hw = hw if hw is not None else LockerHardware()
        self.store = store if store is not None else CommandStore(
            os.getenv("DATABASE_PATH", "./device_state.sqlite3"))
        self._fault_detail = None
        self._fault_cycles = 0
        # commandId de una apertura confirmada cuya caché aún no se reconcilió.
        # Se persiste para conservar la protección también tras un reinicio.
        self._puerta_abierta_command_id = self.store.get_value(self._door_key()) or None
        # H-05: recuperar eventos pendientes de una ejecución anterior.
        self.flush_outbox()

    def _connect(self):
        """Crea cliente, receptor y publicador de Service Bus (también al reconectar)."""
        try:
            from azure.servicebus import ServiceBusClient, ServiceBusMessage
        except ImportError as exc:
            raise RuntimeError("Instala dependencias: pip install -r requirements.txt") from exc
        self.client = ServiceBusClient.from_connection_string(self._conn)
        self.receiver = self.client.get_queue_receiver(
            queue_name=os.getenv("COMMANDS_QUEUE", "locker-commands"), max_wait_time=RECEIVE_WAIT_SECONDS)
        sender = self.client.get_queue_sender(queue_name=os.getenv("EVENTS_QUEUE", "locker-events"))
        return ServiceBusEventPublisher(sender, ServiceBusMessage)

    def _disconnect(self):
        for recurso in (self.receiver, getattr(self.publisher, "sender", None), self.client):
            try:
                if recurso is not None:
                    recurso.close()
            except Exception:  # la conexión ya estaba rota
                pass

    def _reconnect(self):
        self._disconnect()
        self.publisher = self._connect()
        log.info("Reconectado a Service Bus")
        self.flush_outbox()

    @staticmethod
    def now():
        return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    @staticmethod
    def _valid_weight(value):
        try:
            return value is not None and math.isfinite(float(value)) and float(value) >= 0
        except (TypeError, ValueError):
            return False

    @staticmethod
    def _valid_renta_id(value):
        if isinstance(value, bool):
            return None
        if not isinstance(value, int):
            if isinstance(value, str) and value.strip().isdigit():
                value = int(value.strip())
            else:
                return None
        return value if value > 0 else None

    def snapshot(self):
        """Única vía de lectura de sensores: caché del hardware, sin GPIO."""
        snap = self.hw.snapshot()
        return snap if isinstance(snap, dict) else {}

    @staticmethod
    def _puerta_cruda(snap):
        """Lectura literal de caché; None no se convierte en False."""
        puerta = snap.get("puertaCerrada")
        return puerta if puerta is True or puerta is False else None

    def _puerta_efectiva(self, snap):
        """Estado de puerta utilizable; None significa desconocido, no cerrado."""
        if self._puerta_abierta_command_id is not None:
            # La caché puede ser anterior a la apertura confirmada por open_locker().
            # Mientras no se observe puerta abierta, no se afirma ni cerrado ni abierto.
            return None
        return self._puerta_cruda(snap)

    def _sync_door(self, snap):
        """Reconcilia la caché solo al observar una lectura posterior de puerta abierta."""
        if self._puerta_abierta_command_id is None:
            return
        if snap.get("puertaCerrada") is False:
            self._puerta_abierta_command_id = None
            self.store.set_value(self._door_key(), "")

    def publish(self, event):
        self.publisher.send(event)

    def publish_once(self, event, key):
        """Outbox local: guarda antes de publicar y marca solo tras el éxito.

        Devuelve True cuando el evento está publicado (ahora o en un intento
        anterior) y False cuando sigue pendiente. Un fallo de publicación o de
        guardado no se propaga: el evento queda en la outbox para reintentarse.
        """
        stored, published = self.store.outbox_enqueue(key, event)
        if published:
            return True
        try:
            self.publish(stored)
        except Exception as exc:
            log.warning("Outbox %s sigue pendiente; no se publicó: %s", key, exc)
            return False
        try:
            self.store.outbox_mark_published(key)
        except Exception as exc:
            log.warning("Outbox %s publicado pero no marcado; se reintentará: %s", key, exc)
            return False
        return True

    def flush_outbox(self):
        """Reintenta los eventos pendientes (arranque, reconexión y cada OUTBOX_FLUSH_SECONDS)."""
        entregados = 0
        for key, payload in self.store.outbox_get_pending():
            try:
                event = json.loads(payload)
            except (TypeError, ValueError):
                log.warning("Outbox %s con JSON inválido; se omite", key)
                continue
            if not isinstance(event, dict):
                continue
            try:
                self.publish(event)
            except Exception as exc:
                log.warning("Outbox %s sigue pendiente tras reinicio: %s", key, exc)
                continue
            try:
                self.store.outbox_mark_published(key)
            except Exception as exc:
                log.warning("Outbox %s publicado pero no marcado tras reinicio: %s", key, exc)
                continue
            entregados += 1
        return entregados

    def _build_event(self, tipo, *, command_id=None, renta_id=None, detalle=None,
                     puerta_cerrada=_PUERTA_SIN_OVERRIDE):
        snap = self.snapshot()
        event = {
            "eventId": str(uuid.uuid4()),
            "lockerCodigo": self.code,
            "tipo": tipo,
            "timestampUtc": self.now(),
        }
        if command_id:
            event["commandId"] = command_id
        peso = snap.get("pesoKg")
        if self._valid_weight(peso):
            event["pesoKg"] = float(peso)
        # H-03: la confirmación física prevalece sobre la caché. ComandoRechazado
        # conserva su comportamiento anterior (lectura cruda de la caché).
        if puerta_cerrada is _PUERTA_SIN_OVERRIDE:
            puerta = self._puerta_efectiva(snap)
        elif puerta_cerrada is _PUERTA_DESDE_CACHE:
            puerta = self._puerta_cruda(snap)
        else:
            puerta = puerta_cerrada
        if puerta is True or puerta is False:
            event["puertaCerrada"] = puerta
        presencia = snap.get("presenciaDetectada")
        if presencia is True or presencia is False:
            event["presenciaDetectada"] = presencia
        renta = self._valid_renta_id(renta_id)
        if renta is not None:
            event["rentaId"] = renta
        detail = detalle if detalle is not None else snap.get("detalle")
        if isinstance(detail, str) and detail:
            event["detalle"] = detail
        return event

    def _command_event(self, command, success, detail, puerta_cerrada=_PUERTA_SIN_OVERRIDE):
        command = command if isinstance(command, dict) else {}
        if puerta_cerrada is _PUERTA_SIN_OVERRIDE:
            require_confirm = os.getenv("REQUIRE_DOOR_CONFIRMATION", "true").lower() == "true"
            if success is True and not require_confirm:
                # Sensor no confiable: no afirmar puerta abierta (evita bloquear siguientes aperturas).
                puerta_cerrada = _PUERTA_DESDE_CACHE
            else:
                puerta_cerrada = False if success is True else _PUERTA_DESDE_CACHE
        return self._build_event(
            "ComandoEjecutado" if success is True else "ComandoRechazado",
            command_id=command.get("commandId"),
            renta_id=command.get("rentaId"),
            detalle=detail,
            puerta_cerrada=puerta_cerrada,
        )

    def _capture_photo_bytes(self):
        import tempfile, subprocess, shutil
        fd, path = tempfile.mkstemp(suffix=".jpg")
        os.close(fd)
        cmds = [
            ["rpicam-still", "-o", path, "-t", "700", "--nopreview", "--width", "1280", "--height", "720"],
            ["libcamera-still", "-o", path, "-t", "700", "--nopreview", "--width", "1280", "--height", "720"],
            ["fswebcam", "-r", "1280x720", "--no-banner", path],
        ]
        try:
            for cmd in cmds:
                if shutil.which(cmd[0]) is None:
                    continue
                try:
                    res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=12)
                except Exception:
                    continue
                if res.returncode == 0 and os.path.exists(path) and os.path.getsize(path) > 1000:
                    with open(path, "rb") as f:
                        return f.read()
            raise HardwareError("No se pudo capturar foto (camara no disponible en la Pi)")
        finally:
            try:
                if os.path.exists(path):
                    os.remove(path)
            except Exception:
                pass

    def _handle_capture(self, command):
        cid = command.get("commandId")
        datos = command.get("datos") if isinstance(command.get("datos"), dict) else {}
        upload_url = datos.get("uploadUrl")
        if not upload_url:
            base = os.getenv("API_BASE_URL", "").rstrip("/")
            if base:
                upload_url = base + f"/api/dispositivos/capturas/{cid}/rostro"
        if not upload_url:
            return self._command_event(command, False, "No hay uploadUrl configurado para la captura")
        try:
            foto = self._capture_photo_bytes()
        except Exception as exc:
            # Informar al backend para que la UI no quede esperando.
            try:
                import requests
                requests.post(upload_url, data={"error": str(exc)}, timeout=10)
            except Exception:
                pass
            return self._command_event(command, False, f"No se pudo capturar la foto: {exc}")
        try:
            import requests
            resp = requests.post(upload_url, files={"Foto": ("rostro.jpg", foto, "image/jpeg")}, timeout=25)
            if 200 <= resp.status_code < 300:
                return self._command_event(command, True, "Foto capturada y enviada para verificacion")
            body = resp.text[:500]
            return self._command_event(command, False, f"Error subiendo foto ({resp.status_code}): {body}")
        except Exception as exc:
            return self._command_event(command, False, f"No se pudo enviar la foto al backend: {exc}")

    def handle(self, message):
        recibido = time.monotonic()
        try:
            command = json.loads(str(message))
        except (TypeError, ValueError) as exc:
            log.warning("Mensaje no JSON: %s", exc)
            raise MensajeInvalido(f"Mensaje no JSON: {exc}") from exc
        if not isinstance(command, dict):
            command = {}

        try:
            required = ("commandId", "accion", "lockerCodigo")
            if any(not command.get(k) for k in required):
                raise ValueError("Comando incompleto: requiere commandId, accion y lockerCodigo")
            if command["lockerCodigo"] != self.code:
                raise ValueError(f"El comando corresponde a {command['lockerCodigo']}, no a {self.code}")
        except ValueError as exc:
            event = self._command_event(command, False, str(exc))
            cid = event.get("commandId")
            if cid:
                self.store.put(cid, event)
            self.publish(event)
            return

        cid = command["commandId"]
        previous = self.store.get(cid)
        if previous:
            log.warning("Comando duplicado %s: se reenvía confirmación almacenada", cid)
            self.publish(previous)
            return

        renta_id = self._valid_renta_id(command.get("rentaId"))
        accion = str(command["accion"]).lower()
        apertura_confirmada = False
        creado = _parse_utc(command.get("creadoUtc"))
        edad = (datetime.now(timezone.utc) - creado).total_seconds() if creado else None
        if edad is not None:
            log.info("Comando %s recibido %.0f ms después de crearse", cid, edad * 1000)
        if edad is not None and edad > COMMAND_MAX_AGE_SECONDS and reloj_confiable():
            # Seguridad: no abrir una puerta pedida hace minutos (Pi sin red, cola atrasada).
            event = self._command_event(
                command, False, "Comando vencido (%.0f s); no se abrió por seguridad" % edad)
        elif accion == "capturarrostro":
            event = self._handle_capture(command)
        elif accion != "abrir":
            event = self._command_event(command, False, f"Acción no soportada: {command.get('accion')}")
        elif self.hw.simulation:
            # En simulación no hubo acción física verificable: no se afirma ejecución.
            event = self._command_event(command, False, "SIMULACIÓN: no se verificó ejecución física")
        else:
            self._apply_weight_preset(command)
            try:
                executed = self.hw.open_locker()
            except HardwareError as exc:
                event = self._command_event(command, False, str(exc))
            else:
                if executed is True:
                    require_door_confirm = os.getenv("REQUIRE_DOOR_CONFIRMATION", "true").lower() == "true"
                    if require_door_confirm:
                        # H-03: la apertura confirmada se asocia al commandId y
                        # prevalece sobre la cache hasta su reconciliacion.
                        self._puerta_abierta_command_id = cid
                        self.store.set_value(self._door_key(), cid)
                        event = self._command_event(command, True, "Apertura confirmada por el sensor de puerta")
                        apertura_confirmada = True
                    else:
                        # Sensor no confiable: se pulso el rele. No se afirma puerta abierta en el evento/cache,
                        # pero SI se marca apertura_confirmada para guardar contexto de renta (devolucion).
                        event = self._command_event(command, True, "Apertura comandada (sin confirmación de sensor de puerta)",
                                                    puerta_cerrada=_PUERTA_DESDE_CACHE)
                        apertura_confirmada = True
                else:
                    event = self._command_event(command, False, "El hardware no confirmó la apertura")

        # Guardar antes de publicar evita repetir la activación si hay redelivery.
        self.store.put(cid, event)
        # H-01: solo una apertura confirmada y persistida crea contexto de renta.
        if apertura_confirmada and renta_id is not None:
            self.store.set_renta_context(renta_id, self.code, cid, event.get("eventId"))
        self.publish(event)
        log.info("Comando %s -> %s en %.0f ms (Pi)", cid, event.get("tipo"),
                 (time.monotonic() - recibido) * 1000)

    def _presence_key(self):
        return "presencia:" + self.code

    def _door_key(self):
        return "puerta_abierta:" + self.code

    def _check_presence(self, snap):
        if (snap.get("estadoPresencia") != hardware.PRESENCE_OCCUPIED or
                snap.get("estadoLectura") != hardware.PRESENCE_OCCUPIED or
                snap.get("presenciaDetectada") is not True):
            return
        if self.store.get_value(self._presence_key()) == hardware.PRESENCE_OCCUPIED:
            return
        event = self._build_event("PresenciaDetectada", detalle="Transición confirmada a OCUPADO")
        self.publish(event)
        self.store.set_value(self._presence_key(), hardware.PRESENCE_OCCUPIED)

    @staticmethod
    def _require_weight():
        """False cuando el HX711 no es confiable (PRESENCE_REQUIRE_WEIGHT=false)."""
        return os.getenv("PRESENCE_REQUIRE_WEIGHT", "true").lower() == "true"

    def _apply_weight_preset(self, command):
        """Fija el peso de respaldo según el objeto del comando (Datos).

        Permite que cada apertura informe un peso esperado distinto sin depender
        del HX711: Datos["pesoKg"] explícito o Datos["objeto"] contra WEIGHT_PRESETS.
        """
        setter = getattr(self.hw, "set_weight_preset", None)
        if setter is None:
            return
        datos = command.get("datos") if isinstance(command.get("datos"), dict) else {}
        if not datos.get("objeto") and datos.get("pesoKg") is None:
            return
        try:
            aplicado = setter(objeto=datos.get("objeto"), peso_kg=datos.get("pesoKg"))
            log.info("Peso de respaldo para el objeto %r: %.3f kg", datos.get("objeto"), aplicado)
        except Exception as exc:
            log.warning("No se pudo aplicar el peso de respaldo: %s", exc)

    def _return_readings_valid(self, snap):
        # H-03: una apertura confirmada aún no reconciliada bloquea cualquier
        # devolución, aunque la caché todavía diga puerta cerrada.
        if self._puerta_abierta_command_id is not None:
            return False
        if snap.get("estadoPresencia") != hardware.PRESENCE_EMPTY:
            return False
        if snap.get("estadoLectura") != hardware.PRESENCE_EMPTY:
            return False
        if snap.get("presenciaDetectada") is not False:
            return False
        if snap.get("puertaCerrada") is not True:
            return False
        valid = snap.get("lecturasValidas")
        if not isinstance(valid, dict):
            return False
        if self._require_weight():
            if any(valid.get(k) is not True for k in ("peso", "distancia", "puerta")):
                return False
            return self._valid_weight(snap.get("pesoKg"))
        # Peso no confiable: la devolución se valida con distancia + puerta.
        if any(valid.get(k) is not True for k in ("distancia", "puerta")):
            return False
        return True

    def _check_return(self, snap):
        if not self._return_readings_valid(snap):
            return
        context = self.store.get_pending_context(self.code)
        if context is None:
            return
        if context.get("locker_codigo") != self.code:
            return
        # La asociación debe corresponder a un ComandoEjecutado persistido.
        stored = self.store.get(context.get("command_id"))
        if (not isinstance(stored, dict) or
                stored.get("tipo") != "ComandoEjecutado" or
                stored.get("eventId") != context.get("event_id")):
            return
        renta_id = context.get("renta_id")
        if renta_id is None:
            return
        key = "devolucion:%s:%d" % (self.code, renta_id)
        event = self._build_event(
            "DevolucionConfirmada", renta_id=renta_id,
            detalle="Devolución confirmada por peso, distancia y puerta")
        if self.publish_once(event, key):
            self.store.mark_renta_confirmed(renta_id, command_id=context.get("command_id"))

    def _fault_threshold(self):
        try:
            return max(1, int(os.getenv("FAULT_CONFIRM_CYCLES", "3")))
        except (TypeError, ValueError):
            return 3

    def _check_faults(self, snap):
        detail = snap.get("detalle")
        is_fault = (snap.get("estadoLectura") == hardware.PRESENCE_INDETERMINADO and
                    isinstance(detail, str) and detail in self.FAULT_DETAILS)
        if not is_fault:
            self._fault_detail = None
            self._fault_cycles = 0
            return
        if detail == self._fault_detail:
            self._fault_cycles += 1
        else:
            self._fault_detail = detail
            self._fault_cycles = 1
        if self._fault_cycles < self._fault_threshold():
            return
        key = "falla:%s:%s" % (self.code, detail)
        if self.store.get_event(key) is not None:
            return
        self.publish_once(self._build_event(
            "Falla",
            detalle="Lecturas inválidas persistentes (%s, %d ciclos)" % (detail, self._fault_cycles)), key)

    def poll(self):
        """Revisa telemetría usando solo cachés; apto para el bucle de recepción."""
        snap = self.snapshot()
        # Solo una lectura posterior de puerta abierta reconcilia la caché.
        self._sync_door(snap)
        self._check_presence(snap)
        self._check_return(snap)
        self._check_faults(snap)

    def send_heartbeat(self):
        """Publica un Latido (no usa outbox: si falla, el siguiente lo reemplaza)."""
        try:
            self.publish(self._build_event("Latido", detalle="agente_activo"))
            return True
        except Exception as exc:
            log.warning("No se pudo enviar el latido: %s", exc)
            return False

    def _process(self, msg):
        """Atiende un mensaje y lo liquida: complete, dead-letter (inválido) o abandon (reintento)."""
        try:
            self.handle(msg)
        except MensajeInvalido as exc:
            log.error("Mensaje inválido enviado a dead-letter: %s", exc)
            self.receiver.dead_letter_message(
                msg, reason="json_invalido", error_description=str(exc)[:1000])
            return
        except Exception:
            log.exception("Error atendiendo comando; Service Bus lo reintentará")
            self.receiver.abandon_message(msg)
            return
        self.receiver.complete_message(msg)

    def run(self):
        log.info("Agente activo. locker=%s simulation=%s espera=%.1fs",
                 self.code, self.hw.simulation, RECEIVE_WAIT_SECONDS)
        espera_reconexion = 1.0
        ultimo_flush = time.monotonic()
        ultimo_latido = None
        try:
            while True:
                if self.receiver:
                    try:
                        for msg in self.receiver.receive_messages(
                                max_message_count=5, max_wait_time=RECEIVE_WAIT_SECONDS):
                            self._process(msg)
                        espera_reconexion = 1.0
                    except Exception as exc:
                        # Sin red / Service Bus caído: el locker sigue vigilando sensores
                        # y los eventos quedan en la outbox hasta reconectar.
                        log.warning("Service Bus no disponible (%s); reintento en %.0f s", exc, espera_reconexion)
                        self._safe_poll()
                        time.sleep(espera_reconexion)
                        espera_reconexion = min(espera_reconexion * 2, RECONNECT_MAX_SECONDS)
                        try:
                            self._reconnect()
                        except Exception as exc2:
                            log.warning("Reconexión fallida: %s", exc2)
                        continue
                # Heartbeat primero: mantiene "en linea" aunque la lectura de sensores se bloquee.
                if HEARTBEAT_SECONDS > 0 and (
                        ultimo_latido is None or time.monotonic() - ultimo_latido >= HEARTBEAT_SECONDS):
                    ultimo_latido = time.monotonic()
                    self.send_heartbeat()
                self._safe_poll()
                if time.monotonic() - ultimo_flush >= OUTBOX_FLUSH_SECONDS:
                    ultimo_flush = time.monotonic()
                    self.flush_outbox()
                time.sleep(0.1)
        finally:
            self.hw.close()
            self._disconnect()
            self.store.close()

    def _safe_poll(self):
        try:
            self.poll()
        except Exception:
            log.exception("No se pudo actualizar telemetría; se reintentará en el próximo ciclo")


if __name__ == "__main__":
    DeviceAgent().run()
