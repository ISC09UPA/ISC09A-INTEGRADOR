using InvernaderoInteligente.API.Servicios;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace InvernaderoInteligente.API.Controllers;

[ApiController]
[Route("api/[controller]")]
public class AuthController(IUsuarioService usuarios, IRegistroService registro, IGeneradorToken tokens) : ControllerBase
{
    /// <summary>Correo y contraseña → JWT (expira en 12 h).</summary>
    [HttpPost("login")]
    [AllowAnonymous]
    [EnableRateLimiting(LimiteAuth.Politica)]
    [ProducesResponseType(typeof(LoginRespuestaDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    public async Task<ActionResult<LoginRespuestaDto>> Login(LoginDto dto, CancellationToken ct)
    {
        var usuario = await usuarios.ValidarAsync(dto.Email, dto.Password, ct);
        if (usuario is null)
            return Problem(statusCode: StatusCodes.Status401Unauthorized, title: "Correo o contraseña incorrectos.");
        return Ok(tokens.Generar(usuario));
    }

    /// <summary>
    /// Crea una cuenta sin verificar (rol "operador") y manda un código de 6 dígitos al correo.
    /// La sesión se obtiene después con /verificar.
    /// </summary>
    [HttpPost("registro")]
    [AllowAnonymous]
    [EnableRateLimiting(LimiteAuth.Politica)]
    [ProducesResponseType(typeof(RegistroPendienteDto), StatusCodes.Status202Accepted)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    public async Task<ActionResult<RegistroPendienteDto>> Registro(RegistroDto dto, CancellationToken ct) =>
        Accepted(await registro.RegistrarAsync(dto, ct));

    /// <summary>Código correcto → correo verificado y sesión iniciada (misma respuesta que /login).</summary>
    [HttpPost("verificar")]
    [AllowAnonymous]
    [EnableRateLimiting(LimiteAuth.Politica)]
    [ProducesResponseType(typeof(LoginRespuestaDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    public async Task<ActionResult<LoginRespuestaDto>> Verificar(VerificarCorreoDto dto, CancellationToken ct)
    {
        var usuario = await registro.VerificarAsync(dto.Email, dto.Codigo, ct);
        return Ok(tokens.Generar(usuario));
    }

    /// <summary>Manda otro código (1 por minuto por cuenta).</summary>
    [HttpPost("reenviar-codigo")]
    [AllowAnonymous]
    [EnableRateLimiting(LimiteAuth.Politica)]
    [ProducesResponseType(typeof(RegistroPendienteDto), StatusCodes.Status202Accepted)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    public async Task<ActionResult<RegistroPendienteDto>> ReenviarCodigo(ReenviarCodigoDto dto, CancellationToken ct) =>
        Accepted(await registro.ReenviarCodigoAsync(dto.Email, ct));

    /// <summary>Usuario de la sesión actual (para revisar que el token siga siendo válido).</summary>
    [HttpGet("yo")]
    [Authorize]
    public async Task<ActionResult<UsuarioDto>> Yo(CancellationToken ct)
    {
        var usuario = int.TryParse(User.FindFirst("sub")?.Value, out var id) ? await usuarios.ObtenerAsync(id, ct) : null;
        return usuario is { Activo: true, EmailVerificado: true } ? Ok(usuario) : Unauthorized();
    }
}
