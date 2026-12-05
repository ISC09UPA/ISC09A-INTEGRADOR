using System.Net;
using System.Net.Http.Json;
using System.Text;
using InvernaderoInteligente.Application.DTOs;

namespace InvernaderoInteligente.Tests;

/// <summary>Datos dañados o raros que antes se aceptaban o tumbaban la API.</summary>
public sealed class ValidacionTelemetriaTests(ApiPruebas api) : IClassFixture<ApiPruebas>
{
    private readonly HttpClient _cliente = api.CreateClient();

    private static object Lectura(object valor, string? fecha = null) => new
    {
        sensorId = $"S-{Guid.NewGuid():N}"[..20],
        tipo = "temperatura",
        valor,
        unidad = "°C",
        invernaderoId = 1,
        fechaHora = fecha
    };

    private Task<HttpResponseMessage> PostJson(string ruta, string json) =>
        _cliente.PostAsync(ruta, new StringContent(json, Encoding.UTF8, "application/json"));

    [Fact]
    public async Task Riego_ConOrigenNull_YaNoDa500_YQuedaComoManual()
    {
        var zona = $"Z-{Guid.NewGuid():N}"[..12];
        var resp = await PostJson("/api/Riegos",
            $$"""{"invernaderoId":1,"zona":"{{zona}}","duracionSegundos":10,"origen":null}""");

        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
        Assert.Equal("manual", (await resp.Content.ReadFromJsonAsync<RiegoDto>())!.Origen);
    }

    [Fact]
    public async Task Lectura_ConFechaEnElFuturo_SeRechaza()
    {
        var futura = DateTime.UtcNow.AddDays(30).ToString("O");

        var resp = await _cliente.PostAsJsonAsync("/api/Lecturas", Lectura(25.0, futura));

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    [Fact]
    public async Task Lectura_UnosSegundosAdelantada_SeAcepta_PorRelojesDesfasados()
    {
        var resp = await _cliente.PostAsJsonAsync("/api/Lecturas", Lectura(25.0, DateTime.UtcNow.AddMinutes(1).ToString("O")));

        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
    }

    [Fact]
    public async Task Riego_ConFechaEnElFuturo_SeRechaza()
    {
        var resp = await _cliente.PostAsJsonAsync("/api/Riegos", new
        {
            invernaderoId = 1,
            zona = "Zona futura",
            duracionSegundos = 10,
            fechaHoraInicio = DateTime.UtcNow.AddYears(1)
        });

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    [Fact]
    public async Task Lectura_ConValorAbsurdo_SeRechaza()
    {
        var resp = await PostJson("/api/Lecturas",
            """{"sensorId":"S-ABS","tipo":"temperatura","valor":1e308,"unidad":"°C","invernaderoId":1}""");

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    [Fact]
    public async Task Lectura_ConFechaSinZona_SeGuardaComoUtc_SinRecorrerla()
    {
        var resp = await _cliente.PostAsJsonAsync("/api/Lecturas", Lectura(21.5, "2026-11-20T10:00:00"));

        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
        var guardada = (await resp.Content.ReadFromJsonAsync<LecturaDto>())!;
        Assert.Equal(new DateTime(2026, 11, 20, 10, 0, 0, DateTimeKind.Utc), guardada.FechaHora.ToUniversalTime());
    }
}
