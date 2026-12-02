using Microsoft.AspNetCore.Authorization;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.AspNetCore.Mvc;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>Teléfonos que reciben las alertas por push.</summary>
[ApiController]
[Authorize]
[Route("api/[controller]")]
public class DispositivosController(IAlertaService alertas) : ControllerBase
{
    /// <summary>Registra (o desactiva con Activo=false) el ExpoPushToken del teléfono.</summary>
    [HttpPost("push-token")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> RegistrarPushToken(RegistrarPushTokenDto dto, CancellationToken ct)
    {
        // El teléfono queda a nombre de quien inició sesión (no del correo que mande la app):
        // así las alertas dejan de llegarle si su cuenta se desactiva
        dto.Usuario = User.FindFirst("email")?.Value;
        await alertas.RegistrarPushTokenAsync(dto, ct);
        return NoContent();
    }
}
