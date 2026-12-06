using Microsoft.AspNetCore.RateLimiting;
using InvernaderoInteligente.API.Seguridad;
using InvernaderoInteligente.API.Servicios;
using InvernaderoInteligente.Domain.Entities;
using Microsoft.AspNetCore.Authorization;
using System.Text.Json;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Application.Services;
using Microsoft.AspNetCore.Mvc;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>
/// Comandos por voz: audio -> Azure Speech (fast transcription, es-MX o en-US) -> texto ->
/// comando (regar, detener, ventilador, lámpara, modo automático, paro de emergencia, estado) ->
/// Raspberry por IoT Hub. Solo operador y admin, con los mismos permisos por comando, paro y límite de riegos
/// que los botones (EjecutorComandos): lo que el rol no permite se contesta 403 y no llega a la Raspberry.
/// Si se habló en inglés, los mensajes de respuesta van en inglés.
/// </summary>
[ApiController]
[Authorize]
[Route("api/speech")]
public sealed class SpeechController(
    ITranscriptorVoz transcriptor,
    IComandosDispositivo comandos,
    EjecutorComandos ejecutor,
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
    [Authorize(Policy = Politicas.Operador)]
    [EnableRateLimiting(LimiteAuth.PoliticaAzure)]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(MaxRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxRequestBytes)]
    [ProducesResponseType(typeof(SpeechReceiveResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    [ProducesResponseType(StatusCodes.Status413PayloadTooLarge)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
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
        string? locale = null;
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
            (texto, locale) = await transcriptor.TranscribirAsync(flujo, audio.FileName, audio.ContentType, ct);
        }
        else if (!string.IsNullOrWhiteSpace(transcription))
        {
            texto = transcription.Trim();
        }
        else
        {
            return Problema(StatusCodes.Status400BadRequest, "Se requiere el audio (o el texto en \"transcription\").");
        }

        var en = InterpreteComandosVoz.EsIngles(texto, locale);
        if (string.IsNullOrWhiteSpace(texto))
            return Ok(new SpeechReceiveResponse("procesado", "", null, false, false,
                en ? "I didn't catch anything in the recording. Speak closer to the microphone."
                   : "No se entendió nada en la grabación. Habla más cerca del micrófono.", null));

        var interpretacion = InterpreteComandosVoz.Interpretar(texto, locale);
        if (interpretacion is null && InterpreteComandosVoz.EsNegacion(texto))
            return Ok(new SpeechReceiveResponse("procesado", texto, null, true, false,
                en ? "You said not to, so nothing was sent to the Raspberry."
                   : "Dijiste que no, así que no mandé nada a la Raspberry.", null));
        if (interpretacion is null)
            return Ok(new SpeechReceiveResponse("procesado", texto, null, false, false,
                en ? "I didn't recognize a command. Try: \"water the plant\", \"turn off the fan\", \"turn on the light\", " +
                     "\"take a photo\", \"status\" or \"emergency stop\"."
                   : "No reconocí una orden. Prueba: \"riega la planta\", \"apaga el ventilador\", \"prende la luz\", " +
                     "\"toma una foto\", \"estado\" o \"paro de emergencia\".", null));

        logger.LogInformation("Voz: \"{Texto}\" -> {Accion}", texto, interpretacion.Comando.Accion);
        try
        {
            var resultado = await ejecutor.EjecutarAsync(interpretacion.Comando, User, OrigenesComando.Voz, ct);
            var mensaje = MensajeDe(resultado.Respuesta) ?? interpretacion.Descripcion;
            var ejecutado = resultado.Status is >= 200 and < 300;
            // La Raspberry contesta en español: en inglés se usa lo que se entendió
            var respuestaFinal = (en, ejecutado) switch
            {
                (true, true) => $"Done: {interpretacion.Descripcion}.",
                (true, false) => $"The Raspberry could not do it: {MensajeRaspberryEnIngles(mensaje)}",
                (false, true) => mensaje,
                _ => $"La Raspberry no pudo: {mensaje}"
            };
            return Ok(new SpeechReceiveResponse("procesado", texto, interpretacion.Comando.Accion, true, ejecutado,
                respuestaFinal, resultado.Respuesta));
        }
        catch (ComandoRechazadoException ex)
        {
            // Permiso, paro o límite: mismo código que el botón, con lo que se entendió para mostrarlo en la app
            var status = ex switch
            {
                ComandoSinPermisoException => StatusCodes.Status403Forbidden,
                LimiteComandoException => StatusCodes.Status429TooManyRequests,
                _ => StatusCodes.Status409Conflict
            };
            if (ex is LimiteComandoException limite)
                Response.Headers.RetryAfter = limite.Segundos.ToString();
            var problema = Problem(statusCode: status, title: interpretacion.Descripcion,
                detail: en ? RechazoEnIngles(ex) : ex.Message);
            if (problema.Value is ProblemDetails detalles)
            {
                detalles.Extensions["codigo"] = ex.Codigo;
                detalles.Extensions["texto"] = texto;
                detalles.Extensions["accion"] = interpretacion.Comando.Accion;
            }
            return problema;
        }
        catch (DispositivoNoDisponibleException ex)
        {
            // Se entendió la orden pero la Raspberry no está: se le dice al usuario qué se entendió
            return Ok(new SpeechReceiveResponse("procesado", texto, interpretacion.Comando.Accion, true, false,
                en ? $"{interpretacion.Descripcion}: the Raspberry is not connected right now."
                   : $"{interpretacion.Descripcion}: {ex.Message}", null));
        }
    }

    /// <summary>Permiso, límite o paro, en inglés (las excepciones traen el texto en español).</summary>
    private static string RechazoEnIngles(ComandoRechazadoException ex) => ex switch
    {
        ComandoSinPermisoException => "Your role is not allowed to do that.",
        LimiteRiegosException limite =>
            $"Already did {limite.Maximo} manual {(limite.Maximo == 1 ? "watering" : "waterings")} in the last hour " +
            $"(the maximum). You can water again in {EjecutorComandos.MinutosParaRegar(limite.Segundos)} min; " +
            "automatic watering keeps working.",
        LimiteRiegosDiaException dia =>
            $"Already watered {dia.Maximo} {(dia.Maximo == 1 ? "time" : "times")} today. The next manual watering can be done tomorrow.",
        LimiteFotosException fotos =>
            $"A photo was just taken. You can take another one in {Math.Max(1, fotos.Segundos)} s.",
        ParoEmergenciaActivoException => "The emergency stop is active: an administrator must resume.",
        _ => "The command was rejected."
    };

    /// <summary>Lo que contesta la Raspberry (Embebidos/main.py) cuando no puede, en inglés.</summary>
    private static string MensajeRaspberryEnIngles(string mensaje) => mensaje switch
    {
        _ when mensaje.StartsWith("Ya hay un riego", StringComparison.OrdinalIgnoreCase) => "watering is already in progress.",
        _ when mensaje.StartsWith("No hay agua", StringComparison.OrdinalIgnoreCase) => "the water tank is empty.",
        _ when mensaje.Contains("paro de emergencia", StringComparison.OrdinalIgnoreCase) =>
            "stopped by the emergency stop; an administrator must resume.",
        _ when mensaje.Contains("cámara", StringComparison.OrdinalIgnoreCase) ||
               mensaje.StartsWith("No se pudo tomar la foto", StringComparison.OrdinalIgnoreCase) =>
            "the camera is not available.",
        _ => "it reported an error."
    };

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
