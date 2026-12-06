using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Mvc;
using AlimentadorInteligente.Application.Interfaces;
using AlimentadorInteligente.Domain.DTOs;

namespace AlimentadorInteligente.API.Controllers;

// Endpoint para el dispensador (ESP32/Arduino). No usa JWT: se identifica con el header x-device-key.
[Route("api/device")]
public class DeviceController(IFeedingService feedings, IConfiguration config) : ControllerBase
{
    // POST api/device/feedings   body: { "pet_id": 1, "amount_g": 40 }
    [HttpPost("feedings")]
    public async Task<IActionResult> Feed([FromBody] DeviceFeedRequestDto request)
    {
        var expected = config["Device:Key"] ?? string.Empty;
        var given = Request.Headers["x-device-key"].ToString();

        var valid = expected.Length > 0 &&
                    CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(given), Encoding.UTF8.GetBytes(expected));
        if (!valid) return Unauthorized(new { error = "Clave de dispositivo inválida" });

        await feedings.RegisterAutomaticAsync(request.PetId, request.AmountG);
        return StatusCode(StatusCodes.Status201Created, new { ok = true });
    }
}
