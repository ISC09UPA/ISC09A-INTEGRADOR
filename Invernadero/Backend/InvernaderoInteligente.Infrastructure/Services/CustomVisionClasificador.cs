using System.Net.Http.Headers;
using System.Text.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.Extensions.Logging;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>
/// Llama al endpoint de predicción de Azure Custom Vision:
/// POST {PredictionEndpoint}/customvision/v3.0/Prediction/{projectId}/classify/iterations/{publishedName}/image
/// con la imagen en el cuerpo (application/octet-stream) y el header Prediction-Key.
/// </summary>
public sealed class CustomVisionClasificador(
    HttpClient http,
    CustomVisionOpciones opciones,
    ILogger<CustomVisionClasificador> logger) : IClasificadorImagenes
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public bool EspeciesConfigurado => Listo(opciones.Especies);
    public bool EstadoConfigurado => Listo(opciones.Estado);

    public Task<ResultadoClasificacion?> ClasificarEspecieAsync(byte[] imagen, CancellationToken ct = default) =>
        EspeciesConfigurado
            ? ClasificarAsync(opciones.Especies, imagen, ct)
            : Task.FromResult<ResultadoClasificacion?>(null);

    public Task<ResultadoClasificacion?> ClasificarEstadoAsync(byte[] imagen, CancellationToken ct = default) =>
        EstadoConfigurado
            ? ClasificarAsync(opciones.Estado, imagen, ct)
            : Task.FromResult<ResultadoClasificacion?>(null);

    private bool Listo(ModeloCustomVision modelo) =>
        !string.IsNullOrWhiteSpace(opciones.PredictionEndpoint) &&
        !string.IsNullOrWhiteSpace(opciones.PredictionKey) &&
        !string.IsNullOrWhiteSpace(modelo.ProjectId) &&
        !string.IsNullOrWhiteSpace(modelo.PublishedName);

    private async Task<ResultadoClasificacion?> ClasificarAsync(
        ModeloCustomVision modelo,
        byte[] imagen,
        CancellationToken ct)
    {
        var url = $"{opciones.PredictionEndpoint!.TrimEnd('/')}/customvision/v3.0/Prediction/" +
                  $"{modelo.ProjectId}/classify/iterations/{Uri.EscapeDataString(modelo.PublishedName!)}/image";

        using var solicitud = new HttpRequestMessage(HttpMethod.Post, url);
        solicitud.Headers.Add("Prediction-Key", opciones.PredictionKey);
        solicitud.Content = new ByteArrayContent(imagen);
        solicitud.Content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");

        HttpResponseMessage respuesta;
        try
        {
            respuesta = await http.SendAsync(solicitud, ct);
        }
        catch (HttpRequestException ex)
        {
            logger.LogError(ex, "No se pudo conectar con Custom Vision ({Proyecto})", modelo.ProjectId);
            throw new ServicioIaNoDisponibleException("No se pudo conectar con Custom Vision. Intenta de nuevo.");
        }

        using (respuesta)
        {
            if (!respuesta.IsSuccessStatusCode)
            {
                var cuerpo = await respuesta.Content.ReadAsStringAsync(ct);
                logger.LogWarning(
                    "Custom Vision respondió {Status} para el proyecto {Proyecto}: {Cuerpo}",
                    (int)respuesta.StatusCode, modelo.ProjectId, cuerpo);

                if ((int)respuesta.StatusCode == StatusCodesBadRequest)
                    throw new ImagenInvalidaException(
                        "Custom Vision no pudo procesar la imagen. Usa JPG o PNG de menos de 4 MB.");

                throw new ServicioIaNoDisponibleException(
                    $"Custom Vision respondió {(int)respuesta.StatusCode}. Revisa la configuración CustomVision__*.");
            }

            await using var contenido = await respuesta.Content.ReadAsStreamAsync(ct);
            var datos = await JsonSerializer.DeserializeAsync<RespuestaPrediccion>(contenido, Json, ct);
            var mejor = datos?.Predictions?.OrderByDescending(p => p.Probability).FirstOrDefault();

            return mejor is null
                ? null
                : new ResultadoClasificacion(mejor.TagName, Math.Round(mejor.Probability, 4));
        }
    }

    private const int StatusCodesBadRequest = 400;

    private sealed record RespuestaPrediccion(List<Prediccion>? Predictions);

    private sealed record Prediccion(string TagName, double Probability);
}
