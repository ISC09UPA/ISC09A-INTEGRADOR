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
public class UsuarioActualController(IUsuarioService usuarios) : ControllerBase
{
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
