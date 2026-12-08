using InvernaderoInteligente.API.Servicios;
using Microsoft.AspNetCore.RateLimiting;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>
/// Preferencias del usuario de la sesión (cualquier rol). Va aparte de UsuariosController
/// porque aquel exige rol admin en toda la clase.
/// </summary>
[ApiController]
[Authorize]
[Route("api/Usuarios/yo")]
public class UsuarioActualController(IUsuarioService usuarios, IGeneradorToken tokens) : ControllerBase
{
    /// <summary>
    /// Cambia la contraseña pidiendo la actual. Las demás sesiones dejan de servir; esta recibe un token nuevo.
    /// Contraseña actual incorrecta → 400 (no 401, para no cerrar la sesión de la app).
    /// </summary>
    [HttpPut("contrasena")]
    [EnableRateLimiting(LimiteAuth.Politica)]
    [ProducesResponseType(typeof(LoginRespuestaDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    public async Task<ActionResult<LoginRespuestaDto>> PutContrasena(CambiarContrasenaDto dto, CancellationToken ct)
    {
        if (!int.TryParse(User.FindFirst("sub")?.Value, out var id))
            return Unauthorized();
        var usuario = await usuarios.CambiarContrasenaAsync(id, dto.Actual, dto.Nueva, ct);
        return Ok(tokens.Generar(usuario));
    }

    /// <summary>Activa o desactiva las alertas por correo del usuario del JWT.</summary>
    [HttpPut("alertas")]
    [ProducesResponseType(typeof(UsuarioDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<UsuarioDto>> PutAlertas(PreferenciaAlertasDto dto, CancellationToken ct)
    {
        if (!int.TryParse(User.FindFirst("sub")?.Value, out var id))
            return Unauthorized();
        var usuario = await usuarios.CambiarRecibirAlertasAsync(id, dto.RecibirAlertas!.Value, ct);
        return usuario is null ? Unauthorized() : Ok(usuario);
    }
}
