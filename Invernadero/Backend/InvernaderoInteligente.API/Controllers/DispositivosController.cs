using Microsoft.AspNetCore.Authorization;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.API.Servicios;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>Teléfonos que reciben las alertas por push.</summary>
[ApiController]
[Authorize]
[Route("api/[controller]")]
public class DispositivosController(IAlertaService alertas) : ControllerBase
{
    /// <summary>Registra (o desactiva con Activo=false) el ExpoPushToken del teléfono y lo liga al usuario de la sesión.</summary>
    [HttpPost("push-token")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> RegistrarPushToken(RegistrarPushTokenDto dto, CancellationToken ct)
    {
        await alertas.RegistrarPushTokenAsync(dto, int.Parse(User.FindFirst("sub")!.Value), ct);
        return NoContent();
    }

    /// <summary>
    /// Deja de mandar push a ese teléfono. Sin sesión: la app lo llama cuando su sesión ya venció (401).
    /// Quien conoce el token solo puede apagar las notificaciones de ese teléfono.
    /// </summary>
    [HttpPost("push-token/baja")]
    [AllowAnonymous]
    [EnableRateLimiting(LimiteAuth.Politica)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> BajaPushToken(BajaPushTokenDto dto, CancellationToken ct)
    {
        await alertas.DesactivarPushTokenAsync(dto.Token, ct);
        return NoContent();
    }
}
