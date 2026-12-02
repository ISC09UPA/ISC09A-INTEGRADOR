using System.ComponentModel.DataAnnotations;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>
/// Fotos de la cámara de la Raspberry. La Raspberry sube con la API key (X-Api-Key, igual que la
/// telemetría); la app ve la última con su sesión.
/// </summary>
[ApiController]
[Route("api/[controller]")]
public class FotosController(IFotoCamaraService fotos) : ControllerBase
{
    /// <summary>1920×1080 en JPEG pesa ~0.3-0.8 MB; 2 MB deja margen.</summary>
    public const long MaxImagenBytes = 2 * 1024 * 1024;
    private const long MaxSolicitudBytes = MaxImagenBytes + 64 * 1024;

    /// <summary>La Raspberry sube una foto (campo "foto", JPG o PNG). Protegido por API key.</summary>
    [HttpPost]
    [AllowAnonymous]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(MaxSolicitudBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxSolicitudBytes)]
    [ProducesResponseType(typeof(FotoCamaraDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status413PayloadTooLarge)]
    public async Task<ActionResult<FotoCamaraDto>> Post(
        [FromForm(Name = "foto")] IFormFile? foto,
        [FromForm, Range(1, int.MaxValue)] int? invernaderoId,
        [FromForm] DateTime? fechaHora,
        CancellationToken ct)
    {
        if (foto is null || foto.Length == 0)
            return Problem(statusCode: StatusCodes.Status400BadRequest, title: "Se requiere la foto en el campo 'foto'.");
        if (foto.Length > MaxImagenBytes)
            return Problem(statusCode: StatusCodes.Status413PayloadTooLarge, title: "La foto no puede superar 2 MB.");

        byte[] imagen;
        await using (var flujo = foto.OpenReadStream())
        using (var memoria = new MemoryStream())
        {
            await flujo.CopyToAsync(memoria, ct);
            imagen = memoria.ToArray();
        }

        // Se revisa el contenido real (no el Content-Type que manda el cliente)
        var tipo = TipoImagen(imagen);
        if (tipo is null)
            return Problem(statusCode: StatusCodes.Status400BadRequest, title: "La foto debe ser JPG o PNG.");

        var guardada = await fotos.GuardarAsync(imagen, tipo, invernaderoId, fechaHora, ct);
        return CreatedAtAction(nameof(GetImagen), new { id = guardada.Id }, guardada);
    }

    /// <summary>Datos de la foto más reciente (404 si la cámara todavía no ha mandado ninguna).</summary>
    [HttpGet("ultima")]
    [Authorize]
    [ProducesResponseType(typeof(FotoCamaraDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<FotoCamaraDto>> GetUltima(
        [FromQuery, Range(1, int.MaxValue)] int? invernaderoId,
        CancellationToken ct) =>
        await fotos.ObtenerUltimaAsync(invernaderoId, ct) is { } ultima ? Ok(ultima) : NotFound();

    /// <summary>La imagen de una foto. No cambia nunca para un mismo Id, así que el teléfono la puede guardar en caché.</summary>
    [HttpGet("{id:int}/imagen")]
    [Authorize]
    [ProducesResponseType(typeof(FileContentResult), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetImagen(int id, CancellationToken ct)
    {
        var imagen = await fotos.ObtenerImagenAsync(id, ct);
        if (imagen is null)
            return NotFound();
        Response.Headers.CacheControl = "private, max-age=86400";
        return File(imagen.Contenido, imagen.ContentType);
    }

    /// <summary>"image/jpeg" o "image/png" según los primeros bytes; null si no es ninguna.</summary>
    public static string? TipoImagen(ReadOnlySpan<byte> datos) =>
        datos.Length >= 3 && datos[0] == 0xFF && datos[1] == 0xD8 && datos[2] == 0xFF ? "image/jpeg"
        : datos.Length >= 8 && datos[..8].SequenceEqual(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A })
            ? "image/png"
            : null;
}
