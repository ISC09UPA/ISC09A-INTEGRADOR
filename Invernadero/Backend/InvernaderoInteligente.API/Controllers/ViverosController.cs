using InvernaderoInteligente.API.Servicios;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Authorization;
using System.ComponentModel.DataAnnotations;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.API.Seguridad;
using Microsoft.AspNetCore.Mvc;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>Viveros reales cercanos (Azure Maps) para conseguir la especie detectada en la foto.</summary>
[ApiController]
[Authorize]
[Route("api/[controller]")]
public class ViverosController(IViverosService viveros) : ControllerBase
{
    /// <summary>¿El servidor tiene configurada la llave de Azure Maps?</summary>
    [AllowAnonymous]
    [HttpGet("estado")]
    public ActionResult<object> Estado() => Ok(new { configurado = viveros.Configurado });

    /// <summary>GET /api/Viveros?lat=21.88&amp;lon=-102.29&amp;especie=Albahaca&amp;radioKm=10</summary>
    [HttpGet]
    [EnableRateLimiting(LimiteAuth.PoliticaAzure)]
    [ProducesResponseType(typeof(ViverosCercanosDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    public async Task<ActionResult<ViverosCercanosDto>> Get(
        [FromQuery, Required, Range(-90, 90)] double? lat,
        [FromQuery, Required, Range(-180, 180)] double? lon,
        [FromQuery, StringLength(60)] string? especie,
        [FromQuery, Range(1, 50)] double radioKm = 10,
        CancellationToken ct = default) =>
        Ok(await viveros.BuscarAsync(lat!.Value, lon!.Value, radioKm, especie, ct));

    /// <summary>
    /// Token corto (10 min) que el mapa de la app usa para pedir las teselas: el WebView nunca recibe el token de sesión.
    /// </summary>
    [HttpGet("teselas/token")]
    [ProducesResponseType(typeof(TokenTeselasDto), StatusCodes.Status200OK)]
    public ActionResult<TokenTeselasDto> TokenTeselas([FromServices] TokenTeselas tokens)
    {
        var (token, expira) = tokens.Generar(User.FindFirst("sub")?.Value);
        Response.Headers.CacheControl = "no-store";
        return Ok(new TokenTeselasDto(token, expira));
    }

    public sealed record TokenTeselasDto(string Token, DateTime ExpiraEn);
}
