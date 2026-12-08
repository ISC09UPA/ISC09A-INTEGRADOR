using InvernaderoInteligente.API.Seguridad;
using InvernaderoInteligente.API.Servicios;
using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>
/// Diagnóstico de plantas con Custom Vision (SCRUM-49) + fusión con humedad de suelo (SCRUM-70).
/// La app manda una foto y recibe especie, estado, nivel (ok/atencion/critico) y recomendación.
/// </summary>
[ApiController]
[Authorize]
[Route("api/[controller]")]
public class DiagnosticosController(IDiagnosticoService service) : ControllerBase
{
    /// <summary>Custom Vision acepta hasta 4 MB por imagen en predicción.</summary>
    private const long MaxImagenBytes = 4 * 1024 * 1024;
    private const long MaxSolicitudBytes = MaxImagenBytes + 64 * 1024;

    private static readonly HashSet<string> TiposPermitidos = new(StringComparer.OrdinalIgnoreCase)
    {
        "image/jpeg", "image/jpg", "image/png", "image/bmp", "image/gif", "application/octet-stream"
    };

    /// <summary>Analiza una foto (campo "foto", JPG/PNG de hasta 4 MB) y guarda el diagnóstico.</summary>
    [HttpPost]
    [Idempotente] // la cola sin conexión de la app: la misma foto no se analiza dos veces
    [EnableRateLimiting(LimiteAuth.PoliticaAzure)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(MaxSolicitudBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxSolicitudBytes)]
    [ProducesResponseType(typeof(DiagnosticoDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status413PayloadTooLarge)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    public async Task<ActionResult<DiagnosticoDto>> Post(
        [FromForm(Name = "foto")] IFormFile? foto,
        [FromForm] CrearDiagnosticoDto dto,
        CancellationToken ct)
    {
        if (foto is null || foto.Length == 0)
            return Problem(statusCode: StatusCodes.Status400BadRequest,
                title: "Se requiere una foto en el campo 'foto'.");

        if (foto.Length > MaxImagenBytes)
            return Problem(statusCode: StatusCodes.Status413PayloadTooLarge,
                title: "La foto no puede superar 4 MB.");

        if (!TiposPermitidos.Contains(foto.ContentType))
            return Problem(statusCode: StatusCodes.Status400BadRequest,
                title: "La foto debe ser JPG, PNG, BMP o GIF.");

        byte[] imagen;
        await using (var flujo = foto.OpenReadStream())
        using (var memoria = new MemoryStream())
        {
            await flujo.CopyToAsync(memoria, ct);
            imagen = memoria.ToArray();
        }

        var creado = await service.AnalizarAsync(imagen, dto, ct);
        return CreatedAtAction(nameof(GetPorId), new { id = creado.Id }, creado);
    }

    /// <summary>Historial de diagnósticos (más recientes primero).</summary>
    [HttpGet]
    [ProducesResponseType(typeof(IEnumerable<DiagnosticoDto>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IEnumerable<DiagnosticoDto>>> Get(
        [FromQuery] FiltroDiagnosticosDto filtro,
        CancellationToken ct) =>
        Ok(await service.ObtenerAsync(filtro, ct));

    /// <summary>
    /// Último diagnóstico (para "estado de la planta" en la app, SCRUM-51). Con origen=camara, solo la cámara de la
    /// Raspberry: Inicio muestra la planta del invernadero, no la última foto del teléfono.
    /// </summary>
    [HttpGet("ultimo")]
    [ProducesResponseType(typeof(DiagnosticoDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<DiagnosticoDto>> GetUltimo(
        [FromQuery] int? invernaderoId,
        [FromQuery, RegularExpression("^(app|camara)$", ErrorMessage = "Origen debe ser 'app' o 'camara'.")] string? origen,
        CancellationToken ct)
    {
        var ultimo = await service.ObtenerUltimoAsync(invernaderoId, origen, ct);
        return ultimo is null ? NotFound() : Ok(ultimo);
    }

    /// <summary>Consulta un diagnóstico por su Id.</summary>
    [HttpGet("{id:int}")]
    [ProducesResponseType(typeof(DiagnosticoDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<DiagnosticoDto>> GetPorId(int id, CancellationToken ct)
    {
        var diagnostico = await service.ObtenerPorIdAsync(id, ct);
        return diagnostico is null ? NotFound() : Ok(diagnostico);
    }

    /// <summary>
    /// La foto del diagnóstico (teléfono o cámara de la Raspberry), leída de Blob con la sesión del usuario.
    /// Nunca se da una URL pública. 404 si no tiene foto o ya se borró por antigüedad.
    /// </summary>
    [HttpGet("{id:int}/imagen")]
    [ProducesResponseType(typeof(FileContentResult), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetImagen(int id, CancellationToken ct)
    {
        var imagen = await service.ObtenerImagenAsync(id, ct);
        if (imagen is null)
            return NotFound();
        Response.Headers.CacheControl = "private, max-age=86400";
        return File(imagen.Contenido, imagen.ContentType);
    }
}
