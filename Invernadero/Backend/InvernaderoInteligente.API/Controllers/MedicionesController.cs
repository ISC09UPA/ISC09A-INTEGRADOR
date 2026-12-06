using InvernaderoInteligente.API.Seguridad;
using Microsoft.AspNetCore.Authorization;
using System.ComponentModel.DataAnnotations;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.AspNetCore.Mvc;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>Mediciones manuales de la planta (altura y hojas) para la predicción de crecimiento.</summary>
[ApiController]
[Authorize]
[Route("api/[controller]")]
public class MedicionesController(IMedicionService service) : ControllerBase
{
    /// <summary>Mediciones en orden cronológico (las más recientes, máximo `limite`).</summary>
    [HttpGet]
    [ProducesResponseType(typeof(IEnumerable<MedicionDto>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IEnumerable<MedicionDto>>> Get(
        [FromQuery, Range(1, int.MaxValue)] int? invernaderoId,
        [FromQuery, Range(1, 365)] int limite = 60,
        CancellationToken ct = default) =>
        Ok(await service.ObtenerAsync(invernaderoId, limite, ct));

    /// <summary>Registra una medición (una por día: si ya existe ese día, se reemplaza).</summary>
    [HttpPost]
    [Authorize(Policy = Politicas.Operador)]
    [Idempotente] // la cola sin conexión de la app
    [ProducesResponseType(typeof(MedicionDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<MedicionDto>> Post(CrearMedicionDto dto, CancellationToken ct) =>
        Ok(await service.GuardarAsync(dto, ct));
}
