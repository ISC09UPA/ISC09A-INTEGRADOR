using System.Security.Cryptography;
using Microsoft.AspNetCore.RateLimiting;
using AlimentadorInteligente.Application;
using AlimentadorInteligente.Domain.DAOs;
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
public class IotController(IDeviceEventService events, IConfiguration config, IDeviceDao devices, RecognitionProcessor recognition) : ControllerBase
{
    // POST api/iot/events
    // body: { "dispositivo": "alimentador-01", "hora_utc": "...", "evento": "DISPENSADO", "modo": "automatico", ... }
    [HttpPost("events")]
    public async Task<IActionResult> Event([FromBody] DeviceEventDto evento, CancellationToken ct)
    {
        if (!Allowed(evento.Dispositivo)) return Unauthorized(new { error = "Dispositivo no autorizado." });

        await events.ProcessAsync(evento, ct);
        return StatusCode(StatusCodes.Status201Created, new { ok = true });
    }
    private bool Allowed(string? deviceId)
    {
        var expected = config["Device:Key"] ?? "";
        var given = Request.Headers["x-device-key"].ToString();
        return !string.IsNullOrWhiteSpace(expected) && !expected.Contains("CAMBIA-")
            && deviceId == config["Device:Id"]
            && CryptographicOperations.FixedTimeEquals(SHA256.HashData(Encoding.UTF8.GetBytes(given)), SHA256.HashData(Encoding.UTF8.GetBytes(expected)));
    }

    [HttpPost("recognitions")]
    [EnableRateLimiting("recognition")]
    [RequestSizeLimit(17 * 1024 * 1024)]
    public async Task<IActionResult> Recognize([FromForm] string deviceId, [FromForm] List<IFormFile> images, CancellationToken ct)
    {
        if (!Allowed(deviceId)) return Unauthorized(new { error = "Dispositivo no autorizado." });
        var device = await devices.GetByIdAsync(deviceId);
        if (device?.UserId is not { } userId) return Conflict(new { error = "Primero vincula el alimentador desde la app." });
        var record = await recognition.Run(images, userId, deviceId, ct);
        return Created($"/api/detections/{record.Id}", record);
    }
}
