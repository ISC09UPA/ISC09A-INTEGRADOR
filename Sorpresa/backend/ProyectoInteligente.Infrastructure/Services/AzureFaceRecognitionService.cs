
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using LockerSmart.Application.Interfaces;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace LockerSmart.Infrastructure.Services;

public sealed class AzureFaceRecognitionService : IFaceRecognitionService
{
    private readonly HttpClient _http;
    private readonly string _endpoint;
    private readonly string _key;
    private readonly string _groupId;
    private readonly string _apiVersion;
    private readonly ILogger<AzureFaceRecognitionService> _logger;

    public AzureFaceRecognitionService(
        HttpClient http,
        IConfiguration configuration,
        ILogger<AzureFaceRecognitionService> logger)
    {
        _http = http;
        _logger = logger;

        _endpoint = (configuration["AzureFace:Endpoint"] ??
            throw new InvalidOperationException("Falta AzureFace:Endpoint.")).TrimEnd('/');

        _key = configuration["AzureFace:Key"] ??
            throw new InvalidOperationException("Falta AzureFace:Key.");

        _groupId = configuration["AzureFace:PersonGroupId"] ?? "lockers-users";
        _apiVersion = configuration["AzureFace:ApiVersion"] ?? "v1.0";

        _http.DefaultRequestHeaders.Remove("Ocp-Apim-Subscription-Key");
        _http.DefaultRequestHeaders.Add("Ocp-Apim-Subscription-Key", _key);
    }

    public async Task<string> RegisterPersonAsync(
        string displayName,
        string imageSasUrl,
        CancellationToken cancellationToken = default)
    {
        await EnsurePersonGroupAsync(cancellationToken);

        var createPerson = await _http.PostAsJsonAsync(
            $"{_endpoint}/face/{_apiVersion}/persongroups/{_groupId}/persons",
            new { name = displayName },
            cancellationToken);

        await EnsureFaceSuccessAsync(
            createPerson,
            "Crear persona",
            cancellationToken);

        using var personJson = JsonDocument.Parse(
            await createPerson.Content.ReadAsStringAsync(cancellationToken));

        var personId = personJson.RootElement.GetProperty("personId").GetString()
            ?? throw new InvalidOperationException("Azure Face no devolvió personId.");

        _logger.LogInformation("Azure Face: persona creada. Grupo={Grupo}", _groupId);

        var addFace = await _http.PostAsJsonAsync(
            $"{_endpoint}/face/{_apiVersion}/persongroups/{_groupId}/persons/{personId}/persistedFaces?detectionModel=detection_03",
            new { url = imageSasUrl },
            cancellationToken);

        if (!addFace.IsSuccessStatusCode)
        {
            try
            {
                await EnsureFaceSuccessAsync(
                    addFace,
                    "Agregar rostro",
                    cancellationToken);
            }
            catch
            {
                try
                {
                    var delete = await _http.DeleteAsync(
                        $"{_endpoint}/face/{_apiVersion}/persongroups/{_groupId}/persons/{personId}",
                        CancellationToken.None);

                    if (!delete.IsSuccessStatusCode)
                    {
                        _logger.LogWarning(
                            "Azure Face: no se pudo eliminar la persona huérfana. Grupo={Grupo} HttpStatus={HttpStatus}",
                            _groupId,
                            (int)delete.StatusCode);
                    }
                }
                catch (Exception exLimpieza)
                {
                    _logger.LogWarning(
                        exLimpieza,
                        "Azure Face: error al eliminar la persona huérfana. Grupo={Grupo}",
                        _groupId);
                }

                throw;
            }
        }

        var train = await _http.PostAsync(
            $"{_endpoint}/face/{_apiVersion}/persongroups/{_groupId}/train",
            content: null,
            cancellationToken);

        await EnsureFaceSuccessAsync(
            train,
            "Entrenar grupo",
            cancellationToken);

        _logger.LogInformation("Azure Face: entrenamiento solicitado. Grupo={Grupo}", _groupId);

        await WaitForTrainingAsync(cancellationToken);

        return personId;
    }

    public async Task<string?> IdentifyPersonAsync(
        byte[] image,
        CancellationToken cancellationToken = default)
    {
        using var imageContent = new ByteArrayContent(image);

        imageContent.Headers.ContentType =
            new System.Net.Http.Headers.MediaTypeHeaderValue("application/octet-stream");

        // 1. Detectar el rostro.
        var detect = await _http.PostAsync(
            $"{_endpoint}/face/{_apiVersion}/detect?returnFaceId=true&recognitionModel=recognition_04&detectionModel=detection_03",
            imageContent,
            cancellationToken);

        await EnsureFaceSuccessAsync(
            detect,
            "Detectar rostro",
            cancellationToken);

        using var detectJson = JsonDocument.Parse(
            await detect.Content.ReadAsStringAsync(cancellationToken));

        var faces = detectJson.RootElement;
        _logger.LogDebug(
            "Azure Face: rostros detectados. Cantidad={Cantidad}",
            faces.GetArrayLength());

        if (faces.GetArrayLength() != 1)
        {
            _logger.LogWarning(
                "Azure Face detectó {FaceCount} rostros. Se requiere exactamente uno.",
                faces.GetArrayLength());

            return null;
        }

        var faceId = faces[0].GetProperty("faceId").GetString();

        if (string.IsNullOrWhiteSpace(faceId))
            return null;

        // 2. Identificar el rostro dentro del grupo registrado.
        var identify = await _http.PostAsJsonAsync(
            $"{_endpoint}/face/{_apiVersion}/identify",
            new
            {
                faceIds = new[] { faceId },
                personGroupId = _groupId,
                maxNumOfCandidatesReturned = 1,
                confidenceThreshold = 0.6
            },
            cancellationToken);

        await EnsureFaceSuccessAsync(
            identify,
            "Identificar persona",
            cancellationToken);

        using var identifyJson = JsonDocument.Parse(
            await identify.Content.ReadAsStringAsync(cancellationToken));

        var result = identifyJson.RootElement;

        if (result.GetArrayLength() == 0)
        {
            _logger.LogInformation("Azure Face: sin resultados de identificación.");
            return null;
        }

        var candidates = result[0].GetProperty("candidates");
        var cantidadCandidatos = candidates.GetArrayLength();

        if (cantidadCandidatos == 0)
        {
            _logger.LogInformation("Azure Face: sin candidatos sobre el umbral de confianza.");
            return null;
        }

        var confianza = candidates[0].TryGetProperty("confidence", out var confidence)
            ? confidence.GetDouble()
            : (double?)null;

        _logger.LogInformation(
            "Azure Face: identificación completada. Candidatos={Candidatos} Confianza={Confianza}",
            cantidadCandidatos,
            confianza);

        return candidates[0].GetProperty("personId").GetString();
    }

    private async Task EnsurePersonGroupAsync(
        CancellationToken cancellationToken)
    {
        var response = await _http.PutAsJsonAsync(
            $"{_endpoint}/face/{_apiVersion}/persongroups/{_groupId}?recognitionModel=recognition_04",
            new
            {
                name = "Usuarios Locker Inteligente",
                recognitionModel = "recognition_04"
            },
            cancellationToken);

        if (response.IsSuccessStatusCode)
        {
            _logger.LogInformation("Azure Face: grupo verificado. Grupo={Grupo}", _groupId);
            return;
        }

        if (response.StatusCode == HttpStatusCode.Conflict)
        {
            _logger.LogInformation("Azure Face: grupo ya existente. Grupo={Grupo}", _groupId);
            return;
        }

        await EnsureFaceSuccessAsync(
            response,
            "Crear grupo de personas",
            cancellationToken);
    }

    private async Task EnsureFaceSuccessAsync(
        HttpResponseMessage response,
        string operation,
        CancellationToken cancellationToken)
    {
        if (response.IsSuccessStatusCode)
            return;

        var requestId = response.Headers.TryGetValues("apim-request-id", out var ids)
            ? ids.FirstOrDefault()
            : response.Headers.TryGetValues("x-ms-request-id", out var ids2)
                ? ids2.FirstOrDefault()
                : null;

        var body = await response.Content.ReadAsStringAsync(cancellationToken);

        string? code = null;
        string? message = null;

        try
        {
            using var doc = JsonDocument.Parse(body);

            if (doc.RootElement.TryGetProperty("error", out var error))
            {
                code = error.TryGetProperty("code", out var c) ? c.GetString() : null;
                message = error.TryGetProperty("message", out var m) ? m.GetString() : null;
            }
        }
        catch (JsonException)
        {
            // El cuerpo no era JSON; no se registra crudo.
        }

        _logger.LogError(
            "Azure Face falló. Operacion={Operacion} HttpStatus={HttpStatus} AzureErrorCode={AzureErrorCode} RequestId={RequestId} Mensaje={Mensaje}",
            operation,
            (int)response.StatusCode,
            code ?? "(sin código)",
            requestId ?? "(sin request id)",
            Sanitizar(message));

        throw new InvalidOperationException(
            $"Azure Face falló en '{operation}'. " +
            $"HTTP {(int)response.StatusCode} ({response.StatusCode}). " +
            $"Código: {code ?? "desconocido"}.");
    }

    private static string? Sanitizar(string? texto, int max = 500)
    {
        if (string.IsNullOrWhiteSpace(texto))
            return texto;

        texto = System.Text.RegularExpressions.Regex.Replace(
            texto,
            @"https?://[^\s""']+",
            m => m.Value.Contains('?')
                ? m.Value[..m.Value.IndexOf('?')] + "?[REDACTED]"
                : m.Value,
            System.Text.RegularExpressions.RegexOptions.IgnoreCase);

        texto = System.Text.RegularExpressions.Regex.Replace(
            texto,
            @"(?i)(sig|se|sp|sv|spr|skoid|sktid|skt|ske|sks|skv|sr|st)=[^&\s""]+",
            "$1=[REDACTED]");

        return texto.Length <= max ? texto : texto[..max] + "…";
    }

    private async Task WaitForTrainingAsync(
        CancellationToken cancellationToken)
    {
        for (var attempt = 0; attempt < 30; attempt++)
        {
            await Task.Delay(
                TimeSpan.FromSeconds(2),
                cancellationToken);

            var response = await _http.GetAsync(
                $"{_endpoint}/face/{_apiVersion}/persongroups/{_groupId}/training",
                cancellationToken);

            await EnsureFaceSuccessAsync(
                response,
                "Consultar entrenamiento",
                cancellationToken);

            using var json = JsonDocument.Parse(
                await response.Content.ReadAsStringAsync(cancellationToken));

            var status = json.RootElement.GetProperty("status").GetString();

            _logger.LogDebug(
                "Azure Face: entrenamiento en curso. Grupo={Grupo} Intento={Intento} Estado={Estado}",
                _groupId,
                attempt + 1,
                status);

            if (status == "succeeded")
            {
                _logger.LogInformation(
                    "Azure Face: entrenamiento completado. Grupo={Grupo} Intentos={Intentos}",
                    _groupId,
                    attempt + 1);
                return;
            }

            if (status == "failed")
            {
                _logger.LogError(
                    "Azure Face: entrenamiento falló. Grupo={Grupo} Intentos={Intentos}",
                    _groupId,
                    attempt + 1);

                throw new InvalidOperationException(
                    "Azure Face no pudo entrenar el grupo de personas.");
            }
        }

        _logger.LogWarning(
            "Azure Face: entrenamiento agotó el tiempo de espera. Grupo={Grupo} EsperaMaximaSegundos={EsperaMaximaSegundos}",
            _groupId,
            60);

        throw new TimeoutException(
            "El entrenamiento de Azure Face sigue en proceso. Intenta iniciar sesión más tarde.");
    }
}
