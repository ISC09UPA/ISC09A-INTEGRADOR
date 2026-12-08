using System.Net.Http.Headers;
using System.Text.Json;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.Extensions.Logging;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>App settings AzureSpeech__Key y AzureSpeech__Region (opcional AzureSpeech__Locales).</summary>
public sealed class AzureSpeechOpciones
{
    public string? Key { get; set; }
    public string? Region { get; set; }

    /// <summary>Opcional: endpoint propio (https://recurso.cognitiveservices.azure.com). Si no, se usa la región.</summary>
    public string? Endpoint { get; set; }

    /// <summary>
    /// Idiomas que Azure puede detectar, separados por coma (AzureSpeech__Locales = "es-MX,en-US").
    /// Con más de uno, Azure detecta cuál se habló y lo devuelve en cada frase.
    /// </summary>
    public string Locales { get; set; } = "es-MX,en-US";

    public string[] ListaLocales()
    {
        var lista = (Locales ?? "").Split([',', ';', ' '], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        return lista.Length > 0 ? lista : ["es-MX", "en-US"];
    }
}

/// <summary>
/// Azure Speech "fast transcription" (REST, síncrono): sube el audio y devuelve el texto.
/// Formatos: WAV, MP3, OGG/OPUS, FLAC, AAC, WebM... (la app graba AAC en Android y WAV en iOS).
/// </summary>
public sealed class AzureSpeechTranscriptor(
    HttpClient http,
    AzureSpeechOpciones opciones,
    ILogger<AzureSpeechTranscriptor> logger) : ITranscriptorVoz
{
    private const string ApiVersion = "2025-10-15";

    public bool Configurado =>
        !string.IsNullOrWhiteSpace(opciones.Key) &&
        (!string.IsNullOrWhiteSpace(opciones.Region) || !string.IsNullOrWhiteSpace(opciones.Endpoint));

    public async Task<TranscripcionVoz> TranscribirAsync(Stream audio, string nombreArchivo, string contentType, CancellationToken ct = default)
    {
        if (!Configurado)
            throw new ServicioIaNoDisponibleException(
                "El reconocimiento de voz no está configurado en el servidor (faltan AzureSpeech__Key y AzureSpeech__Region).");

        var baseUrl = string.IsNullOrWhiteSpace(opciones.Endpoint)
            ? $"https://{opciones.Region!.Trim()}.api.cognitive.microsoft.com"
            : opciones.Endpoint.TrimEnd('/');
        var url = $"{baseUrl}/speechtotext/transcriptions:transcribe?api-version={ApiVersion}";

        using var formulario = new MultipartFormDataContent();
        var contenidoAudio = new StreamContent(audio);
        contenidoAudio.Headers.ContentType = new MediaTypeHeaderValue(
            string.IsNullOrWhiteSpace(contentType) ? "application/octet-stream" : contentType);
        // Nombres entre comillas (name="audio"): .NET los manda sin comillas por defecto
        contenidoAudio.Headers.ContentDisposition = new ContentDispositionHeaderValue("form-data")
        {
            Name = "\"audio\"",
            FileName = $"\"{Path.GetFileName(nombreArchivo)}\""
        };
        formulario.Add(contenidoAudio);

        var definicion = new StringContent(JsonSerializer.Serialize(new
        {
            locales = opciones.ListaLocales(),
            profanityFilterMode = "Masked"
        }));
        definicion.Headers.ContentType = null;
        definicion.Headers.ContentDisposition = new ContentDispositionHeaderValue("form-data") { Name = "\"definition\"" };
        formulario.Add(definicion);

        using var solicitud = new HttpRequestMessage(HttpMethod.Post, url) { Content = formulario };
        solicitud.Headers.Add("Ocp-Apim-Subscription-Key", opciones.Key);

        HttpResponseMessage respuesta;
        try
        {
            respuesta = await http.SendAsync(solicitud, ct);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            logger.LogError(ex, "No se pudo conectar con Azure Speech");
            throw new ServicioIaNoDisponibleException("No se pudo conectar con Azure Speech. Intenta de nuevo.");
        }

        using (respuesta)
        {
            var cuerpo = await respuesta.Content.ReadAsStringAsync(ct);
            if (!respuesta.IsSuccessStatusCode)
            {
                logger.LogWarning("Azure Speech respondió {Status}: {Cuerpo}", (int)respuesta.StatusCode, cuerpo);
                throw (int)respuesta.StatusCode switch
                {
                    400 or 415 or 422 => new AudioInvalidoException(
                        "Azure Speech no pudo leer el audio (formato no soportado o grabación vacía)."),
                    401 or 403 => new ServicioIaNoDisponibleException(
                        "Azure Speech rechazó la llave (revisa AzureSpeech__Key y AzureSpeech__Region)."),
                    429 => new ServicioIaNoDisponibleException(
                        "Azure Speech está ocupado (límite de peticiones). Intenta en un momento."),
                    _ => new ServicioIaNoDisponibleException(
                        $"Azure Speech respondió {(int)respuesta.StatusCode}.")
                };
            }

            return LeerRespuesta(cuerpo, opciones.ListaLocales());
        }
    }

    /// <summary>
    /// Texto de combinedPhrases y el idioma de phrases[].locale (el que más duró, si hay varios).
    /// Con un solo idioma configurado, ese es el idioma aunque Azure no lo diga.
    /// </summary>
    public static TranscripcionVoz LeerRespuesta(string cuerpo, IReadOnlyList<string> locales)
    {
        using var documento = JsonDocument.Parse(cuerpo);
        var raiz = documento.RootElement;

        var texto = string.Empty;
        if (raiz.TryGetProperty("combinedPhrases", out var combinadas) && combinadas.ValueKind == JsonValueKind.Array)
        {
            texto = combinadas.EnumerateArray()
                .Select(f => f.TryGetProperty("text", out var t) ? t.GetString() : null)
                .FirstOrDefault(t => !string.IsNullOrWhiteSpace(t))?.Trim() ?? string.Empty;
        }

        string? locale = null;
        if (raiz.TryGetProperty("phrases", out var frases) && frases.ValueKind == JsonValueKind.Array)
        {
            locale = frases.EnumerateArray()
                .Where(f => f.TryGetProperty("locale", out var l) && !string.IsNullOrWhiteSpace(l.GetString()))
                .GroupBy(f => f.GetProperty("locale").GetString()!)
                .OrderByDescending(g => g.Sum(f =>
                    f.TryGetProperty("durationMilliseconds", out var d) && d.TryGetInt64(out var ms) ? ms : 1))
                .Select(g => g.Key)
                .FirstOrDefault();
        }
        if (locale is null && locales.Count == 1)
            locale = locales[0];

        return new TranscripcionVoz(texto, locale);
    }
}
