using InvernaderoInteligente.API.Servicios;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace InvernaderoInteligente.API.Controllers;

[ApiController]
[Route("api/[controller]")]
public class AuthController(IUsuarioService usuarios, IGeneradorToken tokens) : ControllerBase
{
    /// <summary>Correo y contraseña → JWT (expira en 12 h).</summary>
    [HttpPost("login")]
    [AllowAnonymous]
    [EnableRateLimiting(LimiteAuth.Politica)]
    [ProducesResponseType(typeof(LoginRespuestaDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    public async Task<ActionResult<LoginRespuestaDto>> Login(LoginDto dto, CancellationToken ct)
    {
        var usuario = await usuarios.ValidarAsync(dto.Email, dto.Password, ct);
        if (usuario is null)
            return Problem(statusCode: StatusCodes.Status401Unauthorized, title: "Correo o contraseña incorrectos.");
        return Ok(tokens.Generar(usuario));
    }

    /// <summary>
    /// Crea una cuenta nueva y deja la sesión iniciada (misma respuesta que /login).
    /// El rol siempre es "operador"; un admin puede cambiarlo después.
    /// </summary>
    [HttpPost("registro")]
    [AllowAnonymous]
    [EnableRateLimiting(LimiteAuth.Politica)]
    [ProducesResponseType(typeof(LoginRespuestaDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    public async Task<ActionResult<LoginRespuestaDto>> Registro(RegistroDto dto, CancellationToken ct)
    {
        var usuario = await usuarios.RegistrarAsync(dto, ct);
        return Ok(tokens.Generar(usuario));
    }

    /// <summary>Usuario de la sesión actual (para revisar que el token siga siendo válido).</summary>
    [HttpGet("yo")]
    [Authorize]
    public async Task<ActionResult<UsuarioDto>> Yo(CancellationToken ct)
    {
        var usuario = int.TryParse(User.FindFirst("sub")?.Value, out var id) ? await usuarios.ObtenerAsync(id, ct) : null;
        return usuario is { Activo: true } ? Ok(usuario) : Unauthorized();
    }
}
