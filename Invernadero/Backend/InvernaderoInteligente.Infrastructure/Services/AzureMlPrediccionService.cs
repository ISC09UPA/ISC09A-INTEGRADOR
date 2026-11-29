using System.Globalization;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>App settings AzureMl__ScoringUri y AzureMl__Key (endpoint invernadero-prediccion).</summary>
public sealed class AzureMlOpciones
{
    public string? ScoringUri { get; set; }
    public string? Key { get; set; }
}

/// <summary>
/// Arma la petición modo "historial" de Invernadero/ML/score.py con lo que hay en la base
/// (lecturas promediadas por hora de los últimos 10 días + riegos) y las mediciones que manda
/// la app, y llama al endpoint en línea de Azure ML.
/// </summary>
public sealed class AzureMlPrediccionService(
    HttpClient http,
    AzureMlOpciones opciones,
    InvernaderoDbContext db,
    ILogger<AzureMlPrediccionService> logger) : IPrediccionService
{
    private const int DiasDeHistorial = 10;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public bool Configurado =>
        !string.IsNullOrWhiteSpace(opciones.ScoringUri) && !string.IsNullOrWhiteSpace(opciones.Key);

    public async Task<PrediccionDto> PredecirAsync(SolicitarPrediccionDto dto, CancellationToken ct = default)
    {
        if (!Configurado)
            throw new ServicioIaNoDisponibleException(
                "El modelo de Azure ML no está configurado en el servidor (faltan AzureMl__ScoringUri y AzureMl__Key).");

        var desde = DateTime.UtcNow.AddDays(-DiasDeHistorial);

        var consultaLecturas = db.Lecturas.AsNoTracking().Where(l => l.FechaHora >= desde);
        if (dto.InvernaderoId is not null)
            consultaLecturas = consultaLecturas.Where(l => l.InvernaderoId == dto.InvernaderoId);

        // Promedio por hora y tipo: el modelo trabaja en horas y así la petición queda chica
        var porHora = await consultaLecturas
            .GroupBy(l => new { l.Tipo, l.FechaHora.Year, l.FechaHora.Month, l.FechaHora.Day, l.FechaHora.Hour })
            .Select(g => new
            {
                g.Key.Tipo, g.Key.Year, g.Key.Month, g.Key.Day, g.Key.Hour,
                Valor = g.Average(x => x.Valor)
            })
            .ToListAsync(ct);

        var consultaRiegos = db.Riegos.AsNoTracking().Where(r => r.FechaHoraInicio >= desde);
        if (dto.InvernaderoId is not null)
            consultaRiegos = consultaRiegos.Where(r => r.InvernaderoId == dto.InvernaderoId);
        var riegos = await consultaRiegos
            .OrderBy(r => r.FechaHoraInicio)
            .Select(r => new { r.FechaHoraInicio, r.VolumenMl })
            .ToListAsync(ct);

        if (porHora.Count == 0)
            throw new DatosInsuficientesException(
                $"No hay lecturas de los últimos {DiasDeHistorial} días para predecir.");

        var peticion = new
        {
            modo = "historial",
            lecturas = porHora.Select(l => new
            {
                tipo = l.Tipo,
                valor = Math.Round(l.Valor, 3),
                fechaHora = new DateTime(l.Year, l.Month, l.Day, l.Hour, 0, 0, DateTimeKind.Utc)
                    .ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture)
            }),
            riegos = riegos.Select(r => new
            {
                fechaHoraInicio = DateTime.SpecifyKind(r.FechaHoraInicio, DateTimeKind.Utc)
                    .ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture),
                volumenMl = r.VolumenMl ?? 0
            }),
            mediciones = dto.Mediciones
                .OrderBy(m => m.Fecha)
                .Select(m => new
                {
                    fecha = m.Fecha!.Value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    altura_cm = m.AlturaCm,
                    hojas = m.Hojas
                })
        };

        using var solicitud = new HttpRequestMessage(HttpMethod.Post, opciones.ScoringUri);
        solicitud.Headers.Authorization = new AuthenticationHeaderValue("Bearer", opciones.Key);
        solicitud.Content = new StringContent(JsonSerializer.Serialize(peticion), Encoding.UTF8, "application/json");

        HttpResponseMessage respuesta;
        try
        {
            respuesta = await http.SendAsync(solicitud, ct);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            logger.LogError(ex, "No se pudo conectar con Azure ML");
            throw new ServicioIaNoDisponibleException("No se pudo conectar con el modelo de Azure ML. Intenta de nuevo.");
        }

        using (respuesta)
        {
            var cuerpo = await respuesta.Content.ReadAsStringAsync(ct);
            if (!respuesta.IsSuccessStatusCode)
            {
                logger.LogWarning("Azure ML respondió {Status}: {Cuerpo}", (int)respuesta.StatusCode, cuerpo);
                throw new ServicioIaNoDisponibleException(
                    $"El modelo de Azure ML respondió {(int)respuesta.StatusCode}. ¿Está publicado el endpoint?");
            }

            using var documento = JsonDocument.Parse(cuerpo);
            var raiz = documento.RootElement;
            // Algunos servidores de scoring devuelven el JSON como texto: se lee una segunda vez
            using var interno = raiz.ValueKind == JsonValueKind.String ? JsonDocument.Parse(raiz.GetString()!) : null;
            if (interno is not null)
                raiz = interno.RootElement;

            if (raiz.TryGetProperty("error", out var error))
                throw new DatosInsuficientesException(
                    $"El modelo no pudo predecir con los datos actuales: {error.GetString()}. " +
                    "Necesita ~8 días de lecturas y al menos 2 mediciones de la planta.");

            var prediccion = raiz.Deserialize<PrediccionDto>(Json)
                ?? throw new ServicioIaNoDisponibleException("Azure ML devolvió una respuesta vacía.");
            prediccion.HorasDeDatos = porHora.Select(l => (l.Year, l.Month, l.Day, l.Hour)).Distinct().Count();
            prediccion.RiegosUsados = riegos.Count;
            return prediccion;
        }
    }
}
