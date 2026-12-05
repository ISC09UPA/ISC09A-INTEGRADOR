using System.Net;
using System.Net.Http.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.Extensions.DependencyInjection;

namespace InvernaderoInteligente.Tests;

public sealed class LecturasActualesTests(ApiPruebas api) : IClassFixture<ApiPruebas>
{
    private HttpClient? _cliente;

    /// <summary>Las lecturas ya piden sesión: basta un visitante.</summary>
    private async Task<HttpClient> Cliente()
    {
        if (_cliente is null)
        {
            _cliente = api.CreateClient();
            await Sesiones.Iniciar(api, _cliente, "visitante");
        }
        return _cliente;
    }

    // Cada prueba usa su propio invernadero para no mezclar datos (comparten la base de la fábrica)
    private static int _siguienteInvernadero = 100;
    private static int NuevoInvernadero() => Interlocked.Increment(ref _siguienteInvernadero);

    private DateTime Ahora => api.Tiempo.GetUtcNow().UtcDateTime;

    private async Task Guardar(params LecturaSensor[] lecturas)
    {
        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
        db.Lecturas.AddRange(lecturas);
        await db.SaveChangesAsync();
    }

    private static LecturaSensor Lectura(int invernadero, string tipo, double valor, DateTime fecha, string sensor = "S-01") =>
        new() { SensorId = sensor, Tipo = tipo, Valor = valor, Unidad = "%", InvernaderoId = invernadero, FechaHora = fecha };

    private async Task<List<LecturaDto>> Actuales(string consulta)
    {
        var resp = await (await Cliente()).GetAsync($"/api/Lecturas/actuales?{consulta}");
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        return (await resp.Content.ReadFromJsonAsync<List<LecturaDto>>())!;
    }

    [Fact]
    public async Task DevuelveSoloLaUltimaLecturaDeCadaTipo()
    {
        var inv = NuevoInvernadero();
        await Guardar(
            Lectura(inv, "humedad_suelo", 40, Ahora.AddMinutes(-10)),
            Lectura(inv, "humedad_suelo", 45, Ahora.AddMinutes(-1)),
            Lectura(inv, "humedad_suelo", 42, Ahora.AddMinutes(-5)),
            Lectura(inv, "temperatura", 24, Ahora.AddMinutes(-3)),
            Lectura(inv, "temperatura", 26, Ahora.AddMinutes(-2)));

        var actuales = await Actuales($"invernaderoId={inv}");

        Assert.Equal(2, actuales.Count);
        Assert.Equal(45, Assert.Single(actuales, l => l.Tipo == "humedad_suelo").Valor);
        Assert.Equal(26, Assert.Single(actuales, l => l.Tipo == "temperatura").Valor);
        Assert.All(actuales, l => Assert.Equal(DateTimeKind.Utc, l.FechaHora.Kind));
    }

    [Fact]
    public async Task FiltraPorInvernadero()
    {
        var inv = NuevoInvernadero();
        var otro = NuevoInvernadero();
        await Guardar(
            Lectura(inv, "luz", 1200, Ahora.AddMinutes(-5)),
            Lectura(otro, "luz", 9999, Ahora.AddMinutes(-1)));

        var actuales = await Actuales($"invernaderoId={inv}");

        Assert.Equal(1200, Assert.Single(actuales).Valor);
    }

    [Fact]
    public async Task IgnoraLecturasMasViejasQueLaVentana()
    {
        var inv = NuevoInvernadero();
        await Guardar(
            Lectura(inv, "nivel_deposito", 80, Ahora.AddDays(-3)),
            Lectura(inv, "caudal", 1.1, Ahora.AddDays(-10)));

        Assert.Equal("nivel_deposito", Assert.Single(await Actuales($"invernaderoId={inv}")).Tipo);
        Assert.Empty(await Actuales($"invernaderoId={inv}&dias=1"));
    }

    [Theory]
    [InlineData("dias=0")]
    [InlineData("dias=31")]
    [InlineData("invernaderoId=0")]
    public async Task ParametrosFueraDeRango_Responde400(string consulta)
    {
        var resp = await (await Cliente()).GetAsync($"/api/Lecturas/actuales?{consulta}");

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }
}
