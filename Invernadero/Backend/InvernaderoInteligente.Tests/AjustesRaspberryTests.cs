using System.ComponentModel.DataAnnotations;
using System.Net;
using System.Net.Http.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Infrastructure.Services;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace InvernaderoInteligente.Tests;

public class AjustesRaspberryTests
{
    private readonly IoTHubHttpFalso _hub = new();

    private IoTHubComandos Crear() => new(
        new HttpClient(_hub),
        new IoTHubOpciones { Key = Convert.ToBase64String(new byte[32]) },
        NullLogger<IoTHubComandos>.Instance);

    private static bool EsValido(object dto) =>
        Validator.TryValidateObject(dto, new ValidationContext(dto), null, validateAllProperties: true);

    [Fact]
    public async Task SoloMandaLosAjustesQueTraenValor_ConLosNombresDeLaRaspberry()
    {
        await Crear().EnviarAsync(new ComandoDto
        {
            Accion = "ajustes",
            Ajustes = new AjustesRaspberryDto { TemperaturaVentiladorOn = 32, NivelMinimo = 15 }
        });

        var payload = _hub.Cuerpo!.Value.GetProperty("payload");
        Assert.Equal("ajustes", _hub.Cuerpo!.Value.GetProperty("methodName").GetString());
        Assert.Equal(32, payload.GetProperty("temperaturaVentiladorOn").GetDouble());
        Assert.Equal(15, payload.GetProperty("nivelMinimo").GetDouble());
        // Los que no se mandaron no viajan como null (la Raspberry los rechazaría)
        Assert.False(payload.TryGetProperty("humedadMinima", out _));
        Assert.False(payload.TryGetProperty("temperaturaVentiladorOff", out _));
    }

    [Fact]
    public async Task SinAjustes_MandaPayloadVacio_ParaConsultarLosActuales()
    {
        await Crear().EnviarAsync(new ComandoDto { Accion = "ajustes" });

        Assert.Empty(_hub.Cuerpo!.Value.GetProperty("payload").EnumerateObject());
    }

    [Fact]
    public void AjustesEsUnaAccionValida()
    {
        Assert.True(EsValido(new ComandoDto { Accion = "ajustes" }));
    }

    [Theory]
    [InlineData(4.0, null, null, null)]       // humedad mínima abajo del rango
    [InlineData(null, 46.0, null, null)]      // ventilador arriba del rango
    [InlineData(null, 30.0, 30.0, null)]      // se apagaría a la misma temperatura
    [InlineData(null, null, null, 51.0)]      // nivel mínimo arriba del rango
    public void AjustesInvalidos_SeRechazan(double? hMin, double? tOn, double? tOff, double? nivel)
    {
        var ajustes = new AjustesRaspberryDto
        {
            HumedadMinima = hMin, TemperaturaVentiladorOn = tOn, TemperaturaVentiladorOff = tOff, NivelMinimo = nivel
        };

        Assert.False(EsValido(ajustes));
    }

    [Fact]
    public void HumedadObjetivoPegadaALaMinima_SeRechaza()
    {
        Assert.False(EsValido(new AjustesRaspberryDto { HumedadMinima = 50, HumedadObjetivo = 52 }));
        Assert.True(EsValido(new AjustesRaspberryDto { HumedadMinima = 50, HumedadObjetivo = 60 }));
    }
}

/// <summary>/api/Comandos con "ajustes" de punta a punta, con sesión.</summary>
public sealed class AjustesRaspberryApiTests(ApiPruebas api) : IClassFixture<ApiPruebas>
{
    [Fact]
    public async Task PostComandos_Ajustes_LlegaALaRaspberry_YLosInvalidosDan400()
    {
        var hub = new IoTHubFalso();
        var cliente = api.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
            s.AddSingleton<IComandosDispositivo>(hub))).CreateClient();
        var correo = $"ajustes-{Guid.NewGuid():N}@x.com";
        await cliente.PostAsJsonAsync("/api/Auth/registro", new { nombre = "Ana", email = correo, password = "secreta123" });
        var sesion = await (await cliente.PostAsJsonAsync("/api/Auth/verificar",
            new { email = correo, codigo = api.Correo.Codigos[correo] })).Content.ReadFromJsonAsync<LoginRespuestaDto>();
        cliente.DefaultRequestHeaders.Authorization = new("Bearer", sesion!.Token);

        var ok = await cliente.PostAsJsonAsync("/api/Comandos",
            new { accion = "ajustes", ajustes = new { temperaturaVentiladorOn = 32, temperaturaVentiladorOff = 29 } });
        var invalido = await cliente.PostAsJsonAsync("/api/Comandos",
            new { accion = "ajustes", ajustes = new { temperaturaVentiladorOn = 29, temperaturaVentiladorOff = 32 } });

        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        Assert.Contains("ajustes", hub.Acciones);
        Assert.Equal(HttpStatusCode.BadRequest, invalido.StatusCode);
    }
}
