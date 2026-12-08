"""Réplica en Python de las reglas del backend que tocan a la Raspberry.

Reproduce, sin Azure ni SQL, la lógica de:
  - POST /api/dispositivos/rentas/{rentaId}/abrir   (DeviceEndpoints.cs)
  - AzureServiceBusEventsWorker.HandleMessageAsync   (AzureServiceBusEventsWorker.cs)
  - Deserialización System.Text.Json con JsonSerializerDefaults.Web
    (camelCase, nombres sin distinguir mayúsculas, números desde texto).

Si cambias esas clases del backend, actualiza este archivo para que las
pruebas de contrato sigan representando el comportamiento real.
"""
import copy
import json
import math
import uuid
from datetime import datetime, timedelta, timezone

# Enums del dominio (LockerSmart.Domain.Enums)
DISPONIBLE, OCUPADO, MANTENIMIENTO = "Disponible", "Ocupado", "Mantenimiento"
ACTIVA, FINALIZADA, EXCEDIDA = "Activa", "Finalizada", "Excedida"
PENDIENTE, ENVIADO, EJECUTADO, RECHAZADO, EXPIRADO, ERROR_ENVIO = (
    "Pendiente", "Enviado", "Ejecutado", "Rechazado", "Expirado", "ErrorEnvio")


class JsonException(Exception):
    """Equivale a System.Text.Json.JsonException -> dead-letter InvalidPayload."""


class InvalidOperation(Exception):
    """Equivale a InvalidOperationException -> dead-letter InvalidEvent."""


# Tipos de DeviceEventMessage (DeviceMessagingDtos.cs)
_CAMPOS_EVENTO = {
    "eventid": ("EventId", "string"),
    "lockercodigo": ("LockerCodigo", "string"),
    "tipo": ("Tipo", "string"),
    "timestamputc": ("TimestampUtc", "datetime"),
    "pesokg": ("PesoKg", "double"),
    "puertacerrada": ("PuertaCerrada", "bool"),
    "presenciadetectada": ("PresenciaDetectada", "bool"),
    "rentaid": ("RentaId", "int"),
    "detalle": ("Detalle", "string"),
    "commandid": ("CommandId", "string"),
}


def _parse_datetime(texto):
    if not isinstance(texto, str):
        raise JsonException("TimestampUtc debe ser texto ISO 8601")
    t = texto.strip()
    if t.endswith("Z") or t.endswith("z"):
        t = t[:-1] + "+00:00"
    # .NET admite hasta 7 decimales; Python solo 6.
    if "." in t:
        base, resto = t.split(".", 1)
        frac = ""
        while resto and resto[0].isdigit():
            frac += resto[0]
            resto = resto[1:]
        if not frac or len(frac) > 7:
            raise JsonException("Fracción de segundos inválida")
        t = base + "." + frac[:6].ljust(6, "0") + resto
    try:
        dt = datetime.fromisoformat(t)
    except ValueError as exc:
        raise JsonException(f"Fecha inválida: {texto}") from exc
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)  # DateTimeKind.Unspecified: se compara tal cual
    return dt.astimezone(timezone.utc)


def deserializar_evento(cuerpo):
    """JsonSerializer.Deserialize<DeviceEventMessage>(body, Web)."""
    try:
        datos = json.loads(cuerpo)
    except ValueError as exc:
        raise JsonException(str(exc)) from exc
    if datos is None:
        return None
    if not isinstance(datos, dict):
        raise JsonException("Se esperaba un objeto JSON")
    evt = {nombre: None for nombre, _ in _CAMPOS_EVENTO.values()}
    for clave, valor in datos.items():
        campo = _CAMPOS_EVENTO.get(clave.lower())
        if campo is None or valor is None:
            continue  # propiedades desconocidas se ignoran; null deja el default
        nombre, tipo = campo
        if tipo == "string":
            if not isinstance(valor, str):
                raise JsonException(f"{nombre} debe ser texto")
        elif tipo == "bool":
            if not isinstance(valor, bool):
                raise JsonException(f"{nombre} debe ser booleano")
        elif tipo == "int":
            if isinstance(valor, str) and valor.strip().lstrip("-").isdigit():
                valor = int(valor.strip())  # AllowReadingFromString
            elif isinstance(valor, bool) or not isinstance(valor, int):
                raise JsonException(f"{nombre} debe ser entero")
        elif tipo == "double":
            if isinstance(valor, str):
                try:
                    valor = float(valor)
                except ValueError as exc:
                    raise JsonException(f"{nombre} debe ser numérico") from exc
            elif isinstance(valor, bool) or not isinstance(valor, (int, float)):
                raise JsonException(f"{nombre} debe ser numérico")
            valor = float(valor)
        elif tipo == "datetime":
            valor = _parse_datetime(valor)
        evt[nombre] = valor
    return evt


def _iso(dt):
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


class BackendSimulado:
    def __init__(self):
        self.lockers = {}
        self.rentas = {}
        self.comandos = {}
        self.eventos = {}
        self.dead_letter = []
        self.completados = 0
        self.cola_comandos = []
        self._ids = {"locker": 0, "renta": 0}

    # ------------------------------------------------------------ datos
    def crear_locker(self, codigo, estado=DISPONIBLE, peso_max=10.0, puerta_cerrada=True):
        self._ids["locker"] += 1
        locker = {"id": self._ids["locker"], "codigo": codigo, "estado": estado,
                  "pesoMaximoKg": peso_max, "pesoActualKg": 0.0,
                  "puertaCerrada": puerta_cerrada}
        self.lockers[codigo] = locker
        return locker

    def crear_renta(self, usuario_id, codigo_locker, estado=ACTIVA, peso=1.0):
        self._ids["renta"] += 1
        renta = {"id": self._ids["renta"], "usuarioId": usuario_id,
                 "lockerId": self.lockers[codigo_locker]["id"], "estado": estado,
                 "pesoDeclaradoKg": peso, "pesoFinalKg": None, "fechaFinalizacion": None}
        self.rentas[renta["id"]] = renta
        return renta

    def _locker_por_id(self, locker_id):
        return next((l for l in self.lockers.values() if l["id"] == locker_id), None)

    # ------------------------------------------------- endpoint abrir
    def abrir(self, renta_id, usuario_id, face_verified=True, admin=False, envio_falla=False):
        """Devuelve (status_http, cuerpo). El comando enviado queda en cola_comandos."""
        if not face_verified:
            return 403, None
        renta = self.rentas.get(renta_id)
        if renta is None:
            return 404, {"error": "No existe la renta."}
        if renta["usuarioId"] != usuario_id and not admin:
            return 403, None
        if renta["estado"] == EXCEDIDA:
            return 409, {"error": "La renta está excedida."}
        if renta["estado"] != ACTIVA:
            return 409, {"error": "La renta no está activa."}
        locker = self._locker_por_id(renta["lockerId"])
        if locker is None:
            return 404, {"error": "No existe el locker asignado."}
        if locker["estado"] == MANTENIMIENTO:
            return 409, {"error": "El locker está en mantenimiento y no puede abrirse."}
        if not locker["puertaCerrada"]:
            return 409, {"error": "La puerta ya aparece abierta."}
        activos = [c for c in self.comandos.values()
                   if c["rentaId"] == renta_id and c["estado"] in (PENDIENTE, ENVIADO)]
        if activos:
            c = sorted(activos, key=lambda x: x["creadoUtc"])[-1]
            return 202, {"commandId": c["commandId"], "locker": c["lockerCodigo"],
                         "status": c["estado"]}
        command_id = uuid.uuid4().hex  # Guid.ToString("N")
        ahora = datetime.now(timezone.utc)
        mensaje = {  # DeviceCommandMessage serializado con JsonSerializerDefaults.Web
            "commandId": command_id,
            "accion": "Abrir",
            "lockerCodigo": locker["codigo"],
            "rentaId": renta["id"],
            "usuarioId": usuario_id,
            "creadoUtc": _iso(ahora),
            "motivo": "Acceso autorizado mediante reconocimiento facial",
        }
        registro = {"commandId": command_id, "lockerCodigo": locker["codigo"],
                    "rentaId": renta["id"], "usuarioId": usuario_id, "accion": "Abrir",
                    "estado": PENDIENTE, "respuestaDispositivo": None, "creadoUtc": ahora}
        self.comandos[command_id] = registro
        if envio_falla:
            registro["estado"] = ERROR_ENVIO
            raise RuntimeError("Service Bus no disponible")
        self.cola_comandos.append(json.dumps(mensaje, ensure_ascii=False))
        registro["estado"] = ENVIADO
        return 202, {"commandId": command_id, "locker": locker["codigo"], "status": ENVIADO}

    def expirar_comandos(self, minutos=2, ahora=None):
        """CommandExpirationWorker."""
        ahora = ahora or datetime.now(timezone.utc)
        n = 0
        for c in self.comandos.values():
            if c["estado"] in (PENDIENTE, ENVIADO) and c["creadoUtc"] < ahora - timedelta(minutes=minutos):
                c["estado"] = EXPIRADO
                n += 1
        return n

    # ------------------------------------------------ worker de eventos
    def procesar_evento(self, cuerpo):
        """Devuelve "completado" o ("dead-letter", motivo, descripcion)."""
        # Si el worker lanza excepción no llama a SaveChanges: nada se persiste.
        respaldo = copy.deepcopy((self.lockers, self.rentas, self.comandos))
        try:
            evt = deserializar_evento(cuerpo)
            if (evt is None or not (evt["EventId"] or "").strip() or
                    not (evt["LockerCodigo"] or "").strip() or not (evt["Tipo"] or "").strip()):
                raise JsonException("El evento requiere EventId, LockerCodigo y Tipo.")
            peso = evt["PesoKg"]
            if peso is not None and (not math.isfinite(peso) or peso < 0):
                raise JsonException("PesoKg debe ser un número finito mayor o igual a cero.")
            ts = evt["TimestampUtc"]
            if ts is not None and ts > datetime.now(timezone.utc) + timedelta(minutes=5):
                raise JsonException("TimestampUtc no puede estar más de cinco minutos en el futuro.")

            if evt["EventId"] in self.eventos:
                self.completados += 1
                return "completado"

            locker = self.lockers.get(evt["LockerCodigo"])
            if locker is None:
                raise InvalidOperation(f"No existe locker {evt['LockerCodigo']}.")

            tipo = evt["Tipo"].lower()
            if tipo in ("comandoejecutado", "comandorechazado"):
                if not (evt["CommandId"] or "").strip():
                    raise JsonException("La confirmación requiere CommandId.")
                cmd = self.comandos.get(evt["CommandId"])
                if cmd is None or cmd["lockerCodigo"] != evt["LockerCodigo"]:
                    raise InvalidOperation("CommandId inexistente o asociado a otro locker.")
                if cmd["estado"] in (EJECUTADO, RECHAZADO):
                    self._guardar(evt, cuerpo)
                    return "completado"
                cmd["estado"] = EJECUTADO if tipo == "comandoejecutado" else RECHAZADO
                detalle = evt["Detalle"]
                cmd["respuestaDispositivo"] = None if detalle is None else detalle[:1000]

            if evt["PesoKg"] is not None:
                locker["pesoActualKg"] = evt["PesoKg"]
            if evt["PuertaCerrada"] is not None:
                locker["puertaCerrada"] = evt["PuertaCerrada"]

            if tipo == "falla":
                locker["estado"] = MANTENIMIENTO
            elif tipo == "devolucionconfirmada":
                if evt["RentaId"] is None or evt["RentaId"] <= 0:
                    raise JsonException("La devolución requiere un RentaId válido.")
                if evt["PesoKg"] is None:
                    raise JsonException("La devolución requiere un peso final válido.")
                if evt["PuertaCerrada"] is not True or evt["PresenciaDetectada"] is not False:
                    raise JsonException("La devolución requiere puerta cerrada y ausencia de objetos o personas.")
                if locker["estado"] == MANTENIMIENTO:
                    raise JsonException("No se puede liberar un locker en mantenimiento; requiere revisión administrativa.")
                renta = self.rentas.get(evt["RentaId"])
                if (renta is None or renta["lockerId"] != locker["id"] or
                        renta["estado"] not in (ACTIVA, EXCEDIDA)):
                    raise JsonException("No existe una renta activa o excedida que coincida con el locker y RentaId.")
                renta["estado"] = FINALIZADA
                renta["fechaFinalizacion"] = ts or datetime.now(timezone.utc)
                renta["pesoFinalKg"] = evt["PesoKg"]
                locker["estado"] = DISPONIBLE
                locker["pesoActualKg"] = 0.0
            elif (tipo == "presenciadetectada" and evt["PresenciaDetectada"] is True and
                  locker["estado"] == DISPONIBLE):
                locker["estado"] = OCUPADO

            self._guardar(evt, cuerpo)
            return "completado"
        except JsonException as exc:
            r = ("dead-letter", "InvalidPayload", str(exc))
        except InvalidOperation as exc:
            r = ("dead-letter", "InvalidEvent", str(exc))
        self.lockers, self.rentas, self.comandos = respaldo
        self.dead_letter.append((r[1], r[2], cuerpo))
        return r

    def _guardar(self, evt, cuerpo):
        self.eventos[evt["EventId"]] = {"tipo": evt["Tipo"], "lockerCodigo": evt["LockerCodigo"],
                                        "payload": cuerpo}
        self.completados += 1
