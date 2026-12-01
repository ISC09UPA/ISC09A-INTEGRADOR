using Microsoft.AspNetCore.Authorization;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.AspNetCore.Mvc;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>Alertas del invernadero (sin agua, humedad baja, temperatura alta, riego, Raspberry sin datos).</summary>
[ApiController]
[Authorize]
[Route("api/[controller]")]
public class AlertasController(IAlertaService alertas, INotificadorCorreo correo) : ControllerBase
{
    /// <summary>Alertas más recientes primero.</summary>
    [HttpGet]
    [ProducesResponseType(typeof(IEnumerable<AlertaDto>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IEnumerable<AlertaDto>>> Get([FromQuery] FiltroAlertasDto filtro, CancellationToken ct) =>
        Ok(await alertas.ObtenerAsync(filtro, ct));

    /// <summary>¿El correo está configurado?</summary>
    [AllowAnonymous]
    [HttpGet("estado")]
    public ActionResult<object> Estado() => Ok(new { correoConfigurado = correo.Configurado });

    [HttpPost("{id:int}/leida")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> MarcarLeida(int id, CancellationToken ct) =>
        await alertas.MarcarLeidaAsync(id, ct) ? NoContent() : NotFound();

    [HttpPost("leidas")]
    public async Task<ActionResult<object>> MarcarTodasLeidas([FromQuery] int? invernaderoId, CancellationToken ct) =>
        Ok(new { marcadas = await alertas.MarcarTodasLeidasAsync(invernaderoId, ct) });
}
