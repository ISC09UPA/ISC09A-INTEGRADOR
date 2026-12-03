using System.ComponentModel.DataAnnotations;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using InvernaderoInteligente.API.Servicios;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Infrastructure.Services;
using Microsoft.Extensions.Logging.Abstractions;

namespace InvernaderoInteligente.Tests;

/// <summary>Ajustes del riego: umbral, modo automático, ventilador y lámpara (solo admin, rangos como la Raspberry).</summary>
public sealed class AjustesRiegoTests(ApiPruebas api) : IClassFixture<ApiPruebas>
{
    private static bool Valido(ComandoDto dto) =>
        Validator.TryValidateObject(dto, new ValidationContext(dto), [], validateAllProperties: true);

    [Theory]
    [InlineData(32, 29.5, true)]
    [InlineData(15, 10, true)]
    [InlineData(45, 44, true)]
    [InlineData(50, 30, false)]   // encender fuera de rango
    [InlineData(30, 5, false)]    // apagar fuera de rango
    [InlineData(30, 29.5, false)] // sin 1 °C de histéresis
    [InlineData(28, 30, false)]   // apaga arriba de donde enciende
    public void Ventilador_Rangos(double encender, double apagar, bool valido) =>
        Assert.Equal(valido, Valido(new ComandoDto { Accion = "ventilador_umbral", EncenderC = encender, ApagarC = apagar }));

    [Theory]
    [InlineData(100, 300, true)]
    [InlineData(0, 50, true)]
    [InlineData(-1, 300, false)]
    [InlineData(25000, 30000, false)]
    [InlineData(100, 120, false)]  // sin 50 lux de diferencia
    [InlineData(500, 100, false)]
    [InlineData(100, 60000, false)]
    public void Lampara_Rangos(double encender, double apagar, bool valido) =>
        Assert.Equal(valido, Valido(new ComandoDto { Accion = "lampara_umbral", EncenderLux = encender, ApagarLux = apagar }));

    [Theory]
    [InlineData("ventilador_umbral")]
    [InlineData("lampara_umbral")]
    [InlineData("umbral")]
    public void SinValores_NoEsValido(string accion) =>
        Assert.False(Valido(new ComandoDto { Accion = accion }));

    // ── Permisos y payload ───────────────────────────────────────────────

    public static TheoryData<object> Ajustes => new(
    [
        new { accion = "ventilador_umbral", encenderC = 32, apagarC = 29 },
        new { accion = "lampara_umbral", encenderLux = 100, apagarLux = 300 },
        new { accion = "umbral", humedadMinima = 40 },
        new { accion = "modo_auto", activo = false }
    ]);

    [Theory]
    [MemberData(nameof(Ajustes))]
    public async Task Operador_YVisitante_NoPuedenCambiarAjustes(object comando)
    {
        foreach (var rol in new[] { "operador", "visitante" })
        {
            var (cliente, hub) = Comandos.ClienteConHub(api);
            await Sesiones.Iniciar(api, cliente, rol);
            Assert.Equal(HttpStatusCode.Forbidden, (await cliente.PostAsJsonAsync("/api/Comandos", comando)).StatusCode);
            Assert.Equal(0, hub.Llamadas);
        }
    }

    [Theory]
    [MemberData(nameof(Ajustes))]
    public async Task Admin_CambiaAjustes(object comando)
    {
        var (cliente, hub) = Comandos.ClienteConHub(api);
        await Sesiones.Iniciar(api, cliente, "admin");
        Assert.Equal(HttpStatusCode.OK, (await cliente.PostAsJsonAsync("/api/Comandos", comando)).StatusCode);
        Assert.Equal(1, hub.Llamadas);
    }

    [Fact]
    public async Task FueraDeRango_400_YNoLlegaALaRaspberry()
    {
        var (cliente, hub) = Comandos.ClienteConHub(api);
        await Sesiones.Iniciar(api, cliente, "admin");

        var resp = await cliente.PostAsJsonAsync("/api/Comandos", new { accion = "ventilador_umbral", encenderC = 30, apagarC = 29.5 });

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
        Assert.Contains("al menos 1 °C", await resp.Content.ReadAsStringAsync());
        Assert.Equal(0, hub.Llamadas);
    }

    [Fact]
    public void Bitacora_GuardaLosValores()
    {
        Assert.Equal("encenderC=32, apagarC=29.5",
            EjecutorComandos.Parametros(new ComandoDto { Accion = "ventilador_umbral", EncenderC = 32, ApagarC = 29.5 }));
        Assert.Equal("encenderLux=100, apagarLux=300",
            EjecutorComandos.Parametros(new ComandoDto { Accion = "lampara_umbral", EncenderLux = 100, ApagarLux = 300 }));
    }

    /// <summary>Responde como IoT Hub y guarda el cuerpo.</summary>
    private sealed class IoTHubHttpFalso : HttpMessageHandler
    {
        public JsonElement? Cuerpo { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Cuerpo = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(ct)).RootElement.Clone();
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(new { status = 200, payload = new { ok = true } }) };
        }
    }

    [Fact]
    public async Task IoTHub_MandaLosNombresQueEsperaMainPy()
    {
        var handler = new IoTHubHttpFalso();
        var comandos = new IoTHubComandos(new HttpClient(handler),
            new IoTHubOpciones { Key = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)) },
            NullLogger<IoTHubComandos>.Instance);

        await comandos.EnviarAsync(new ComandoDto { Accion = "ventilador_umbral", EncenderC = 32, ApagarC = 29 });
        var payload = handler.Cuerpo!.Value.GetProperty("payload");
        Assert.Equal("ventilador_umbral", handler.Cuerpo.Value.GetProperty("methodName").GetString());
        Assert.Equal(32, payload.GetProperty("encenderC").GetDouble());
        Assert.Equal(29, payload.GetProperty("apagarC").GetDouble());

        await comandos.EnviarAsync(new ComandoDto { Accion = "lampara_umbral", EncenderLux = 100, ApagarLux = 300 });
        payload = handler.Cuerpo!.Value.GetProperty("payload");
        Assert.Equal(100, payload.GetProperty("encenderLux").GetDouble());
        Assert.Equal(300, payload.GetProperty("apagarLux").GetDouble());
    }
}
