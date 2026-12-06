using System.Net;
using System.Net.Http.Json;
using InvernaderoInteligente.API.Servicios;
using InvernaderoInteligente.Application.Services;

namespace InvernaderoInteligente.Tests;

/// <summary>Comando tomar_foto: operador y admin, máximo 1 por minuto (botón y voz de todos los usuarios).</summary>
public sealed class TomarFotoTests : IDisposable
{
    private readonly ApiPruebas _api = new();
    private readonly IoTHubFalso _hub = new();

    public void Dispose() => _api.Dispose();

    private async Task<HttpClient> Cliente(string rol)
    {
        var (cliente, _) = Comandos.ClienteConHub(_api, _hub);
        await Sesiones.Iniciar(_api, cliente, rol);
        return cliente;
    }

    private static Task<HttpResponseMessage> TomarFoto(HttpClient c) =>
        c.PostAsJsonAsync("/api/Comandos", new { accion = "tomar_foto" });

    [Theory]
    [InlineData("operador")]
    [InlineData("admin")]
    public async Task OperadorYAdmin_LaMandanALaRaspberry(string rol)
    {
        var resp = await TomarFoto(await Cliente(rol));

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal(["tomar_foto"], _hub.Acciones);
        var bitacora = await Comandos.Bitacora(_api);
        Assert.Contains(bitacora, b => b.Accion == "tomar_foto" && b.Resultado == "ok");
    }

    [Fact]
    public async Task Visitante_403_YNoLlegaALaRaspberry()
    {
        var resp = await TomarFoto(await Cliente("visitante"));

        Assert.Equal(HttpStatusCode.Forbidden, resp.StatusCode);
        Assert.Equal(EjecutorComandos.MensajeVisitante, (await Comandos.Json(resp)).GetProperty("detail").GetString());
        Assert.Empty(_hub.Acciones);
    }

    [Fact]
    public async Task MaximoUnaPorMinuto_ParaTodosLosUsuarios()
    {
        var operador = await Cliente("operador");
        var admin = await Cliente("admin");
        Assert.Equal(HttpStatusCode.OK, (await TomarFoto(operador)).StatusCode);

        _api.Tiempo.Adelantar(TimeSpan.FromSeconds(20));
        var segunda = await TomarFoto(admin);

        Assert.Equal(HttpStatusCode.TooManyRequests, segunda.StatusCode);
        Assert.Equal("40", segunda.Headers.RetryAfter?.ToString());
        var json = await Comandos.Json(segunda);
        Assert.Equal("limite_fotos", json.GetProperty("codigo").GetString());
        Assert.Equal(40, json.GetProperty("esperaSegundos").GetInt32());
        Assert.Equal(["tomar_foto"], _hub.Acciones); // la segunda no llegó a la Raspberry
        Assert.Contains(await Comandos.Bitacora(_api), b => b.Accion == "tomar_foto" && b.Resultado == "limite");

        _api.Tiempo.Adelantar(TimeSpan.FromSeconds(41));
        Assert.Equal(HttpStatusCode.OK, (await TomarFoto(admin)).StatusCode);
        Assert.Equal(2, _hub.Acciones.Count);
    }

    [Fact]
    public async Task SiLaRaspberryNoEstaba_NoCuentaParaElLimite()
    {
        var operador = await Cliente("operador");
        _hub.Desconectada = true;
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await TomarFoto(operador)).StatusCode);

        _hub.Desconectada = false;
        Assert.Equal(HttpStatusCode.OK, (await TomarFoto(operador)).StatusCode);
    }

    [Fact]
    public async Task LimiteDeFotos_NoAfectaALosDemasComandos()
    {
        var operador = await Cliente("operador");
        await TomarFoto(operador);

        Assert.Equal(HttpStatusCode.OK,
            (await operador.PostAsJsonAsync("/api/Comandos", new { accion = "ventilador", encender = true })).StatusCode);
    }

    // ── Voz ───────────────────────────────────────────────────────────────

    [Theory]
    [InlineData("toma una foto", false)]
    [InlineData("saca foto", false)]
    [InlineData("tómale una foto a la planta", false)]
    [InlineData("saca una fotografía", false)]
    [InlineData("take a photo", true)]
    [InlineData("take a picture", true)]
    [InlineData("please take a picture of the plant", true)]
    public void Voz_EntiendeTomarFoto(string texto, bool ingles)
    {
        var r = InterpreteComandosVoz.Interpretar(texto);

        Assert.NotNull(r);
        Assert.Equal("tomar_foto", r.Comando.Accion);
        Assert.Equal(ingles, r.Ingles);
        Assert.Equal(ingles ? "Take a photo" : "Tomar foto", r.Descripcion);
    }

    [Theory]
    [InlineData("no tomes una foto")]
    [InlineData("no saques foto")]
    [InlineData("don't take a picture")]
    public void Voz_LaNegacionNoTomaFoto(string texto) =>
        Assert.Null(InterpreteComandosVoz.Interpretar(texto));

    [Theory]
    [InlineData("riega la planta", "regar")]
    [InlineData("¿cuánta agua queda?", "estado")]
    [InlineData("turn on the light", "lampara")]
    public void Voz_LosDemasComandosSiguenIgual(string texto, string accion) =>
        Assert.Equal(accion, InterpreteComandosVoz.Interpretar(texto)?.Comando.Accion);

    [Fact]
    public async Task PorVoz_LaMandaYRespetaElLimite_EnIngles()
    {
        var operador = await Cliente("operador");

        var primera = await operador.PostAsync("/api/speech/receive", Comandos.Voz("take a photo"));
        Assert.Equal(HttpStatusCode.OK, primera.StatusCode);
        var json = await Comandos.Json(primera);
        Assert.Equal("tomar_foto", json.GetProperty("accion").GetString());
        Assert.Equal("Done: Take a photo.", json.GetProperty("mensaje").GetString());

        var segunda = await operador.PostAsync("/api/speech/receive", Comandos.Voz("take a picture"));
        Assert.Equal(HttpStatusCode.TooManyRequests, segunda.StatusCode);
        var rechazo = await Comandos.Json(segunda);
        Assert.Equal("limite_fotos", rechazo.GetProperty("codigo").GetString());
        Assert.StartsWith("A photo was just taken", rechazo.GetProperty("detail").GetString());
        Assert.Equal(["tomar_foto"], _hub.Acciones);
    }

    [Fact]
    public async Task PorVoz_VisitanteNoPuede()
    {
        var visitante = await Cliente("visitante");
        var resp = await visitante.PostAsync("/api/speech/receive", Comandos.Voz("toma una foto"));

        Assert.Equal(HttpStatusCode.Forbidden, resp.StatusCode);
        Assert.Empty(_hub.Acciones);
    }
}
