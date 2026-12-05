using InvernaderoInteligente.API.Servicios;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Authorization;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.AspNetCore.Mvc;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>
/// Predicción de próximo riego, agua en 24 h, crecimiento a 7 días y umbral sugerido
/// (modelo invernadero-prediccion publicado en Azure ML, carpeta Invernadero/ML).
/// </summary>
[ApiController]
[Authorize]
[Route("api/[controller]")]
public class PrediccionesController(IPrediccionService service) : ControllerBase
{
    /// <summary>¿El servidor tiene configurado el endpoint de Azure ML?</summary>
    [AllowAnonymous]
    [HttpGet("estado")]
    public ActionResult<object> Estado() => Ok(new { configurado = service.Configurado });

    /// <summary>
    /// La app manda las mediciones de la planta (altura y hojas); la API agrega las lecturas
    /// y los riegos de la base y le pregunta al modelo.
    /// </summary>
    [HttpPost]
    [EnableRateLimiting(LimiteAuth.PoliticaAzure)]
    [ProducesResponseType(typeof(PrediccionDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status422UnprocessableEntity)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    public async Task<ActionResult<PrediccionDto>> Post(SolicitarPrediccionDto dto, CancellationToken ct) =>
        Ok(await service.PredecirAsync(dto, ct));
}
