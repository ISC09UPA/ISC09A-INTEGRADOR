using InvernaderoInteligente.API.Servicios;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Authorization;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.AspNetCore.Mvc;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>
/// Predicción de próximo riego, agua en 24 h, crecimiento a 7 días y umbral sugerido (modelo invernadero-prediccion,
/// carpeta Invernadero/ML): con el endpoint de Azure ML si está configurado, si no con el mismo modelo en ONNX.
/// </summary>
[ApiController]
[Authorize]
[Route("api/[controller]")]
public class PrediccionesController(IPrediccionService service) : ControllerBase
{
    /// <summary>¿Se puede predecir? motor: "endpoint" si hay endpoint de Azure ML, si no "local".</summary>
    [AllowAnonymous]
    [HttpGet("estado")]
    public ActionResult<object> Estado() =>
        Ok(new { configurado = service.Configurado, motor = service.EndpointConfigurado ? "endpoint" : "local" });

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
