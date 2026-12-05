using System.ComponentModel.DataAnnotations;
using System.Net;
using System.Text;
using System.Text.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Infrastructure.Services;
using Microsoft.Extensions.Logging.Abstractions;

namespace InvernaderoInteligente.Tests;

/// <summary>IoT Hub a nivel HTTP: guarda el cuerpo que mandó la API y contesta como la Raspberry.</summary>
public sealed class IoTHubHttpFalso : HttpMessageHandler
{
    public JsonElement? Cuerpo { get; private set; }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        Cuerpo = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(ct)).RootElement.Clone();
        return new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent("""{"status":200,"payload":{"ok":true,"mensaje":"Riego manual de 180 mL iniciado"}}""",
                Encoding.UTF8, "application/json")
        };
    }
}

public class RegarPorVolumenTests
{
    private readonly IoTHubHttpFalso _hub = new();

    private IoTHubComandos Crear() => new(
        new HttpClient(_hub),
        new IoTHubOpciones { Key = Convert.ToBase64String(new byte[32]) },
        NullLogger<IoTHubComandos>.Instance);

    [Fact]
    public async Task Regar_ConVolumen_LeMandaLosMlALaRaspberry()
    {
        var resultado = await Crear().EnviarAsync(new ComandoDto { Accion = "regar", VolumenMl = 180 });

        var cuerpo = _hub.Cuerpo!.Value;
        Assert.Equal("regar", cuerpo.GetProperty("methodName").GetString());
        Assert.Equal(180, cuerpo.GetProperty("payload").GetProperty("volumenMl").GetInt32());
        Assert.Equal(200, resultado.Status);
    }

    [Fact]
    public async Task Regar_SinVolumen_MandaPayloadVacio_ComoAntes()
    {
        // La voz ("riega la planta") y la terminal siguen haciendo un pulso normal
        await Crear().EnviarAsync(new ComandoDto { Accion = "regar" });

        Assert.False(_hub.Cuerpo!.Value.GetProperty("payload").TryGetProperty("volumenMl", out _));
    }

    [Fact]
    public async Task OtrosComandos_NoLlevanVolumen()
    {
        await Crear().EnviarAsync(new ComandoDto { Accion = "ventilador", Encender = true, VolumenMl = 180 });

        Assert.False(_hub.Cuerpo!.Value.GetProperty("payload").TryGetProperty("volumenMl", out _));
    }

    [Theory]
    [InlineData(20, true)]
    [InlineData(180, true)]
    [InlineData(600, true)]
    [InlineData(19, false)]
    [InlineData(601, false)]
    [InlineData(-100, false)]
    public void VolumenMl_SoloEntre20Y600(int volumen, bool valido)
    {
        var dto = new ComandoDto { Accion = "regar", VolumenMl = volumen };

        Assert.Equal(valido, Validator.TryValidateObject(dto, new ValidationContext(dto), null, validateAllProperties: true));
    }
}
