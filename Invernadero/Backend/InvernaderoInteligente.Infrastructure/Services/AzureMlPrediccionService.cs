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
    private const int DiasRealesMinimos = 8;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public bool Configurado =>
        !string.IsNullOrWhiteSpace(opciones.ScoringUri) && !string.IsNullOrWhiteSpace(opciones.Key);

    public async Task<PrediccionDto> PredecirAsync(SolicitarPrediccionDto dto, CancellationToken ct = default)
    {
        if (!Configurado)
            throw new ServicioIaNoDisponibleException(
                "El modelo de Azure ML no está configurado en el servidor (faltan AzureMl__ScoringUri y AzureMl__Key).");

        var ahora = DateTime.UtcNow;
        var desde = ahora.AddDays(-DiasDeHistorial);

        var consultaLecturas = db.Lecturas.AsNoTracking().Where(l => l.FechaHora >= desde);
        if (dto.InvernaderoId is not null)
            consultaLecturas = consultaLecturas.Where(l => l.InvernaderoId == dto.InvernaderoId);

        // Promedio por hora y tipo: el modelo trabaja en horas y así la petición queda chica
        var porHoraBd = await consultaLecturas
            .GroupBy(l => new { l.Tipo, l.FechaHora.Year, l.FechaHora.Month, l.FechaHora.Day, l.FechaHora.Hour })
            .Select(g => new
            {
                g.Key.Tipo, g.Key.Year, g.Key.Month, g.Key.Day, g.Key.Hour,
                Valor = g.Average(x => x.Valor)
            })
            .ToListAsync(ct);
        var lecturas = porHoraBd
            .Select(l => new DatosDemoPrediccion.Lectura(
                l.Tipo, l.Valor, new DateTime(l.Year, l.Month, l.Day, l.Hour, 0, 0, DateTimeKind.Utc)))
            .ToList();

        var consultaRiegos = db.Riegos.AsNoTracking().Where(r => r.FechaHoraInicio >= desde);
        if (dto.InvernaderoId is not null)
            consultaRiegos = consultaRiegos.Where(r => r.InvernaderoId == dto.InvernaderoId);
        var riegos = (await consultaRiegos
                .OrderBy(r => r.FechaHoraInicio)
                .Select(r => new { r.FechaHoraInicio, r.VolumenMl })
                .ToListAsync(ct))
            .Select(r => new DatosDemoPrediccion.RiegoDemo(
                DateTime.SpecifyKind(r.FechaHoraInicio, DateTimeKind.Utc), r.VolumenMl ?? 0))
            .ToList();

        // Mediciones: las que manda la app o, si no manda, las guardadas en la base
        var mediciones = dto.Mediciones
            .Where(m => m.Fecha is not null && m.AlturaCm is not null && m.Hojas is not null)
            .Select(m => new DatosDemoPrediccion.MedicionDemo(m.Fecha!.Value.Date, m.AlturaCm!.Value, (int)m.Hojas!.Value))
            .ToList();
        if (mediciones.Count < 2)
        {
            var consultaMediciones = db.Mediciones.AsNoTracking();
            if (dto.InvernaderoId is not null)
                consultaMediciones = consultaMediciones.Where(m => m.InvernaderoId == dto.InvernaderoId);
            mediciones = (await consultaMediciones
                    .OrderByDescending(m => m.Fecha)
                    .Take(60)
                    .ToListAsync(ct))
                .Select(m => new DatosDemoPrediccion.MedicionDemo(m.Fecha.Date, m.AlturaCm, m.Hojas))
                .ToList();
        }

        // Con menos de 8 días de lecturas o menos de 2 mediciones se usa el historial de demostración
        var diasReales = lecturas.Select(l => l.FechaHora.Date).Distinct().Count();
        var fechasMedicion = mediciones.Select(m => m.Fecha.Date).Distinct().Count();
        var fuente = "real";
        if (diasReales < DiasRealesMinimos || fechasMedicion < 2)
        {
            var demo = DatosDemoPrediccion.Obtener(DiasDeHistorial, ahora);
            if (demo is null)
                throw new DatosInsuficientesException(
                    $"Hay {diasReales} día(s) de lecturas y {fechasMedicion} medición(es); se necesitan " +
                    $"~{DiasRealesMinimos} días y 2 mediciones (y no se encontró el historial de demostración).");
            logger.LogInformation(
                "Predicción con datos de demostración: {Dias} días reales, {Mediciones} mediciones", diasReales, fechasMedicion);
            (lecturas, riegos, mediciones, fuente) = (demo.Lecturas, demo.Riegos, demo.Mediciones, "demostracion");
        }

        var peticion = new
        {
            modo = "historial",
            lecturas = lecturas.Select(l => new
            {
                tipo = l.Tipo,
                valor = Math.Round(l.Valor, 3),
                fechaHora = l.FechaHora.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture)
            }),
            riegos = riegos.Select(r => new
            {
                fechaHoraInicio = r.FechaHoraInicio.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture),
                volumenMl = r.VolumenMl
            }),
            mediciones = mediciones
                .OrderBy(m => m.Fecha)
                .Select(m => new
                {
                    fecha = m.Fecha.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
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
            prediccion.HorasDeDatos = lecturas.Select(l => l.FechaHora).Distinct().Count();
            prediccion.RiegosUsados = riegos.Count;
            prediccion.Fuente = fuente;
            prediccion.DiasReales = diasReales;
            return prediccion;
        }
    }
}
