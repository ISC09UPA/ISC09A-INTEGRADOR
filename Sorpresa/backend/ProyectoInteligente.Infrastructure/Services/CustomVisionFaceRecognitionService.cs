using System.Globalization;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using LockerSmart.Application.Interfaces;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace LockerSmart.Infrastructure.Services;

/// <summary>
/// Login facial con Azure Custom Vision (clasificación de imágenes).
/// <para>
/// Cada persona es una <b>etiqueta</b> del proyecto y existe una etiqueta "Desconocido" entrenada con
/// rostros ajenos. La etiqueta reconocida se guarda en <c>Usuario.FaceId</c>: así el resto del sistema
/// (token facial, apertura de lockers) no cambia respecto a Azure Face.
/// </para>
/// Reglas para aceptar un rostro (configurables en <c>CustomVision</c>):
/// <list type="bullet">
/// <item>la etiqueta ganadora no es "Desconocido";</item>
/// <item>su probabilidad ≥ <c>UmbralConfianza</c> (0.80 por defecto);</item>
/// <item>supera a la segunda por al menos <c>MargenMinimo</c> (0.20): evita confundir a dos personas.</item>
/// </list>
/// </summary>
public sealed class CustomVisionFaceRecognitionService : IFaceRecognitionService
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private readonly HttpClient _http;
    private readonly ILogger<CustomVisionFaceRecognitionService> _logger;
    private readonly string _predictionUrl;
    private readonly string _predictionKey;
    private readonly string? _trainingBase;
    private readonly string? _trainingKey;
    private readonly string _desconocido;
    private readonly double _umbral;
    private readonly double _margen;

    public CustomVisionFaceRecognitionService(
        HttpClient http,
        IConfiguration cfg,
        ILogger<CustomVisionFaceRecognitionService> logger)
    {
        _http = http;
        _logger = logger;

        string Requerido(string clave) => string.IsNullOrWhiteSpace(cfg[clave])
            ? throw new InvalidOperationException($"Falta configurar {clave} (User Secrets o App Service).")
            : cfg[clave]!.Trim();

        var proyecto = Requerido("CustomVision:ProjectId");
        var prediccion = Requerido("CustomVision:PredictionEndpoint").TrimEnd('/');
        var publicacion = Uri.EscapeDataString(Requerido("CustomVision:PublishedName"));
        _predictionKey = Requerido("CustomVision:PredictionKey");
        _predictionUrl = $"{prediccion}/customvision/v3.0/Prediction/{proyecto}/classify/iterations/{publicacion}/image";

        var entrenamiento = cfg["CustomVision:TrainingEndpoint"]?.Trim().TrimEnd('/');
        _trainingKey = cfg["CustomVision:TrainingKey"]?.Trim();
        _trainingBase = string.IsNullOrEmpty(entrenamiento) || string.IsNullOrEmpty(_trainingKey)
            ? null
            : $"{entrenamiento}/customvision/v3.3/training/projects/{proyecto}";

        _desconocido = cfg["CustomVision:EtiquetaDesconocido"] is { Length: > 0 } d ? d : "Desconocido";
        _umbral = Numero(cfg["CustomVision:UmbralConfianza"], 0.80);
        _margen = Numero(cfg["CustomVision:MargenMinimo"], 0.20);
    }

    private static double Numero(string? texto, double defecto) =>
        double.TryParse(texto, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) && v is >= 0 and <= 1
            ? v
            : defecto;

    public async Task<string?> IdentifyPersonAsync(byte[] image, CancellationToken cancellationToken = default)
    {
        using var solicitud = new HttpRequestMessage(HttpMethod.Post, _predictionUrl)
        {
            Content = new ByteArrayContent(image)
        };
        solicitud.Content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        solicitud.Headers.Add("Prediction-Key", _predictionKey);

        using var respuesta = await _http.SendAsync(solicitud, cancellationToken);
        if (!respuesta.IsSuccessStatusCode)
        {
            var detalle = await respuesta.Content.ReadAsStringAsync(cancellationToken);
            _logger.LogError("Custom Vision respondió {Status}: {Detalle}", (int)respuesta.StatusCode,
                detalle.Length > 300 ? detalle[..300] : detalle);
            throw new HttpRequestException($"Custom Vision respondió {(int)respuesta.StatusCode}");
        }

        var cuerpo = await respuesta.Content.ReadFromJsonAsync<RespuestaPrediccion>(Json, cancellationToken);
        var ordenadas = (cuerpo?.Predictions ?? [])
            .Where(p => !string.IsNullOrWhiteSpace(p.TagName))
            .OrderByDescending(p => p.Probability)
            .ToList();

        if (ordenadas.Count == 0)
        {
            _logger.LogWarning("Custom Vision no devolvió predicciones.");
            return null;
        }

        var mejor = ordenadas[0];
        var segunda = ordenadas.Count > 1 ? ordenadas[1].Probability : 0;
        var motivo =
            string.Equals(mejor.TagName, _desconocido, StringComparison.OrdinalIgnoreCase) ? "desconocido" :
            mejor.Probability < _umbral ? "confianza_baja" :
            mejor.Probability - segunda < _margen ? "ambiguo" :
            null;

        _logger.LogInformation(
            "Custom Vision: Etiqueta={Etiqueta} Probabilidad={Probabilidad:0.000} Segunda={Segunda:0.000} Resultado={Resultado}",
            mejor.TagName, mejor.Probability, segunda, motivo ?? "aceptado");

        return motivo is null ? mejor.TagName!.Trim() : null;
    }

    /// <summary>
    /// Registro con foto: crea (si no existe) la etiqueta <paramref name="displayName"/> y le agrega la foto.
    /// La persona se reconoce cuando la etiqueta tenga ≥ 5 fotos y se entrene/publique una iteración nueva.
    /// Sin claves de entrenamiento solo devuelve el nombre de etiqueta que el administrador debe crear.
    /// </summary>
    public async Task<string> RegisterPersonAsync(
        string displayName, string imageSasUrl, CancellationToken cancellationToken = default)
    {
        var etiqueta = displayName.Trim();
        if (_trainingBase is null)
        {
            _logger.LogWarning(
                "Custom Vision sin claves de entrenamiento: crea la etiqueta {Etiqueta} con fotos y vuelve a entrenar.",
                etiqueta);
            return etiqueta;
        }

        var etiquetas = await EnviarEntrenamientoAsync<List<Etiqueta>>(HttpMethod.Get, "/tags", null, cancellationToken) ?? [];
        var existente = etiquetas.FirstOrDefault(t => string.Equals(t.Name, etiqueta, StringComparison.OrdinalIgnoreCase));
        var id = existente?.Id ?? (await EnviarEntrenamientoAsync<Etiqueta>(
            HttpMethod.Post, $"/tags?name={Uri.EscapeDataString(etiqueta)}", null, cancellationToken))?.Id;
        if (string.IsNullOrEmpty(id)) throw new InvalidOperationException("Custom Vision no devolvió la etiqueta creada.");

        await EnviarEntrenamientoAsync<JsonElement>(HttpMethod.Post, "/images/urls", new
        {
            images = new[] { new { url = imageSasUrl } },
            tagIds = new[] { id }
        }, cancellationToken);

        _logger.LogInformation(
            "Foto agregada a la etiqueta {Etiqueta} de Custom Vision; entrena y publica una iteración para activarla.",
            etiqueta);
        return existente?.Name ?? etiqueta;
    }

    private async Task<T?> EnviarEntrenamientoAsync<T>(
        HttpMethod metodo, string ruta, object? cuerpo, CancellationToken ct)
    {
        using var solicitud = new HttpRequestMessage(metodo, _trainingBase + ruta);
        solicitud.Headers.Add("Training-Key", _trainingKey);
        solicitud.Content = cuerpo is null ? new ByteArrayContent([]) : JsonContent.Create(cuerpo, options: Json);
        if (metodo == HttpMethod.Get) solicitud.Content = null;

        using var respuesta = await _http.SendAsync(solicitud, ct);
        if (!respuesta.IsSuccessStatusCode)
        {
            var detalle = await respuesta.Content.ReadAsStringAsync(ct);
            throw new HttpRequestException(
                $"Custom Vision (entrenamiento) respondió {(int)respuesta.StatusCode}: {(detalle.Length > 300 ? detalle[..300] : detalle)}");
        }
        return respuesta.Content.Headers.ContentLength == 0
            ? default
            : await respuesta.Content.ReadFromJsonAsync<T>(Json, ct);
    }

    private sealed record RespuestaPrediccion(List<Prediccion>? Predictions);
    private sealed record Prediccion(string? TagName, double Probability);
    private sealed record Etiqueta(string? Id, string? Name);
}
