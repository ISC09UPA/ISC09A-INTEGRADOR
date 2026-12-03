using InvernaderoInteligente.API.Seguridad;
using InvernaderoInteligente.API.Servicios;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>
/// Teselas PNG del mapa base (Leaflet dentro del WebView de la app). Solo aceptan el token corto de
/// GET /api/Viveros/teselas/token (Authorization: Bearer ...), no el de sesión.
/// </summary>
[ApiController]
[Route("api/Viveros/teselas")]
[Authorize(Policy = Politicas.Teselas)]
public class TeselasController(IViverosService viveros) : ControllerBase
{
    [HttpGet("{z:int:range(0,20)}/{x:int:min(0)}/{y:int:min(0)}.png")]
    [EnableRateLimiting(LimiteAuth.PoliticaTeselas)]
    [ProducesResponseType(typeof(FileContentResult), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> Tesela(int z, int x, int y, CancellationToken ct)
    {
        var limite = 1 << z;
        if (x >= limite || y >= limite)
            return NotFound();
        Response.Headers.CacheControl = "private, max-age=86400"; // pide token: no la guardan proxies
        return File(await viveros.ObtenerTeselaAsync(z, x, y, ct), "image/png");
    }
}
