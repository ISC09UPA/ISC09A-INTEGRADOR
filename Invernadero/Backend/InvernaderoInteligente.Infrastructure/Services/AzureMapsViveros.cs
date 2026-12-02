using System.Globalization;
using System.Text.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Logging;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>App setting AzureMaps__Key (llave primaria de la cuenta Azure Maps).</summary>
public sealed class AzureMapsOpciones
{
    public string? Key { get; set; }

    /// <summary>Opcional (pruebas): por defecto https://atlas.microsoft.com</summary>
    public string Endpoint { get; set; } = "https://atlas.microsoft.com";
}

/// <summary>
/// Busca viveros y centros de jardinería con Azure Maps Search (POI) y sirve las teselas del
/// mapa base (Render) para que la app nunca tenga la llave. Resultados en caché 10 min.
/// </summary>
public sealed class AzureMapsViveros(
    HttpClient http,
    AzureMapsOpciones opciones,
    IMemoryCache cache,
    ILogger<AzureMapsViveros> logger) : IViverosService
{
    private static readonly TimeSpan DuracionBusqueda = TimeSpan.FromMinutes(10);
    private static readonly TimeSpan DuracionTesela = TimeSpan.FromHours(12);

    public bool Configurado => !string.IsNullOrWhiteSpace(opciones.Key);

    private string Base => opciones.Endpoint.TrimEnd('/');

    public async Task<ViverosCercanosDto> BuscarAsync(
        double lat, double lon, double radioKm, string? especie, CancellationToken ct = default)
    {
        ExigirLlave();
        var radioM = (int)Math.Round(radioKm * 1000);
        // Coordenadas redondeadas (~100 m) para reutilizar la caché entre peticiones cercanas
        var clave = $"viveros:{Math.Round(lat, 3)}:{Math.Round(lon, 3)}:{radioM}";
        var viveros = await cache.GetOrCreateAsync(clave, async entrada =>
        {
            entrada.AbsoluteExpirationRelativeToNow = DuracionBusqueda;
            entrada.Size = 4; // ~4 KB de JSON (la caché tiene límite, ver Program.cs)
            var c = Invariante(lat);
            var o = Invariante(lon);
            var comun = $"&lat={c}&lon={o}&radius={radioM}&limit=20&language=es-MX&countrySet=MX&subscription-key={Uri.EscapeDataString(opciones.Key!)}";
            // Dos búsquedas: por categoría (centros de jardinería) y por texto ("vivero")
            var porCategoria = BuscarPoiAsync($"{Base}/search/poi/category/json?api-version=1.0&query=garden%20center{comun}", ct);
            var porTexto = BuscarPoiAsync($"{Base}/search/poi/json?api-version=1.0&query=vivero{comun}", ct);
            var todos = (await porCategoria).Concat(await porTexto);
            return todos
                .GroupBy(v => v.Id)
                .Select(g => g.First())
                .Where(v => v.DistanciaKm <= radioKm + 0.5)
                .OrderBy(v => v.DistanciaKm)
                .Take(20)
                .ToList();
        }) ?? [];

        return new ViverosCercanosDto
        {
            Especie = string.IsNullOrWhiteSpace(especie) ? null : especie.Trim(),
            Latitud = lat,
            Longitud = lon,
            RadioKm = radioKm,
            Viveros = viveros
        };
    }

    public async Task<byte[]> ObtenerTeselaAsync(int z, int x, int y, CancellationToken ct = default)
    {
        ExigirLlave();
        var clave = $"tesela:{z}:{x}:{y}";
        if (cache.TryGetValue(clave, out byte[]? guardada) && guardada is not null)
            return guardada;

        var url = $"{Base}/map/tile?api-version=2024-04-01&tilesetId=microsoft.base.road&zoom={z}&x={x}&y={y}" +
                  $"&tileSize=256&language=es-MX&subscription-key={Uri.EscapeDataString(opciones.Key!)}";
        using var respuesta = await Enviar(url, ct);
        var bytes = await respuesta.Content.ReadAsByteArrayAsync(ct);
        // Tamaño en KB: la caché tiene un tope (Program.cs) y las teselas se piden sin sesión
        cache.Set(clave, bytes, new MemoryCacheEntryOptions
        {
            AbsoluteExpirationRelativeToNow = DuracionTesela,
            Size = bytes.Length / 1024 + 1
        });
        return bytes;
    }

    private async Task<List<ViveroDto>> BuscarPoiAsync(string url, CancellationToken ct)
    {
        using var respuesta = await Enviar(url, ct);
        using var documento = JsonDocument.Parse(await respuesta.Content.ReadAsStringAsync(ct));
        var lista = new List<ViveroDto>();
        if (!documento.RootElement.TryGetProperty("results", out var resultados))
            return lista;

        foreach (var r in resultados.EnumerateArray())
        {
            if (!r.TryGetProperty("poi", out var poi) || !r.TryGetProperty("position", out var pos))
                continue;
            var vivero = new ViveroDto
            {
                Id = Texto(r, "id") ?? Guid.NewGuid().ToString("N"),
                Nombre = Texto(poi, "name") ?? "Vivero",
                Telefono = Texto(poi, "phone"),
                Direccion = r.TryGetProperty("address", out var dir) ? Texto(dir, "freeformAddress") : null,
                Latitud = pos.GetProperty("lat").GetDouble(),
                Longitud = pos.GetProperty("lon").GetDouble(),
                DistanciaKm = r.TryGetProperty("dist", out var dist) ? Math.Round(dist.GetDouble() / 1000, 2) : 0
            };
            if (poi.TryGetProperty("categories", out var categorias))
                vivero.Categorias = categorias.EnumerateArray()
                    .Select(c => c.GetString())
                    .Where(c => !string.IsNullOrWhiteSpace(c))
                    .Select(c => c!)
                    .ToList();
            lista.Add(vivero);
        }
        return lista;
    }

    private async Task<HttpResponseMessage> Enviar(string url, CancellationToken ct)
    {
        HttpResponseMessage respuesta;
        try
        {
            respuesta = await http.GetAsync(url, ct);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            logger.LogError(ex, "No se pudo conectar con Azure Maps");
            throw new ServicioIaNoDisponibleException("No se pudo conectar con Azure Maps. Intenta de nuevo.");
        }

        if (respuesta.IsSuccessStatusCode)
            return respuesta;

        var status = (int)respuesta.StatusCode;
        logger.LogWarning("Azure Maps respondió {Status}", status);
        respuesta.Dispose();
        throw new ServicioIaNoDisponibleException(status is 401 or 403
            ? "Azure Maps rechazó la llave (revisa AzureMaps__Key)."
            : $"Azure Maps respondió {status}.");
    }

    private void ExigirLlave()
    {
        if (!Configurado)
            throw new ServicioIaNoDisponibleException("El mapa no está configurado en el servidor (falta AzureMaps__Key).");
    }

    private static string? Texto(JsonElement e, string propiedad) =>
        e.TryGetProperty(propiedad, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    private static string Invariante(double v) => v.ToString("0.######", CultureInfo.InvariantCulture);
}
