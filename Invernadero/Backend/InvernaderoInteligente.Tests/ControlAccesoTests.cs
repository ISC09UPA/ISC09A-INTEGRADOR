using System.Net;
using System.Net.Http.Json;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace InvernaderoInteligente.Tests;

/// <summary>Quién puede leer datos y mandar comandos.</summary>
public sealed class ControlAccesoTests(ApiPruebas api) : IClassFixture<ApiPruebas>
{
    [Theory]
    [InlineData("/api/Lecturas")]
    [InlineData("/api/Lecturas/actuales")]
    [InlineData("/api/Lecturas/diario")]
    [InlineData("/api/Lecturas/exportar.csv")]
    [InlineData("/api/Riegos")]
    [InlineData("/api/Viveros?lat=21.88&lon=-102.29")]
    public async Task SinSesion_LosDatosDelInvernaderoNoSeVen(string ruta)
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.CreateClient().GetAsync(ruta)).StatusCode);
    }

    [Fact]
    public async Task SinSesion_NoSePidePrediccion()
    {
        var resp = await api.CreateClient().PostAsJsonAsync("/api/Predicciones", new { invernaderoId = 1 });

        Assert.Equal(HttpStatusCode.Unauthorized, resp.StatusCode);
    }

    [Theory]
    [InlineData("/api/Predicciones/estado")]
    [InlineData("/api/Viveros/estado")]
    [InlineData("/api/Comandos/estado")]
    public async Task LosEstadosDeConfiguracionSiguenPublicos(string ruta)
    {
        Assert.Equal(HttpStatusCode.OK, (await api.CreateClient().GetAsync(ruta)).StatusCode);
    }

    [Fact]
    public async Task LasTeselasDelMapaNoPidenSesion_PorqueLasPideElWebView()
    {
        // Sin llave de Azure Maps responde 503, pero nunca 401
        var resp = await api.CreateClient().GetAsync("/api/Viveros/teselas/3/1/1.png");

        Assert.NotEqual(HttpStatusCode.Unauthorized, resp.StatusCode);
    }

    [Fact]
    public async Task ConSesion_CualquierRolVeLosDatos()
    {
        var operador = await SesionesPruebas.OperadorAsync(api);

        Assert.Equal(HttpStatusCode.OK, (await operador.GetAsync("/api/Lecturas?limite=1")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await operador.GetAsync("/api/Riegos?limite=1")).StatusCode);
    }

    [Fact]
    public async Task LaFunctionSigueGuardandoLecturasSinSesion_ConLaApiKey()
    {
        var resp = await api.CreateClient().PostAsJsonAsync("/api/Lecturas", new
        {
            sensorId = "ACC-01", tipo = "temperatura", valor = 24.0, unidad = "°C", invernaderoId = 1
        });

        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
    }

    [Theory]
    [InlineData("regar")]
    [InlineData("lampara")]
    [InlineData("ventilador")]
    [InlineData("modo_auto")]
    [InlineData("ajustes")]
    public async Task UnOperadorNoPuedeEncenderNiCambiarUmbrales(string accion)
    {
        var hub = new IoTHubFalso();
        var operador = await SesionesPruebas.OperadorAsync(api, api.WithWebHostBuilder(b =>
            b.ConfigureTestServices(s => s.AddSingleton<IComandosDispositivo>(hub))).CreateClient());

        var resp = await operador.PostAsJsonAsync("/api/Comandos", new { accion });

        Assert.Equal(HttpStatusCode.Forbidden, resp.StatusCode);
        Assert.Empty(hub.Acciones); // no llegó a la Raspberry
    }

    [Theory]
    [InlineData("estado")]
    [InlineData("detener_riego")]
    [InlineData("paro_emergencia")]
    public async Task CualquierUsuarioPuedeConsultarYApagar(string accion)
    {
        var hub = new IoTHubFalso();
        var operador = await SesionesPruebas.OperadorAsync(api, api.WithWebHostBuilder(b =>
            b.ConfigureTestServices(s => s.AddSingleton<IComandosDispositivo>(hub))).CreateClient());

        var resp = await operador.PostAsJsonAsync("/api/Comandos", new { accion });

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Contains(accion, hub.Acciones);
    }

    [Fact]
    public async Task PorVoz_UnOperadorTampocoPuedeRegar()
    {
        var hub = new IoTHubFalso();
        var operador = await SesionesPruebas.OperadorAsync(api, api.WithWebHostBuilder(b =>
            b.ConfigureTestServices(s => s.AddSingleton<IComandosDispositivo>(hub))).CreateClient());

        using var form = new MultipartFormDataContent { { new StringContent("riega la planta"), "transcription" } };
        var resp = await operador.PostAsync("/api/speech/receive", form);
        var cuerpo = await resp.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.False(cuerpo.GetProperty("ejecutado").GetBoolean());
        Assert.Contains("admin", cuerpo.GetProperty("mensaje").GetString());
        Assert.Empty(hub.Acciones);
    }
}
