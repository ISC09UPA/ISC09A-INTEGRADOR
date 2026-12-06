using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Mvc;
using AlimentadorInteligente.Application.Interfaces;
using AlimentadorInteligente.Domain.DTOs;

namespace AlimentadorInteligente.API.Controllers;

// Entrada HTTP para los eventos de la Raspberry. Normalmente llegan por la cola de Service Bus;
// esto sirve para probar sin Azure (Swagger / curl) con el mismo JSON que arma alimentador_inteligente.py.
// No usa JWT: se identifica con el header x-device-key (Device:Key).
[ApiController]
[Route("api/iot")]
public class IotController(IDeviceEventService events, IConfiguration config) : ControllerBase
{
    // POST api/iot/events
    // body: { "dispositivo": "alimentador-01", "hora_utc": "...", "evento": "DISPENSADO", "modo": "automatico", ... }
    [HttpPost("events")]
    public async Task<IActionResult> Event([FromBody] DeviceEventDto evento, CancellationToken ct)
    {
        var expected = config["Device:Key"] ?? string.Empty;
        var given = Request.Headers["x-device-key"].ToString();

        var valid = expected.Length > 0 &&
                    CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(given), Encoding.UTF8.GetBytes(expected));
        if (!valid) return Unauthorized(new { error = "Clave de dispositivo inválida" });

        await events.ProcessAsync(evento, ct);
        return StatusCode(StatusCodes.Status201Created, new { ok = true });
    }
}
