using System.ComponentModel.DataAnnotations;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using InvernaderoInteligente.API.Servicios;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Services;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using InvernaderoInteligente.Infrastructure.Services;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace InvernaderoInteligente.Tests;

/// <summary>Riego sugerido por la ficha de la especie (sin servidor).</summary>
public sealed class RiegoPorEspecieReglaTests
{
    [Theory]
    [InlineData("Burrito")]
    [InlineData("  BURRITO ")]
    [InlineData("burrito")]
    public void Burrito_Minima15_Objetivo30(string etiqueta) =>
        Assert.Equal(new RiegoSugeridoDto("Burrito", 10, 30, 15, 30), RiegoPorEspecie.Sugerir(etiqueta));

    [Theory]
    [InlineData("trebol blanco", "Trébol blanco")]
    [InlineData("VARA DE SAN JOSE", "Vara de San José")]
    public void SinAcentosNiMayusculas(string etiqueta, string nombre) =>
        Assert.Equal(nombre, RiegoPorEspecie.Sugerir(etiqueta)?.Especie);

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("Cactus desconocido")]
    public void EspecieQueNoEstaEnElCatalogo_SinSugerencia(string? etiqueta) => Assert.Null(RiegoPorEspecie.Sugerir(etiqueta));

    [Fact]
    public void TodasLasSugerencias_LasAceptaLaRaspberry()
    {
        foreach (var nombre in RiegoPorEspecie.Rangos.Keys)
        {
            var s = RiegoPorEspecie.Sugerir(nombre)!;
            var dto = new ComandoDto { Accion = "umbral", HumedadMinima = s.HumedadMinima, HumedadObjetivo = s.HumedadObjetivo };
            Assert.True(Validator.TryValidateObject(dto, new ValidationContext(dto), [], validateAllProperties: true), nombre);
        }
    }

    /// <summary>Los rangos de la API son los mismos que la ficha de la app (catalogoEspecies.ts): no se desfasan.</summary>
    [Fact]
    public void Rangos_IgualesALaFichaDeLaApp()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        string? ruta = null;
        for (; dir is not null && ruta is null; dir = dir.Parent)
        {
            var candidata = Path.Combine(dir.FullName, "Frontend", "mobile", "services", "catalogoEspecies.ts");
            if (File.Exists(candidata)) ruta = candidata;
        }
        Assert.NotNull(ruta);

        var fichas = Regex.Matches(File.ReadAllText(ruta),
                @"^\s*(?:'([^']+)'|(\p{L}+)):\s*ficha\(\s*'[^']*',\s*'(\d+)% - (\d+)%'", RegexOptions.Multiline)
            .ToDictionary(
                m => m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value,
                m => (int.Parse(m.Groups[3].Value), int.Parse(m.Groups[4].Value)));

        Assert.Equal(28, fichas.Count);
        Assert.Equal(fichas.OrderBy(f => f.Key), RiegoPorEspecie.Rangos.OrderBy(r => r.Key));
    }

    [Theory]
    [InlineData(15, null, true)]
    [InlineData(15, 30.0, true)]
    [InlineData(15, 25.0, true)]
    [InlineData(15, 24.9, false)] // menos de 10 puntos arriba
    [InlineData(50, 95.0, false)] // máximo 90
    public void Dto_HumedadObjetivo(double minima, double? objetivo, bool valido)
    {
        var dto = new ComandoDto { Accion = "umbral", HumedadMinima = minima, HumedadObjetivo = objetivo };
        Assert.Equal(valido, Validator.TryValidateObject(dto, new ValidationContext(dto), [], validateAllProperties: true));
    }

    [Fact]
    public void Bitacora_GuardaElObjetivo() =>
        Assert.Equal("humedadMinima=15, humedadObjetivo=30",
            EjecutorComandos.Parametros(new ComandoDto { Accion = "umbral", HumedadMinima = 15, HumedadObjetivo = 30 }));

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
    public async Task IoTHub_MandaHumedadObjetivoSoloSiViene()
    {
        var handler = new IoTHubHttpFalso();
        var comandos = new IoTHubComandos(new HttpClient(handler),
            new IoTHubOpciones { Key = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)) },
            NullLogger<IoTHubComandos>.Instance);

        await comandos.EnviarAsync(new ComandoDto { Accion = "umbral", HumedadMinima = 15, HumedadObjetivo = 30 });
        var payload = handler.Cuerpo!.Value.GetProperty("payload");
        Assert.Equal(15, payload.GetProperty("humedadMinima").GetDouble());
        Assert.Equal(30, payload.GetProperty("humedadObjetivo").GetDouble());

        // Como antes (Predicción, Ajustes): solo la mínima
        await comandos.EnviarAsync(new ComandoDto { Accion = "umbral", HumedadMinima = 40 });
        payload = handler.Cuerpo!.Value.GetProperty("payload");
        Assert.Equal(40, payload.GetProperty("humedadMinima").GetDouble());
        Assert.False(payload.TryGetProperty("humedadObjetivo", out _));
    }
}

/// <summary>GET /api/Comandos/riego-sugerido y quién puede aplicarlo (umbral de especie para el operador).</summary>
public sealed class RiegoSugeridoTests : IDisposable
{
    private readonly ApiPruebas _api = new();
    private readonly IoTHubFalso _hub = new();
    private int _minutos;

    public void Dispose() => _api.Dispose();

    private async Task<HttpClient> Cliente(string rol)
    {
        var (cliente, _) = Comandos.ClienteConHub(_api, _hub);
        await Sesiones.Iniciar(_api, cliente, rol);
        return cliente;
    }

    /// <summary>Guarda un diagnóstico; cada uno un minuto después del anterior (el último es el más reciente).</summary>
    private async Task Diagnostico(string especie, double probabilidad, string origen = "camara")
    {
        using var scope = _api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
        db.Diagnosticos.Add(new Diagnostico
        {
            InvernaderoId = 1,
            FechaHora = DateTime.UtcNow.AddHours(-1).AddMinutes(++_minutos),
            Especie = especie,
            ProbabilidadEspecie = probabilidad,
            Origen = origen,
        });
        await db.SaveChangesAsync();
    }

    private static async Task<RiegoSugeridoDto?> Sugerido(HttpClient c)
    {
        var resp = await c.GetAsync("/api/Comandos/riego-sugerido");
        if (resp.StatusCode == HttpStatusCode.NoContent) return null;
        resp.EnsureSuccessStatusCode();
        return await resp.Content.ReadFromJsonAsync<RiegoSugeridoDto>();
    }

    private static Task<HttpResponseMessage> Umbral(HttpClient c, double minima, double? objetivo) =>
        c.PostAsJsonAsync("/api/Comandos", new { accion = "umbral", humedadMinima = minima, humedadObjetivo = objetivo });

    [Fact]
    public async Task DosDiagnosticosDeLaCamara_MismaEspecie70Porciento_Sugiere()
    {
        var visitante = await Cliente("visitante");
        Assert.Null(await Sugerido(visitante));

        await Diagnostico("Burrito", 0.91);
        Assert.Null(await Sugerido(visitante)); // con uno no basta

        await Diagnostico("Burrito", 0.70);
        Assert.Equal(new RiegoSugeridoDto("Burrito", 10, 30, 15, 30), await Sugerido(visitante));

        // Una foto del teléfono después no cuenta: solo la cámara de la Raspberry
        await Diagnostico("Lavanda", 0.99, origen: "app");
        Assert.Equal("Burrito", (await Sugerido(visitante))?.Especie);
    }

    [Fact]
    public async Task MuchasFotosDelTelefonoDespues_SigueLaCamara()
    {
        await Diagnostico("Burrito", 0.9);
        await Diagnostico("Burrito", 0.8);
        for (var i = 0; i < 60; i++)
            await Diagnostico("Lavanda", 0.99, origen: "app");

        Assert.Equal("Burrito", (await Sugerido(await Cliente("visitante")))?.Especie);
    }

    [Theory]
    [InlineData("Burrito", 0.69, "Burrito", 0.95)] // poca confianza
    [InlineData("Burrito", 0.95, "Lavanda", 0.95)] // no coinciden
    [InlineData("Cactus", 0.95, "Cactus", 0.95)]   // no está en el catálogo
    public async Task SinSugerencia(string especie1, double p1, string especie2, double p2)
    {
        var operador = await Cliente("operador");
        await Diagnostico(especie1, p1);
        await Diagnostico(especie2, p2);
        Assert.Null(await Sugerido(operador));
    }

    [Fact]
    public async Task Operador_AplicaExactamenteElSugerido_YLaRaspberryRecibeElObjetivo()
    {
        await Diagnostico("Burrito", 0.9);
        await Diagnostico("Burrito", 0.8);
        var operador = await Cliente("operador");

        Assert.Equal(HttpStatusCode.OK, (await Umbral(operador, 15, 30)).StatusCode);
        var enviado = _hub.Recibidos.Single(c => c.Accion == "umbral");
        Assert.Equal((15.0, 30.0), (enviado.HumedadMinima, enviado.HumedadObjetivo));

        var bitacora = await Comandos.Bitacora(_api);
        Assert.Contains(bitacora, b => b.Accion == "umbral" && b.Resultado == "ok" && b.Parametros == "humedadMinima=15, humedadObjetivo=30");
    }

    [Fact]
    public async Task Operador_OtroUmbral_SinObjetivo_OSinSugerencia_403()
    {
        var operador = await Cliente("operador");
        Assert.Equal(HttpStatusCode.Forbidden, (await Umbral(operador, 15, 30)).StatusCode); // aún no hay sugerencia

        await Diagnostico("Burrito", 0.9);
        await Diagnostico("Burrito", 0.8);
        Assert.Equal(HttpStatusCode.Forbidden, (await Umbral(operador, 20, 30)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Umbral(operador, 15, 40)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Umbral(operador, 15, null)).StatusCode);
        Assert.DoesNotContain("umbral", _hub.Acciones);
    }

    [Fact]
    public async Task Visitante_Nunca_Admin_Cualquiera()
    {
        await Diagnostico("Burrito", 0.9);
        await Diagnostico("Burrito", 0.8);

        Assert.Equal(HttpStatusCode.Forbidden, (await Umbral(await Cliente("visitante"), 15, 30)).StatusCode);

        var admin = await Cliente("admin");
        Assert.Equal(HttpStatusCode.OK, (await Umbral(admin, 15, 30)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Umbral(admin, 40, 55)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Umbral(admin, 40, null)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Umbral(admin, 40, 45)).StatusCode); // menos de 10 puntos
    }
}
