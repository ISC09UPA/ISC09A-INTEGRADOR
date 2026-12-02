using InvernaderoInteligente.API.Servicios;
using Microsoft.AspNetCore.Authorization;
using System.Text.Json;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Application.Services;
using Microsoft.AspNetCore.Mvc;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>
/// Comandos por voz: audio -> Azure Speech (fast transcription, es-MX) -> texto ->
/// comando (regar, detener, ventilador, lámpara, modo automático, paro de emergencia, estado) ->
/// Raspberry por IoT Hub.
/// </summary>
[ApiController]
[Authorize]
[Route("api/speech")]
public sealed class SpeechController(
    ITranscriptorVoz transcriptor,
    IComandosDispositivo comandos,
    ILogger<SpeechController> logger) : ControllerBase
{
    private const long MaxAudioBytes = 15 * 1024 * 1024;
    private const long MaxRequestBytes = MaxAudioBytes + 64 * 1024;
    private const int MaxTranscriptionLength = 5000;

    private static readonly HashSet<string> ExtensionesPermitidas =
        new(StringComparer.OrdinalIgnoreCase) { ".aac", ".m4a", ".mp4", ".wav", ".webm", ".ogg", ".mp3" };

    private static readonly HashSet<string> TiposPermitidos =
        new(StringComparer.OrdinalIgnoreCase)
        {
            "audio/aac",
            "audio/aacp",
            "audio/mp4",
            "audio/m4a",
            "audio/x-m4a",
            "audio/wav",
            "audio/x-wav",
            "audio/wave",
            "audio/webm",
            "audio/ogg",
            "audio/mpeg",
            "application/octet-stream"
        };

    /// <summary>¿El servidor tiene configurado Azure Speech?</summary>
    [AllowAnonymous]
    [HttpGet("estado")]
    public ActionResult<object> Estado() =>
        Ok(new { configurado = transcriptor.Configurado, comandosConfigurados = comandos.Configurado });

    /// <summary>
    /// Recibe la grabación (campo "audio"), la transcribe y ejecuta la orden. Para pruebas sin
    /// audio se puede mandar solo el campo "transcription" con el texto.
    /// </summary>
    [HttpPost("receive")]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(MaxRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxRequestBytes)]
    [ProducesResponseType(typeof(SpeechReceiveResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status413PayloadTooLarge)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    public async Task<ActionResult<SpeechReceiveResponse>> Receive(
        [FromForm(Name = "audio")] IFormFile? audio,
        [FromForm(Name = "transcription")] string? transcription,
        CancellationToken ct)
    {
        if (transcription?.Length > MaxTranscriptionLength)
            return Problema(StatusCodes.Status400BadRequest,
                $"La transcripción no puede superar {MaxTranscriptionLength} caracteres.");

        string texto;
        if (audio is not null && audio.Length > 0)
        {
            if (audio.Length > MaxAudioBytes)
                return Problema(StatusCodes.Status413PayloadTooLarge,
                    $"El audio no puede superar {MaxAudioBytes / (1024 * 1024)} MB.");

            var extension = Path.GetExtension(audio.FileName);
            if (!ExtensionesPermitidas.Contains(extension) || !TiposPermitidos.Contains(audio.ContentType))
                return Problema(StatusCodes.Status400BadRequest,
                    "El archivo debe ser audio AAC, WAV, WebM, OGG, MP3 o M4A.");

            await using var flujo = audio.OpenReadStream();
            texto = await transcriptor.TranscribirAsync(flujo, audio.FileName, audio.ContentType, ct);
        }
        else if (!string.IsNullOrWhiteSpace(transcription))
        {
            texto = transcription.Trim();
        }
        else
        {
            return Problema(StatusCodes.Status400BadRequest, "Se requiere el audio (o el texto en \"transcription\").");
        }

        if (string.IsNullOrWhiteSpace(texto))
            return Ok(new SpeechReceiveResponse("procesado", "", null, false, false,
                "No se entendió nada en la grabación. Habla más cerca del micrófono.", null));

        var interpretacion = InterpreteComandosVoz.Interpretar(texto);
        if (interpretacion is null)
            return Ok(new SpeechReceiveResponse("procesado", texto, null, false, false,
                "No reconocí una orden. Prueba: \"riega la planta\", \"apaga el ventilador\", \"prende la luz\", \"estado\" " +
                "o \"paro de emergencia\".", null));

        logger.LogInformation("Voz: \"{Texto}\" -> {Accion}", texto, interpretacion.Comando.Accion);
        if (!PermisosComandos.PuedeEnviar(User, interpretacion.Comando.Accion))
            return Ok(new SpeechReceiveResponse("procesado", texto, interpretacion.Comando.Accion, true, false,
                PermisosComandos.MensajeSinPermiso, null));
        try
        {
            var resultado = await comandos.EnviarAsync(interpretacion.Comando, ct);
            var mensaje = MensajeDe(resultado.Respuesta) ?? interpretacion.Descripcion;
            var ejecutado = resultado.Status is >= 200 and < 300;
            return Ok(new SpeechReceiveResponse("procesado", texto, interpretacion.Comando.Accion, true, ejecutado,
                ejecutado ? mensaje : $"La Raspberry no pudo: {mensaje}", resultado.Respuesta));
        }
        catch (DispositivoNoDisponibleException ex)
        {
            // Se entendió la orden pero la Raspberry no está: se le dice al usuario qué se entendió
            return Ok(new SpeechReceiveResponse("procesado", texto, interpretacion.Comando.Accion, true, false,
                $"{interpretacion.Descripcion}: {ex.Message}", null));
        }
    }

    private static string? MensajeDe(JsonElement? respuesta) =>
        respuesta is { ValueKind: JsonValueKind.Object } r && r.TryGetProperty("mensaje", out var m) &&
        m.ValueKind == JsonValueKind.String
            ? m.GetString()
            : null;

    private ObjectResult Problema(int status, string titulo) =>
        Problem(statusCode: status, title: titulo);

    /// <param name="Texto">Lo que reconoció Azure Speech.</param>
    /// <param name="Accion">Comando que se mandó a la Raspberry (null si no se reconoció una orden).</param>
    /// <param name="Entendido">true si el texto corresponde a una orden conocida.</param>
    /// <param name="Ejecutado">true si la Raspberry la ejecutó.</param>
    /// <param name="Respuesta">JSON que contestó la Raspberry (para "estado", sus lecturas).</param>
    public sealed record SpeechReceiveResponse(
        string Status,
        string Texto,
        string? Accion,
        bool Entendido,
        bool Ejecutado,
        string Mensaje,
        JsonElement? Respuesta);
}
