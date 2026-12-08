using System.Net;
using System.Text;
using System.Text.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Application.Services;
using InvernaderoInteligente.Infrastructure.Services;
using Microsoft.Extensions.Logging.Abstractions;

namespace InvernaderoInteligente.Tests;

/// <summary>Intérprete de voz en español e inglés: sinónimos, preguntas, negaciones y volumen del riego.</summary>
public class InterpreteVozBilingueTests
{
    private static InterpreteComandosVoz.Interpretacion Entender(string texto, string? locale = null)
    {
        var resultado = InterpreteComandosVoz.Interpretar(texto, locale);
        Assert.True(resultado is not null, $"No se entendió: \"{texto}\"");
        return resultado;
    }

    [Theory]
    // Español
    [InlineData("riega la planta", "regar")]
    [InlineData("hidrata la planta", "regar")]
    [InlineData("hidrátala", "regar")]
    [InlineData("dale de beber a la planta", "regar")]
    [InlineData("moja la tierra", "regar")]
    [InlineData("mójala", "regar")]
    [InlineData("la planta tiene sed", "regar")]
    [InlineData("deja de regar", "detener_riego")]
    [InlineData("ya no riegues", "detener_riego")]
    [InlineData("apaga la bomba", "detener_riego")]
    [InlineData("prende el ventilador", "ventilador")]
    [InlineData("enciende la luz", "lampara")]
    [InlineData("activa el modo automático", "modo_auto")]
    [InlineData("paro de emergencia", "paro_emergencia")]
    [InlineData("reanuda el sistema", "modo_auto")]
    [InlineData("¿cómo está la planta?", "estado")]
    // Inglés
    [InlineData("water the plant", "regar")]
    [InlineData("please water my plant", "regar")]
    [InlineData("irrigate", "regar")]
    [InlineData("give the plant some water", "regar")]
    [InlineData("stop watering", "detener_riego")]
    [InlineData("turn off the pump", "detener_riego")]
    [InlineData("turn on the fan", "ventilador")]
    [InlineData("switch off the fan", "ventilador")]
    [InlineData("turn on the light", "lampara")]
    [InlineData("lamp off", "lampara")]
    [InlineData("enable automatic watering", "modo_auto")]
    [InlineData("pause automatic mode", "modo_auto")]
    [InlineData("emergency stop", "paro_emergencia")]
    [InlineData("stop everything", "paro_emergencia")]
    [InlineData("resume", "modo_auto")]
    [InlineData("resume after the emergency stop", "modo_auto")]
    [InlineData("status", "estado")]
    [InlineData("how is the plant doing?", "estado")]
    public void EntiendeLaOrden(string texto, string accion) =>
        Assert.Equal(accion, Entender(texto).Comando.Accion);

    [Theory]
    [InlineData("turn on the fan", true)]
    [InlineData("turn off the fan", false)]
    [InlineData("stop the fan", false)]
    [InlineData("turn on the lights", true)]
    [InlineData("turn the lamp off", false)]
    public void EnInglesEnciendeYApaga(string texto, bool encender) =>
        Assert.Equal(encender, Entender(texto).Comando.Encender);

    [Theory]
    [InlineData("fan on automatic")]
    [InlineData("set the light to auto")]
    public void EnInglesAutomaticoEsEncenderNull(string texto) => Assert.Null(Entender(texto).Comando.Encender);

    [Theory]
    [InlineData("pause automatic mode", false)]
    [InlineData("turn off automatic watering", false)]
    [InlineData("enable automatic watering", true)]
    [InlineData("resume", true)]
    public void EnInglesModoAutomatico(string texto, bool activo) => Assert.Equal(activo, Entender(texto).Comando.Activo);

    [Theory]
    [InlineData("riega la planta")]
    [InlineData("la planta tiene sed")]
    [InlineData("water the plant")]
    public void Regar_Manda180Ml_IgualQueElBoton(string texto)
    {
        var comando = Entender(texto).Comando;
        Assert.Equal("regar", comando.Accion);
        Assert.Equal(ComandoDto.RiegoManualMlDefecto, comando.VolumenMl);
        Assert.Equal(180, comando.VolumenMl);
    }

    [Fact]
    public void DetenerNoMandaVolumen() => Assert.Null(Entender("deja de regar").Comando.VolumenMl);

    [Theory]
    [InlineData("¿hay agua?")]
    [InlineData("¿queda agua?")]
    [InlineData("¿le queda agua al depósito?")]
    [InlineData("¿cuánta agua hay?")]
    [InlineData("is there water?")]
    [InlineData("is there any water left?")]
    [InlineData("how much water is in the tank?")]
    [InlineData("what is the water level?")]
    [InlineData("how much light is there?")]
    public void PreguntasConAgua_SonEstado_NoRiego(string texto) => Assert.Equal("estado", Entender(texto).Comando.Accion);

    [Theory]
    [InlineData("no prendas la luz")]
    [InlineData("no enciendas el ventilador")]
    [InlineData("no riegues")]
    [InlineData("no la mojes")]
    [InlineData("no apagues el ventilador")]
    [InlineData("don't water")]
    [InlineData("don't water the plant")]
    [InlineData("do not turn on the light")]
    [InlineData("never turn off the fan")]
    public void Negaciones_NoEjecutanNada(string texto)
    {
        Assert.Null(InterpreteComandosVoz.Interpretar(texto));
        Assert.True(InterpreteComandosVoz.EsNegacion(texto));
    }

    [Theory]
    [InlineData("riega la planta")]
    [InlineData("¿no hay agua?")]
    [InlineData("ya no riegues")]
    [InlineData("ya no más agua")]
    public void NoEsNegacion(string texto) => Assert.False(InterpreteComandosVoz.EsNegacion(texto));

    [Fact]
    public void Resumen_NoEsReanudar() =>
        Assert.NotEqual("modo_auto", InterpreteComandosVoz.Interpretar("dame un resumen")?.Comando.Accion);

    [Theory]
    [InlineData("water the plant", null, true)]
    [InlineData("riega la planta", null, false)]
    [InlineData("riega la planta", "en-US", true)]  // manda el idioma que detectó Azure
    [InlineData("water the plant", "es-MX", false)]
    public void Idioma(string texto, string? locale, bool ingles)
    {
        var resultado = Entender(texto, locale);
        Assert.Equal(ingles, resultado.Ingles);
        Assert.Equal(ingles ? "Water 180 mL" : "Regar 180 mL", resultado.Descripcion);
    }

    [Fact]
    public void DescripcionesEnIngles()
    {
        Assert.Equal("Turn the fan off", Entender("turn off the fan").Descripcion);
        Assert.Equal("Emergency stop", Entender("emergency stop").Descripcion);
        Assert.Equal("Check status", Entender("is there water?").Descripcion);
        Assert.Equal("Apagar ventilador", Entender("apaga el ventilador").Descripcion);
    }
}

/// <summary>Azure Speech: se piden los dos idiomas y se toma el que detectó.</summary>
public class AzureSpeechIdiomasTests
{
    private sealed class HandlerFalso(string respuesta) : HttpMessageHandler
    {
        public string? Definicion { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var form = (MultipartFormDataContent)request.Content!;
            foreach (var parte in form)
                if (parte.Headers.ContentDisposition?.Name?.Trim('"') == "definition")
                    Definicion = await parte.ReadAsStringAsync(ct);
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(respuesta, Encoding.UTF8, "application/json") };
        }
    }

    private const string RespuestaIngles = """
        {"durationMilliseconds":1800,
         "combinedPhrases":[{"text":"Water the plant."}],
         "phrases":[{"text":"Water the plant.","locale":"en-US","durationMilliseconds":1500}]}
        """;

    [Fact]
    public async Task PideEsMxYEnUs_YDevuelveElIdiomaDetectado()
    {
        var handler = new HandlerFalso(RespuestaIngles);
        var transcriptor = new AzureSpeechTranscriptor(new HttpClient(handler),
            new AzureSpeechOpciones { Key = "k", Region = "southcentralus" }, NullLogger<AzureSpeechTranscriptor>.Instance);

        var resultado = await transcriptor.TranscribirAsync(new MemoryStream([1, 2, 3]), "voz.wav", "audio/wav");

        Assert.Equal(new TranscripcionVoz("Water the plant.", "en-US"), resultado);
        var locales = JsonDocument.Parse(handler.Definicion!).RootElement.GetProperty("locales")
            .EnumerateArray().Select(l => l.GetString()!).ToArray();
        Assert.Equal(["es-MX", "en-US"], locales);
    }

    [Theory]
    [InlineData("es-MX,en-US", new[] { "es-MX", "en-US" })]
    [InlineData(" en-US ; es-MX ", new[] { "en-US", "es-MX" })]
    [InlineData("es-MX", new[] { "es-MX" })]
    [InlineData("", new[] { "es-MX", "en-US" })]
    public void LocalesConfigurables(string valor, string[] esperado) =>
        Assert.Equal(esperado, new AzureSpeechOpciones { Locales = valor }.ListaLocales());

    [Fact]
    public void ConVariasFrases_GanaElIdiomaQueMasDuro()
    {
        const string cuerpo = """
            {"combinedPhrases":[{"text":"riega la planta please"}],
             "phrases":[{"locale":"es-MX","durationMilliseconds":1400},{"locale":"en-US","durationMilliseconds":300}]}
            """;
        Assert.Equal("es-MX", AzureSpeechTranscriptor.LeerRespuesta(cuerpo, ["es-MX", "en-US"]).Locale);
    }

    [Fact]
    public void SinIdiomaEnLaRespuesta_ConUnSoloLocaleSeUsaEse_YConDosQuedaNull()
    {
        const string cuerpo = """{"combinedPhrases":[{"text":"estado"}],"phrases":[{"text":"estado"}]}""";
        Assert.Equal("es-MX", AzureSpeechTranscriptor.LeerRespuesta(cuerpo, ["es-MX"]).Locale);
        Assert.Null(AzureSpeechTranscriptor.LeerRespuesta(cuerpo, ["es-MX", "en-US"]).Locale);
        Assert.Equal("", AzureSpeechTranscriptor.LeerRespuesta("{}", ["es-MX"]).Texto);
    }
}

/// <summary>De punta a punta por /api/speech/receive (con IoT Hub falso).</summary>
public sealed class VozBilingueApiTests
{
    private static async Task<(JsonElement Json, IoTHubFalso Hub)> Decir(string texto)
    {
        using var api = new ApiPruebas();
        var (cliente, hub) = Comandos.ClienteConHub(api);
        await Sesiones.Iniciar(api, cliente, "operador");
        var resp = await cliente.PostAsync("/api/speech/receive", Comandos.Voz(texto));
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        return (await Comandos.Json(resp), hub);
    }

    [Theory]
    [InlineData("riega la planta")]
    [InlineData("water the plant")]
    public async Task RegarPorVoz_Manda180Ml(string texto)
    {
        var (json, hub) = await Decir(texto);

        Assert.True(json.GetProperty("ejecutado").GetBoolean());
        var regar = Assert.Single(hub.Recibidos);
        Assert.Equal("regar", regar.Accion);
        Assert.Equal(180, regar.VolumenMl);
    }

    [Fact]
    public async Task EnIngles_ContestaEnIngles()
    {
        var (json, _) = await Decir("water the plant");
        Assert.Equal("Done: Water 180 mL.", json.GetProperty("mensaje").GetString());
    }

    [Fact]
    public async Task NoReconocido_EnIngles()
    {
        var (json, _) = await Decir("tell me a joke please");
        Assert.False(json.GetProperty("entendido").GetBoolean());
        Assert.StartsWith("I didn't recognize a command", json.GetProperty("mensaje").GetString());
    }

    [Theory]
    [InlineData("no prendas la luz", "Dijiste que no")]
    [InlineData("don't water the plant", "You said not to")]
    public async Task Negacion_NoLlegaALaRaspberry(string texto, string mensaje)
    {
        var (json, hub) = await Decir(texto);

        Assert.Empty(hub.Acciones);
        Assert.True(json.GetProperty("entendido").GetBoolean());
        Assert.False(json.GetProperty("ejecutado").GetBoolean());
        Assert.StartsWith(mensaje, json.GetProperty("mensaje").GetString());
    }

    [Fact]
    public async Task PreguntaPorAgua_PideEstado_NoRiega()
    {
        var (_, hub) = await Decir("¿hay agua?");
        Assert.Equal(["estado"], hub.Acciones);
    }
}
