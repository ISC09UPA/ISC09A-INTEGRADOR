using System.ComponentModel.DataAnnotations;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Application.Services;
using InvernaderoInteligente.Infrastructure.Services;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace InvernaderoInteligente.Tests;

public class InterpreteVozLamparaTests
{
    [Theory]
    [InlineData("Prende la luz", true)]
    [InlineData("enciende la lámpara", true)]
    [InlineData("prende la lampara por favor", true)]
    [InlineData("Apaga la luz.", false)]
    [InlineData("apaga la lámpara", false)]
    [InlineData("desactiva las luces", false)]
    public void PrendeYApagaLaLampara(string texto, bool encender)
    {
        var resultado = InterpreteComandosVoz.Interpretar(texto);

        Assert.NotNull(resultado);
        Assert.Equal("lampara", resultado.Comando.Accion);
        Assert.Equal(encender, resultado.Comando.Encender);
    }

    [Fact]
    public void LamparaEnAutomatico_EncenderNull()
    {
        var resultado = InterpreteComandosVoz.Interpretar("pon la luz en automático");

        Assert.NotNull(resultado);
        Assert.Equal("lampara", resultado.Comando.Accion);
        Assert.Null(resultado.Comando.Encender);
    }

    [Theory]
    [InlineData("apaga el ventilador", "ventilador")]
    [InlineData("riega la planta", "regar")]
    [InlineData("apaga todo", "paro_emergencia")]
    [InlineData("activa el modo automático", "modo_auto")]
    public void LasOtrasOrdenesNoCambian(string texto, string accion) =>
        Assert.Equal(accion, InterpreteComandosVoz.Interpretar(texto)?.Comando.Accion);
}

public class ComandoLamparaTests
{
    [Fact]
    public void ComandoDto_AceptaLampara()
    {
        var dto = new ComandoDto { Accion = "lampara", Encender = true };
        Assert.True(Validator.TryValidateObject(dto, new ValidationContext(dto), [], validateAllProperties: true));

        var desconocido = new ComandoDto { Accion = "lamparita" };
        Assert.False(Validator.TryValidateObject(desconocido, new ValidationContext(desconocido), [], validateAllProperties: true));
    }

    /// <summary>Responde como IoT Hub y guarda el cuerpo que le mandaron.</summary>
    private sealed class IoTHubHttpFalso : HttpMessageHandler
    {
        public JsonElement? Cuerpo { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Cuerpo = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(ct)).RootElement.Clone();
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new { status = 200, payload = new { ok = true, mensaje = "Lámpara encendida" } })
            };
        }
    }

    [Theory]
    [InlineData(true, "true")]
    [InlineData(false, "false")]
    [InlineData(null, "null")]
    public async Task IoTHub_MandaMetodoLampara_ConEncender(bool? encender, string esperado)
    {
        var handler = new IoTHubHttpFalso();
        var comandos = new IoTHubComandos(
            new HttpClient(handler),
            new IoTHubOpciones { Key = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)) },
            NullLogger<IoTHubComandos>.Instance);

        var resultado = await comandos.EnviarAsync(new ComandoDto { Accion = "lampara", Encender = encender });

        Assert.Equal(200, resultado.Status);
        Assert.Equal("lampara", handler.Cuerpo!.Value.GetProperty("methodName").GetString());
        Assert.Equal(esperado, handler.Cuerpo.Value.GetProperty("payload").GetProperty("encender").GetRawText());
    }
}

/// <summary>/api/Comandos de punta a punta (con sesión) usando un IoT Hub falso.</summary>
public sealed class ComandosLamparaApiTests(ApiPruebas api) : IClassFixture<ApiPruebas>
{
    [Fact]
    public async Task PostComandos_Lampara_LlegaAlDispositivo()
    {
        var hub = new IoTHubFalso();
        var cliente = api.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
            s.AddSingleton<IComandosDispositivo>(hub))).CreateClient();

        // Usuario verificado para tener token
        var correo = $"lamp-{Guid.NewGuid():N}@x.com";
        Assert.Equal(HttpStatusCode.Accepted,
            (await cliente.PostAsJsonAsync("/api/Auth/registro", new { nombre = "Ana", email = correo, password = "secreta123" })).StatusCode);
        var sesion = await (await cliente.PostAsJsonAsync("/api/Auth/verificar",
            new { email = correo, codigo = api.Correo.Codigos[correo] })).Content.ReadFromJsonAsync<LoginRespuestaDto>();
        cliente.DefaultRequestHeaders.Authorization = new("Bearer", sesion!.Token);

        var resp = await cliente.PostAsJsonAsync("/api/Comandos", new { accion = "lampara", encender = true });

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Contains("lampara", hub.Acciones);
    }
}
