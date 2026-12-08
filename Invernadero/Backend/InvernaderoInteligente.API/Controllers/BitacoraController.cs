using InvernaderoInteligente.API.Seguridad;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>Bitácora de comandos (botón y voz), incluidos los rechazados por permiso, paro o límite. Solo admin.</summary>
[ApiController]
[Route("api/[controller]")]
[Authorize(Policy = Politicas.Admin)]
public class BitacoraController(IBitacoraComandos bitacora) : ControllerBase
{
    /// <summary>Más recientes primero. ?pagina=1&amp;tamano=50 (máximo 100), filtros opcionales accion y resultado.</summary>
    [HttpGet]
    [ProducesResponseType(typeof(PaginaDto<BitacoraComandoDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<PaginaDto<BitacoraComandoDto>>> Get([FromQuery] FiltroBitacoraDto filtro, CancellationToken ct) =>
        Ok(await bitacora.ListarAsync(filtro, ct));
}
